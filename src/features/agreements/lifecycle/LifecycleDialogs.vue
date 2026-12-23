<script setup>
import { computed, reactive, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertTriangle, BadgeCheck, Loader2, UserX } from 'lucide-vue-next'
import Button from '../../../components/ui/Button.vue'
import ChipGroup from '../../../components/ui/ChipGroup.vue'
import Dialog from '../../../components/ui/Dialog.vue'
import MoneyInput from '../../../components/ui/MoneyInput.vue'
import Textarea from '../../../components/ui/Textarea.vue'
import ModelInput from '../ModelInput.vue'
import { hasReceipt, isBuyerCancelled } from '../agreementModel'
import { useDocumentShop } from '../useDocumentShop'
import FitWidth from '../../payments/FitWidth.vue'
import { CONFIRMATION_WIDTH_PX } from '../../payments/paymentDocumentCss'
import { addDaysIso, centsToDecimal, formatIsoDate, PAYMENT_METHODS, paymentsToConfirm } from '../../payments/paymentModel'
import CancellationLetterCard from './CancellationLetterCard.vue'
import { draftLetter } from './cancellationLetter'
import { receiptDraftHasContent } from './receiptPrefill'
import { REPLY_DAYS } from './reminderMessage'
import { errorMessage } from '../../../api/errors'
import { formatCents } from '../../../lib/money'
import { localIsoDate } from '../../../lib/receiptNumber'
import { useAgreementsStore } from '../../../stores/agreementsStore'
import { usePaymentsStore } from '../../../stores/paymentsStore'
import { useSessionStore } from '../../../stores/sessionStore'

// The clause outcome dialogs (plan §5.5): reminder sent, buyer replied, terminate, refund,
// cancel, buyer cancels, reopen, hand-over and undo. One dialog that changes with the step, opened
// through `openStep(step)`. Emits `done` with the step and its result once the server has saved it.

const props = defineProps({
  agreement: { type: Object, default: null },
})

// `review`: the owner wants to check the unconfirmed payments first (opens on top of this dialog).
const emit = defineEmits(['done', 'review'])

const { t } = useI18n()
const store = useAgreementsStore()
const paymentsStore = usePaymentsStore()
const session = useSessionStore()
const shop = useDocumentShop()

const today = localIsoDate()
const open = shallowRef(false)
const step = shallowRef('')
const busy = shallowRef(false)
const error = shallowRef('')
const fieldErrors = shallowRef({})
const form = reactive({ date: today, note: '', reason: '', confirm: false, amountCents: null, method: null, createReceipt: true, model: '', deliveryDays: null })

const STEPS = {
  reminder: { action: 'reminders', variant: 'default' },
  replied: { action: 'buyer-replied', variant: 'default' },
  terminate: { action: 'terminate', variant: 'destructive' },
  refund: { action: 'refund', variant: 'default' },
  cancel: { action: 'cancel', variant: 'destructive' },
  // Buyer cancels: the buyer asked to stop; what's paid is kept and they get the letter.
  buyerCancel: { action: 'buyer-cancel', variant: 'destructive' },
  reopen: { action: 'reopen', variant: 'default' },
  handOver: { action: 'hand-over', variant: 'default' },
  undoHandOver: { action: 'undo-hand-over', variant: 'destructive' },
  swap: { action: 'swap', variant: 'default' },
}

