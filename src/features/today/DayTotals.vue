<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertTriangle, BadgeCheck, ChevronRight, Clock3, ReceiptText, Wallet } from 'lucide-vue-next'
import { METHOD_ORDER } from './dayModel'
import { formatCents } from '../../lib/money'
import { formatRiel } from '../../lib/riel'

// The day in four figures (plan-phase8-today.md §4.2): money recorded, what's still to confirm
// (with Review), receipts made, and who to follow up (today only). Below them, one chip per
// payment method; a chip filters the payment list.

const props = defineProps({
  totals: { type: Object, required: true },
  followUp: { type: Object, default: null },
  canConfirm: { type: Boolean, default: false },
  offline: { type: Boolean, default: false },
})

// The chosen method ('' for all; 'none' for payments recorded without one).
const method = defineModel('method', { type: String, default: '' })
const emit = defineEmits(['review', 'follow-up'])

const { t } = useI18n()

const methodChips = computed(() =>
  [...props.totals.byMethod]
    .sort((a, b) => METHOD_ORDER.indexOf(a.method) - METHOD_ORDER.indexOf(b.method))
    .map((row) => {
      const value = row.method ?? 'none'
      const name = row.method ? t(`payments.methods.${row.method}`) : t('today.totals.noMethod')
      const parts = [row.usdCount ? formatCents(row.usdCents) : '', row.khrCount ? `${formatRiel(row.khrAmount)} ≈ ${formatCents(row.khrCents)}` : ''].filter(Boolean)
      return { value, name, amount: parts.join(' + '), count: row.count, open: row.toConfirmCount }
    }),
)

function toggle(value) {
  method.value = method.value === value ? '' : value
}
</script>

<template>
  <section class="space-y-3" :aria-label="t('today.totals.label')">
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div class="rounded-xl border border-[#eadfce] bg-white p-4 dark:border-[#3d2e28] dark:bg-[#252320]" data-total="recorded">
        <p class="flex items-center gap-1.5 text-xs font-semibold text-[#a0856e] dark:text-[#7a6050]">
          <Wallet class="h-3.5 w-3.5" aria-hidden="true" />
          <span :title="t('today.totals.recordedHint')">{{ t('today.totals.recorded') }}</span>
        </p>
        <p class="mt-1 text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300 sm:text-2xl">{{ formatCents(totals.recordedCents) }}</p>
        <p class="text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('today.totals.payments', { count: totals.paymentCount }, totals.paymentCount) }}</p>
      </div>

      <div
        class="rounded-xl border p-4"
        :class="totals.toConfirmCount ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20' : 'border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320]'"
        data-total="to-confirm"
      >
        <p class="flex items-center gap-1.5 text-xs font-semibold text-[#a0856e] dark:text-[#7a6050]">
          <Clock3 v-if="totals.toConfirmCount" class="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
          <BadgeCheck v-else class="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
          {{ t('today.totals.toConfirm') }}
        </p>
        <template v-if="totals.toConfirmCount">
          <p class="mt-1 text-xl font-bold tabular-nums text-amber-900 dark:text-amber-200 sm:text-2xl">{{ totals.toConfirmCount }} · {{ formatCents(totals.toConfirmCents) }}</p>
          <button
            v-if="canConfirm"
            type="button"
            class="mt-1 inline-flex h-9 items-center gap-1 rounded-md bg-emerald-700 px-3 text-white hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:opacity-50"
            :disabled="offline"
            :title="offline ? t('today.offline.needsConnection') : undefined"
            data-review-day
            @click="emit('review')"
          >
            <span class="text-sm font-semibold">{{ t('today.totals.review') }}</span>
            <ChevronRight class="h-4 w-4" aria-hidden="true" />
          </button>
          <p v-else class="text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('today.totals.ownerChecks') }}</p>
        </template>
        <template v-else>
          <p class="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-300 sm:text-2xl">{{ totals.paymentCount ? t('today.totals.allConfirmed') : '—' }}</p>
          <p class="text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('today.totals.confirmed', { count: totals.confirmedCount }, totals.confirmedCount) }}</p>
        </template>
      </div>

      <div class="rounded-xl border border-[#eadfce] bg-white p-4 dark:border-[#3d2e28] dark:bg-[#252320]" data-total="receipts">
        <p class="flex items-center gap-1.5 text-xs font-semibold text-[#a0856e] dark:text-[#7a6050]">
          <ReceiptText class="h-3.5 w-3.5" aria-hidden="true" />
          {{ t('today.totals.receipts') }}
        </p>
        <p class="mt-1 text-xl font-bold tabular-nums text-black dark:text-[#f7f7f7] sm:text-2xl">{{ formatCents(totals.receiptsTotalCents) }}</p>
        <p class="text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('today.totals.receiptCount', { count: totals.receiptCount }, totals.receiptCount) }}</p>
      </div>

      <div v-if="followUp" class="rounded-xl border border-[#eadfce] bg-white p-4 dark:border-[#3d2e28] dark:bg-[#252320]" data-total="follow-up">
        <p class="flex items-center gap-1.5 text-xs font-semibold text-[#a0856e] dark:text-[#7a6050]">
          <AlertTriangle class="h-3.5 w-3.5" aria-hidden="true" />
          {{ t('today.totals.followUp') }}
        </p>
        <button type="button" class="mt-1 block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]" @click="emit('follow-up')">
          <span class="block text-xl font-bold tabular-nums sm:text-2xl" :class="followUp.lateCount ? 'text-rose-700 dark:text-rose-300' : 'text-black dark:text-[#f7f7f7]'">
            {{ t('today.totals.late', { count: followUp.lateCount }, followUp.lateCount) }}
          </span>
          <span class="block text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('today.totals.dueSoon', { count: followUp.dueSoonCount }, followUp.dueSoonCount) }}</span>
        </button>
      </div>
    </div>

    <div v-if="methodChips.length" class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="group" :aria-label="t('today.totals.methods')">
      <button
        v-for="chip in methodChips"
        :key="chip.value"
        type="button"
        class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
        :class="
          method === chip.value
            ? 'border-[#854836] bg-[#854836] text-white'
            : 'border-[#eadfce] bg-white text-black hover:bg-[#fff8ed] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]'
        "
        :aria-pressed="method === chip.value"
        :data-method-chip="chip.value"
        @click="toggle(chip.value)"
      >
        <span class="text-sm font-semibold">{{ chip.name }}</span>
        <span class="text-sm tabular-nums">{{ chip.amount }}</span>
        <span v-if="chip.open" class="rounded-full bg-amber-200 px-1.5 text-[11px] font-bold leading-5 text-amber-900" :title="t('today.totals.methodOpen', { count: chip.open }, chip.open)">
          {{ chip.open }}
        </span>
      </button>
    </div>
  </section>
</template>
