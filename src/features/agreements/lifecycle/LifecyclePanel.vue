<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlarmClock, ArrowRight, Ban, CheckCircle2, Copy, MessageSquareReply, PackageCheck, Plus, ReceiptText, Repeat, RotateCcw, Send, ShieldX } from 'lucide-vue-next'
import { hasReceipt, isBuyerCancelled } from '../agreementModel'
import Button from '../../../components/ui/Button.vue'
import { formatIsoDate } from '../../payments/paymentModel'
import { formatCents } from '../../../lib/money'

// What the agreement needs next (plan §5.4): the clause 4 reminder steps, the clause 2 delivery
// countdown and hand-over, or how it was closed. One panel, so the next step is always obvious.

const props = defineProps({
  agreement: { type: Object, required: true },
  hasPayments: { type: Boolean, default: false },
})

const emit = defineEmits(['action'])

const { t } = useI18n()

const date = (iso) => formatIsoDate(iso)
const flags = computed(() => props.agreement.attention ?? [])

const panel = computed(() => {
  const a = props.agreement
  if (flags.value.includes('reminder_due')) {
    return {
      tone: 'orange',
      icon: AlarmClock,
      label: t('lifecycle.panel.reminderLabel'),
      title: t('lifecycle.panel.reminderDue', { date: date(a.activityAnchor) }),
      text: t('lifecycle.panel.reminderDueText'),
      actions: [
        { action: 'copy-reminder', label: t('lifecycle.actions.copyReminder'), icon: Copy, variant: 'outline' },
        { action: 'send-reminder', label: t('lifecycle.actions.markReminderSent'), icon: Send, variant: 'default' },
      ],
    }
  }
  if (flags.value.includes('awaiting_reply')) {
    return {
      tone: 'orange',
      icon: AlarmClock,
      label: t('lifecycle.panel.reminderLabel'),
      title: t('lifecycle.panel.awaiting', { sent: date(a.reminderSentOn), by: date(a.replyBy) }),
      text: t('lifecycle.panel.daysLeft', { days: a.replyDaysLeft }, a.replyDaysLeft ?? 0),
      actions: [
        { action: 'copy-reminder', label: t('lifecycle.actions.copyReminderAgain'), icon: Copy, variant: 'ghost' },
        { action: 'buyer-replied', label: t('lifecycle.actions.buyerReplied'), icon: MessageSquareReply, variant: 'outline' },
      ],
    }
  }
  if (flags.value.includes('termination_eligible')) {
    return {
      tone: 'rose',
      icon: ShieldX,
      label: t('lifecycle.panel.reminderLabel'),
      title: t('lifecycle.panel.eligible', { sent: date(a.reminderSentOn), by: date(a.replyBy) }),
      text: t('lifecycle.panel.eligibleText'),
      actions: [
        { action: 'buyer-replied', label: t('lifecycle.actions.buyerReplied'), icon: MessageSquareReply, variant: 'outline' },
        { action: 'terminate', label: t('lifecycle.actions.terminate'), icon: Ban, variant: 'destructive' },
      ],
    }
  }
  if (a.status === 'paid' && !a.handedOverOn && a.deliveryDueOn) {
    const days = a.deliveryDaysLeft ?? 0
    return {
      tone: days < 0 ? 'orange' : 'green',
      icon: PackageCheck,
      label: t('payments.delivery.label'),
      title: t('payments.delivery.title', { paidOn: date(a.paidInFullOn), dueOn: date(a.deliveryDueOn) }),
      text: `${days < 0 ? t('payments.delivery.overdue', { days: -days }, -days) : t('payments.delivery.left', { days }, days)} ${t('payments.delivery.clause', { days: a.deliveryDays })}`,
      actions: [
        ...(props.hasPayments ? [{ action: 'share-confirmation', label: t('payments.delivery.shareConfirmation'), icon: Send, variant: 'outline' }] : []),
        ...(a.can?.hand_over ? [{ action: 'hand-over', label: t('lifecycle.actions.handOver'), icon: PackageCheck, variant: 'default' }] : []),
      ],
    }
  }
  if (a.status === 'paid' && a.handedOverOn) {
    return {
      tone: 'green',
      icon: CheckCircle2,
      label: t('lifecycle.panel.handedOverLabel'),
      title: t('lifecycle.panel.handedOver', { date: date(a.handedOverOn), name: a.handedOverBy || '—' }),
      text: hasReceipt(a)
        ? t('lifecycle.panel.receiptLinked', { number: a.receipt.number })
        : a.receipt
          ? t('lifecycle.panel.receiptCancelled', { number: a.receipt.number })
          : t('lifecycle.panel.noReceipt'),
      actions: [
        ...(a.receipt ? [{ action: 'open-order', label: t('orders.saved.view'), icon: ReceiptText, variant: 'outline' }] : []),
        ...(hasReceipt(a) ? [] : [{ action: 'create-receipt', label: t('lifecycle.actions.createReceipt'), icon: Plus, variant: 'default' }]),
      ],
    }
  }
  if (a.status === 'swapped') {
    const refund =
      a.refundAmountCents !== null
        ? t('lifecycle.panel.swapRefund', { amount: formatCents(a.refundAmountCents), method: a.refundMethod ? ` · ${t(`payments.methods.${a.refundMethod}`)}` : '' })
        : ''
    return {
      tone: 'neutral',
      icon: Repeat,
      label: t('lifecycle.panel.closedLabel'),
      title: t('lifecycle.panel.swappedTo', { number: a.swappedTo?.number ?? '—', date: date(a.closedOn) }),
      text: [t('lifecycle.panel.swappedText'), refund, a.closeNote].filter(Boolean).join(' · '),
      actions: a.swappedTo ? [{ action: 'open-swapped', label: t('lifecycle.actions.openAgreement', { number: a.swappedTo.number }), icon: ArrowRight, variant: 'outline' }] : [],
    }
  }
  // Buyer cancels: the money kept, and the letter to send (again).
  if (isBuyerCancelled(a)) {
    const paid = a.buyerCancellation?.totalPaidCents ?? a.totalPaidCents
    return {
      tone: 'neutral',
      icon: Ban,
      label: t('lifecycle.panel.closedLabel'),
      title: `${t('lifecycle.panel.closed.cancelled', { date: date(a.closedOn) })} · ${t('lifecycle.reasons.buyer_request')}`,
      text: [t('lifecycle.panel.buyerCancelText', { paid: formatCents(paid) }), a.closeNote].filter(Boolean).join(' · '),
      actions: [
        ...(a.buyerCancellation ? [{ action: 'share-letter', label: t('lifecycle.actions.shareLetter'), icon: Send, variant: 'default' }] : []),
        ...(a.can?.reopen ? [{ action: 'reopen', label: t('lifecycle.actions.reopen'), icon: RotateCcw, variant: 'outline' }] : []),
      ],
    }
  }
  if (['terminated', 'refunded', 'cancelled'].includes(a.status)) {
    const reason = a.closeReason ? t(`lifecycle.reasons.${a.closeReason}`) : ''
    const refund =
      a.status === 'refunded' && a.refundAmountCents !== null
        ? t('lifecycle.panel.refundLine', {
            amount: formatCents(a.refundAmountCents),
            method: a.refundMethod ? ` · ${t(`payments.methods.${a.refundMethod}`)}` : '',
          })
        : ''
    return {
      tone: 'neutral',
      icon: a.status === 'refunded' ? RotateCcw : Ban,
      label: t('lifecycle.panel.closedLabel'),
      title: t(`lifecycle.panel.closed.${a.status}`, { date: date(a.closedOn) }) + (reason ? ` · ${reason}` : ''),
      text: [refund, a.closeNote].filter(Boolean).join(' · '),
      actions: a.can?.reopen ? [{ action: 'reopen', label: t('lifecycle.actions.reopen'), icon: RotateCcw, variant: 'outline' }] : [],
    }
  }
  return null
})