const number = computed(() => props.agreement?.number ?? '')
const paid = computed(() => props.agreement?.totalPaidCents ?? 0)
const methodOptions = computed(() => PAYMENT_METHODS.map((value) => ({ value, label: t(`payments.methods.${value}`) })))
const reasonOptions = computed(() => [
  { value: 'inactivity', label: t('lifecycle.reasons.inactivity') },
  { value: 'buyer_withdrew', label: t('lifecycle.reasons.buyer_withdrew') },
])
// Steps with a date that can't be in the future.
const DATED_STEPS = ['reminder', 'replied', 'terminate', 'refund', 'handOver', 'buyerCancel']
// Buyer cancels: the request can't come before the last payment (the letter counts it as paid).
const minDate = computed(() => {
  const a = props.agreement
  const floor = a?.approvedOn || '2000-01-01'
  return step.value === 'buyerCancel' && a?.lastPaymentOn && a.lastPaymentOn > floor ? a.lastPaymentOn : floor
})
const remaining = computed(() => Math.max(0, (props.agreement?.totalPriceCents ?? 0) - paid.value))
// The letter as the buyer will get it, following the date picked.
const letterPreview = computed(() =>
  step.value === 'buyerCancel' && props.agreement ? draftLetter(props.agreement, form.date, { recordedBy: session.user?.name ?? '' }) : null,
)
// Reopening a buyer-cancelled agreement: the buyer was told it's final (owner only).
const reopensLetter = computed(() => step.value === 'reopen' && isBuyerCancelled(props.agreement))
const offerBuyerCancel = computed(() => step.value === 'terminate' && form.reason === 'buyer_withdrew' && Boolean(props.agreement?.can?.buyer_cancel))
const clause4NotMet = computed(() => step.value === 'terminate' && form.reason === 'inactivity' && !props.agreement?.attention?.includes('termination_eligible'))
// Swap: what carries over, and what goes back to the buyer if the new model costs less.
const swapCredit = computed(() => Math.min(paid.value, form.amountCents ?? 0))
const swapRefund = computed(() => (step.value === 'swap' && form.amountCents > 0 ? Math.max(0, paid.value - form.amountCents) : 0))
const replaceDraft = computed(() => step.value === 'handOver' && form.createReceipt && receiptDraftHasContent())
// Phase 8 (plan §5.3): money not checked yet before the goods or a refund go out. A warning only.
const unconfirmed = computed(() => {
  if (!['handOver', 'refund', 'buyerCancel'].includes(step.value) || !props.agreement) return null
  const list = paymentsToConfirm(paymentsStore.itemsFor(props.agreement.id))
  return list.length ? { count: list.length, cents: list.reduce((sum, payment) => sum + payment.amountCents, 0) } : null
})
const isOwner = computed(() => session.can('payments.confirm'))
const reopenTo = computed(() => {
  const a = props.agreement
  if (!a) return ''
  if (!a.approvedOn) return t('agreements.status.draft')
  return a.totalPriceCents > 0 && a.totalPaidCents >= a.totalPriceCents ? t('agreements.status.paid') : t('agreements.status.active')
})

const title = computed(() => (step.value ? t(`lifecycle.dialogs.${step.value}.title`, { number: number.value }) : ''))
const description = computed(() => {
  if (!step.value || !props.agreement) return ''
  const a = props.agreement
  return t(`lifecycle.dialogs.${step.value}.description`, {
    number: number.value,
    days: REPLY_DAYS,
    paid: formatCents(paid.value),
    to: reopenTo.value,
    by: formatIsoDate(addDaysIso(form.date || today, REPLY_DAYS)),
    due: formatIsoDate(a.deliveryDueOn),
  })
})
const canSubmit = computed(() => {
  if (busy.value) return false
  if (DATED_STEPS.includes(step.value) && (!form.date || form.date > today)) return false
  if (step.value === 'buyerCancel') return form.date >= minDate.value && form.confirm
  if (step.value === 'terminate') return Boolean(form.reason) && form.confirm
  if (step.value === 'refund') return form.amountCents > 0 && form.amountCents <= paid.value
  if (step.value === 'reopen') return form.reason.trim().length >= 3
  if (step.value === 'swap') return Boolean(form.model.trim()) && form.amountCents > 0 && form.confirm && form.deliveryDays >= 1 && form.deliveryDays <= 365
  return true
})

