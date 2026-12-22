<script setup>
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { CalendarDays, ChevronLeft, ChevronRight, Loader2, RefreshCw } from 'lucide-vue-next'
import { addDaysIso } from '../payments/paymentModel'
import { formatDayLabel, formatRelativeTime } from '../../lib/time'

// Which day the Today screen shows (plan-phase8-today.md §4.5): ‹ day ›, Today and Yesterday,
// a date picker (no future days), and how fresh the figures are, with a manual refresh.

const props = defineProps({
  // The day shown, and today by the server's clock ('YYYY-MM-DD').
  date: { type: String, required: true },
  today: { type: String, required: true },
  loadedAt: { type: Number, default: null },
  refreshing: { type: Boolean, default: false },
})

// `go`: the day to show ('YYYY-MM-DD'), or null for today (followed live).
const emit = defineEmits(['go', 'refresh'])

const { t, locale } = useI18n()
const now = shallowRef(Date.now())
let ticker = null
onMounted(() => (ticker = setInterval(() => (now.value = Date.now()), 30000)))
onBeforeUnmount(() => clearInterval(ticker))

const isToday = computed(() => props.date === props.today)
const yesterday = computed(() => addDaysIso(props.today, -1))
const longDate = computed(() => formatDayLabel(props.date, locale.value))
const shortDate = computed(() => formatDayLabel(props.date, locale.value, { long: false }))
const updated = computed(() => (props.loadedAt ? t('today.header.updated', { when: formatRelativeTime(new Date(Math.min(props.loadedAt, now.value)).toISOString(), locale.value, now.value) }) : ''))

function go(date) {
  if (!date || date >= props.today) emit('go', null)
  else emit('go', date)
}

function onPick(event) {
  const value = event.target.value
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) go(value)
}

const chip = (active) =>
  active
    ? 'border-[#FFB22C] bg-[#fff1d8] text-black dark:bg-[#3a2a10] dark:text-[#f7f7f7]'
    : 'border-[#eadfce] bg-white text-[#6b5a50] hover:bg-[#fff8ed] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#b09080] dark:hover:bg-[#2d2420]'
</script>

<template>
  <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div class="flex min-w-0 flex-wrap items-center gap-2">
      <div class="flex items-center">
        <button
          type="button"
          class="grid h-11 w-11 place-items-center rounded-lg text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
          :aria-label="t('today.header.previous')"
          :title="t('today.header.previous')"
          data-day-previous
          @click="go(addDaysIso(date, -1))"
        >
          <ChevronLeft class="h-5 w-5" aria-hidden="true" />
        </button>
        <h1 class="min-w-0 px-1 text-lg font-bold text-black dark:text-[#f7f7f7] sm:text-xl" aria-live="polite">
          <span class="hidden sm:inline">{{ longDate }}</span>
          <span class="sm:hidden">{{ shortDate }}</span>
        </h1>
        <button
          type="button"
          class="grid h-11 w-11 place-items-center rounded-lg text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:cursor-not-allowed! disabled:opacity-40 dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
          :aria-label="t('today.header.next')"
          :title="t('today.header.next')"
          :disabled="isToday"
          data-day-next
          @click="go(addDaysIso(date, 1))"
        >
          <ChevronRight class="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div class="flex items-center gap-1.5 text-sm font-semibold">
        <button type="button" class="h-9 rounded-full border px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]" :class="chip(isToday)" :aria-pressed="isToday" @click="go(null)">
          {{ t('today.header.today') }}
        </button>
        <button type="button" class="h-9 rounded-full border px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]" :class="chip(date === yesterday)" :aria-pressed="date === yesterday" @click="go(yesterday)">
          {{ t('today.header.yesterday') }}
        </button>
        <label class="relative grid h-9 w-9 cursor-pointer place-items-center rounded-full border border-[#eadfce] bg-white text-[#854836] focus-within:ring-2 focus-within:ring-[#FFB22C] hover:bg-[#fff8ed] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#FFB22C]" :title="t('today.header.pick')">
          <CalendarDays class="h-4 w-4" aria-hidden="true" />
          <span class="sr-only">{{ t('today.header.pick') }}</span>
          <input type="date" class="absolute inset-0 cursor-pointer opacity-0" :value="date" :max="today" min="2000-01-01" data-day-picker @change="onPick" />
        </label>
      </div>
    </div>

    <div class="flex items-center gap-1 text-xs text-[#a0856e] dark:text-[#7a6050]">
      <span v-if="updated" aria-live="off">{{ updated }}</span>
      <button
        type="button"
        class="grid h-9 w-9 place-items-center rounded-lg text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
        :aria-label="t('today.header.refresh')"
        :title="t('today.header.refresh')"
        :disabled="refreshing"
        data-day-refresh
        @click="emit('refresh')"
      >
        <Loader2 v-if="refreshing" class="h-4 w-4 animate-spin" aria-hidden="true" />
        <RefreshCw v-else class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  </div>
</template>
