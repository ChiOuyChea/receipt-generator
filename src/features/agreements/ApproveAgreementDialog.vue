<script setup>
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertTriangle, CalendarClock, CheckCircle2, Loader2 } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import PaymentFields from '../payments/PaymentFields.vue'
import CheckedMoneyField, { rememberedCheckedMoney } from '../payments/CheckedMoneyField.vue'
import { emptyPaymentForm, emptySlips, releaseSlipPreviews, validatePaymentForm } from '../payments/paymentModel'
import { useFieldMessages } from '../payments/useFieldMessages'
import { errorMessage } from '../../api/errors'
import { formatCents } from '../../lib/money'
import { localIsoDate } from '../../lib/receiptNumber'
import { showToast } from '../../composables/useToast'
import { useAgreementsStore } from '../../stores/agreementsStore'
import { usePaymentsStore } from '../../stores/paymentsStore'
import { useSessionStore } from '../../stores/sessionStore'
import { formatIsoDate, hasSchedule, nextPaymentDate, scheduleLabel } from './schedule'

// Draft → Active (plan §5.5): what will be locked, the approval date, a required tick that the
// buyer has read and agreed, and the first payment. Clause 6 makes the first payment the
// acceptance, so recording it here is on by default; approval and payment succeed together.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  agreement: { type: Object, default: null },
})

// { agreement, firstPaymentId } – firstPaymentId is null when no payment was recorded.
const emit = defineEmits(['approved'])

const { t } = useI18n()
const store = useAgreementsStore()
const paymentsStore = usePaymentsStore()
const session = useSessionStore()
const fields = useTemplateRef('fields')
const { clientMessages, serverMessages } = useFieldMessages()

const today = localIsoDate()
const approvedOn = shallowRef(today)
const consent = shallowRef(false)
const withPayment = shallowRef(true)
const paymentForm = ref(emptyPaymentForm())
const slips = ref(emptySlips())
const paymentId = shallowRef('')
// Phase 8 (owner only): the first payment recorded as already checked.
const checkedMoney = shallowRef(false)
const submitting = shallowRef(false)
const submitted = shallowRef(false)
const serverErrors = shallowRef({})
const error = shallowRef('')

watch(
  open,
  (isOpen) => {
    if (!isOpen) return
    approvedOn.value = today
    consent.value = false
    withPayment.value = true
    paymentForm.value = emptyPaymentForm({ today })
    releaseSlipPreviews(slips.value)
    slips.value = emptySlips()
    paymentId.value = crypto.randomUUID()
    checkedMoney.value = session.can('payments.confirm') && rememberedCheckedMoney()
    submitted.value = false
    serverErrors.value = {}
    error.value = ''
  },
  { immediate: true },
)

watch(
  [paymentForm, approvedOn, withPayment],
  () => {
    serverErrors.value = {}
    error.value = ''
  },
  { deep: true },
)

// The payment is made against the terms being approved: nothing paid yet.
const preview = computed(() =>
  props.agreement
    ? { ...props.agreement, approvedOn: approvedOn.value, totalPaidCents: 0, remainingCents: props.agreement.totalPriceCents ?? 0, status: 'active' }
    : null,
)
const available = computed(() => props.agreement?.totalPriceCents ?? 0)

const summary = computed(() => {
  const agreement = props.agreement
  if (!agreement) return []
  return [
    [t('agreements.fields.model'), agreement.model],
    [t('agreements.fields.totalPrice'), agreement.totalPriceCents ? formatCents(agreement.totalPriceCents) : ''],
    [t('agreements.approve.buyer'), [agreement.buyerName, agreement.buyerPhone].filter(Boolean).join(' · ')],
    [t('agreements.approve.seller'), [agreement.sellerName, agreement.sellerPhone].filter(Boolean).join(' · ')],
    [t('agreements.fields.deliveryDays'), agreement.deliveryDays ? t('agreements.approve.days', { days: agreement.deliveryDays }, agreement.deliveryDays) : ''],
  ]
})

// Payment schedule (Phase 7, team only, not part of the terms): when the first payment is expected,
// from the approval date, or from the first payment when it's recorded in the same step.
const scheduleLine = computed(() => {
  const a = props.agreement
  if (!a) return ''
  if (!hasSchedule(a.paymentEvery, a.paymentUnit)) return t('schedule.approveNone')
  const paidOn = withPayment.value ? paymentForm.value?.paidOn : null
  const from = [approvedOn.value, paidOn].filter(Boolean).sort().at(-1)
  return t('schedule.approveLine', {
    schedule: scheduleLabel(t, a.paymentEvery, a.paymentUnit),
    date: formatIsoDate(nextPaymentDate(from, a.paymentEvery, a.paymentUnit)),
  })
})

const paymentCodes = computed(() => (withPayment.value ? validatePaymentForm(paymentForm.value, { available: available.value, today }) : {}))
const paymentErrors = computed(() => ({
  ...(submitted.value ? clientMessages(paymentCodes.value, available.value, paymentForm.value) : {}),
  ...serverErrors.value,
}))
const canSubmit = computed(() => consent.value && approvedOn.value && approvedOn.value <= today && !submitting.value)

