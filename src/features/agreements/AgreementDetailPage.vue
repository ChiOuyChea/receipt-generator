<script setup>
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Copy as CopyIcon,
  Link2,
  MessageSquareReply,
  MoreHorizontal,
  PackageCheck,
  PackageX,
  Pencil,
  Plus,
  ReceiptText,
  Repeat,
  RotateCcw,
  Send,
  ShieldCheck,
  Trash2,
  Undo2,
  UserX,
  XCircle,
} from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import DropdownMenu from '../../components/ui/DropdownMenu.vue'
import KbdBadge from '../../components/ui/KbdBadge.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import Tabs from '../../components/ui/Tabs.vue'
import AgreementActivityList from './AgreementActivityList.vue'
import AgreementDocument from './AgreementDocument.vue'
import AgreementStatusBadge from './AgreementStatusBadge.vue'
import AgreementStatusStepper from './AgreementStatusStepper.vue'
import ApproveAgreementDialog from './ApproveAgreementDialog.vue'
import DocumentShareActions from './DocumentShareActions.vue'
import ScaledDocument from './ScaledDocument.vue'
import { useDocumentShop } from './useDocumentShop'
import { hasReceipt, isBuyerCancelled } from './agreementModel'
import BuyerLinkDialog from './BuyerLinkDialog.vue'
import CancellationLetterDialog from './lifecycle/CancellationLetterDialog.vue'
import LifecycleDialogs from './lifecycle/LifecycleDialogs.vue'
import LifecyclePanel from './lifecycle/LifecyclePanel.vue'
import ScheduleDialog from './ScheduleDialog.vue'
import { dueStatus, formatIsoDate as formatScheduleDate, hasSchedule, scheduleLabel } from './schedule'
import { prefillReceiptFromAgreement, receiptDraftHasContent } from './lifecycle/receiptPrefill'
import { copyText, reminderMessage } from './lifecycle/reminderMessage'
import AgreementBalanceCard from '../payments/AgreementBalanceCard.vue'
import PaymentDialogs from '../payments/PaymentDialogs.vue'
import PaymentsPanel from '../payments/PaymentsPanel.vue'
import { useAgreementsStore } from '../../stores/agreementsStore'
import { usePaymentsStore } from '../../stores/paymentsStore'
import { useProductsStore } from '../../stores/productsStore'
import { errorMessage } from '../../api/errors'
import { showToast } from '../../composables/useToast'
import { formatCents } from '../../lib/money'
import { formatRelativeTime } from '../../lib/time'
import { formatDateElderly } from '../../lib/utils'
import { parseIsoDate } from '../../lib/receiptNumber'

// One agreement (plan §5.4): state, balance, payments, the document, its timeline and the
// actions for its state.

const props = defineProps({
  id: { type: String, required: true },
})

const { t, locale } = useI18n()
const router = useRouter()
const route = useRoute()
const store = useAgreementsStore()
const paymentsStore = usePaymentsStore()
const productsStore = useProductsStore()
const shop = useDocumentShop()
const paymentDialogs = useTemplateRef('paymentDialogs')
const lifecycleDialogs = useTemplateRef('lifecycleDialogs')
const isReplaceReceiptOpen = shallowRef(false)
const isBuyerLinkOpen = shallowRef(false)
// Buyer cancels: the letter, right after saving ("Cancellation recorded") or again later.
const letterDialog = shallowRef({ open: false, fresh: false })

const loadState = shallowRef(store.byId[props.id] ? 'ready' : 'loading')
const tab = shallowRef(store.byId[props.id] && store.byId[props.id].status !== 'draft' ? 'payments' : 'document')
const activityState = shallowRef('idle')
const isApproveOpen = shallowRef(false)
const isRevertOpen = shallowRef(false)
const isDeleteOpen = shallowRef(false)
const busy = shallowRef(false)

const agreement = computed(() => store.byId[props.id])
const activity = computed(() => store.activity[props.id] ?? [])
const isDraft = computed(() => agreement.value?.status === 'draft')
const tabs = computed(() => [
  ...(isDraft.value ? [] : [{ value: 'payments', label: t('payments.panel.tab'), count: agreement.value?.paymentCount }]),
  { value: 'document', label: t('agreements.detail.documentTab') },
  { value: 'activity', label: t('agreements.detail.activityTab') },
])

