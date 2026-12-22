<script setup>
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { BadgeCheck, Loader2, Send } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import CheckedMoneyField, { rememberedCheckedMoney } from './CheckedMoneyField.vue'
import PaymentFields from './PaymentFields.vue'
import {
  availableCents,
  confirmedDetailsChanged,
  emptyPaymentForm,
  emptySlips,
  formFromPayment,
  numberForDate,
  releaseSlipPreviews,
  validatePaymentForm,
} from './paymentModel'
import { useFieldMessages } from './useFieldMessages'
import { errorMessage, isNetworkError } from '../../api/errors'
import { formatCents } from '../../lib/money'
import { localIsoDate } from '../../lib/receiptNumber'
import { usePaymentsStore } from '../../stores/paymentsStore'
import { useSessionStore } from '../../stores/sessionStore'

// Record or edit a payment (plan §5.5). Recording offers "Save & share confirmation" as the main
// button, because clause 1 promises the buyer a confirmation after every payment.
// The payment id is made when the dialog opens and kept until it saves, so "Try again" after a
// network error can never record the payment twice.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  agreement: { type: Object, default: null },
  // The payment to edit, or null to record a new one.
  payment: { type: Object, default: null },
  payments: { type: Array, default: () => [] },
})

const emit = defineEmits(['saved'])

const { t } = useI18n()
const store = usePaymentsStore()
const session = useSessionStore()
const fields = useTemplateRef('fields')
const { clientMessages, serverMessages } = useFieldMessages()

const form = ref(emptyPaymentForm())
const slips = ref(emptySlips())
const paymentId = shallowRef('')
const submitting = shallowRef(false)
const submitted = shallowRef(false)
const serverErrors = shallowRef({})
const generalError = shallowRef('')
// Phase 8 (owner only): recorded as already checked, or an edit that keeps it confirmed.
const checkedMoney = shallowRef(false)
const keepConfirmed = shallowRef(false)

const isEdit = computed(() => Boolean(props.payment))
const available = computed(() => availableCents(props.agreement, props.payment))
const clientErrors = computed(() => validatePaymentForm(form.value, { available: available.value, today: localIsoDate() }))
const errors = computed(() => ({
  ...(submitted.value ? clientMessages(clientErrors.value, available.value, form.value) : {}),
  ...serverErrors.value,
}))
const number = computed(() => (isEdit.value ? props.payment.number : numberForDate(props.payments, form.value.paidOn)))
const title = computed(() => (isEdit.value ? t('payments.dialog.editTitle', { number: number.value }) : t('payments.dialog.recordTitle', { number: number.value })))
const description = computed(() => [props.agreement?.number, props.agreement?.model, props.agreement?.buyerName].filter(Boolean).join(' · '))
// Editing a confirmed payment: changing what was checked sends it back to "To confirm".
const isConfirmedEdit = computed(() => isEdit.value && Boolean(props.payment?.confirmedAt))
const resetsConfirmation = computed(() => isConfirmedEdit.value && confirmedDetailsChanged(form.value, props.payment))
const balance = computed(() => {
  const agreement = props.agreement
  if (!agreement) return []
  const paidSoFar = agreement.totalPaidCents - (props.payment?.amountCents ?? 0)
  return [
    [t('payments.balance.total'), formatCents(agreement.totalPriceCents)],
    [t('payments.balance.paidSoFar'), formatCents(paidSoFar)],
    [t('payments.balance.remaining'), formatCents(available.value)],
  ]
})

watch(
  open,
  (isOpen) => {
    if (!isOpen) return
    form.value = props.payment ? formFromPayment(props.payment) : emptyPaymentForm({ today: localIsoDate() })
    releaseSlipPreviews(slips.value)
    slips.value = emptySlips(props.payment?.slips ?? [])
    paymentId.value = props.payment?.id ?? crypto.randomUUID()
    checkedMoney.value = !props.payment && session.can('payments.confirm') && rememberedCheckedMoney()
    keepConfirmed.value = false
    submitted.value = false
    serverErrors.value = {}
    generalError.value = ''
  },
  { immediate: true },
)

// Edits clear the server's message for that field; the client checks run live after submit.
watch(
  form,
  () => {
    if (Object.keys(serverErrors.value).length) serverErrors.value = {}
    generalError.value = ''
  },
  { deep: true },
)

