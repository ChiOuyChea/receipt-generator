<script setup>
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { History, Loader2 } from 'lucide-vue-next'
import EmptyState from '../../components/ui/EmptyState.vue'
import { describeActivity } from '../agreements/activityText'
import { buildTimeline } from './dayModel'
import { isCancelled } from '../../lib/orders'
import { formatCents } from '../../lib/money'
import { formatCurrency } from '../../lib/utils'
import { formatClock } from '../../lib/time'

// What happened on the day, newest first (plan-phase8-today.md §4.1): every agreement's activity
// and the receipts made, each with its time and agreement. A "Confirm all" shows as one line.
// Filters: what (payments, agreements, receipts) and who.

const props = defineProps({
  events: { type: Array, required: true },
  receipts: { type: Array, default: () => [] },
  hasMore: { type: Boolean, default: false },
  loadingMore: { type: Boolean, default: false },
})

const emit = defineEmits(['more'])

const { t, locale } = useI18n()
const section = shallowRef('all')
const person = shallowRef('')

const timeline = computed(() => buildTimeline(props.events, props.receipts))
const people = computed(() => [...new Set(timeline.value.map((item) => item.person).filter(Boolean))].sort())
const sections = computed(() => [
  { value: 'all', label: t('today.timeline.all') },
  { value: 'payments', label: t('today.timeline.payments') },
  { value: 'agreements', label: t('today.timeline.agreements') },
  { value: 'receipts', label: t('today.timeline.receipts') },
])
const time = formatClock

const items = computed(() =>
  timeline.value
    .filter((item) => (section.value === 'all' || item.section === section.value) && (!person.value || item.person === person.value))
    .map((item) => {
      if (item.kind === 'receipt') {
        const receipt = item.receipt
        return {
          key: item.key,
          time: time(item.at),
          text: t('today.timeline.receipt', { name: receipt.createdBy || t('agreements.activity.system'), number: receipt.receiptNumber, amount: formatCurrency(receipt.totals.finalTotal) }),
          order: receipt,
          tone: 'receipt',
        }
      }
      if (item.kind === 'batch') {
        return {
          key: item.key,
          time: time(item.at),
          text: t('today.timeline.batch', { name: item.person || t('agreements.activity.system'), count: item.entries.length, amount: formatCents(item.totalCents) }, item.entries.length),
          tone: 'confirm',
        }
      }
      const described = describeActivity(item.entry, { t, locale: locale.value })
      const agreement = item.entry.agreement
      return {
        key: item.key,
        time: time(item.at),
        text: described.text,
        quote: described.quote,
        agreement,
        tone: item.entry.event === 'payment_confirmed' ? 'confirm' : item.section,
      }
    }),
)

const dot = { payments: 'bg-emerald-500', confirm: 'bg-emerald-700', agreements: 'bg-[#FFB22C]', receipt: 'bg-[#854836]' }
</script>

<template>
  <section class="rounded-xl border border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320]" :aria-label="t('today.timeline.title')" data-timeline>
    <div class="flex flex-col gap-2 border-b border-[#eadfce] p-4 dark:border-[#3d2e28]">
      <h2 class="text-base font-bold text-black dark:text-[#f7f7f7]">{{ t('today.timeline.title') }}</h2>
      <div class="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
        <button
          v-for="option in sections"
          :key="option.value"
          type="button"
          class="h-8 rounded-full border px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
          :class="
            section === option.value
              ? 'border-[#FFB22C] bg-[#fff1d8] text-black dark:bg-[#3a2a10] dark:text-[#f7f7f7]'
              : 'border-[#eadfce] text-[#6b5a50] hover:bg-[#fff8ed] dark:border-[#3d2e28] dark:text-[#b09080] dark:hover:bg-[#2d2420]'
          "
          :aria-pressed="section === option.value"
          @click="section = option.value"
        >
          {{ option.label }}
        </button>
        <label v-if="people.length > 1" class="ml-auto">
          <span class="sr-only">{{ t('today.timeline.who') }}</span>
          <select
            v-model="person"
            class="h-8 rounded-full border border-[#eadfce] bg-white px-2 text-xs font-semibold text-[#6b5a50] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#b09080]"
            data-timeline-person
          >
            <option value="">{{ t('today.timeline.everyone') }}</option>
            <option v-for="name in people" :key="name" :value="name">{{ name }}</option>
          </select>
        </label>
      </div>
    </div>

    <EmptyState v-if="!items.length" :icon="History" :title="t('today.timeline.none')" />
    <ol v-else class="space-y-4 p-4">
      <li v-for="entry in items" :key="entry.key" class="flex gap-3" :data-timeline-item="entry.key">
        <span class="w-11 shrink-0 pt-0.5 text-xs tabular-nums text-[#a0856e] dark:text-[#7a6050]">{{ entry.time }}</span>
        <span class="mt-1.5 h-2 w-2 shrink-0 rounded-full" :class="dot[entry.tone] ?? dot.agreements" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="text-sm text-black dark:text-[#f7f7f7]">{{ entry.text }}</p>
          <p v-if="entry.quote" class="mt-0.5 border-l-2 border-[#eadfce] pl-2 text-xs italic text-[#6b5a50] dark:border-[#3d2e28] dark:text-[#b09080]">“{{ entry.quote }}”</p>
          <template v-if="entry.agreement">
            <RouterLink
              v-if="!entry.agreement.deleted"
              :to="{ name: 'agreement', params: { id: entry.agreement.id } }"
              class="mt-0.5 block truncate text-xs text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
            >
              {{ [entry.agreement.number, entry.agreement.buyer_name].filter(Boolean).join(' · ') }}
            </RouterLink>
            <p v-else class="mt-0.5 truncate text-xs text-[#a0856e] line-through dark:text-[#7a6050]">
              {{ [entry.agreement.number, entry.agreement.buyer_name].filter(Boolean).join(' · ') }}
            </p>
          </template>
          <RouterLink
            v-else-if="entry.order"
            :to="{ name: 'order', params: { id: entry.order.id } }"
            class="mt-0.5 block truncate text-xs text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
          >
            {{ [isCancelled(entry.order) ? t('orders.status.cancelled') : '', entry.order.customerInfo.customerName || t('pdf.walkIn')].filter(Boolean).join(' · ') }}
          </RouterLink>
        </div>
      </li>
    </ol>

    <div v-if="hasMore" class="border-t border-[#eadfce] p-3 text-center dark:border-[#3d2e28]">
      <button
        type="button"
        class="inline-flex h-10 items-center gap-2 rounded-md px-4 text-[#854836] hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
        :disabled="loadingMore"
        data-timeline-more
        @click="emit('more')"
      >
        <Loader2 v-if="loadingMore" class="h-4 w-4 animate-spin" aria-hidden="true" />
        <span class="text-sm font-semibold">{{ t('today.timeline.more') }}</span>
      </button>
    </div>
  </section>
</template>
