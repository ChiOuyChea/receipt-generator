<script setup>
import { computed } from 'vue'
import ReceiptPreview from '../../components/receipt/ReceiptPreview.vue'
import ReceiptPreviewElderly from '../../components/receipt/ReceiptPreviewElderly.vue'
import { parseIsoDate } from '../../lib/receiptNumber'
import { formatDateElderly } from '../../lib/utils'
import { useSettingsStore } from '../../stores/settingsStore'

// A saved receipt as it prints: in the template it was made with, with today's shop info and paper
// size.

const props = defineProps({
  entry: { type: Object, required: true },
})

const settings = useSettingsStore()
const elderly = computed(() => props.entry.templateType === 'elderly')
// Browser-only receipts saved before Order Histories have no elderly-style date of their own.
const date = computed(() => {
  const { receiptDate, receiptDateElderly, issuedOn } = props.entry
  if (!elderly.value) return receiptDate
  return receiptDateElderly || (issuedOn ? formatDateElderly(parseIsoDate(issuedOn)) : receiptDate)
})
</script>

<template>
  <component
    :is="elderly ? ReceiptPreviewElderly : ReceiptPreview"
    :products="entry.products"
    :customer-info="entry.customerInfo"
    :totals="entry.totals"
    :receipt-number="entry.receiptNumber"
    :receipt-date="date"
    :issued-on="entry.issuedOn || ''"
    :warranty-terms="entry.warrantyTerms || ''"
    :receipt-width="settings.receiptWidthPx"
  />
</template>