const subtitle = computed(() => [agreement.value?.model, agreement.value?.buyerName].filter(Boolean).join(' · '))
const payments = computed(() => paymentsStore.itemsFor(props.id))
const isClosed = computed(() => ['terminated', 'refunded', 'cancelled', 'swapped'].includes(agreement.value?.status))
const handedOver = computed(() => agreement.value?.status === 'paid' && Boolean(agreement.value?.handedOverOn))
// Buyer cancels: sending the letter is the next step; Reopen (owner, for mistakes) stays in the panel.
const buyerCancelled = computed(() => isBuyerCancelled(agreement.value))

// The ⋯ menu: the clause outcomes this state allows (the main one is a button instead).
const menuItems = computed(() => {
  const can = agreement.value?.can ?? {}
  return [
    can.share && { step: 'buyerLink', label: agreement.value.shareToken ? t('buyerLink.menuOn') : t('buyerLink.menu'), icon: Link2 },
    can.buyer_replied && { step: 'replied', label: t('lifecycle.actions.buyerReplied'), icon: MessageSquareReply },
    can.undo_hand_over && { step: 'undoHandOver', label: t('lifecycle.actions.undoHandOver'), icon: PackageX },
    can.refund && { step: 'refund', label: t('lifecycle.actions.refund'), icon: RotateCcw },
    can.buyer_cancel && { step: 'buyerCancel', label: t('lifecycle.actions.buyerCancel'), icon: UserX, danger: true },
    can.terminate && { step: 'terminate', label: t('lifecycle.actions.terminate'), icon: Ban, danger: true },
    can.swap && { step: 'swap', label: t('lifecycle.actions.swap'), icon: Repeat },
    can.cancel && { step: 'cancel', label: t('lifecycle.actions.cancel'), icon: XCircle, danger: true },
  ].filter(Boolean)
})

const details = computed(() => {
  const a = agreement.value
  if (!a) return []
  const date = (iso) => (iso ? formatDateElderly(parseIsoDate(iso)) : '')
  return [
    [t('agreements.fields.totalPrice'), a.totalPriceCents ? formatCents(a.totalPriceCents) : '—'],
    [t('agreements.fields.deliveryDays'), a.deliveryDays ? t('agreements.approve.days', { days: a.deliveryDays }, a.deliveryDays) : '—'],
    [
      t('agreements.approve.buyer'),
      [a.buyerName, a.buyerPhone].filter(Boolean).join(' · ') || '—',
      // The buyer's page: every agreement and receipt for this phone number.
      a.buyerPhone?.replace(/\D/g, '').length >= 3 ? { name: 'customer', params: { phone: a.buyerPhone.replace(/\D/g, '') } } : null,
    ],
    [t('agreements.approve.seller'), [a.sellerName, a.sellerPhone].filter(Boolean).join(' · ') || '—'],
    ...(a.approvedOn ? [[t('agreements.detail.approved'), `${date(a.approvedOn)}${a.approvedBy ? ` · ${a.approvedBy}` : ''}`]] : []),
    ...(a.handedOverOn ? [[t('lifecycle.details.handedOver'), `${date(a.handedOverOn)}${a.handedOverBy ? ` · ${a.handedOverBy}` : ''}`]] : []),
    ...(a.receipt ? [[t('lifecycle.details.receipt'), hasReceipt(a) ? a.receipt.number : `${a.receipt.number} · ${t('orders.status.cancelled')}`, { name: 'order', params: { id: a.receipt.id } }, t('orders.saved.view')]] : []),
    ...(a.swappedFrom ? [[t('lifecycle.details.swappedFrom'), a.swappedFrom.number, { name: 'agreement', params: { id: a.swappedFrom.id } }, t('lifecycle.actions.openAgreement', { number: a.swappedFrom.number })]] : []),
    [t('agreements.detail.created'), `${formatRelativeTime(a.createdAt, locale.value)}${a.createdBy ? ` · ${a.createdBy}` : ''}`],
  ]
})

// Payment schedule (Phase 7, team only): shown with the internal note, changeable while payments
// are still expected (draft and active).
const isScheduleOpen = shallowRef(false)
const schedule = computed(() => {
  const a = agreement.value
  if (!a) return null
  const scheduled = hasSchedule(a.paymentEvery, a.paymentUnit)
  let next = null
  if (a.status === 'active' && a.nextPaymentOn) next = { date: formatScheduleDate(a.nextPaymentOn), ...dueStatus(t, a.nextPaymentDays) }
  else if (a.status === 'draft' && scheduled) next = { date: '', text: t('schedule.startsAtApproval'), tone: 'later' }
  return {
    scheduled,
    text: scheduled ? scheduleLabel(t, a.paymentEvery, a.paymentUnit) : t('schedule.none'),
    canChange: Boolean(a.can?.update) && a.editableFields.includes('paymentSchedule'),
    next,
  }
})

