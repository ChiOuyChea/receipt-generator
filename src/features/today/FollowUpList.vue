<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { ArrowRight, CalendarCheck2, Plus } from 'lucide-vue-next'
import EmptyState from '../../components/ui/EmptyState.vue'
import { dueStatus, scheduleLabel } from '../agreements/schedule'
import { formatIsoDate } from '../payments/paymentModel'
import { formatCents } from '../../lib/money'

// Who to follow up today (plan-phase8-today.md §4.1): agreements whose payment is late, most late
// first, then due in the next days, with "+ Payment" on each. Other things that need attention
// (reminders, deliveries…) are counted, each linking to the filtered agreements list.

const props = defineProps({
  followUp: { type: Object, required: true },
  offline: { type: Boolean, default: false },
})

const emit = defineEmits(['record'])

const { t } = useI18n()

const OTHER_FLAGS = ['reminder_due', 'awaiting_reply', 'termination_eligible', 'delivery_due_soon', 'delivery_overdue']
const groups = computed(() =>
  [
    { key: 'late', title: t('today.followUp.late'), items: props.followUp.late, count: props.followUp.lateCount, attention: 'payment_late' },
    { key: 'soon', title: t('today.followUp.dueSoon'), items: props.followUp.dueSoon, count: props.followUp.dueSoonCount, attention: 'payment_due_soon' },
  ].filter((group) => group.count > 0),
)
const others = computed(() => OTHER_FLAGS.map((flag) => ({ flag, count: props.followUp.otherAttention?.[flag] ?? 0 })).filter((item) => item.count > 0))
const status = (agreement) => dueStatus(t, agreement.nextPaymentDays)
</script>

<template>
  <section class="rounded-xl border border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320]" :aria-label="t('today.followUp.title')" data-follow-up>
    <h2 class="border-b border-[#eadfce] p-4 text-base font-bold text-black dark:border-[#3d2e28] dark:text-[#f7f7f7]">{{ t('today.followUp.title') }}</h2>

    <EmptyState v-if="!groups.length && !others.length" :icon="CalendarCheck2" :title="t('today.followUp.none')" :description="t('today.followUp.noneHint')" />

    <div v-for="group in groups" :key="group.key" class="border-b border-[#eadfce] last:border-b-0 dark:border-[#3d2e28]">
      <h3 class="flex items-center justify-between px-4 pt-3 text-xs font-bold uppercase tracking-wide" :class="group.key === 'late' ? 'text-rose-700 dark:text-rose-300' : 'text-amber-800 dark:text-amber-200'">
        {{ group.title }} · {{ group.count }}
        <RouterLink
          v-if="group.count > group.items.length"
          :to="{ name: 'agreements', query: { attention: group.attention } }"
          class="normal-case tracking-normal text-[#854836] hover:underline dark:text-[#FFB22C]"
        >
          {{ t('today.followUp.seeAll') }}
        </RouterLink>
      </h3>
      <ul class="divide-y divide-[#eadfce] dark:divide-[#3d2e28]">
        <li v-for="agreement in group.items" :key="agreement.id" class="flex items-start gap-3 px-4 py-3" :data-follow-up-item="agreement.id">
          <div class="min-w-0 flex-1">
            <RouterLink
              :to="{ name: 'agreement', params: { id: agreement.id } }"
              class="block truncate text-sm font-semibold text-black hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#f7f7f7]"
            >
              {{ [agreement.number, agreement.buyerName].filter(Boolean).join(' · ') }}
            </RouterLink>
            <p class="truncate text-xs text-[#6b5a50] dark:text-[#b09080]">{{ agreement.model }}</p>
            <p class="mt-0.5 text-xs">
              <span :class="status(agreement)?.tone === 'late' ? 'font-semibold text-rose-700 dark:text-rose-300' : 'font-semibold text-amber-800 dark:text-amber-200'">
                {{ t('today.followUp.due', { date: formatIsoDate(agreement.nextPaymentOn) }) }} · {{ status(agreement)?.text }}
              </span>
            </p>
            <p class="text-xs text-[#6b5a50] dark:text-[#b09080]">
              {{ t('today.followUp.left', { amount: formatCents(agreement.remainingCents) }) }}
              <template v-if="agreement.paymentEvery"> · {{ scheduleLabel(t, agreement.paymentEvery, agreement.paymentUnit) }}</template>
            </p>
          </div>
          <button
            v-if="agreement.can?.record_payment"
            type="button"
            class="inline-flex h-10 shrink-0 items-center gap-1 rounded-md border border-[#eadfce] bg-white px-2.5 text-[#854836] hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:opacity-50 dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#FFB22C] dark:hover:bg-[#2d2420] sm:h-9"
            :disabled="offline"
            :aria-label="t('payments.list.recordFor', { number: agreement.number })"
            data-follow-up-record
            @click="emit('record', agreement)"
          >
            <Plus class="h-4 w-4" aria-hidden="true" />
            <span class="text-sm font-semibold">{{ t('today.followUp.payment') }}</span>
          </button>
        </li>
      </ul>
    </div>

    <div v-if="others.length" class="space-y-1 border-t border-[#eadfce] p-4 dark:border-[#3d2e28]">
      <p class="text-xs font-semibold text-[#6b5a50] dark:text-[#b09080]">{{ t('today.followUp.others', { count: followUp.otherAttention.total }, followUp.otherAttention.total) }}</p>
      <RouterLink
        v-for="item in others"
        :key="item.flag"
        :to="{ name: 'agreements', query: { attention: item.flag } }"
        class="flex items-center justify-between rounded-md px-2 py-1.5 text-sm text-[#854836] hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
      >
        <span>{{ t(`lifecycle.filter.flags.${item.flag}`) }} · {{ item.count }}</span>
        <ArrowRight class="h-4 w-4" aria-hidden="true" />
      </RouterLink>
    </div>
  </section>
</template>
