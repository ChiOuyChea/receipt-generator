<script setup>
import { nextTick, shallowRef, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { Copy, FileDown, Loader2, ReceiptText } from 'lucide-vue-next'
import EmptyState from '../../components/ui/EmptyState.vue'
import ReceiptPreview from '../../components/receipt/ReceiptPreview.vue'
import ReceiptPreviewElderly from '../../components/receipt/ReceiptPreviewElderly.vue'
import { usePdfGenerator } from '../../composables/usePdfGenerator'
import { showToast } from '../../composables/useToast'
import { formatCurrency } from '../../lib/utils'
import { formatClock } from '../../lib/time'
import { useSettingsStore } from '../../stores/settingsStore'

// Receipts made on the day (plan-phase8-today.md §4.1, by the date printed on them), with PDF and
// Copy image as in the receipt history: the receipt is drawn off-screen with today's shop info
// and paper size, exactly as the receipt page does it.

defineProps({
  receipts: { type: Array, required: true },
})

const { t } = useI18n()
const settings = useSettingsStore()
const { generatePdf, copyAsImage } = usePdfGenerator()
const entryElement = useTemplateRef('entryElement')
const renderEntry = shallowRef(null)
const busy = shallowRef('')

const COPY_RESULT_MESSAGES = {
  copied: { title: 'toast.imageCopiedTitle', description: 'toast.imageCopiedDescription' },
  shared: { title: 'toast.imageSharedTitle', description: 'toast.imageSharedDescription' },
  downloaded: { title: 'toast.imageDownloadedTitle', description: 'toast.imageDownloadedDescription' },
}

const paper = () => ({ widthMm: settings.paperSize.widthMm, heightMm: settings.paperSize.heightMm, widthPx: settings.receiptWidthPx })
const time = formatClock

async function withRendered(entry, kind, action) {
  if (busy.value) return
  busy.value = `${kind}-${entry.id}`
  renderEntry.value = entry
  await nextTick()
  try {
    await action(entryElement.value)
  } finally {
    renderEntry.value = null
    busy.value = ''
  }
}

function downloadPdf(entry) {
  return withRendered(entry, 'pdf', async (element) => {
    try {
      await generatePdf(element, entry.receiptNumber, entry.templateType, paper())
      showToast({ type: 'success', title: t('history.pdfDownloadedTitle'), description: entry.receiptNumber })
    } catch (error) {
      showToast({ type: 'error', title: t('toast.failedTitle'), description: error instanceof Error ? error.message : t('toast.failedDescription') })
    }
  })
}

function copyImage(entry) {
  return withRendered(entry, 'copy', async (element) => {
    try {
      const messages = COPY_RESULT_MESSAGES[await copyAsImage(element, entry.templateType, paper(), { filename: entry.receiptNumber })]
      if (messages) showToast({ type: 'success', title: t(messages.title), description: t(messages.description) })
    } catch {
      showToast({ type: 'error', title: t('toast.copyFailedTitle'), description: t('toast.copyFailedDescription') })
    }
  })
}
</script>

<template>
  <section class="rounded-xl border border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320]" :aria-label="t('today.receipts.title')">
    <h2 class="border-b border-[#eadfce] p-4 text-base font-bold text-black dark:border-[#3d2e28] dark:text-[#f7f7f7]">
      {{ t('today.receipts.title') }} <span class="text-sm font-semibold text-[#a0856e]">{{ receipts.length }}</span>
    </h2>
    <EmptyState v-if="!receipts.length" :icon="ReceiptText" :title="t('today.receipts.none')" />
    <ul v-else class="divide-y divide-[#eadfce] dark:divide-[#3d2e28]">
      <li v-for="entry in receipts" :key="entry.id" class="flex items-center gap-3 p-4" :data-day-receipt="entry.id">
        <span class="w-12 shrink-0 text-sm tabular-nums text-[#a0856e] dark:text-[#7a6050]">{{ time(entry.createdAt) }}</span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm font-semibold text-black dark:text-[#f7f7f7]">{{ entry.receiptNumber }}</p>
          <p class="truncate text-xs text-[#6b5a50] dark:text-[#b09080]">
            {{ [entry.customerInfo.customerName, entry.createdBy ? t('today.receipts.by', { name: entry.createdBy }) : ''].filter(Boolean).join(' · ') }}
          </p>
        </div>
        <span class="shrink-0 text-sm font-bold tabular-nums text-black dark:text-[#f7f7f7]">{{ formatCurrency(entry.totals.finalTotal) }}</span>
        <div class="flex shrink-0 items-center">
          <button
            type="button"
            class="grid h-10 w-10 place-items-center rounded-md text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:opacity-50 dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
            :aria-label="t('today.receipts.pdf', { number: entry.receiptNumber })"
            :title="t('history.downloadPdf')"
            :disabled="Boolean(busy)"
            @click="downloadPdf(entry)"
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
            @click="copyImage(entry)"
          >
            <Loader2 v-if="busy === `copy-${entry.id}`" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <Copy v-else class="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </li>
    </ul>

    <!-- A receipt is drawn here to make its PDF or image, as on the receipt page. -->
    <div class="pointer-events-none fixed left-[-10000px] top-0" aria-hidden="true">
      <div ref="entryElement">
        <template v-if="renderEntry">
          <ReceiptPreview
            v-if="renderEntry.templateType !== 'elderly'"
            :products="renderEntry.products"
            :customer-info="renderEntry.customerInfo"
            :totals="renderEntry.totals"
            :receipt-number="renderEntry.receiptNumber"
            :receipt-date="renderEntry.receiptDate"
            :issued-on="renderEntry.issuedOn || ''"
            :warranty-terms="renderEntry.warrantyTerms || ''"
            :receipt-width="settings.receiptWidthPx"
          />
          <ReceiptPreviewElderly
            v-else
            :products="renderEntry.products"
            :customer-info="renderEntry.customerInfo"
            :totals="renderEntry.totals"
            :receipt-number="renderEntry.receiptNumber"
            :receipt-date="renderEntry.receiptDateElderly || renderEntry.receiptDate"
            :issued-on="renderEntry.issuedOn || ''"
            :warranty-terms="renderEntry.warrantyTerms || ''"
            :receipt-width="settings.receiptWidthPx"
          />
        </template>
      </div>
    </div>
  </section>
</template>
