<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { CloudUpload, Copy, Eye, FileDown, History, Loader2, Moon, PackageCheck, ReceiptText, Settings, Sun, Truck, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import Button from '../ui/Button.vue'
import Card from '../ui/Card.vue'
import Input from '../ui/Input.vue'
import Separator from '../ui/Separator.vue'
import Toast from '../ui/Toast.vue'
import KbdBadge from '../ui/KbdBadge.vue'
import AppLanguageSwitcher from './AppLanguageSwitcher.vue'
import ProductTable from './ProductTable.vue'
import CustomerInfoDialog from './CustomerInfoDialog.vue'
import BusinessInfoDialog from './BusinessInfoDialog.vue'
import ReceiptPreview from './ReceiptPreview.vue'
import ReceiptPreviewElderly from './ReceiptPreviewElderly.vue'
import ReceiptHistoryPanel from './ReceiptHistoryPanel.vue'
import { usePdfGenerator } from '../../composables/usePdfGenerator'
import { useReceiptHistory } from '../../composables/useReceiptHistory'
import { createProduct, useReceiptStore } from '../../stores/receiptStore'
import { useSettingsStore, PAPER_PRESETS } from '../../stores/settingsStore'
import { useBusinessInfoStore } from '../../stores/businessInfoStore'
import { formatCurrency } from '../../lib/utils'
import { printedWarrantyTerms, warrantyLength } from '../../lib/warranty'
import { API_ENABLED } from '../../config'
import { showToast as showAppToast } from '../../composables/useToast'
import { useSessionStore } from '../../stores/sessionStore'
import { useNextReceiptNumber } from '../../features/receipts/useNextReceiptNumber'
import { useServerReceiptFlow } from '../../features/receipts/useServerReceiptFlow'
import { useWarrantyAutoFill } from '../../features/receipts/useWarrantyAutoFill'
import appLogo from '@/assets/receipt-generator.png'

const { t } = useI18n()

const receipt = useReceiptStore()
const settings = useSettingsStore()
const businessInfo = useBusinessInfoStore()

const isDialogOpen = shallowRef(false)
const isPreviewOpen = shallowRef(false)
const isBusinessInfoOpen = shallowRef(false)
// Which Business info field to put the cursor in when it opens ('' for none).
const businessInfoFocus = shallowRef('')

function openBusinessInfo(focus = '') {
  businessInfoFocus.value = focus
  isBusinessInfoOpen.value = true
}

// Only the owner edits shop info in API mode (staff see it read-only).
const canEditShop = computed(() => !API_ENABLED || session.can('shop.update'))
const toast = shallowRef(null)
const receiptElement = useTemplateRef('receiptElement')

const { isGenerating, isCopying, generatePdf, copyAsImage } = usePdfGenerator()
const receiptHistory = useReceiptHistory()
const { history, addEntry, deleteEntry, getUniqueProductNames } = receiptHistory
const isHistoryOpen = shallowRef(false)
const productSuggestions = computed(() => getUniqueProductNames())
// A product's warranty follows the last sale of its name (W4).
const warrantyAutoFill = useWarrantyAutoFill({ receipt, lastWarranties: receiptHistory.lastWarranties })

// ── API mode only (receipts saved on the server, plan §5.6) ──────────────────
const entryElement = useTemplateRef('entryElement')
const session = API_ENABLED ? useSessionStore() : null
const numbering = API_ENABLED ? useNextReceiptNumber(receipt) : null
const serverFlow = API_ENABLED
  ? useServerReceiptFlow({
      receipt,
      settings,
      history: receiptHistory,
      pdf: { generatePdf, copyAsImage },
      getPaperConfig,
      receiptElement,
      entryElement,
      shop: businessInfo,
      notify: showToast,
      t,
    })
  : null
const renderEntry = serverFlow?.renderEntry ?? shallowRef(null)
const pendingCount = API_ENABLED ? receiptHistory.pendingCount : computed(() => 0)
const isSyncing = shallowRef(false)

const historyPanelProps = computed(() =>
  API_ENABLED
    ? {
        remote: true,
        status: receiptHistory.status.value,
        hasMore: receiptHistory.hasMore.value,
        loadingMore: receiptHistory.isLoadingMore.value,
        search: receiptHistory.search.value,
        canDelete: session.can('records.delete'),
        busy: isGenerating.value || isCopying.value,
      }
    : {},
)

if (API_ENABLED) {
  onMounted(() => receiptHistory.refreshProductNames())
  watch(isHistoryOpen, (open) => {
    if (open) receiptHistory.refresh().catch(() => {})
  })
}

const paperSizeOptions = ['a4', 'a5', 'a6', 'custom']

const summaryCards = computed(() => [
  {
    label: t('summary.products'),
    value: receipt.products.length,
    detail: t('summary.units', { count: receipt.totalQuantity }),
    icon: PackageCheck,
  },
  {
    label: t('summary.subtotal'),
    value: formatCurrency(receipt.subtotal),
    detail: t('summary.beforeDelivery'),
    icon: ReceiptText,
  },
  {
    label: t('summary.finalTotal'),
    value: formatCurrency(receipt.finalTotal),
    detail: receipt.fixedTotal === null ? t('summary.calculatedTotal') : t('summary.fixedOverride'),
    icon: Truck,
  },
])

function showToast(nextToast, { duration = 3000 } = {}) {
  // API mode has one app-wide toast (below the top bar), so the two never overlap.
  if (API_ENABLED) {
    showAppToast(nextToast, { duration })
    return
  }

  toast.value = nextToast
  window.setTimeout(() => {
    if (toast.value === nextToast) toast.value = null
  }, duration)
}

function addProduct() {
  receipt.addProduct()
  showToast({ title: t('toast.productAddedTitle'), description: t('toast.productAddedDescription'), type: 'success' })
}

function updateProduct(updatedProduct) {
  receipt.updateProduct(updatedProduct)
}

function removeProduct(productId) {
  if (receipt.products.length === 1) return
  receipt.removeProduct(productId)
  showToast({ title: t('toast.productRemovedTitle'), description: t('toast.productRemovedDescription'), type: 'success' })
}

function resetProducts() {
  receipt.resetDraft()
}

function reorderProducts(payload) {
  receipt.reorderProducts(payload)
}

// "Apply to all products" from one product's warranty, with Undo.
function applyWarrantyToAll(warranty) {
  const previous = receipt.applyWarrantyToAll(warranty)
  if (!previous) return
  showToast(
    {
      title: t('warranty.appliedTitle', { count: receipt.products.length }),
      description: t('warranty.appliedDescription', { length: warrantyLength(t, warranty) }),
      type: 'success',
      action: { label: t('ui.undo'), onClick: () => receipt.restoreWarranties(previous) },
    },
    { duration: 6000 },
  )
}

// copyAsImage falls back to the share sheet or a download when the browser can't copy images.
// 'cancelled' (user closed the share sheet) has no entry, so no toast is shown.
const COPY_RESULT_MESSAGES = {
  copied: { title: 'toast.imageCopiedTitle', description: 'toast.imageCopiedDescription' },
  shared: { title: 'toast.imageSharedTitle', description: 'toast.imageSharedDescription' },
  downloaded: { title: 'toast.imageDownloadedTitle', description: 'toast.imageDownloadedDescription' },
}

function getPaperConfig() {
  return {
    widthMm: settings.paperSize.widthMm,
    heightMm: settings.paperSize.heightMm,
    widthPx: settings.receiptWidthPx,
  }
}

async function copyReceiptImage() {
  warrantyAutoFill.flush()
  receipt.refreshReceiptDate()
  const productsValid = receipt.validateProducts(t)
  const customerValid = receipt.validateCustomerInfo(t)

  if (!productsValid || !customerValid) {
    showToast({
      title: t('toast.incompleteTitle'),
      description: t('toast.incompleteDescription'),
      type: 'error',
    })
    return
  }

  try {
    await nextTick()
    const result = await copyAsImage(receiptElement.value, settings.selectedTemplate, getPaperConfig(), {
      filename: receipt.receiptNumber,
    })
    const messages = COPY_RESULT_MESSAGES[result]
    if (messages) {
      showToast({ title: t(messages.title), description: t(messages.description), type: 'success' })
    }
  } catch {
    showToast({
      title: t('toast.copyFailedTitle'),
      description: t('toast.copyFailedDescription'),
      type: 'error',
    })
  }
}

function duplicateReceipt(entry) {
  receipt.duplicateFrom(entry)
  numbering?.refresh()
  settings.selectedTemplate = entry.templateType || 'standard'
  isHistoryOpen.value = false
  showToast({
    title: t('toast.duplicatedTitle'),
    description: t('toast.duplicatedDescription'),
    type: 'success',
  })
}

function handleGlobalKeydown(e) {
  if (e.ctrlKey && e.shiftKey && e.key === 'Enter') {
    e.preventDefault()
    addProduct()
    return
  }
  if (e.key === 'Escape') {
    if (isPreviewOpen.value) {
      isPreviewOpen.value = false
    } else if (isDialogOpen.value) {
      isDialogOpen.value = false
    } else if (isBusinessInfoOpen.value) {
      isBusinessInfoOpen.value = false
    }
  }
}

onMounted(() => window.addEventListener('keydown', handleGlobalKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleGlobalKeydown))

function continueToCustomerInfo() {
  warrantyAutoFill.flush()
  if (!receipt.validateProducts(t)) {
    showToast({
      title: t('toast.checkProductsTitle'),
      description: t('toast.checkProductsDescription'),
      type: 'error',
    })
    return
  }

  isDialogOpen.value = true
}

function openReceiptPreview() {
  warrantyAutoFill.flush()
  receipt.refreshReceiptDate()
  isPreviewOpen.value = true
}

async function createPdf() {
  warrantyAutoFill.flush()
  receipt.refreshReceiptDate()
  const productsValid = receipt.validateProducts(t)
  const customerValid = receipt.validateCustomerInfo(t)

  if (!productsValid || !customerValid) {
    showToast({
      title: t('toast.incompleteTitle'),
      description: t('toast.incompleteDescription'),
      type: 'error',
    })
    return
  }

  // From here the receipt is made as it stands: auto-fill changes nothing while it's saved.
  warrantyAutoFill.finish()

  if (API_ENABLED) {
    await createPdfOnServer()
    return
  }

  try {
    await nextTick()
    await generatePdf(receiptElement.value, receipt.receiptNumber, settings.selectedTemplate, getPaperConfig())
    addEntry({
      receiptNumber: receipt.receiptNumber,
      receiptDate: receipt.receiptDate,
      issuedOn: receipt.issuedOn,
      warrantyTerms: printedWarrantyTerms(receipt.products, businessInfo.warrantyTerms),
      products: receipt.products,
      customerInfo: receipt.customerInfo,
      totals: receipt.totals,
      templateType: settings.selectedTemplate,
    })
    isDialogOpen.value = false
    receipt.refreshReceiptNumber()
    receipt.products = [createProduct()]
    showToast({
      title: t('toast.exportedTitle'),
      description: t('toast.exportedDescription'),
      type: 'success',
    })
  } catch (error) {
    showToast({
      title: t('toast.failedTitle'),
      description: error instanceof Error ? error.message : t('toast.failedDescription'),
      type: 'error',
    })
  }
}

// API mode: save first (the server assigns the number), then make the PDF, then reset like the
// browser-only flow does.
async function createPdfOnServer() {
  const result = await serverFlow.saveAndExport()
  if (!result) return

  isDialogOpen.value = false
  receipt.products = [createProduct()]
  await numbering.advance({ number: result.entry.receiptNumber, queued: result.queued })

  if (result.pdfFailed) {
    showToast(
      { type: 'error', title: t('toast.pdfAfterSaveFailedTitle'), description: t('toast.pdfAfterSaveFailedDescription') },
      { duration: 6000 },
    )
  } else if (result.queued) {
    showToast(
      { type: 'info', title: t('toast.savedOfflineTitle'), description: t('toast.savedOfflineDescription') },
      { duration: 6000 },
    )
  } else {
    showToast({ title: t('toast.exportedTitle'), description: t('toast.exportedDescription'), type: 'success' })
  }
}

function deleteHistoryEntry(id) {
  if (API_ENABLED) {
    serverFlow.deleteEntry(id)
    return
  }
  deleteEntry(id)
}

function downloadHistoryPdf(entry) {
  serverFlow?.downloadEntryPdf(entry)
}

async function copyHistoryImage(entry) {
  if (!serverFlow) return
  try {
    const messages = COPY_RESULT_MESSAGES[await serverFlow.copyEntryImage(entry)]
    if (messages) showToast({ title: t(messages.title), description: t(messages.description), type: 'success' })
  } catch {
    showToast({ title: t('toast.copyFailedTitle'), description: t('toast.copyFailedDescription'), type: 'error' })
  }
}

function searchHistory(term) {
  receiptHistory.setSearch?.(term).catch(() => {})
}

function loadMoreHistory() {
  receiptHistory.loadMore?.().catch(() => {
    showToast({ type: 'error', title: t('history.loadFailed') })
  })
}

// Sends receipts saved on this device while offline (also retries ones the server refused).
async function syncPendingReceipts() {
  if (!API_ENABLED || isSyncing.value) return
  isSyncing.value = true
  try {
    const synced = await receiptHistory.syncOutbox({ includeFailed: true })
    if (synced > 0) {
      showToast({ type: 'success', title: t('sync.syncedTitle'), description: t('sync.syncedDescription', synced) })
    } else if (pendingCount.value > 0) {
      showToast({ type: 'info', title: t('sync.notYetTitle'), description: t('sync.notYetDescription') })
    }
  } catch {
    showToast({ type: 'info', title: t('sync.notYetTitle'), description: t('sync.notYetDescription') })
  } finally {
    isSyncing.value = false
  }
}

function handleCustomWidth(event) {
  const val = Number(event.target.value)
  if (val > 0) settings.setCustomSize(val, settings.paperSize.heightMm)
}

function handleCustomHeight(event) {
  const val = Number(event.target.value)
  if (val > 0) settings.setCustomSize(settings.paperSize.widthMm, val)
}
</script>

<template>
  <main class="min-h-svh bg-[#f7f7f7] px-4 py-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8">
    <div class="mx-auto flex max-w-7xl flex-col gap-6">
      <header class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div class="flex items-start gap-4">
          <img :src="appLogo" alt="Receipt PDF Creator" class="h-12 w-12 rounded-lg sm:h-14 sm:w-14" />
          <div>
            <h1 class="text-3xl font-semibold text-[#854836] sm:text-4xl text-shadow">{{ t('app.title') }}</h1>
            <p class="mt-3 max-w-2xl text-sm text-[#6b5a50] dark:text-[#b09080] sm:text-base">
              {{ t('app.description') }}
            </p>
          </div>
        </div>
        <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
          <Button variant="outline" size="icon" :aria-label="t('businessInfo.title')" @click="openBusinessInfo()">
            <Settings class="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button variant="outline" size="icon" :aria-label="settings.isDark ? 'Switch to light mode' : 'Switch to dark mode'" @click="settings.toggleDark()">
            <Sun v-if="settings.isDark" class="h-4 w-4" aria-hidden="true" />
            <Moon v-else class="h-4 w-4" aria-hidden="true" />
          </Button>
          <AppLanguageSwitcher />
        </div>
      </header>

      <section class="grid gap-4 lg:grid-cols-3">
        <Card v-for="card in summaryCards" :key="card.label" class="p-5">
          <div class="flex items-center justify-between gap-4">
            <div>
              <p class="text-sm font-medium text-[#6b5a50] dark:text-[#b09080]">{{ card.label }}</p>
              <p class="mt-2 text-2xl font-semibold text-black dark:text-[#f7f7f7]">{{ card.value }}</p>
              <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ card.detail }}</p>
            </div>
            <div class="flex h-11 w-11 items-center justify-center rounded-md bg-[#fff8ed] text-[#854836] dark:bg-[#2a1f15]">
              <component :is="card.icon" class="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
        </Card>
      </section>

      <div class="grid gap-6 xl:grid-cols-[1fr_420px]">
        <Card class="p-4 sm:p-6">
          <ProductTable
            :products="receipt.products"
            :errors="receipt.productErrors"
            :product-suggestions="productSuggestions"
            :issued-on="receipt.issuedOn"
            :auto-filled-ids="warrantyAutoFill.filledIds.value"
            @add-product="addProduct"
            @update-product="updateProduct"
            @remove-product="removeProduct"
            @reset-product="resetProducts"
            @reorder-product="reorderProducts"
            @apply-warranty="applyWarrantyToAll"
            @name-picked="warrantyAutoFill.pick"
            @name-blur="warrantyAutoFill.settle"
          />
        </Card>

        <Card class="p-4 sm:p-6">
          <!-- Template selector -->
          <div class="mb-5">
            <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-[#854836]">{{ t('template.label') }}</p>
            <div class="flex gap-1 rounded-lg border border-[#eadfce] bg-[#faf9f7] p-1 dark:border-[#3d2e28] dark:bg-[#1e1b18]">
              <button
                class="flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
                :class="settings.selectedTemplate === 'standard'
                  ? 'bg-[#ffb22c] text-black shadow-sm'
                  : 'text-[#6b5a50] hover:text-black dark:text-[#b09080] dark:hover:text-[#f7f7f7]'"
                @click="settings.selectedTemplate = 'standard'"
              >
                {{ t('template.standard') }}
              </button>
              <button
                class="flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
                :class="settings.selectedTemplate === 'elderly'
                  ? 'bg-[#ffb22c] text-black shadow-sm'
                  : 'text-[#6b5a50] hover:text-black dark:text-[#b09080] dark:hover:text-[#f7f7f7]'"
                @click="settings.selectedTemplate = 'elderly'"
              >
                {{ t('template.elderly') }}
              </button>
            </div>
          </div>

          <!-- Paper size selector -->
          <div class="mb-5">
            <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-[#854836]">{{ t('paperSize.label') }}</p>
            <div class="flex gap-1 rounded-lg border border-[#eadfce] bg-[#faf9f7] p-1 dark:border-[#3d2e28] dark:bg-[#1e1b18]">
              <button
                v-for="size in paperSizeOptions"
                :key="size"
                class="flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
                :class="settings.paperSize.preset === size
                  ? 'bg-[#ffb22c] text-black shadow-sm'
                  : 'text-[#6b5a50] hover:text-black dark:text-[#b09080] dark:hover:text-[#f7f7f7]'"
                @click="size === 'custom' ? settings.setCustomSize(settings.paperSize.widthMm, settings.paperSize.heightMm) : settings.setPaperSize(size)"
              >
                {{ t(`paperSize.${size}`) }}
              </button>
            </div>
            <div v-if="settings.paperSize.preset === 'custom'" class="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label class="mb-1 block text-xs font-medium text-[#6b5a50] dark:text-[#b09080]" for="paper-width">{{ t('paperSize.width') }}</label>
                <Input
                  id="paper-width"
                  type="number"
                  inputmode="numeric"
                  :model-value="settings.paperSize.widthMm"
                  @change="handleCustomWidth"
                />
              </div>
              <div>
                <label class="mb-1 block text-xs font-medium text-[#6b5a50] dark:text-[#b09080]" for="paper-height">{{ t('paperSize.height') }}</label>
                <Input
                  id="paper-height"
                  type="number"
                  inputmode="numeric"
                  :model-value="settings.paperSize.heightMm"
                  @change="handleCustomHeight"
                />
              </div>
            </div>
          </div>

          <div class="flex items-center justify-between">
            <div>
              <h2 class="text-lg font-semibold text-black dark:text-[#f7f7f7]">{{ t('summary.receiptSummary') }}</h2>
              <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ receipt.receiptNumber }}</p>
            </div>
            <span class="rounded-md bg-[#fff8ed] px-3 py-1 text-sm font-medium text-[#854836] dark:bg-[#2a1f15]">{{ t('app.draftSaved') }}</span>
          </div>

          <button
            v-if="pendingCount > 0"
            type="button"
            class="mt-4 flex w-full items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2.5 text-left text-sm font-medium text-orange-900 transition-colors hover:bg-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:opacity-60 dark:border-orange-900/60 dark:bg-orange-900/20 dark:text-orange-200"
            :disabled="isSyncing"
            @click="syncPendingReceipts"
          >
            <Loader2 v-if="isSyncing" class="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
            <CloudUpload v-else class="h-4 w-4 shrink-0" aria-hidden="true" />
            <span class="min-w-0 flex-1">{{ t('sync.pending', pendingCount) }}</span>
            <span class="shrink-0 underline underline-offset-2">{{ t('sync.now') }}</span>
          </button>

          <Separator class="my-5" />

          <div class="space-y-3 text-sm">
            <div class="flex justify-between gap-4 text-[#6b5a50] dark:text-[#b09080]">
              <span>{{ t('summary.subtotal') }}</span>
              <span class="font-medium text-black dark:text-[#f7f7f7]">{{ formatCurrency(receipt.subtotal) }}</span>
            </div>
            <div class="flex justify-between gap-4 text-[#6b5a50] dark:text-[#b09080]">
              <span>{{ t('summary.deliveryFee') }}</span>
              <span class="font-medium text-black dark:text-[#f7f7f7]">{{ formatCurrency(receipt.deliveryFee) }}</span>
            </div>
            <div class="flex justify-between gap-4 text-[#6b5a50] dark:text-[#b09080]">
              <span>{{ t('summary.discount') }}</span>
              <span class="font-medium text-black dark:text-[#f7f7f7]">{{ formatCurrency(receipt.discount) }}</span>
            </div>
            <Separator />
            <div class="flex items-center justify-between gap-4 text-lg font-bold text-black dark:text-[#f7f7f7]">
              <span>{{ t('summary.finalTotal') }}</span>
              <span>{{ formatCurrency(receipt.finalTotal) }}</span>
            </div>
          </div>

          <div class="mt-6 rounded-lg border border-[#eadfce] bg-[#faf9f7] p-4 dark:border-[#3d2e28] dark:bg-[#1e1b18]">
            <h3 class="text-sm font-semibold text-black dark:text-[#f7f7f7]">{{ t('summary.previewData') }}</h3>
            <dl class="mt-3 space-y-2 text-sm text-[#6b5a50] dark:text-[#b09080]">
              <div class="flex justify-between gap-4">
                <dt>{{ t('summary.receiptDate') }}</dt>
                <dd class="font-medium text-black dark:text-[#f7f7f7]">{{ receipt.receiptDate }}</dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt>{{ t('summary.products') }}</dt>
                <dd class="font-medium text-black dark:text-[#f7f7f7]">{{ receipt.products.length }}</dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt>{{ t('summary.totalUnits') }}</dt>
                <dd class="font-medium text-black dark:text-[#f7f7f7]">{{ receipt.totalQuantity }}</dd>
              </div>
              <div v-if="receipt.warrantyCount" class="flex justify-between gap-4">
                <dt>{{ t('summary.warranty') }}</dt>
                <dd class="font-medium text-black dark:text-[#f7f7f7]">{{ t('summary.warrantyCount', { count: receipt.warrantyCount, total: receipt.products.length }) }}</dd>
              </div>
              <!-- Whether the shop's warranty conditions print, with a way to add them. -->
              <div v-if="receipt.warrantyCount" class="flex items-center justify-between gap-4">
                <dt>{{ t('summary.warrantyTerms') }}</dt>
                <dd v-if="businessInfo.warrantyTerms.trim()" class="font-medium text-black dark:text-[#f7f7f7]">{{ t('summary.warrantyTermsPrinted') }}</dd>
                <!-- The weight sits here: style.css resets a button's font (see the Tailwind layer note). -->
                <dd v-else-if="canEditShop" class="font-semibold">
                  <button
                    type="button"
                    class="rounded text-[#854836] underline decoration-[#ffb22c] decoration-2 underline-offset-4 outline-none hover:text-black focus-visible:ring-2 focus-visible:ring-[#ffb22c] dark:text-[#f0c27a] dark:hover:text-white"
                    :aria-label="t('summary.warrantyTermsAddLabel')"
                    @click="openBusinessInfo('warrantyTerms')"
                  >
                    {{ t('summary.warrantyTermsAdd') }}
                  </button>
                </dd>
                <dd v-else class="font-medium text-black dark:text-[#f7f7f7]">{{ t('summary.warrantyTermsNone') }}</dd>
              </div>
            </dl>
          </div>

          <div class="mt-6 grid gap-3">
            <Button variant="outline" class="w-full" @click="openReceiptPreview">
              <Eye class="h-4 w-4" aria-hidden="true" />
              {{ t('app.preview') }}
            </Button>
            <Button variant="outline" class="w-full" :disabled="isCopying" @click="copyReceiptImage">
              <Loader2 v-if="isCopying" class="h-4 w-4 animate-spin" aria-hidden="true" />
              <Copy v-else class="h-4 w-4" aria-hidden="true" />
              {{ t('dialog.copyImage') }}
            </Button>
            <Button variant="outline" class="w-full" @click="isHistoryOpen = true">
              <History class="h-4 w-4" aria-hidden="true" />
              {{ t('history.title') }}
            </Button>
            <Button class="w-full" :disabled="isGenerating" @click="continueToCustomerInfo">
              {{ t('app.continue') }}
            </Button>
          </div>
        </Card>
      </div>
    </div>

    <div class="pointer-events-none fixed left-[-10000px] top-0" aria-hidden="true">
      <div ref="receiptElement">
        <ReceiptPreview
          v-if="settings.selectedTemplate === 'standard'"
          :products="receipt.products"
          :customer-info="receipt.customerInfo"
          :totals="receipt.totals"
          :receipt-number="receipt.receiptNumber"
          :receipt-date="receipt.receiptDate"
          :issued-on="receipt.issuedOn"
          :warranty-terms="businessInfo.warrantyTerms"
          :receipt-width="settings.receiptWidthPx"
        />
        <ReceiptPreviewElderly
          v-else
          :products="receipt.products"
          :customer-info="receipt.customerInfo"
          :totals="receipt.totals"
          :receipt-number="receipt.receiptNumber"
          :receipt-date="receipt.receiptDateElderly"
          :issued-on="receipt.issuedOn"
          :warranty-terms="businessInfo.warrantyTerms"
          :receipt-width="settings.receiptWidthPx"
        />
      </div>
    </div>

    <!-- API mode: a past receipt is rendered here to download its PDF or copy it again. -->
    <div v-if="API_ENABLED" class="pointer-events-none fixed left-[-10000px] top-0" aria-hidden="true">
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

    <CustomerInfoDialog
      v-model:open="isDialogOpen"
      v-model:customer-info="receipt.customerInfo"
      :errors="receipt.customerErrors"
      :is-generating="isGenerating"
      :is-copying="isCopying"
      :final-total="formatCurrency(receipt.finalTotal)"
      @create-pdf="createPdf"
      @preview="openReceiptPreview"
      @copy-image="copyReceiptImage"
    />

    <BusinessInfoDialog v-model:open="isBusinessInfoOpen" :focus="businessInfoFocus" />

    <ReceiptHistoryPanel
      v-model:open="isHistoryOpen"
      :history="history"
      v-bind="historyPanelProps"
      @duplicate="duplicateReceipt"
      @delete="deleteHistoryEntry"
      @search="searchHistory"
      @load-more="loadMoreHistory"
      @download-pdf="downloadHistoryPdf"
      @copy-image="copyHistoryImage"
      @retry-sync="syncPendingReceipts"
    />

    <Teleport to="body">
      <div
        v-if="isPreviewOpen"
        class="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-preview-title"
      >
        <div class="flex max-h-[92svh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl dark:bg-[#252320]">
          <div class="flex items-start justify-between gap-4 border-b border-[#eadfce] p-5 dark:border-[#3d2e28]">
            <div>
              <h2 id="receipt-preview-title" class="text-lg font-semibold text-black dark:text-[#f7f7f7]">{{ t('app.previewTitle') }}</h2>
              <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('app.previewDescription') }}</p>
            </div>
            <div class="flex items-center gap-2">
              <KbdBadge keys="Esc" />
              <Button variant="ghost" size="icon" :aria-label="t('app.closePreview')" @click="isPreviewOpen = false">
                <X class="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
          <div class="overflow-auto bg-[#f7f7f7] p-4 dark:bg-[#1c1a17]">
            <div class="mx-auto w-fit origin-top scale-[0.72] sm:scale-90 lg:scale-100">
              <ReceiptPreview
                v-if="settings.selectedTemplate === 'standard'"
                :products="receipt.products"
                :customer-info="receipt.customerInfo"
                :totals="receipt.totals"
                :receipt-number="receipt.receiptNumber"
                :receipt-date="receipt.receiptDate"
                :issued-on="receipt.issuedOn"
                :warranty-terms="businessInfo.warrantyTerms"
                :receipt-width="settings.receiptWidthPx"
              />
              <ReceiptPreviewElderly
                v-else
                :products="receipt.products"
                :customer-info="receipt.customerInfo"
                :totals="receipt.totals"
                :receipt-number="receipt.receiptNumber"
                :receipt-date="receipt.receiptDateElderly"
                :issued-on="receipt.issuedOn"
                :warranty-terms="businessInfo.warrantyTerms"
                :receipt-width="settings.receiptWidthPx"
              />
            </div>
          </div>
        </div>
      </div>
    </Teleport>

    <Toast :toast="toast" @dismiss="toast = null" />
  </main>
</template>
