<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Copy, FileDown, Loader2, ShieldCheck } from 'lucide-vue-next'
import Badge from '../../components/ui/Badge.vue'
import { deliveryServiceName, isCancelled, orderItemsText, orderStatus, orderStatusBadge, orderWhen } from '../../lib/orders'
import { formatCurrency } from '../../lib/utils'
import { formatWarrantyDate, receiptWarrantySummary } from '../../lib/warranty'

// One order in the list: a table-like row on a wide screen, a card below that. The order's link
// covers the row, so a click anywhere but its buttons opens it.

const props = defineProps({
  order: { type: Object, required: true },
  today: { type: String, required: true },
  // 'pdf-<id>' or 'copy-<id>' while one is being made.
  busy: { type: String, default: '' },
  changing: { type: Boolean, default: false },
})

const emit = defineEmits(['complete', 'copy-image', 'download-pdf'])
const { t, locale } = useI18n()

const badge = computed(() => orderStatusBadge(props.order))
const customer = computed(() => props.order.customerInfo?.customerName?.trim() || t('pdf.walkIn'))
const cancelled = computed(() => isCancelled(props.order))
const warranty = computed(() => (cancelled.value ? null : receiptWarrantySummary(props.order, props.today)))
const made = computed(() => [orderWhen(t, props.order, locale.value, props.today), props.order.createdBy ? t('history.by', { name: props.order.createdBy }) : ''].filter(Boolean).join(' · '))
const about = computed(() => ({ number: props.order.receiptNumber }))
const buttonClass =
  'grid h-11 w-11 place-items-center rounded-lg text-[#854836] transition-colors hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:opacity-50 dark:text-[#FFB22C] dark:hover:bg-[#3a2a10]'
</script>

<template>
  <li class="order-grid relative px-4 py-3 text-sm transition-colors hover:bg-[#fff8ed] dark:hover:bg-[#2d2420] sm:px-6" :data-order="order.id">
    <div class="order-number min-w-0">
      <RouterLink
        :to="{ name: 'order', params: { id: order.id } }"
        class="font-semibold text-[#854836] after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[#FFB22C] dark:text-[#FFB22C]"
        >{{ order.receiptNumber }}</RouterLink
      >
      <span class="block truncate text-xs text-[#6b5a50] dark:text-[#b09080]" :title="made">{{ made }}</span>
    </div>
    <div class="order-customer min-w-0">
      <span class="block truncate font-semibold text-black dark:text-[#f7f7f7] lg:font-medium">{{ customer }}</span>
      <span v-if="order.customerInfo?.phoneNumber" class="block truncate text-xs tabular-nums text-[#6b5a50] dark:text-[#b09080]">{{ order.customerInfo.phoneNumber }}</span>
    </div>
    <div class="order-items min-w-0">
      <p class="truncate text-[#6b5a50] dark:text-[#b09080]" :title="orderItemsText(order)">{{ orderItemsText(order) }}</p>
      <p
        v-if="warranty"
        class="mt-0.5 flex items-center gap-1 text-xs"
        :class="warranty.active ? 'text-emerald-700 dark:text-emerald-300' : 'text-[#a0856e] dark:text-[#7a6050]'"
        data-warranty-badge
      >
        <ShieldCheck class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span class="truncate">{{ warranty.active ? t('history.warrantyActive', { date: formatWarrantyDate(warranty.latestEnd) }) : t('history.warrantyEnded') }}</span>
      </p>
    </div>
    <p class="order-service truncate text-[#3d2e28] dark:text-[#d9c9bd]">{{ deliveryServiceName(t, order.customerInfo) || '–' }}</p>
    <div class="order-status flex flex-wrap gap-1">
      <Badge v-if="order.syncStatus" :tone="order.syncStatus === 'failed' ? 'rose' : 'orange'">{{ order.syncStatus === 'failed' ? t('history.syncFailed') : t('history.pending') }}</Badge>
      <Badge v-else :tone="badge.tone" data-order-status>{{ t(`orders.status.${badge.key}`) }}</Badge>
    </div>
    <p class="order-total text-right font-bold tabular-nums text-black dark:text-[#f7f7f7]" :class="{ 'line-through opacity-60': cancelled }">
      {{ formatCurrency(order.totals?.finalTotal) }}
    </p>
    <div class="order-actions relative z-10 flex justify-end">
      <button
        v-if="orderStatus(order) === 'open' && !order.syncStatus"
        type="button"
        :class="buttonClass"
        :disabled="changing"
        :aria-label="t('orders.list.completeOrder', about)"
        :title="t('orders.detail.complete')"
        data-order-complete
        @click="emit('complete')"
      >
        <Loader2 v-if="changing" class="h-4 w-4 animate-spin" aria-hidden="true" />
        <Check v-else class="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" :class="buttonClass" :disabled="Boolean(busy)" :aria-label="t('orders.list.copyOrder', about)" :title="t('history.copyImage')" data-order-copy @click="emit('copy-image')">
        <Loader2 v-if="busy === `copy-${order.id}`" class="h-4 w-4 animate-spin" aria-hidden="true" />
        <Copy v-else class="h-4 w-4" aria-hidden="true" />
      </button>
      <button type="button" :class="buttonClass" :disabled="Boolean(busy)" :aria-label="t('orders.list.pdfOrder', about)" :title="t('orders.saved.pdf')" data-order-pdf @click="emit('download-pdf')">
        <Loader2 v-if="busy === `pdf-${order.id}`" class="h-4 w-4 animate-spin" aria-hidden="true" />
        <FileDown v-else class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
    <p v-if="order.syncError" class="order-error text-xs text-rose-600 dark:text-rose-300">{{ order.syncError }}</p>
  </li>
</template>

<style scoped>
.order-number { grid-area: number; }
.order-customer { grid-area: customer; }
.order-items { grid-area: items; }
.order-service { grid-area: service; }
.order-status { grid-area: status; }
.order-total { grid-area: total; }
.order-actions { grid-area: actions; }
.order-error { grid-column: 1 / -1; }
</style>
