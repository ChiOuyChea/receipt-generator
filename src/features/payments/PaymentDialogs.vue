<script setup>
import { computed, reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import Textarea from '../../components/ui/Textarea.vue'
import AddSlipsDialog from './AddSlipsDialog.vue'
import ConfirmReviewDialog from './ConfirmReviewDialog.vue'
import PaymentConfirmationDialog from './PaymentConfirmationDialog.vue'
import RecordPaymentDialog from './RecordPaymentDialog.vue'
import SlipViewerDialog from './SlipViewerDialog.vue'
import StatementDialog from './StatementDialog.vue'
import { formatIsoDate, paymentsToConfirm } from './paymentModel'
import { errorMessage } from '../../api/errors'
import { showToast } from '../../composables/useToast'
import { formatCents } from '../../lib/money'
import { usePaymentsStore } from '../../stores/paymentsStore'
import { useSessionStore } from '../../stores/sessionStore'

// Every payment dialog for one agreement, opened through the exposed methods, so the detail page
// and the agreements list (inline "+ Payment") behave the same.

const props = defineProps({
  agreement: { type: Object, default: null },
  shop: { type: Object, required: true },
})

const emit = defineEmits(['changed'])

const { t } = useI18n()
const store = usePaymentsStore()
const session = useSessionStore()

const record = reactive({ open: false, payment: null })
const confirmation = reactive({ open: false, payment: null, fresh: false })
const statement = reactive({ open: false })
const slip = reactive({ open: false, payment: null })
const removal = reactive({ open: false, payment: null, busy: false })
// Phase 8: payment confirmation (owner) and slips added to a payment that can't be edited (staff).
const review = reactive({ open: false, payments: [] })
const unconfirmation = reactive({ open: false, payment: null, reason: '', busy: false })
const slipAdd = reactive({ open: false, payment: null })

const payments = computed(() => (props.agreement ? store.itemsFor(props.agreement.id) : []))

function ensureLoaded() {
  if (props.agreement && store.statusFor(props.agreement.id) === 'idle') store.fetch(props.agreement.id).catch(() => {})
}

function openRecord() {
  ensureLoaded()
  record.payment = null
  record.open = true
}

function openEdit(payment) {
  record.payment = payment
  record.open = true
}

function openConfirmation(payment, fresh = false) {
  confirmation.payment = payment
  confirmation.fresh = fresh
  confirmation.open = true
}

function openStatement() {
  ensureLoaded()
  statement.open = true
}

function openSlip(payment) {
  slip.payment = payment
  slip.open = true
}

function openDelete(payment) {
  removal.payment = payment
  removal.open = true
}

function onSaved({ payment, share, created }) {
  emit('changed')
  if (share) {
    openConfirmation(payment, created)
    return
  }
  showToast({
    type: 'success',
    title: created
      ? t('payments.toast.recorded', { number: payment.number, amount: formatCents(payment.amountCents) })
      : t('payments.toast.updated', { number: payment.number }),
    action: { label: t('payments.toast.shareConfirmation'), onClick: () => openConfirmation(payment) },
  })
}

async function confirmDelete() {
  const payment = removal.payment
  if (!payment) return
  removal.open = false
  try {
    const pending = store.remove(payment)
    emit('changed')
    await pending
    emit('changed')
    showToast(
      {
        type: 'success',
        title: t('payments.toast.deleted', { amount: formatCents(payment.amountCents) }),
        action: {
          label: t('ui.undo'),
          onClick: () =>
            store
              .restore(payment)
              .then(() => emit('changed'))
              .catch((error) => {
                const fields = error.response?.data?.errors
                showToast({ type: 'error', title: fields ? Object.values(fields).flat()[0] : errorMessage(error, t) })
              }),
        },
      },
      { duration: 6000 },
    )
  } catch (error) {
    emit('changed')
    const fields = error.response?.data?.errors
    showToast({ type: 'error', title: fields ? Object.values(fields).flat()[0] : errorMessage(error, t) })
  }
}

// ── Confirmation (Phase 8) ──────────────────────────────────────────────────
// One tap: the row turns "Received ✓" at once, with Undo in the toast.
async function confirmPayment(payment) {
  try {
    const saved = await store.confirm(payment, { by: session.user?.name ?? '' })
    emit('changed')
    showToast({
      type: 'success',
      title: t('payments.confirm.toast', { number: payment.number, amount: formatCents(payment.amountCents) }),
      action: { label: t('ui.undo'), onClick: () => store.unconfirm(saved ?? payment).then(() => emit('changed')).catch((error) => showToast({ type: 'error', title: errorMessage(error, t) })) },
    })
  } catch (error) {
    // 409: someone changed it since it was shown; the list was reloaded with the new details.
    const changed = error.response?.status === 409
    showToast({ type: 'error', title: errorMessage(error, t), ...(changed ? { description: t('payments.confirm.checkAgain') } : {}) })
  }
}

function openUnconfirm(payment) {
  unconfirmation.payment = payment
  unconfirmation.reason = ''
  unconfirmation.open = true
}

async function unconfirmPayment() {
  const payment = unconfirmation.payment
  if (!payment || unconfirmation.busy) return
  unconfirmation.busy = true
  try {
    await store.unconfirm(payment, unconfirmation.reason.trim() || null)
    unconfirmation.open = false
    emit('changed')
    showToast({ type: 'success', title: t('payments.unconfirm.toast', { number: payment.number }) })
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t) })
  } finally {
    unconfirmation.busy = false
  }
}

