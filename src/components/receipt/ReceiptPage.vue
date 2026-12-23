<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { ChevronUp, Settings, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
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
import OrderSavedDialog from '../../features/orders/OrderSavedDialog.vue'
import ReceiptExporter from '../../features/orders/ReceiptExporter.vue'
import { useReceiptHistory } from '../../composables/useReceiptHistory'
import { useReceiptStore } from '../../stores/receiptStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useBusinessInfoStore } from '../../stores/businessInfoStore'
import { useProductsStore } from '../../stores/productsStore'
import { useFocusTrap } from '../../composables/useFocusTrap'
import { useScrollLock } from '../../composables/useScrollLock'
import { parseMoneyToCents } from '../../lib/money'
import { initialStatus, savedCustomerInfo } from '../../lib/orders'
import { linkLinesToProducts } from '../../lib/productSales'
import { formatCurrency } from '../../lib/utils'
import { printedWarrantyTerms, warrantyLength } from '../../lib/warranty'
import { errorMessage } from '../../api/errors'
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
// Makes the PDF and image of saved orders.
const exporter = useTemplateRef('exporter')
const exporting = computed(() => exporter.value?.busy ?? '')

const receiptHistory = useReceiptHistory()
const { addEntry, getUniqueProductNames } = receiptHistory
const productSuggestions = computed(() => getUniqueProductNames())
// A product's warranty follows the last sale of its name (W4).
const warrantyAutoFill = useWarrantyAutoFill({ receipt, lastWarranties: receiptHistory.lastWarranties })

// ── API mode only (receipts saved on the server, plan §5.6) ──────────────────
const session = API_ENABLED ? useSessionStore() : null
const numbering = API_ENABLED ? useNextReceiptNumber(receipt) : null
const serverFlow = API_ENABLED
  ? useServerReceiptFlow({
      receipt,
      settings,
      history: receiptHistory,
      shop: businessInfo,
      notify: showToast,
      t,
    })
  : null
const pendingCount = API_ENABLED ? receiptHistory.pendingCount : computed(() => 0)
const isSyncing = shallowRef(false)

if (API_ENABLED) {
  onMounted(() => receiptHistory.refreshProductNames())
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

function duplicateReceipt(entry) {
  receipt.duplicateFrom(entry)
  numbering?.refresh()
  settings.selectedTemplate = entry.templateType || 'standard'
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
      if (!isSaving.value) isDialogOpen.value = false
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

// ── Creating the order ──────────────────────────────────────────────────────
// Create saves it and downloads nothing. The "Order saved" screen then offers its image and PDF.
const isSaving = shallowRef(false)
const isSavedOpen = shallowRef(false)
// { order, queued, copied, downloaded } of the order just saved.
const saved = shallowRef(null)
const isChangingStatus = shallowRef(false)
const router = useRouter()
const canViewOrder = Boolean(router?.hasRoute('order'))

async function createOrder() {
  if (isSaving.value) return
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

  isSaving.value = true
  try {
    const result = API_ENABLED ? await serverFlow.saveOrder() : saveOrderInBrowser()
    // Refused: the message is on screen, and the form stays as it was.
    if (!result) return

    saved.value = { order: result.entry, queued: result.queued, copied: false, downloaded: false }
    isDialogOpen.value = false
    isSavedOpen.value = true
    receipt.resetForNextOrder()
    if (API_ENABLED) {
      // The products' sales (best sellers, Recent) now count this receipt.
      if (!result.queued) loadProducts()
      numbering.advance({ number: result.entry.receiptNumber, queued: result.queued })
    } else {
      receipt.refreshReceiptNumber()
    }
  } finally {
    isSaving.value = false
  }
}

function saveOrderInBrowser() {
  try {
    const entry = addEntry({
      receiptNumber: receipt.receiptNumber,
      receiptDate: receipt.receiptDate,
      receiptDateElderly: receipt.receiptDateElderly,
      issuedOn: receipt.issuedOn,
      warrantyTerms: printedWarrantyTerms(receipt.products, businessInfo.warrantyTerms),
      // A typed line named like a product counts as its sale (the server does this in API mode).
      products: linkLinesToProducts(receipt.products, productList.items),
      customerInfo: savedCustomerInfo(receipt.customerInfo),
      totals: receipt.totals,
      templateType: settings.selectedTemplate,
      status: initialStatus(receipt.customerInfo),
    })
    return { entry, queued: false }
  } catch {
    showToast({ title: t('toast.saveFailedTitle'), description: t('toast.saveFailedStorage'), type: 'error' })
    return null
  }
}

// Notes what was done with the order on screen, unless another one was saved meanwhile.
function updateSaved(id, changes) {
  if (saved.value?.order.id === id) saved.value = { ...saved.value, ...changes }
}

async function copySavedOrder() {
  const { order } = saved.value
  if (await exporter.value.copyImage(order)) updateSaved(order.id, { copied: true })
}

async function downloadSavedOrder() {
  const { order } = saved.value
  if (await exporter.value.downloadPdf(order)) updateSaved(order.id, { downloaded: true })
}

// "Not picked up yet", and back.
async function setSavedOrderStatus(status) {
  const { order } = saved.value
  isChangingStatus.value = true
  try {
    updateSaved(order.id, { order: await receiptHistory.setStatus(order.id, status) })
  } catch (error) {
    showToast({ title: t('orders.statusFailed'), description: API_ENABLED ? errorMessage(error, t) : t('toast.saveFailedStorage'), type: 'error' })
  } finally {
    isChangingStatus.value = false
  }
}

function viewSavedOrder() {
  router.push({ name: 'order', params: { id: saved.value.order.id } })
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

function openOrders() {
  closeSheet()
  router.push({ name: 'orders' })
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
            :is-saving="isSaving"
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
            @orders="openOrders"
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

    <ReceiptExporter ref="exporter" :notify="showToast" />

    <CustomerInfoDialog
      v-model:open="isDialogOpen"
      v-model:customer-info="receipt.customerInfo"
      :errors="receipt.customerErrors"
      :is-saving="isSaving"
      :final-total="formatCurrency(receipt.finalTotal)"
      @create="createOrder"
      @preview="openReceiptPreview"
    />

    <OrderSavedDialog
      v-model:open="isSavedOpen"
      :order="saved?.order"
      :queued="saved?.queued"
      :copied="saved?.copied"
      :downloaded="saved?.downloaded"
      :busy="exporting"
      :changing-status="isChangingStatus"
      :can-view="canViewOrder"
      @copy-image="copySavedOrder"
      @download-pdf="downloadSavedOrder"
      @set-status="setSavedOrderStatus"
      @view="viewSavedOrder"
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
