<script setup>
import { computed, nextTick, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { Clock3 } from 'lucide-vue-next'
import Card from '../../components/ui/Card.vue'
import Progress from '../../components/ui/Progress.vue'
import { paymentsToConfirm } from './paymentModel'
import { isBuyerCancelled } from '../agreements/agreementModel'
import { formatCents } from '../../lib/money'
import { formatRelativeDay } from '../../lib/time'
import { usePaymentsStore } from '../../stores/paymentsStore'

// Total · Paid · Remaining (largest), progress, and how payments are going (plan §5.4).

const props = defineProps({
  agreement: { type: Object, required: true },
})

const { t, locale } = useI18n()
const paymentsStore = usePaymentsStore()

// Phase 8 (plan §5.2): how much of what's paid the owner has checked, from the payment list the
// page loads anyway. Shown only while something is still to confirm.
const confirmation = computed(() => {
  if (paymentsStore.statusFor(props.agreement.id) !== 'ready') return null
  const items = paymentsStore.itemsFor(props.agreement.id)
  const open = paymentsToConfirm(items)
  if (!open.length) return null
  const received = items.filter((payment) => payment.confirmedAt).reduce((sum, payment) => sum + payment.amountCents, 0)
  return { count: open.length, received, paid: props.agreement.totalPaidCents }
})

// The Payments tab loads the list itself; on another tab, load it here (after the tab had its turn).
onMounted(() =>
  nextTick(() => {
    if (props.agreement.paymentCount && paymentsStore.statusFor(props.agreement.id) === 'idle') paymentsStore.fetch(props.agreement.id).catch(() => {})
  }),
)

// Buyer cancels: what was left is no longer owed.
const notOwed = computed(() => isBuyerCancelled(props.agreement))
const isPaid = computed(() => props.agreement.status === 'paid' || (props.agreement.remainingCents === 0 && props.agreement.totalPriceCents > 0))
const note = computed(() => {
  const a = props.agreement
  if (!a.paymentCount) return t('payments.balance.noPayments')
  const last = a.lastPaymentOn ? formatRelativeDay(a.lastPaymentOn, locale.value) : ''
  return t('payments.balance.summary', { count: a.paymentCount, last }, a.paymentCount)
})
</script>

<template>
  <Card class="p-5" role="region" :aria-label="t('payments.balance.label')">
    <div class="grid grid-cols-3 gap-3">
      <div>
        <p class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.balance.total') }}</p>
        <p class="mt-0.5 font-semibold tabular-nums text-black dark:text-[#f7f7f7] sm:text-lg">{{ formatCents(agreement.totalPriceCents) }}</p>
      </div>
      <div>
        <p class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.balance.paid') }}</p>
        <p class="mt-0.5 font-semibold tabular-nums text-emerald-700 dark:text-emerald-300 sm:text-lg">{{ formatCents(agreement.totalPaidCents) }}</p>
      </div>
      <div class="text-right">
        <p class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.balance.remaining') }}</p>
        <p v-if="notOwed" class="mt-0.5 text-lg font-semibold text-[#6b5a50] dark:text-[#b09080] sm:text-xl" data-not-owed>{{ t('payments.balance.notOwed') }}</p>
        <p v-else class="mt-0.5 text-xl font-bold tabular-nums text-[#854836] dark:text-[#FFB22C] sm:text-2xl">{{ formatCents(agreement.remainingCents) }}</p>
      </div>
    </div>
    <Progress
      class="mt-3"
      :value="agreement.totalPaidCents"
      :max="agreement.totalPriceCents || 1"
      :tone="isPaid ? 'green' : 'amber'"
      :label="t('payments.balance.progressLabel')"
      :value-text="t('payments.balance.progressText', { paid: formatCents(agreement.totalPaidCents), total: formatCents(agreement.totalPriceCents) })"
    />
    <p class="mt-2 text-xs text-[#6b5a50] dark:text-[#b09080]">{{ agreement.progressPct }}% · {{ note }}</p>
    <p v-if="confirmation" class="mt-1 flex items-center gap-1.5 text-xs font-medium text-amber-900 dark:text-amber-200" data-balance-confirm>
      <Clock3 class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {{ t('payments.confirm.balanceLine', { received: formatCents(confirmation.received), paid: formatCents(confirmation.paid), count: confirmation.count }, confirmation.count) }}
    </p>
  </Card>
</template>