async function submit() {
  if (!canSubmit.value) return
  submitted.value = true
  if (Object.keys(paymentCodes.value).length) {
    await nextTick()
    if (paymentCodes.value.amount) fields.value?.focusAmount()
    return
  }

  submitting.value = true
  error.value = ''
  try {
    const firstPayment = withPayment.value
      ? { id: paymentId.value, form: paymentForm.value, confirmed: checkedMoney.value && session.can('payments.confirm') }
      : null
    const approved = await store.approve(props.agreement.id, { approvedOn: approvedOn.value, firstPayment })

    // The slips go up after approval; if that fails, the approval and payment still stand.
    if (firstPayment && slips.value.added.length) {
      try {
        await paymentsStore.addSlips({ id: firstPayment.id, agreementId: approved.id }, slips.value.added.map((slip) => slip.file))
      } catch {
        showToast({ type: 'error', title: t('payments.dialog.slipFailed') })
      }
    }

    open.value = false
    emit('approved', { agreement: approved, firstPaymentId: firstPayment?.id ?? null })
  } catch (requestError) {
    if (requestError.response?.status === 422) {
      const messages = serverMessages(requestError)
      const { approved_on: approvedError, consent: consentError, status: statusError, ...rest } = messages
      serverErrors.value = rest
      const general = [approvedError, consentError, statusError].filter(Boolean)
      const fieldOnly = Object.keys(rest).filter((key) => !['amount', 'paidOn', 'method', 'methodOther', 'note'].includes(key))
      error.value = [...general, ...fieldOnly.map((key) => rest[key])].join(' ')
    } else {
      error.value = errorMessage(requestError, t)
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <Dialog
    v-model:open="open"
    :title="t('agreements.approve.title', { number: agreement?.number ?? '' })"
    :description="t('agreements.approve.description')"
    sheet-on-mobile
    :dismissible="!submitting"
  >
    <form id="approve-agreement-form" class="space-y-5" novalidate @submit.prevent="submit">
      <ul class="space-y-1.5 rounded-lg border border-[#eadfce] p-3 text-sm dark:border-[#3d2e28]">
        <li v-for="[label, value] in summary" :key="label" class="flex items-start gap-2">
          <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span class="text-[#6b5a50] dark:text-[#b09080]">{{ label }}:</span>
          <span class="min-w-0 font-medium text-black dark:text-[#f7f7f7]">{{ value }}</span>
        </li>
      </ul>
      <p v-if="scheduleLine" class="-mt-3 flex items-start gap-2 px-3 text-xs text-[#6b5a50] dark:text-[#b09080]">
        <CalendarClock class="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{{ scheduleLine }} <span class="text-[#a0856e] dark:text-[#7a6050]">({{ t('schedule.teamOnly') }})</span></span>
      </p>

      <div>
        <label for="approve-date" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('agreements.approve.date') }}</label>
        <input
          id="approve-date"
          v-model="approvedOn"
          type="date"
          :max="today"
          class="h-10 w-full rounded-md border border-[#eadfce] bg-white px-3 text-sm text-black outline-none focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7]"
        />
      </div>

      <label class="flex cursor-pointer items-start gap-3 rounded-lg bg-[#fff8ed] p-3 text-sm text-black dark:bg-[#2a1f15] dark:text-[#f7f7f7]">
        <input v-model="consent" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 accent-[#854836]" data-autofocus />
        <span>{{ t('agreements.approve.consent') }}</span>
      </label>

      <section class="rounded-lg border border-[#eadfce] dark:border-[#3d2e28]">
        <label class="flex cursor-pointer items-start gap-3 p-3">
          <input v-model="withPayment" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 accent-[#854836]" />
          <span class="text-sm">
            <span class="block font-semibold text-black dark:text-[#f7f7f7]">{{ t('payments.approve.toggle') }}</span>
            <span class="block text-[#6b5a50] dark:text-[#b09080]">{{ t('payments.approve.toggleHint') }}</span>
          </span>
        </label>
        <div v-if="withPayment && preview" class="border-t border-[#eadfce] p-3 dark:border-[#3d2e28]">
          <PaymentFields
            ref="fields"
            v-model:form="paymentForm"
            v-model:slips="slips"
            :agreement="preview"
            :errors="paymentErrors"
            :available="available"
            id-prefix="first-pay"
          />
          <CheckedMoneyField v-model="checkedMoney" id="first-pay-checked-money" class="mt-4" />
        </div>
      </section>

      <p class="flex items-start gap-2 text-sm text-[#6b5a50] dark:text-[#b09080]">
        <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
        {{ t('agreements.approve.lockNote') }}
      </p>

      <p v-if="error" role="alert" class="text-sm text-rose-600">{{ error }}</p>
    </form>

    <template #footer>
      <Button variant="outline" :disabled="submitting" @click="open = false">{{ t('ui.cancel') }}</Button>
      <Button type="submit" form="approve-agreement-form" :disabled="!canSubmit">
        <Loader2 v-if="submitting" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ withPayment ? t('payments.approve.submitWithPayment') : t('agreements.approve.submit') }}
      </Button>
    </template>
  </Dialog>
</template>
