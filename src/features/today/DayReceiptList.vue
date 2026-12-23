<script setup>
import { computed, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { Copy, FileDown, Loader2, ReceiptText } from 'lucide-vue-next'
import Badge from '../../components/ui/Badge.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import ReceiptExporter from '../orders/ReceiptExporter.vue'
import { isCancelled, orderStatusBadge } from '../../lib/orders'
import { formatCurrency } from '../../lib/utils'
import { formatClock } from '../../lib/time'

// Receipts made on the day (plan-phase8-today.md §4.1, by the date printed on them), with PDF and
// Copy image as in Order Histories. A cancelled order is listed but not counted.

const props = defineProps({
  receipts: { type: Array, required: true },
})

const { t } = useI18n()
const time = formatClock
const exporter = useTemplateRef('exporter')
const counted = computed(() => props.receipts.filter((entry) => !isCancelled(entry)).length)
const busy = computed(() => exporter.value?.busy ?? '')
</script>

<template>
  <section class="rounded-xl border border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320]" :aria-label="t('today.receipts.title')">
    <h2 class="border-b border-[#eadfce] p-4 text-base font-bold text-black dark:border-[#3d2e28] dark:text-[#f7f7f7]">
      {{ t('today.receipts.title') }} <span class="text-sm font-semibold text-[#a0856e]">{{ counted }}</span>
    </h2>
    <EmptyState v-if="!receipts.length" :icon="ReceiptText" :title="t('today.receipts.none')" />
    <ul v-else class="divide-y divide-[#eadfce] dark:divide-[#3d2e28]">
      <li v-for="entry in receipts" :key="entry.id" class="flex items-center gap-3 p-4" :data-day-receipt="entry.id">
        <span class="w-12 shrink-0 text-sm tabular-nums text-[#a0856e] dark:text-[#7a6050]">{{ time(entry.createdAt) }}</span>
        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <RouterLink :to="{ name: 'order', params: { id: entry.id } }" class="min-w-0 rounded-sm text-sm font-semibold text-[#854836] [overflow-wrap:anywhere] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]">{{ entry.receiptNumber }}</RouterLink>
            <Badge :tone="orderStatusBadge(entry).tone" data-order-status>{{ t(`orders.status.${orderStatusBadge(entry).key}`) }}</Badge>
          </p>
          <p class="truncate text-xs text-[#6b5a50] dark:text-[#b09080]">
            {{ [entry.customerInfo.customerName, entry.createdBy ? t('today.receipts.by', { name: entry.createdBy }) : ''].filter(Boolean).join(' · ') }}
          </p>
        </div>
        <span class="shrink-0 text-sm font-bold tabular-nums text-black dark:text-[#f7f7f7]" :class="{ 'line-through opacity-60': isCancelled(entry) }">{{ formatCurrency(entry.totals.finalTotal) }}</span>
        <div class="flex shrink-0 items-center">
          <button
            type="button"
            class="grid h-10 w-10 place-items-center rounded-md text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:opacity-50 dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
            :aria-label="t('today.receipts.pdf', { number: entry.receiptNumber })"
            :title="t('history.downloadPdf')"
            :disabled="Boolean(busy)"
            @click="exporter.downloadPdf(entry)"
          >
            <Loader2 v-if="busy === `pdf-${entry.id}`" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <FileDown v-else class="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="grid h-10 w-10 place-items-center rounded-md text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:opacity-50 dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
            :aria-label="t('today.receipts.copy', { number: entry.receiptNumber })"
            :title="t('history.copyImage')"
            :disabled="Boolean(busy)"
            @click="exporter.copyImage(entry)"
          >
            <Loader2 v-if="busy === `copy-${entry.id}`" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <Copy v-else class="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </li>
    </ul>

    <ReceiptExporter ref="exporter" />
  </section>
</template>