// Removals first, so the new photos fit under the limit. Each step that worked is dropped from the
// form at once, so saving again after an error doesn't repeat it.
async function saveSlipChanges(payment) {
  let saved = payment
  for (const slipId of [...slips.value.removedIds]) {
    saved = await store.removeSlip(saved, slipId)
    slips.value = { ...slips.value, removedIds: slips.value.removedIds.filter((id) => id !== slipId) }
  }
  if (slips.value.added.length) {
    saved = await store.addSlips(saved, slips.value.added.map((slip) => slip.file))
    releaseSlipPreviews(slips.value)
    slips.value = { ...slips.value, existing: saved.slips, added: [] }
  }
  return saved
}

async function submit(share) {
  if (submitting.value) return
  submitted.value = true
  if (Object.keys(clientErrors.value).length) {
    await nextTick()
    if (clientErrors.value.amount) fields.value?.focusAmount()
    return
  }

  submitting.value = true
  generalError.value = ''
  try {
    let saved
    if (isEdit.value) {
      saved = await store.update(props.payment, form.value, { keepConfirmed: resetsConfirmation.value && keepConfirmed.value })
      saved = await saveSlipChanges(saved)
    } else {
      saved = await store.record(props.agreement.id, {
        id: paymentId.value,
        form: form.value,
        slips: slips.value.added.map((slip) => slip.file),
        confirmed: checkedMoney.value && session.can('payments.confirm'),
      })
    }
    open.value = false
    emit('saved', { payment: saved, share, created: !isEdit.value })
  } catch (error) {
    if (error.response?.status === 422) {
      serverErrors.value = serverMessages(error)
      if (!Object.keys(serverErrors.value).length) generalError.value = errorMessage(error, t)
    } else {
      generalError.value = isNetworkError(error) ? t('payments.dialog.networkError') : errorMessage(error, t)
    }
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="title" :description="description" sheet-on-mobile :dismissible="!submitting">
    <form v-if="agreement" id="payment-form" class="space-y-5" novalidate @submit.prevent="submit(!isEdit)">
      <dl class="grid grid-cols-3 gap-2 rounded-lg bg-[#f7f3ee] p-3 text-xs text-[#6b5a50] dark:bg-[#1e1b18] dark:text-[#b09080]">
        <div v-for="([label, value], index) in balance" :key="label">
          <dt>{{ label }}</dt>
          <dd class="mt-0.5 text-sm font-semibold tabular-nums" :class="index === 2 ? 'text-[#854836] dark:text-[#FFB22C]' : 'text-black dark:text-[#f7f7f7]'">{{ value }}</dd>
        </div>
      </dl>

      <!-- Editing a payment the owner confirmed: said up front, so the form doesn't jump later. -->
      <p v-if="isConfirmedEdit" class="flex items-start gap-2 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-100" data-confirmed-edit>
        <BadgeCheck class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {{ t('payments.confirm.editNotice') }}
      </p>

      <PaymentFields
        ref="fields"
        v-model:form="form"
        v-model:slips="slips"
        :agreement="agreement"
        :editing="payment"
        :payments="payments"
        :errors="errors"
        :available="available"
        id-prefix="pay"
      />

      <CheckedMoneyField v-if="!isEdit" v-model="checkedMoney" id="pay-checked-money" />

      <div
        v-if="resetsConfirmation"
        class="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100"
        role="status"
        data-confirm-reset
      >
        <p class="flex items-start gap-2">
          <BadgeCheck class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {{ t('payments.confirm.editResets') }}
        </p>
        <label class="flex cursor-pointer items-start gap-2 pl-6">
          <input v-model="keepConfirmed" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 accent-emerald-700" data-keep-confirmed />
          <span>{{ t('payments.confirm.keepConfirmed') }}</span>
        </label>
      </div>

      <p v-if="errors.agreement || generalError" role="alert" class="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-900/20 dark:text-rose-200">
        {{ errors.agreement || generalError }}
      </p>
    </form>

    <template #footer>
      <Button variant="outline" :disabled="submitting" @click="open = false">{{ t('ui.cancel') }}</Button>
      <template v-if="isEdit">
        <Button type="submit" form="payment-form" :disabled="submitting">
          <Loader2 v-if="submitting" class="h-4 w-4 animate-spin" aria-hidden="true" />
          {{ t('payments.dialog.saveChanges') }}
        </Button>
      </template>
      <template v-else>
        <Button variant="outline" :disabled="submitting" @click="submit(false)">{{ t('payments.dialog.save') }}</Button>
        <Button type="submit" form="payment-form" :disabled="submitting">
          <Loader2 v-if="submitting" class="h-4 w-4 animate-spin" aria-hidden="true" />
          <Send v-else class="h-4 w-4" aria-hidden="true" />
          {{ t('payments.dialog.saveAndShare') }}
        </Button>
      </template>
    </template>
  </Dialog>
</template>
