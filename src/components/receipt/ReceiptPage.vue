<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { ChevronUp, Settings, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import Button from '../ui/Button.vue'
import Toast from '../ui/Toast.vue'
import KbdBadge from '../ui/KbdBadge.vue'
import PageHeader from '../../layouts/PageHeader.vue'
import ProductPicker from './ProductPicker.vue'
import ReceiptTicket from './ReceiptTicket.vue'
import ProductFormDialog from '../../features/products/ProductFormDialog.vue'
import CustomerInfoDialog from './CustomerInfoDialog.vue'
import BusinessInfoDialog from './BusinessInfoDialog.vue'
import ReceiptPreview from './ReceiptPreview.vue'
import ReceiptPreviewElderly from './ReceiptPreviewElderly.vue'
import ReceiptHistoryPanel from './ReceiptHistoryPanel.vue'
import { usePdfGenerator } from '../../composables/usePdfGenerator'
import { useReceiptHistory } from '../../composables/useReceiptHistory'
import { useReceiptStore } from '../../stores/receiptStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useBusinessInfoStore } from '../../stores/businessInfoStore'
import { useProductsStore } from '../../stores/productsStore'
import { useFocusTrap } from '../../composables/useFocusTrap'
import { useScrollLock } from '../../composables/useScrollLock'
import { parseMoneyToCents } from '../../lib/money'
import { linkLinesToProducts } from '../../lib/productSales'
import { formatCurrency } from '../../lib/utils'
import { printedWarrantyTerms, warrantyLength } from '../../lib/warranty'
import { API_ENABLED } from '../../config'
import { showToast as showAppToast } from '../../composables/useToast'
import { useSessionStore } from '../../stores/sessionStore'
import { useNextReceiptNumber } from '../../features/receipts/useNextReceiptNumber'
import { useServerReceiptFlow } from '../../features/receipts/useServerReceiptFlow'
import { useWarrantyAutoFill } from '../../features/receipts/useWarrantyAutoFill'

const { t } = useI18n()

const receipt = useReceiptStore()
const settings = useSettingsStore()
const businessInfo = useBusinessInfoStore()
const productList = useProductsStore()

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

// ── The product list (picker) ───────────────────────────────────────────────
// With the API on, other devices change the list too: read it again on each visit (the list on
// screen stays meanwhile, and a copy kept on this device paints at once).
function loadProducts() {
  productList.load({ force: API_ENABLED }).catch(() => {})
}
onMounted(loadProducts)

const picker = useTemplateRef('picker')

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

// ── The ticket ──────────────────────────────────────────────────────────────

// On a phone the ticket is a sheet over the picker, opened from the bar at the bottom.
const DESKTOP_QUERY = '(min-width: 1024px)'
const desktopMedia = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(DESKTOP_QUERY) : null
const isDesktop = () => desktopMedia?.matches ?? true
const sheetOpen = shallowRef(false)
const ticketPanel = useTemplateRef('ticketPanel')
// Where the cursor goes when the sheet opens: its title, or the line it was opened for.
let sheetFocusId = null
const { onKeydown: trapSheetTab } = useFocusTrap(ticketPanel, sheetOpen, {
  initialFocus: () => {
    const target = sheetFocusId ? document.getElementById(sheetFocusId) : null
    sheetFocusId = null
    return target ?? ticketPanel.value?.querySelector('#ticket-title') ?? null
  },
})
useScrollLock(sheetOpen)

function closeSheet() {
  sheetOpen.value = false
}

function onDesktopChange(event) {
  if (event.matches) closeSheet()
}
onMounted(() => desktopMedia?.addEventListener?.('change', onDesktopChange))
onBeforeUnmount(() => desktopMedia?.removeEventListener?.('change', onDesktopChange))

const hasContent = computed(() => {
  const info = receipt.customerInfo
  return (
    receipt.products.length > 0 ||
    Boolean(info.customerName.trim() || info.phoneNumber.trim() || info.deliveryAddress.trim() || info.notes.trim())
  )
})

const barSummary = computed(() =>
  receipt.products.length ? t('ticket.items', receipt.totalQuantity) : t('ticket.emptyShort'),
)

// Brings a line into view in the ticket (opening the sheet on a phone), and puts the cursor in it.
async function revealLine(id, { focus = false } = {}) {
  const nameId = `name-${id}`
  if (focus && !isDesktop() && !sheetOpen.value) {
    sheetFocusId = nameId
    sheetOpen.value = true
  }
  await nextTick()
  document.querySelector(`[data-ticket-line="${id}"]`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  if (focus) document.getElementById(nameId)?.focus()
}

// A product tapped in the picker.
function addFromProduct(product) {
  const line = receipt.addFromProduct(product)
  delete receipt.productErrors[line.id]
  if (isDesktop()) revealLine(line.id)
}

// A custom item: a typed line, with the cursor in its name.
function addProduct() {
  const line = receipt.addProduct()
  revealLine(line.id, { focus: true })
}

// Removing a line can be undone, back where it was.
function removeProduct(productId) {
  const index = receipt.products.findIndex((line) => line.id === productId)
  if (index === -1) return
  const line = receipt.products[index]
  receipt.removeProduct(productId)
  showToast(
    {
      title: t('ticket.removedTitle'),
      description: t('ticket.removedDescription', { name: line.name.trim() || t('products.fallbackName') }),
      type: 'success',
      action: {
        label: t('ui.undo'),
        onClick: () => {
          if (receipt.products.some((item) => item.id === line.id)) return
          const products = [...receipt.products]
          products.splice(Math.min(index, products.length), 0, line)
          receipt.products = products
        },
      },
    },
    { duration: 6000 },
  )
}

// Start over: an empty ticket and no customer details, with Undo.
function resetProducts() {
  const previous = JSON.parse(JSON.stringify({ products: receipt.products, customerInfo: receipt.customerInfo }))
  receipt.resetDraft()
  showToast(
    {
      title: t('ticket.clearedTitle'),
      description: t('ticket.clearedDescription'),
      type: 'success',
      action: {
        label: t('ui.undo'),
        onClick: () => {
          receipt.products = previous.products
          receipt.customerInfo = previous.customerInfo
        },
      },
    },
    { duration: 6000 },
  )
}

// Nothing on the ticket yet: say so, and point at the products.
function ticketIsEmpty() {
  if (receipt.products.length) return false
  showToast({ title: t('toast.addProductFirstTitle'), description: t('ticket.emptyDescription'), type: 'error' })
  closeSheet()
  picker.value?.focusSearch()
  return true
}

// ── Saving a custom item to the product list ────────────────────────────────
const productFormOpen = shallowRef(false)
const productFormInitial = shallowRef(null)
const productFormEditing = shallowRef(null)
// The custom line being saved (its id), to link once the product exists.
const savingLineId = shallowRef(null)

function saveLineToProducts(line) {
  savingLineId.value = line.id
  productFormEditing.value = null
  productFormInitial.value = { name: line.name, priceCents: parseMoneyToCents(line.unitPrice) }
  productFormOpen.value = true
}

function openNewProduct() {
  savingLineId.value = null
  productFormEditing.value = null
  productFormInitial.value = null
  productFormOpen.value = true
}

// "Edit it instead" in the form: the product with that name opens in its place.
function openExistingProduct(product) {
  productFormEditing.value = product
}

function onProductSaved(product, { created }) {
  if (savingLineId.value) receipt.linkLine(savingLineId.value, product)
  const linked = Boolean(savingLineId.value)
  savingLineId.value = null
  showToast({
    title: created ? t('productToast.addedTitle') : t('productToast.savedTitle'),
    description: linked ? t('ticket.linkedDescription', { name: product.name }) : t('productToast.addedDescription', { name: product.name }),
    type: 'success',
  })
}

watch(productFormOpen, (open) => {
  if (!open) savingLineId.value = null
})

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
  if (ticketIsEmpty()) return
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
  if (e.key === 'Tab' && sheetOpen.value) {
    // A dialog opened over the sheet (Save to products, the preview, warranty terms) keeps Tab.
    const overSheet = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].some((el) => el !== ticketPanel.value)
    if (!overSheet) trapSheetTab(e)
    return
  }
  if (e.key === 'Escape') {
    if (isPreviewOpen.value) {
      isPreviewOpen.value = false
    } else if (isDialogOpen.value) {
      isDialogOpen.value = false
    } else if (isBusinessInfoOpen.value) {
      isBusinessInfoOpen.value = false
    } else if (sheetOpen.value) {
      closeSheet()
    }
  }
}