function openStep(name) {
  step.value = name
  Object.assign(form, {
    date: today,
    note: '',
    reason: name === 'terminate' ? (props.agreement?.attention?.includes('termination_eligible') ? 'inactivity' : '') : '',
    confirm: false,
    amountCents: name === 'refund' ? paid.value : name === 'swap' ? (props.agreement?.totalPriceCents ?? null) : null,
    method: null,
    createReceipt: !hasReceipt(props.agreement),
    model: '',
    deliveryDays: props.agreement?.deliveryDays ?? 7,
  })
  error.value = ''
  fieldErrors.value = {}
  open.value = true
  if (['handOver', 'refund', 'buyerCancel'].includes(name) && props.agreement && paymentsStore.statusFor(props.agreement.id) === 'idle') {
    paymentsStore.fetch(props.agreement.id).catch(() => {})
  }
}

function payload() {
  switch (step.value) {
    case 'reminder':
      return { sent_on: form.date }
    case 'replied':
      return { replied_on: form.date, note: form.note.trim() || null }
    case 'terminate':
      return { reason: form.reason, closed_on: form.date, note: form.note.trim() || null, confirm: form.confirm }
    case 'refund':
      return { amount: centsToDecimal(form.amountCents), refunded_on: form.date, method: form.method, note: form.note.trim() || null }
    case 'cancel':
      return { note: form.note.trim() || null }
    case 'buyerCancel':
      return { requested_on: form.date, note: form.note.trim() || null, confirm: form.confirm }
    case 'reopen':
      return { reason: form.reason.trim() }
    case 'handOver':
      return { handed_over_on: form.date, note: form.note.trim() || null }
    case 'swap':
      return {
        model: form.model.trim(),
        total_price: centsToDecimal(form.amountCents),
        delivery_days: form.deliveryDays,
        note: form.note.trim() || null,
        refund_method: swapRefund.value > 0 ? form.method : null,
        consent: form.confirm,
      }
    default:
      return {}
  }
}

async function submit() {
  if (!canSubmit.value) return
  busy.value = true
  error.value = ''
  fieldErrors.value = {}
  const current = step.value
  const createReceipt = current === 'handOver' && form.createReceipt
  try {
    const agreement = await store.transition(props.agreement.id, STEPS[current].action, payload())
    open.value = false
    emit('done', { step: current, agreement, createReceipt })
  } catch (requestError) {
    const errors = requestError.response?.data?.errors
    if (errors) {
      fieldErrors.value = Object.fromEntries(Object.entries(errors).map(([field, messages]) => [field, messages[0]]))
      error.value = Object.values(fieldErrors.value).join(' ')
    } else {
      error.value = errorMessage(requestError, t)
    }
  } finally {
    busy.value = false
  }
}

defineExpose({ openStep })
</script>

