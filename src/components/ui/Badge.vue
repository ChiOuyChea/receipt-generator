<script>
// Small status label. Always pass visible text: colour is never the only signal (plan §5.8).
const TONE_CLASSES = {
  neutral: 'bg-[#f3eee8] text-[#5c4a40] dark:bg-[#2d2723] dark:text-[#d9c9bd]',
  amber: 'bg-[#fff1d8] text-[#7a4a00] dark:bg-[#3a2a10] dark:text-[#ffd48a]',
  green: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  orange: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200',
  rose: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200',
  slate: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
}
</script>

<script setup>
import { computed } from 'vue'
import { cn } from '../../lib/utils'

const props = defineProps({
  tone: { type: String, default: 'neutral', validator: (value) => value in TONE_CLASSES },
  class: { type: String, default: '' },
})

const badgeClasses = computed(() =>
  cn(
    'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold',
    TONE_CLASSES[props.tone],
    props.class,
  ),
)
</script>

<template>
  <span :class="badgeClasses"><slot /></span>
</template>