onMounted(() => window.addEventListener('keydown', handleGlobalKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleGlobalKeydown))

function continueToCustomerInfo() {
  if (ticketIsEmpty()) return
  warrantyAutoFill.flush()
  if (!receipt.validateProducts(t)) {
    showToast({
      title: t('toast.checkProductsTitle'),
      description: t('toast.checkProductsDescription'),
      type: 'error',
    })
    return
  }

  closeSheet()
  isDialogOpen.value = true
}

function openReceiptPreview() {
  if (ticketIsEmpty()) return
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
      // A typed line named like a product counts as its sale (the server does this in API mode).
      products: linkLinesToProducts(receipt.products, productList.items),
      customerInfo: receipt.customerInfo,
      totals: receipt.totals,
      templateType: settings.selectedTemplate,
    })
    isDialogOpen.value = false
    receipt.refreshReceiptNumber()
    receipt.products = []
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
  receipt.products = []
  // The products' sales (best sellers, Recent) now count this receipt.
  if (!result.queued) loadProducts()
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

function openHistory() {
  closeSheet()
  isHistoryOpen.value = true
}
</script>

<template>
  <main class="min-h-svh bg-[#f7f7f7] px-4 pb-28 pt-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8 lg:pb-6">
    <!-- pb-28: room at the foot for the phone's ticket bar. -->
    <div class="mx-auto flex max-w-7xl flex-col gap-6">
      <PageHeader :title="t('app.title')" :description="t('app.description')">
        <template #actions>
          <Button variant="outline" size="icon" :aria-label="t('businessInfo.title')" @click="openBusinessInfo()">
            <Settings class="h-4 w-4" aria-hidden="true" />
          </Button>
        </template>
      </PageHeader>

      <!-- grid-cols-1: a phone's column may shrink below the category chips' width (they scroll). -->
      <div class="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
        <ProductPicker
          ref="picker"
          @add="addFromProduct"
          @add-custom="addProduct"
          @add-product="openNewProduct"
          @retry="loadProducts"
        />

        <!-- The ticket: the right-hand column on a wide screen, a sheet from the bottom on a phone. -->
        <div v-if="sheetOpen" class="fixed inset-0 z-40 bg-black/50 lg:hidden" aria-hidden="true" @click="closeSheet" />
        <aside
          ref="ticketPanel"
          class="flex-col overflow-hidden border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320] lg:sticky lg:top-6 lg:z-auto lg:flex lg:max-h-[calc(100svh-3rem)] lg:rounded-xl lg:border lg:shadow-sm"
          :class="sheetOpen ? 'fixed inset-x-0 bottom-0 z-50 flex max-h-[90svh] rounded-t-2xl border-t shadow-2xl lg:inset-auto' : 'hidden'"
          :role="sheetOpen ? 'dialog' : undefined"
          :aria-modal="sheetOpen ? 'true' : undefined"
          aria-labelledby="ticket-title"
          data-ticket
        >
          <div v-if="sheetOpen" class="flex justify-center pt-2 lg:hidden" aria-hidden="true">
            <span class="h-1.5 w-10 rounded-full bg-[#eadfce] dark:bg-[#3d2e28]" />
          </div>
          <ReceiptTicket
            :name-suggestions="productSuggestions"
            :auto-filled-ids="warrantyAutoFill.filledIds.value"
            :pending-count="pendingCount"
            :is-syncing="isSyncing"
            :is-copying="isCopying"
            :is-generating="isGenerating"
            :can-edit-shop="canEditShop"
            :has-content="hasContent"
            @add-custom="addProduct"
            @remove-line="removeProduct"
            @apply-warranty="applyWarrantyToAll"
            @name-picked="warrantyAutoFill.pick"
            @name-blur="warrantyAutoFill.settle"
            @save-to-products="saveLineToProducts"
            @start-over="resetProducts"
            @preview="openReceiptPreview"
            @copy-image="copyReceiptImage"
            @history="openHistory"
            @continue="continueToCustomerInfo"
            @sync="syncPendingReceipts"
            @add-terms="openBusinessInfo('warrantyTerms')"
            @close="closeSheet"
          />
        </aside>
      </div>
    </div>

    <!-- Phone: what's on the ticket, and the way to it. -->
    <div
      class="fixed inset-x-0 bottom-0 z-30 border-t border-[#eadfce] bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-6px_18px_rgba(133,72,54,0.08)] backdrop-blur dark:border-[#3d2e28] dark:bg-[#252320]/95 lg:hidden"
      data-ticket-bar
    >
      <div class="mx-auto flex max-w-7xl items-center gap-3">
        <div class="min-w-0 flex-1" aria-live="polite">
          <p class="truncate text-xs font-medium text-[#6b5a50] dark:text-[#b09080]">{{ barSummary }}</p>
          <p class="text-lg font-bold tabular-nums text-black dark:text-[#f7f7f7]">{{ formatCurrency(receipt.finalTotal) }}</p>
        </div>
        <div class="text-sm font-semibold">
          <Button class="h-11 px-5" :aria-expanded="sheetOpen" data-view-ticket @click="sheetOpen = true">
            {{ t('ticket.view') }}
            <ChevronUp class="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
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

    <!-- "Save to products" from a custom item, or "Add product" while the list is empty. Hiding
         and restoring stay on the Products screen. -->
    <ProductFormDialog
      v-model:open="productFormOpen"
      :product="productFormEditing"
      :initial="productFormInitial"
      :can-hide="false"
      @saved="onProductSaved"
      @open-product="openExistingProduct"
    />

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