<template>
  <Dialog v-model:open="open" :title="title" :description="description" :size="step === 'buyerCancel' ? 'xl' : 'md'" sheet-on-mobile :dismissible="!busy">
    <form
      v-if="agreement"
      id="lifecycle-form"
      :class="step === 'buyerCancel' ? 'grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start' : ''"
      novalidate
      @submit.prevent="submit"
    >
      <div class="min-w-0 space-y-5">
        <!-- Buyer cancels: what happens to the money and the goods. -->
        <dl
          v-if="step === 'buyerCancel'"
          class="divide-y divide-[#f1e8dc] overflow-hidden rounded-xl border border-[#eadfce] text-sm dark:divide-[#3d2e28] dark:border-[#3d2e28]"
          data-buyer-cancel-summary
        >
          <div class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-3">
            <dt class="col-start-1 row-start-1 font-medium text-black dark:text-[#f7f7f7]">{{ t('payments.balance.paidSoFar') }}</dt>
            <dd class="col-start-1 row-start-2 text-[#6b5a50] dark:text-[#b09080]">{{ t('lifecycle.dialogs.buyerCancel.paidText') }}</dd>
            <dd class="col-start-2 row-span-2 row-start-1 self-center text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{{ formatCents(paid) }}</dd>
          </div>
          <div class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-3">
            <dt class="col-start-1 row-start-1 font-medium text-black dark:text-[#f7f7f7]">{{ t('lifecycle.dialogs.buyerCancel.leftLabel') }}</dt>
            <dd class="col-start-1 row-start-2 text-[#6b5a50] dark:text-[#b09080]">{{ t('lifecycle.dialogs.buyerCancel.leftText') }}</dd>
            <dd class="col-start-2 row-span-2 row-start-1 self-center text-base font-bold tabular-nums text-[#6b5a50] line-through dark:text-[#b09080]">{{ formatCents(remaining) }}</dd>
          </div>
          <div class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-4 py-3">
            <dt class="col-start-1 row-start-1 font-medium text-black dark:text-[#f7f7f7]">{{ t('lifecycle.dialogs.buyerCancel.goodsLabel') }}</dt>
            <dd class="col-start-1 row-start-2 text-[#6b5a50] dark:text-[#b09080]">{{ t('lifecycle.dialogs.buyerCancel.goodsText') }}</dd>
            <dd class="col-start-2 row-span-2 row-start-1 self-center max-w-[12rem] truncate font-semibold text-black dark:text-[#f7f7f7]">{{ agreement.model }}</dd>
          </div>
        </dl>

        <!-- Payments the owner hasn't checked yet (hand-over, refund, buyer cancels): a warning, never a block. -->
        <div
          v-if="unconfirmed"
          class="flex flex-col gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100 sm:flex-row sm:items-center sm:justify-between"
          role="status"
          data-unconfirmed-warning
        >
          <p class="flex items-start gap-2">
            <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {{ t(`payments.confirm.warning.${step}`, { count: unconfirmed.count, amount: formatCents(unconfirmed.cents) }, unconfirmed.count) }}
              <template v-if="!isOwner"> {{ t('payments.confirm.warning.askOwner') }}</template>
            </span>
          </p>
          <Button v-if="isOwner" type="button" variant="outline" size="sm" class="shrink-0" @click="emit('review')">
            <BadgeCheck class="h-4 w-4" aria-hidden="true" />
            {{ t('payments.confirm.reviewShort') }}
          </Button>
        </div>

        <!-- Terminate: why (clause 3 or 4), and what happens to the money. -->
        <div v-if="step === 'terminate'">
          <span class="mb-1 block text-sm font-medium text-[#854836]">{{ t('lifecycle.fields.reason') }} <span class="text-rose-600" aria-hidden="true">*</span></span>
          <ChipGroup v-model="form.reason" :options="reasonOptions" :label="t('lifecycle.fields.reason')" />
          <p v-if="clause4NotMet" class="mt-2 flex items-start gap-2 rounded-lg bg-orange-50 p-3 text-sm text-orange-800 dark:bg-orange-900/20 dark:text-orange-200" role="status">
            <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {{ t('lifecycle.dialogs.terminate.notEligible') }}
          </p>
          <div
            v-if="offerBuyerCancel"
            class="mt-2 flex flex-col gap-2 rounded-lg bg-[#fff8ed] p-3 text-sm text-black dark:bg-[#2a1f15] dark:text-[#f7f7f7] sm:flex-row sm:items-center sm:justify-between"
            role="status"
            data-use-buyer-cancel
          >
            <p class="flex items-start gap-2">
              <UserX class="mt-0.5 h-4 w-4 shrink-0 text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />
              {{ t('lifecycle.dialogs.buyerCancel.useInstead') }}
            </p>
            <Button type="button" variant="outline" size="sm" class="shrink-0" @click="openStep('buyerCancel')">{{ t('lifecycle.dialogs.buyerCancel.useInsteadAction') }}</Button>
          </div>
        </div>

        <!-- Refund: how much went back, and how. -->
        <template v-if="step === 'refund'">
          <div>
            <label for="refund-amount" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('lifecycle.fields.refundAmount') }} <span class="text-rose-600" aria-hidden="true">*</span></label>
            <MoneyInput id="refund-amount" v-model="form.amountCents" :invalid="form.amountCents > paid || Boolean(fieldErrors.amount)" class="h-12 text-lg font-semibold" data-autofocus />
            <p class="mt-1 text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('lifecycle.fields.refundHint', { paid: formatCents(paid) }) }}</p>
            <p v-if="form.amountCents > paid" role="alert" class="mt-1 text-sm text-rose-600">{{ t('lifecycle.fields.refundTooMuch', { paid: formatCents(paid) }) }}</p>
          </div>
          <div>
            <span class="mb-1 block text-sm font-medium text-[#854836]">{{ t('payments.form.method') }}</span>
            <ChipGroup v-model="form.method" :options="methodOptions" :label="t('payments.form.method')" clearable />
          </div>
        </template>

        <!-- Swap (clause 5): the new model and price; the money paid carries over. -->
        <template v-if="step === 'swap'">
          <div>
            <label for="swap-model" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('lifecycle.fields.newModel') }} <span class="text-rose-600" aria-hidden="true">*</span></label>
            <!-- Picking a model used before also fills in its latest price (Phase 7b). -->
            <ModelInput id="swap-model" v-model="form.model" v-model:price="form.amountCents" :except="agreement.id" :placeholder="agreement.model" data-autofocus />
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div>
              <label for="swap-price" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('lifecycle.fields.newPrice') }} <span class="text-rose-600" aria-hidden="true">*</span></label>
              <MoneyInput id="swap-price" v-model="form.amountCents" />
            </div>
            <div>
              <label for="swap-days" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('agreements.fields.deliveryDays') }}</label>
              <input
                id="swap-days"
                v-model.number="form.deliveryDays"
                type="number"
                inputmode="numeric"
                min="1"
                max="365"
                class="h-10 w-full rounded-md border border-[#eadfce] bg-white px-3 text-sm text-black outline-none focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7]"
              />
            </div>
          </div>
          <p class="rounded-lg bg-[#fff8ed] p-3 text-sm text-black dark:bg-[#2a1f15] dark:text-[#f7f7f7]" role="status">
            {{ t('lifecycle.dialogs.swap.carryOver', { amount: formatCents(swapCredit), number }) }}
            <template v-if="swapRefund > 0"> {{ t('lifecycle.dialogs.swap.refund', { amount: formatCents(swapRefund) }) }}</template>
          </p>
          <div v-if="swapRefund > 0">
            <span class="mb-1 block text-sm font-medium text-[#854836]">{{ t('lifecycle.fields.refundMethod') }}</span>
            <ChipGroup v-model="form.method" :options="methodOptions" :label="t('lifecycle.fields.refundMethod')" clearable />
          </div>
        </template>

        <div v-if="DATED_STEPS.includes(step)">
          <label for="lifecycle-date" class="mb-1 block text-sm font-medium text-[#854836]">{{ t(`lifecycle.fields.date.${step}`) }}</label>
          <input
            id="lifecycle-date"
            v-model="form.date"
            type="date"
            :max="today"
            :min="minDate"
            class="h-10 w-full rounded-md border border-[#eadfce] bg-white px-3 text-sm text-black outline-none focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7]"
            :data-autofocus="['reminder', 'handOver'].includes(step) || undefined"
          />
          <p v-if="step === 'buyerCancel' && agreement.lastPaymentOn" class="mt-1 text-xs text-[#6b5a50] dark:text-[#b09080]">
            {{ t('lifecycle.dialogs.buyerCancel.dateHint', { date: formatIsoDate(agreement.lastPaymentOn) }) }}
          </p>
        </div>

        <p
          v-if="reopensLetter"
          class="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-100"
          role="alert"
          data-reopen-letter-warning
        >
          <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {{ t('lifecycle.dialogs.reopen.buyerCancelled') }}
        </p>
        <div v-if="step === 'reopen'">
          <label for="lifecycle-reason" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('lifecycle.fields.reopenReason') }} <span class="text-rose-600" aria-hidden="true">*</span></label>
          <Textarea id="lifecycle-reason" v-model="form.reason" :rows="3" maxlength="500" :placeholder="reopensLetter ? t('lifecycle.dialogs.reopen.mistakePlaceholder') : t('lifecycle.fields.reopenPlaceholder')" data-autofocus />
        </div>

        <div v-if="['replied', 'terminate', 'refund', 'cancel', 'buyerCancel', 'handOver', 'swap'].includes(step)">
          <label for="lifecycle-note" class="mb-1 block text-sm font-medium text-[#854836]">{{ step === 'buyerCancel' ? t('lifecycle.fields.teamNote') : t('lifecycle.fields.note') }}</label>
          <Textarea
            id="lifecycle-note"
            v-model="form.note"
            :rows="2"
            maxlength="500"
            :placeholder="t(`lifecycle.fields.notePlaceholder.${step}`)"
            :data-autofocus="['replied', 'cancel'].includes(step) || undefined"
          />
        </div>

        <!-- Hand-over: make the receipt (it carries the delivery fee). -->
        <div v-if="step === 'handOver'" class="rounded-lg border border-[#eadfce] p-3 dark:border-[#3d2e28]">
          <label class="flex cursor-pointer items-start gap-3 text-sm">
            <input v-model="form.createReceipt" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 accent-[#854836]" />
            <span>
              <span class="block font-semibold text-black dark:text-[#f7f7f7]">{{ t('lifecycle.dialogs.handOver.createReceipt') }}</span>
              <span class="block text-[#6b5a50] dark:text-[#b09080]">{{ t('lifecycle.dialogs.handOver.createReceiptHint', { model: agreement.model, price: formatCents(agreement.totalPriceCents) }) }}</span>
            </span>
          </label>
          <p v-if="replaceDraft" class="mt-2 flex items-start gap-2 text-sm text-orange-800 dark:text-orange-200" role="status">
            <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {{ t('lifecycle.dialogs.handOver.replaceDraft') }}
          </p>
        </div>

        <label v-if="step === 'swap'" class="flex cursor-pointer items-start gap-3 rounded-lg bg-[#fff8ed] p-3 text-sm text-black dark:bg-[#2a1f15] dark:text-[#f7f7f7]">
          <input v-model="form.confirm" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 accent-[#854836]" />
          <span>{{ t('lifecycle.dialogs.swap.consent') }}</span>
        </label>

        <label v-if="['terminate', 'buyerCancel'].includes(step)" class="flex cursor-pointer items-start gap-3 rounded-lg bg-rose-50 p-3 text-sm text-black dark:bg-rose-900/20 dark:text-[#f7f7f7]">
          <input v-model="form.confirm" type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 accent-rose-700" />
          <span>{{ t(`lifecycle.dialogs.${step}.confirm`, { paid: formatCents(paid) }) }}</span>
        </label>

        <p v-if="error" role="alert" class="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-900/20 dark:text-rose-200">{{ error }}</p>
      </div>

      <!-- Buyer cancels: the letter as the buyer will get it, beside the form (below it on phones). -->
      <aside v-if="letterPreview" class="min-w-0 space-y-2" :aria-label="t('lifecycle.dialogs.buyerCancel.preview')" data-letter-preview>
        <p class="flex items-baseline justify-between gap-2 text-sm">
          <span class="font-semibold text-[#854836] dark:text-[#FFB22C]">{{ t('lifecycle.dialogs.buyerCancel.preview') }}</span>
          <span class="text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('lifecycle.dialogs.buyerCancel.previewHint') }}</span>
        </p>
        <div
          class="rounded-xl border border-[#eadfce] bg-[#f3eee8] p-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:border-[#3d2e28] dark:bg-[#1e1b18] lg:max-h-[min(560px,58svh)] lg:overflow-y-auto"
          tabindex="0"
        >
          <FitWidth :width="CONFIRMATION_WIDTH_PX">
            <CancellationLetterCard :letter="letterPreview" :shop="shop" />
          </FitWidth>
        </div>
      </aside>
    </form>

    <template #footer>
      <Button variant="outline" :disabled="busy" @click="open = false">{{ step === 'buyerCancel' ? t('lifecycle.dialogs.buyerCancel.keep') : t('lifecycle.dialogs.back') }}</Button>
      <Button type="submit" form="lifecycle-form" :variant="STEPS[step]?.variant ?? 'default'" :disabled="!canSubmit">
        <Loader2 v-if="busy" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ step ? t(`lifecycle.dialogs.${step}.submit`) : '' }}
      </Button>
    </template>
  </Dialog>
</template>