// Arriving from the editor right after "Approve & record payment": open that confirmation.
async function openConfirmationFromQuery() {
  const paymentId = route.query.confirm
  if (typeof paymentId !== 'string' || !paymentId) return
  router.replace({ name: 'agreement', params: { id: props.id } })
  tab.value = 'payments'
  try {
    const first = (await paymentsStore.fetch(props.id)).find((payment) => payment.id === paymentId)
    if (first) paymentDialogs.value?.openConfirmation(first, true)
  } catch {
    // The payments tab shows its own error and Retry.
  }
}

async function load() {
  try {
    await store.fetch(props.id)
    loadState.value = 'ready'
    openConfirmationFromQuery()
  } catch (error) {
    if (!agreement.value) loadState.value = error.response?.status === 404 ? 'notfound' : 'error'
  }
}

async function loadActivity() {
  activityState.value = 'loading'
  try {
    await store.fetchActivity(props.id)
    activityState.value = 'ready'
  } catch {
    activityState.value = 'error'
  }
}

watch(tab, (value) => {
  if (value === 'activity') loadActivity()
})

// Moving straight to another agreement (e.g. "Swapped from", "Open AGR-0009") reuses this page;
// load the new one instead of showing the previous one's cached state.
watch(
  () => props.id,
  () => {
    const cached = store.byId[props.id]
    loadState.value = cached ? 'ready' : 'loading'
    tab.value = cached && cached.status !== 'draft' ? 'payments' : 'document'
    activityState.value = 'idle'
    load()
  },
)

// A draft has no payments tab; once approved, payments are what matters most.
watch(
  () => agreement.value?.status,
  (status, previous) => {
    if (status === 'draft' && tab.value === 'payments') tab.value = 'document'
    else if (previous === 'draft' && status && status !== 'draft') tab.value = 'payments'
    // First load (nothing cached yet): open on payments for an approved agreement.
    else if (!previous && status && status !== 'draft' && tab.value === 'document') tab.value = 'payments'
  },
)

function onPaymentsChanged() {
  if (tab.value === 'activity') loadActivity()
}

function recordPayment() {
  paymentDialogs.value?.openRecord()
}

// The latest payment's confirmation says "paid in full", with the delivery deadline.
async function shareLastConfirmation() {
  const list = payments.value.length ? payments.value : await paymentsStore.fetch(props.id).catch(() => [])
  const last = list.at(-1)
  if (last) paymentDialogs.value?.openConfirmation(last)
}

async function copyReminder() {
  const text = reminderMessage(agreement.value, { sentOn: agreement.value.reminderSentOn })
  const copied = await copyText(text)
  showToast(copied ? { type: 'success', title: t('lifecycle.toast.reminderCopied'), description: t('lifecycle.toast.reminderCopiedHint') } : { type: 'error', title: t('lifecycle.toast.copyFailed') })
}

// "Create receipt": fill the receipt page from the agreement, then go there for the delivery fee.
// The model becomes its product's line when the product list has it (a copy is kept offline).
// A second click while the product list loads doesn't fill the receipt twice.
let startingReceipt = false

async function startReceipt({ confirmReplace = true } = {}) {
  if (startingReceipt) return
  if (confirmReplace && receiptDraftHasContent()) {
    isReplaceReceiptOpen.value = true
    return
  }
  isReplaceReceiptOpen.value = false
  startingReceipt = true
  try {
    // A copy kept in this browser is ready at once; without one, wait for the list.
    const loading = productsStore.load().catch(() => {})
    if (productsStore.status !== 'ready') await loading
    prefillReceiptFromAgreement(agreement.value, t('lifecycle.receiptNote', { number: agreement.value.number }), undefined, productsStore.items)
    router.push({ name: 'receipts' })
    showToast({ type: 'success', title: t('lifecycle.toast.receiptFilled', { number: agreement.value.number }), description: t('lifecycle.toast.receiptFilledHint') }, { duration: 7000 })
  } finally {
    startingReceipt = false
  }
}

