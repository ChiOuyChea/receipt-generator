<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { BadgeCheck, Clock3 } from 'lucide-vue-next'
import { formatDayAndClock } from '../../lib/time'

// "Received ✓" or "To confirm" (Phase 8): whether the owner has checked that the payment's money
// arrived. Text and colour, never colour alone; the tooltip says who checked it and when.

const props = defineProps({
  payment: { type: Object, required: true },
  size: { type: String, default: 'sm', validator: (value) => ['xs', 'sm'].includes(value) },
})

const { t, locale } = useI18n()

const confirmed = computed(() => Boolean(props.payment.confirmedAt))
const detail = computed(() => {
  const payment = props.payment
  if (!payment.confirmedAt) return t('payments.confirm.toConfirmHint')
  if (payment.confirmedBeforeChecks || !payment.confirmedBy) return t('payments.confirm.beforeChecks')
  const when = formatDayAndClock(payment.confirmedAt, locale.value)
  return t('payments.confirm.confirmedBy', { name: payment.confirmedBy, when })
})
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full font-semibold"
    :class="[
      size === 'xs' ? 'px-1.5 py-0.5 text-[11px] leading-4' : 'px-2 py-0.5 text-xs',
      confirmed
        ? 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-900/25 dark:text-emerald-200 dark:ring-emerald-900'
        : 'bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-300 dark:bg-amber-900/25 dark:text-amber-200 dark:ring-amber-800',
    ]"
    :title="detail"
    data-confirm-chip
  >
    <BadgeCheck v-if="confirmed" class="h-3.5 w-3.5" aria-hidden="true" />
    <Clock3 v-else class="h-3.5 w-3.5" aria-hidden="true" />
    {{ confirmed ? t('payments.confirm.received') : t('payments.confirm.toConfirm') }}
    <span class="sr-only">· {{ detail }}</span>
  </span>
</template>