const TONES = {
  orange: 'border-orange-300 bg-orange-50 dark:border-orange-800 dark:bg-orange-900/20',
  rose: 'border-rose-300 bg-rose-50 dark:border-rose-800 dark:bg-rose-900/20',
  green: 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-900/20',
  neutral: 'border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320]',
}
const ICON_TONES = {
  orange: 'text-orange-700 dark:text-orange-300',
  rose: 'text-rose-700 dark:text-rose-300',
  green: 'text-emerald-700 dark:text-emerald-300',
  neutral: 'text-[#854836] dark:text-[#FFB22C]',
}
</script>

<template>
  <section
    v-if="panel"
    class="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between"
    :class="TONES[panel.tone]"
    :aria-label="panel.label"
    data-lifecycle-panel
  >
    <div class="flex min-w-0 items-start gap-3">
      <component :is="panel.icon" class="mt-0.5 h-5 w-5 shrink-0" :class="ICON_TONES[panel.tone]" aria-hidden="true" />
      <div class="min-w-0">
        <p class="text-sm font-semibold text-black dark:text-[#f7f7f7]">{{ panel.title }}</p>
        <p v-if="panel.text" class="mt-0.5 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ panel.text }}</p>
      </div>
    </div>
    <div v-if="panel.actions.length" class="flex shrink-0 flex-wrap gap-2">
      <Button v-for="item in panel.actions" :key="item.action" :variant="item.variant" size="sm" class="h-11 sm:h-9" @click="emit('action', item.action)">
        <component :is="item.icon" class="h-4 w-4" aria-hidden="true" />
        {{ item.label }}
      </Button>
    </div>
  </section>
</template>
