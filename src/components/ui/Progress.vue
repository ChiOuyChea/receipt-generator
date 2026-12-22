<script>
const TONE_CLASSES = {
  amber: 'bg-[#FFB22C]',
  green: 'bg-emerald-500',
}
</script>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  value: { type: Number, default: 0 },
  max: { type: Number, default: 100 },
  // Read by screen readers, e.g. "Paid".
  label: { type: String, required: true },
  // Optional spoken value, e.g. "$350 of $1,000".
  valueText: { type: String, default: '' },
  tone: { type: String, default: 'amber', validator: (value) => value in TONE_CLASSES },
})

const percent = computed(() => {
  if (!(props.max > 0)) return 0
  return Math.min(100, Math.max(0, (props.value / props.max) * 100))
})
</script>

<template>
  <div
    class="h-2 w-full overflow-hidden rounded-full bg-[#f3eee8] dark:bg-[#2d2723]"
    role="progressbar"
    :aria-label="label"
    aria-valuemin="0"
    :aria-valuemax="max"
    :aria-valuenow="value"
    :aria-valuetext="valueText || undefined"
  >
    <div
      class="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
      :class="TONE_CLASSES[tone]"
      :style="{ width: `${percent}%` }"
    />
  </div>
</template>