function onPanelAction(action) {
  const steps = { 'send-reminder': 'reminder', 'buyer-replied': 'replied', terminate: 'terminate', 'hand-over': 'handOver', reopen: 'reopen' }
  if (steps[action]) lifecycleDialogs.value?.openStep(steps[action])
  else if (action === 'copy-reminder') copyReminder()
  else if (action === 'share-confirmation') shareLastConfirmation()
  else if (action === 'create-receipt') startReceipt()
  else if (action === 'open-order') router.push({ name: 'order', params: { id: agreement.value.receipt.id } })
  else if (action === 'share-letter') letterDialog.value = { open: true, fresh: false }
  else if (action === 'open-swapped' && agreement.value?.swappedTo) router.push({ name: 'agreement', params: { id: agreement.value.swappedTo.id } })
}

function onLifecycleDone({ step, agreement: updated, createReceipt }) {
  if (step === 'swap') {
    // The reply is the new agreement; the old one is reloaded when visited again.
    showToast({ type: 'success', title: t('lifecycle.toast.swap', { number: updated.number, amount: formatCents(updated.totalPaidCents) }) }, { duration: 7000 })
    router.push({ name: 'agreement', params: { id: updated.id } })
    return
  }
  if (tab.value === 'activity') loadActivity()
  // A new state can lock or unlock the payments: reload their actions (edit, delete) to match.
  if (paymentsStore.statusFor(props.id) !== 'idle') paymentsStore.fetch(props.id).catch(() => {})
  if (step === 'buyerCancel') {
    // The sheet says it's recorded, with the letter ready to send.
    letterDialog.value = { open: true, fresh: true }
    return
  }
  if (step === 'handOver' && createReceipt) {
    // The hand-over dialog already warned about replacing the receipt draft.
    startReceipt({ confirmReplace: false })
    return
  }
  showToast({ type: 'success', title: t(`lifecycle.toast.${step}`, { number: updated.number }) })
}

function edit() {
  router.push({ name: 'agreement-edit', params: { id: props.id } })
}

async function onApproved({ agreement: approved, firstPaymentId }) {
  if (tab.value === 'activity') loadActivity()
  if (!firstPaymentId) {
    showToast({ type: 'success', title: t('agreements.approve.doneTitle', { number: approved.number }), description: t('agreements.approve.doneDescription') })
    return
  }
  // Clause 6: the first payment is the acceptance; clause 1: send its confirmation now.
  tab.value = 'payments'
  try {
    const list = await paymentsStore.fetch(props.id)
    const first = list.find((payment) => payment.id === firstPaymentId)
    if (first) paymentDialogs.value?.openConfirmation(first, true)
  } catch {
    showToast({ type: 'success', title: t('agreements.approve.doneTitle', { number: approved.number }) })
  }
}

async function run(action, success) {
  busy.value = true
  try {
    const result = await action()
    success?.(result)
    if (tab.value === 'activity') loadActivity()
  } catch (error) {
    const fields = error.response?.data?.errors
    showToast({ type: 'error', title: fields ? Object.values(fields).flat()[0] : errorMessage(error, t) })
  } finally {
    busy.value = false
  }
}

function duplicate(close) {
  close()
  run(
    () => store.duplicate(props.id),
    (copy) => {
      showToast({ type: 'success', title: t('agreements.detail.duplicatedTitle', { number: copy.number }) })
      router.push({ name: 'agreement-edit', params: { id: copy.id } })
    },
  )
}

function revert() {
  run(
    () => store.revertToDraft(props.id),
    () => {
      isRevertOpen.value = false
      showToast({ type: 'success', title: t('agreements.detail.revertedTitle') })
    },
  )
}

function remove() {
  const number = agreement.value.number
  run(
    () => store.remove(props.id),
    () => {
      isDeleteOpen.value = false
      router.push({ name: 'agreements' })
      showToast(
        {
          type: 'success',
          title: t('agreements.detail.deletedTitle', { number }),
          action: {
            label: t('ui.undo'),
            onClick: () =>
              store
                .restore(props.id)
                .then(() => router.push({ name: 'agreement', params: { id: props.id } }))
                .catch((error) => showToast({ type: 'error', title: errorMessage(error, t) })),
          },
        },
        { duration: 6000 },
      )
    },
  )
}

// P: record a payment (ignored while typing or with a dialog open).
function onKeydown(event) {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName) || event.target?.isContentEditable
  if (typing || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('[role="dialog"]')) return
  if ((event.key === 'p' || event.key === 'P') && agreement.value?.can?.record_payment) {
    event.preventDefault()
    recordPayment()
  }
}