// Review mode: the given payments, or this agreement's unconfirmed ones (oldest first).
function openReview(list = null) {
  review.payments = list ?? paymentsToConfirm(payments.value)
  if (review.payments.length) review.open = true
}

function openAddSlips(payment) {
  slipAdd.payment = payment
  slipAdd.open = true
}

function onSlipsAdded(payment) {
  emit('changed')
  showToast({ type: 'success', title: t('payments.addSlips.toast', { number: payment.number, count: payment.slips.length }, payment.slips.length) })
}

defineExpose({ openRecord, openEdit, openConfirmation, openStatement, openSlip, openDelete, confirmPayment, openUnconfirm, openReview, openAddSlips })
</script>

<template>
  <RecordPaymentDialog v-model:open="record.open" :agreement="agreement" :payment="record.payment" :payments="payments" @saved="onSaved" />
  <PaymentConfirmationDialog v-model:open="confirmation.open" :agreement="agreement" :payment="confirmation.payment" :shop="shop" :fresh="confirmation.fresh" />
  <StatementDialog v-model:open="statement.open" :agreement="agreement" :payments="payments" :shop="shop" />
  <SlipViewerDialog v-model:open="slip.open" :payment="slip.payment" />
  <ConfirmDialog
    v-model:open="removal.open"
    :title="t('payments.delete.title')"
    :description="
      removal.payment ? t('payments.delete.description', { amount: formatCents(removal.payment.amountCents), date: formatIsoDate(removal.payment.paidOn) }) : ''
    "
    :confirm-label="t('payments.delete.confirm')"
    destructive
    @confirm="confirmDelete"
  />
  <ConfirmReviewDialog v-model:open="review.open" :payments="review.payments" :agreement="agreement" @confirmed="emit('changed')" />
  <AddSlipsDialog v-model:open="slipAdd.open" :payment="slipAdd.payment" @saved="onSlipsAdded" />
  <ConfirmDialog
    v-model:open="unconfirmation.open"
    :title="unconfirmation.payment ? t('payments.unconfirm.title', { number: unconfirmation.payment.number }) : ''"
    :description="
      unconfirmation.payment
        ? t('payments.unconfirm.description', { amount: formatCents(unconfirmation.payment.amountCents), date: formatIsoDate(unconfirmation.payment.paidOn) })
        : ''
    "
    :confirm-label="t('payments.unconfirm.confirm')"
    :loading="unconfirmation.busy"
    @confirm="unconfirmPayment"
  >
    <label for="unconfirm-reason" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('payments.unconfirm.reason') }}</label>
    <Textarea id="unconfirm-reason" v-model="unconfirmation.reason" :rows="2" maxlength="500" :placeholder="t('payments.unconfirm.reasonPlaceholder')" />
  </ConfirmDialog>
</template>
