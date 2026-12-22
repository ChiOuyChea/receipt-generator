<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlarmClock, BellRing, CalendarClock, CalendarX2, CircleDollarSign, HandCoins, PackageCheck, ShieldX, Wallet } from 'lucide-vue-next'
import { formatCents } from '../../lib/money'

// Dashboard on the agreements list (plan §5.2): four figures, then one chip per kind of thing that
// needs attention. "Needs attention" and the chips filter the list; pressing again clears it.

const props = defineProps({
  kpis: { type: Object, required: true },
  counts: { type: Object, required: true },
  // The attention filter now applied ('' for none).
  attention: { type: String, default: '' },
})

const emit = defineEmits(['filter'])

const { t } = useI18n()

const total = computed(() => props.kpis.attention?.total ?? 0)

const cards = computed(() => [
  { key: 'outstanding', label: t('lifecycle.kpis.outstanding'), value: formatCents(props.kpis.outstandingCents), icon: Wallet, hint: t('lifecycle.kpis.outstandingHint') },
  { key: 'collected', label: t('lifecycle.kpis.collected'), value: formatCents(props.kpis.collectedThisMonthCents), icon: HandCoins, hint: t('lifecycle.kpis.collectedHint') },
  { key: 'active', label: t('lifecycle.kpis.active'), value: String(props.counts.active ?? 0), icon: CircleDollarSign, hint: t('lifecycle.kpis.activeHint', { paid: props.counts.paid ?? 0 }) },
])

const CHIPS = [
  { flag: 'reminder_due', icon: BellRing, tone: 'orange' },
  { flag: 'awaiting_reply', icon: AlarmClock, tone: 'orange' },
  { flag: 'termination_eligible', icon: ShieldX, tone: 'rose' },
  { flag: 'delivery_due_soon', icon: PackageCheck, tone: 'green' },
  { flag: 'delivery_overdue', icon: PackageCheck, tone: 'rose' },
  // Payment schedule (Phase 7, team only): only agreements with a schedule can show up here.
  { flag: 'payment_late', icon: CalendarX2, tone: 'rose' },
  { flag: 'payment_due_soon', icon: CalendarClock, tone: 'orange' },
]

const chips = computed(() =>
  CHIPS.map((chip) => ({ ...chip, count: props.kpis.attention?.[chip.flag] ?? 0 }))
    .filter((chip) => chip.count > 0)
    .map((chip) => ({ ...chip, label: t(`lifecycle.chips.${chip.flag}`, { count: chip.count }, chip.count) })),
)

function toggle(flag) {
  emit('filter', props.attention === flag ? '' : flag)
}
</script>

<template>
  <section :aria-label="t('lifecycle.kpis.label')">
    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div v-for="card in cards" :key="card.key" class="rounded-xl border border-[#eadfce] bg-white p-4 dark:border-[#3d2e28] dark:bg-[#252320]">
        <p class="flex items-center gap-1.5 text-xs font-medium text-[#6b5a50] dark:text-[#b09080]">
          <component :is="card.icon" class="h-4 w-4 text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />
          {{ card.label }}
        </p>
        <p class="mt-1 text-xl font-bold tabular-nums text-black dark:text-[#f7f7f7] sm:text-2xl">{{ card.value }}</p>
        <p class="mt-0.5 text-xs text-[#a0856e] dark:text-[#7a6050]">{{ card.hint }}</p>
      </div>
      <button
        type="button"
        class="rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
        :class="
          attention === 'any'
            ? 'border-orange-400 bg-orange-50 dark:border-orange-700 dark:bg-orange-900/30'
            : total > 0
              ? 'border-orange-200 bg-white hover:border-orange-400 dark:border-orange-900 dark:bg-[#252320]'
              : 'border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320]'
        "
        :aria-pressed="attention === 'any'"
        :disabled="total === 0 && attention !== 'any'"
        @click="toggle('any')"
      >
        <p class="flex items-center gap-1.5 text-xs font-medium text-[#6b5a50] dark:text-[#b09080]">
          <BellRing class="h-4 w-4" :class="total > 0 ? 'text-orange-600 dark:text-orange-300' : 'text-[#854836] dark:text-[#FFB22C]'" aria-hidden="true" />
          {{ t('lifecycle.kpis.attention') }}
        </p>
        <p class="mt-1 text-xl font-bold tabular-nums sm:text-2xl" :class="total > 0 ? 'text-orange-700 dark:text-orange-300' : 'text-black dark:text-[#f7f7f7]'">{{ total }}</p>
        <p class="mt-0.5 text-xs text-[#a0856e] dark:text-[#7a6050]">{{ total > 0 ? t('lifecycle.kpis.attentionHint') : t('lifecycle.kpis.allGood') }}</p>
      </button>
    </div>

    <div v-if="chips.length" class="mt-3 flex flex-wrap gap-2" role="group" :aria-label="t('lifecycle.kpis.attention')">
      <button
        v-for="chip in chips"
        :key="chip.flag"
        type="button"
        class="inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] sm:h-9"
        :class="[
          attention === chip.flag ? 'ring-2 ring-offset-1 ring-offset-transparent' : '',
          chip.tone === 'rose'
            ? 'border-rose-200 bg-rose-50 text-rose-800 ring-rose-400 dark:border-rose-900 dark:bg-rose-900/20 dark:text-rose-200'
            : chip.tone === 'green'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 ring-emerald-400 dark:border-emerald-900 dark:bg-emerald-900/20 dark:text-emerald-200'
              : 'border-orange-200 bg-orange-50 text-orange-800 ring-orange-400 dark:border-orange-900 dark:bg-orange-900/20 dark:text-orange-200',
        ]"
        :aria-pressed="attention === chip.flag"
        @click="toggle(chip.flag)"
      >
        <component :is="chip.icon" class="h-4 w-4" aria-hidden="true" />
        {{ chip.label }}
      </button>
    </div>
  </section>
</template>
