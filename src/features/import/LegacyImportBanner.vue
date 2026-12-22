<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, CheckCircle2, Loader2, Upload } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import { errorMessage } from '../../api/errors'
import { useLegacyImport } from './useLegacyImport'
import { useSessionStore } from '../../stores/sessionStore'
import { useBusinessInfoStore } from '../../stores/businessInfoStore'
import { useRemoteReceiptHistory } from '../../composables/useRemoteReceiptHistory'
import { useProductsStore } from '../../stores/productsStore'

// "We found 23 receipts, 12 products and your shop info in this browser. Import them?" (plan §6, P5).

const { t, locale } = useI18n()
const session = useSessionStore()
const businessInfo = useBusinessInfoStore()
const receiptHistory = useRemoteReceiptHistory()
const products = useProductsStore()
const legacy = useLegacyImport()

const canImportShop = computed(() => session.can('shop.update'))
const visible = computed(() => legacy.shouldOffer(canImportShop.value))
const offersShop = computed(() => canImportShop.value && legacy.hasLocalShop.value)

// "a, b and c" in the reader's language.
function listOf(items) {
  try {
    return new Intl.ListFormat(locale.value, { type: 'conjunction' }).format(items)
  } catch {
    return items.join(', ')
  }
}

const message = computed(() => {
  const receipts = legacy.receiptCount.value
  const productCount = legacy.productCount.value
  const items = []
  if (receipts) items.push(t('import.itemReceipts', { count: receipts }, receipts))
  if (productCount) items.push(t('import.itemProducts', { count: productCount }, productCount))
  if (offersShop.value) items.push(t('import.itemShop'))
  return t('import.foundItems', { items: listOf(items) })
})

const doneMessage = computed(() => {
  const result = legacy.result.value
  if (!result) return ''
  const moved = result.products
  const parts = []
  // With products in the move too, each count says what it counts.
  if (!moved) parts.push(t('import.doneCounts', { imported: result.imported, skipped: result.skipped }))
  else if (legacy.receiptCount.value) parts.push(t('import.doneReceipts', { imported: result.imported, skipped: result.skipped }))
  if (result.failed) parts.push(t('import.doneFailed', { count: result.failed }, result.failed))
  if (moved) {
    parts.push(t('import.doneProducts', { added: moved.created, existing: moved.matched + moved.skipped }))
    if (moved.failed) parts.push(t('import.doneProductsFailed', { count: moved.failed }, moved.failed))
  }
  if (result.shopImported) parts.push(t('import.doneShop'))
  return parts.join(' ')
})

async function startImport() {
  try {
    const result = await legacy.runImport({ canImportShop: canImportShop.value })
    receiptHistory.refresh().catch(() => {})
    receiptHistory.refreshProductNames()
    businessInfo.refresh().catch(() => {})
    // New products, and sales counted from the receipts that came with them.
    if (result.products || result.imported) products.load({ force: true }).catch(() => {})
  } catch {
    // Shown in the banner.
  }
}
</script>

<template>
  <div v-if="visible" class="mx-auto max-w-7xl px-4 pt-4 sm:px-6 lg:px-8">
    <div
      class="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center"
      :class="{
        'border-[#FFB22C]/60 bg-[#fff8ed] dark:border-[#7a5a20] dark:bg-[#2a1f15]': legacy.status.value === 'idle' || legacy.status.value === 'importing',
        'border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-900/20': legacy.status.value === 'done',
        'border-rose-200 bg-rose-50 dark:border-rose-900/60 dark:bg-rose-900/20': legacy.status.value === 'error',
      }"
      :role="legacy.status.value === 'error' ? 'alert' : 'status'"
    >
      <div class="flex min-w-0 flex-1 items-start gap-3">
        <CheckCircle2 v-if="legacy.status.value === 'done'" class="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
        <AlertCircle v-else-if="legacy.status.value === 'error'" class="mt-0.5 h-5 w-5 shrink-0 text-rose-600" aria-hidden="true" />
        <Upload v-else class="mt-0.5 h-5 w-5 shrink-0 text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />

        <div class="min-w-0 text-sm">
          <template v-if="legacy.status.value === 'done'">
            <p class="font-semibold text-black dark:text-[#f7f7f7]">{{ t('import.doneTitle') }}</p>
            <p class="mt-0.5 text-[#33402f] dark:text-emerald-100">{{ doneMessage }}</p>
          </template>
          <template v-else-if="legacy.status.value === 'error'">
            <p class="font-semibold text-black dark:text-[#f7f7f7]">{{ t('import.errorTitle') }}</p>
            <p class="mt-0.5 text-rose-800 dark:text-rose-200">{{ errorMessage(legacy.error.value, t) }}</p>
          </template>
          <template v-else>
            <p class="font-semibold text-black dark:text-[#f7f7f7]">{{ t('import.title') }}</p>
            <p class="mt-0.5 text-[#6b5a50] dark:text-[#b09080]">{{ message }} {{ t('import.keepNote') }}</p>
          </template>
        </div>
      </div>

      <div class="flex shrink-0 gap-2">
        <template v-if="legacy.status.value === 'done'">
          <Button variant="outline" size="sm" class="h-10" @click="legacy.dismiss()">{{ t('import.close') }}</Button>
        </template>
        <template v-else>
          <Button variant="ghost" size="sm" class="h-10" :disabled="legacy.status.value === 'importing'" @click="legacy.dismiss()">
            {{ t('import.later') }}
          </Button>
          <Button size="sm" class="h-10" :disabled="legacy.status.value === 'importing'" @click="startImport">
            <Loader2 v-if="legacy.status.value === 'importing'" class="h-4 w-4 animate-spin" aria-hidden="true" />
            {{
              legacy.status.value === 'importing'
                ? t('import.importing')
                : legacy.status.value === 'error'
                  ? t('import.retry')
                  : t('import.import')
            }}
          </Button>
        </template>
      </div>
    </div>
  </div>
</template>