onMounted(() => {
  load()
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 pb-24 pt-6 sm:pb-10 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8">
    <div class="mx-auto max-w-6xl">
      <RouterLink
        :to="{ name: 'agreements' }"
        class="inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-medium text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
      >
        <ArrowLeft class="h-4 w-4" aria-hidden="true" />
        {{ t('agreements.list.title') }}
      </RouterLink>

      <div v-if="loadState === 'loading'" class="mt-4 space-y-3">
        <Skeleton class="h-8 w-56" />
        <Skeleton class="h-5 w-72" />
        <Skeleton class="h-96 w-full" />
      </div>

      <div v-else-if="!agreement" class="mt-10 flex flex-col items-center gap-3 text-center" role="alert">
        <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
        <p class="font-semibold">{{ loadState === 'notfound' ? t('agreements.detail.notFound') : t('agreements.detail.loadFailed') }}</p>
        <Button variant="outline" @click="load">{{ t('team.retry') }}</Button>
      </div>

      <template v-else>
        <div class="mt-2 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-3">
              <h1 class="text-2xl font-bold">{{ agreement.number }}</h1>
              <AgreementStatusBadge :status="agreement.status" :handed-over="handedOver" />
            </div>
            <p v-if="subtitle" class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ subtitle }}</p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <template v-if="isDraft">
              <Button variant="outline" @click="edit">
                <Pencil class="h-4 w-4" aria-hidden="true" />
                {{ t('agreements.detail.continueEditing') }}
              </Button>
              <Button :disabled="!agreement.can.approve || busy" :title="agreement.can.approve ? '' : t('agreements.completeness.notReady')" @click="isApproveOpen = true">
                <ShieldCheck class="h-4 w-4" aria-hidden="true" />
                {{ t('agreements.editor.approve') }}
              </Button>
            </template>
            <Button v-else-if="agreement.can.update" variant="outline" @click="edit">
              <Pencil class="h-4 w-4" aria-hidden="true" />
              {{ t('agreements.detail.correct') }}
            </Button>

            <DropdownMenu>
              <template #trigger="{ open }">
                <Button variant="outline" size="icon" class="h-10 w-10" :aria-expanded="open" :aria-label="t('agreements.detail.moreActions')">
                  <MoreHorizontal class="h-4 w-4" aria-hidden="true" />
                </Button>
              </template>
              <template #default="{ close }">
                <button
                  v-if="agreement.can.duplicate"
                  type="button"
                  class="flex w-full min-w-48 items-center gap-2 px-3 py-2.5 text-sm hover:bg-[#fff8ed] dark:hover:bg-[#2d2420]"
                  @click="duplicate(close)"
                >
                  <CopyIcon class="h-4 w-4 text-[#854836]" aria-hidden="true" />
                  {{ t('agreements.detail.duplicate') }}
                </button>
                <button
                  v-if="agreement.can.revert"
                  type="button"
                  class="flex w-full items-center gap-2 px-3 py-2.5 text-sm hover:bg-[#fff8ed] dark:hover:bg-[#2d2420]"
                  @click="close(); isRevertOpen = true"
                >
                  <Undo2 class="h-4 w-4 text-[#854836]" aria-hidden="true" />
                  {{ t('agreements.detail.revert') }}
                </button>
                <div v-if="menuItems.length" class="border-t border-[#eadfce] dark:border-[#3d2e28]">
                  <button
                    v-for="item in menuItems"
                    :key="item.step"
                    type="button"
                    class="flex w-full items-center gap-2 px-3 py-2.5 text-sm"
                    :class="item.danger ? 'text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-900/20' : 'hover:bg-[#fff8ed] dark:hover:bg-[#2d2420]'"
                    @click="close(); item.step === 'buyerLink' ? (isBuyerLinkOpen = true) : lifecycleDialogs?.openStep(item.step)"
                  >
                    <component :is="item.icon" class="h-4 w-4" :class="item.danger ? '' : 'text-[#854836]'" aria-hidden="true" />
                    {{ item.label }}
                  </button>
                </div>
                <button
                  v-if="agreement.can.delete"
                  type="button"
                  class="flex w-full items-center gap-2 border-t border-[#eadfce] px-3 py-2.5 text-sm text-rose-700 hover:bg-rose-50 dark:border-[#3d2e28] dark:text-rose-300 dark:hover:bg-rose-900/20"
                  @click="close(); isDeleteOpen = true"
                >
                  <Trash2 class="h-4 w-4" aria-hidden="true" />
                  {{ t('agreements.detail.delete') }}
                </button>
              </template>
            </DropdownMenu>

            <!-- The main next step for this state (plan §5.4). -->
            <Button v-if="agreement.can.record_payment" class="hidden sm:inline-flex" @click="recordPayment">
              <Plus class="h-4 w-4" aria-hidden="true" />
              {{ t('payments.panel.record') }}
              <KbdBadge keys="P" />
            </Button>
            <Button v-else-if="agreement.can.hand_over" @click="lifecycleDialogs?.openStep('handOver')">
              <PackageCheck class="h-4 w-4" aria-hidden="true" />
              {{ t('lifecycle.actions.handOver') }}
            </Button>
            <Button v-else-if="handedOver && !hasReceipt(agreement)" @click="startReceipt()">
              <ReceiptText class="h-4 w-4" aria-hidden="true" />
              {{ t('lifecycle.actions.createReceipt') }}
            </Button>
            <Button v-else-if="buyerCancelled && agreement.buyerCancellation" @click="letterDialog = { open: true, fresh: false }">
              <Send class="h-4 w-4" aria-hidden="true" />
              {{ t('lifecycle.actions.shareLetter') }}
            </Button>
            <Button v-else-if="isClosed && agreement.can.reopen" @click="lifecycleDialogs?.openStep('reopen')">
              <RotateCcw class="h-4 w-4" aria-hidden="true" />
              {{ t('lifecycle.actions.reopen') }}
            </Button>
          </div>
        </div>

        <Card class="mt-5 px-4 py-3 sm:px-6">
          <AgreementStatusStepper :agreement="agreement" />
        </Card>

        <LifecyclePanel class="mt-5" :agreement="agreement" :has-payments="agreement.paymentCount > 0" @action="onPanelAction" />

        <div class="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div class="min-w-0 space-y-5">
            <AgreementBalanceCard v-if="!isDraft" :agreement="agreement" />
            <Card class="overflow-hidden">
            <Tabs v-model="tab" :tabs="tabs" :label="t('agreements.detail.sectionsLabel')" class="[&>[role=tablist]]:px-2 sm:[&>[role=tablist]]:px-4">
              <PaymentsPanel
                v-if="tab === 'payments'"
                :agreement="agreement"
                @record="recordPayment"
                @edit="(payment) => paymentDialogs?.openEdit(payment)"
                @delete="(payment) => paymentDialogs?.openDelete(payment)"
                @confirmation="(payment) => paymentDialogs?.openConfirmation(payment)"
                @statement="paymentDialogs?.openStatement()"
                @slip="(payment) => paymentDialogs?.openSlip(payment)"
                @confirm="(payment) => paymentDialogs?.confirmPayment(payment)"
                @unconfirm="(payment) => paymentDialogs?.openUnconfirm(payment)"
                @review="paymentDialogs?.openReview()"
                @add-slips="(payment) => paymentDialogs?.openAddSlips(payment)"
              />
              <div v-else-if="tab === 'document'" class="space-y-4 p-4 sm:p-6">
                <DocumentShareActions :agreement="agreement" :shop="shop" :filename="agreement.number" size="sm" />
                <ScaledDocument>
                  <AgreementDocument :agreement="agreement" :shop="shop" />
                </ScaledDocument>
              </div>
              <div v-else class="p-4 sm:p-6">
                <div v-if="activityState === 'loading' && !activity.length" class="space-y-3">
                  <Skeleton v-for="n in 3" :key="n" class="h-10 w-full" />
                </div>
                <p v-else-if="activityState === 'error'" class="text-sm text-rose-600" role="alert">{{ t('agreements.detail.activityFailed') }}</p>
                <AgreementActivityList v-else :entries="activity" />
              </div>
            </Tabs>
            </Card>
          </div>

          <Card class="h-fit p-5">
            <h2 class="text-sm font-semibold text-[#6b5a50] dark:text-[#b09080]">{{ t('agreements.detail.details') }}</h2>
            <dl class="mt-3 space-y-3 text-sm">
              <div v-for="[label, value, to, linkText] in details" :key="label">
                <dt class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ label }}</dt>
                <dd class="mt-0.5 font-medium text-black dark:text-[#f7f7f7]">
                  {{ value }}
                  <RouterLink
                    v-if="to"
                    :to="to"
                    class="ml-1 whitespace-nowrap text-xs font-semibold text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
                  >
                    {{ linkText ?? t('customers.viewCustomer') }}
                  </RouterLink>
                </dd>
              </div>
              <div v-if="schedule">
                <dt class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('schedule.label') }}</dt>
                <dd class="mt-0.5 flex flex-wrap items-center gap-x-2 font-medium text-black dark:text-[#f7f7f7]">
                  {{ schedule.text }}
                  <button
                    v-if="schedule.canChange"
                    type="button"
                    class="rounded-sm text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
                    :aria-label="t(schedule.scheduled ? 'schedule.changeFor' : 'schedule.setFor', { number: agreement.number })"
                    @click="isScheduleOpen = true"
                  >
                    <span class="text-xs font-semibold">{{ schedule.scheduled ? t('schedule.change') : t('schedule.set') }}</span>
                  </button>
                </dd>
              </div>
              <div v-if="schedule?.next">
                <dt class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('schedule.next') }}</dt>
                <dd
                  class="mt-0.5 font-medium"
                  :class="
                    schedule.next.tone === 'late'
                      ? 'text-rose-700 dark:text-rose-300'
                      : schedule.next.tone === 'soon'
                        ? 'text-orange-700 dark:text-orange-300'
                        : 'text-black dark:text-[#f7f7f7]'
                  "
                >
                  <template v-if="schedule.next.date">{{ schedule.next.date }} · </template>{{ schedule.next.text }}
                </dd>
              </div>
              <div v-if="agreement.internalNote">
                <dt class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('agreements.fields.internalNote') }}</dt>
                <dd class="mt-0.5 whitespace-pre-line rounded-md bg-[#fff8ed] p-2 text-black dark:bg-[#2a1f15] dark:text-[#f7f7f7]">{{ agreement.internalNote }}</dd>
              </div>
            </dl>
          </Card>
        </div>
      </template>
    </div>

    <ApproveAgreementDialog v-model:open="isApproveOpen" :agreement="agreement" @approved="onApproved" />
    <PaymentDialogs ref="paymentDialogs" :agreement="agreement" :shop="shop" @changed="onPaymentsChanged" />
    <LifecycleDialogs ref="lifecycleDialogs" :agreement="agreement" @done="onLifecycleDone" @review="paymentDialogs?.openReview()" />
    <CancellationLetterDialog
      :open="letterDialog.open"
      :agreement="agreement"
      :fresh="letterDialog.fresh"
      @update:open="(value) => (letterDialog = { ...letterDialog, open: value })"
    />
    <BuyerLinkDialog v-model:open="isBuyerLinkOpen" :agreement="agreement" @changed="onPaymentsChanged" />
    <ScheduleDialog v-model:open="isScheduleOpen" :agreement="agreement" @saved="onPaymentsChanged" />
    <ConfirmDialog
      v-model:open="isReplaceReceiptOpen"
      :title="t('lifecycle.replaceReceipt.title')"
      :description="t('lifecycle.replaceReceipt.description')"
      :confirm-label="t('lifecycle.replaceReceipt.confirm')"
      @confirm="startReceipt({ confirmReplace: false })"
    />

    <!-- Phones: the main action stays in reach. -->
    <button
      v-if="agreement?.can?.record_payment"
      type="button"
      class="fixed bottom-5 right-5 z-30 inline-flex h-14 items-center gap-2 rounded-full bg-[#FFB22C] px-5 text-sm font-semibold text-black shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#854836] focus-visible:ring-offset-2 sm:hidden"
      @click="recordPayment"
    >
      <Plus class="h-5 w-5" aria-hidden="true" />
      {{ t('payments.panel.record') }}
    </button>
    <ConfirmDialog
      v-model:open="isRevertOpen"
      :title="t('agreements.detail.revertTitle')"
      :description="t('agreements.detail.revertDescription')"
      :confirm-label="t('agreements.detail.revert')"
      :loading="busy"
      @confirm="revert"
    />
    <ConfirmDialog
      v-model:open="isDeleteOpen"
      :title="t('agreements.detail.deleteTitle', { number: agreement?.number ?? '' })"
      :description="t('agreements.detail.deleteDescription')"
      :confirm-label="t('agreements.detail.delete')"
      destructive
      :loading="busy"
      @confirm="remove"
    />
  </main>
</template>
