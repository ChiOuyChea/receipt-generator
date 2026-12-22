<script>
// Back from the receipt screen, the list opens as it was left.
const FRESH_VIEW = { search: '', category: '', sort: 'mostSold', showHidden: false, needsPhoto: false, page: 1 }
const lastView = { ...FRESH_VIEW }

export function resetProductsViewForTests() {
  Object.assign(lastView, FRESH_VIEW)
}
</script>

<script setup>
import { computed, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, AlertTriangle, Camera, CloudOff, History, ImageOff, Package, Plus, Search, ShieldCheck } from 'lucide-vue-next'
import Badge from '../../components/ui/Badge.vue'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import KbdBadge from '../../components/ui/KbdBadge.vue'
import Pagination from '../../components/ui/Pagination.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import Toast from '../../components/ui/Toast.vue'
import PageHeader from '../../layouts/PageHeader.vue'
import ProductThumb from './ProductThumb.vue'
import ProductFormDialog from './ProductFormDialog.vue'
import ImportProductsDialog from './ImportProductsDialog.vue'
import { API_ENABLED } from '../../config'
import { formatCents } from '../../lib/money'
import { PRODUCT_SORTS, matchesProductSearch, productSaveError, sortProducts } from '../../lib/products'
import { salesOf, sortBySales } from '../../lib/productSales'
import { formatSaleDay } from '../../lib/time'
import { photosArePersistent } from '../../lib/photoDb'
import { warrantyLength } from '../../lib/warranty'
import { useToast } from '../../composables/useToast'
import { useProductsStore } from '../../stores/productsStore'
import { useSessionStore } from '../../stores/sessionStore'

// Products: what the shop sells, to tap onto receipts instead of typing names. Search (`/`),
// filter by category or "Needs photo", sort (most sold first), add and edit (with a photo), hide
// and restore, import from past receipts. Each product shows how many sold and its last sale.
// With the API on, everyone adds and edits; only the owner hides and restores (products.hide).

const { t, locale } = useI18n()
const store = useProductsStore()
const session = useSessionStore()
const { toast, showToast, dismissToast } = useToast()

const canHide = computed(() => !API_ENABLED || session.can('products.hide'))

const search = shallowRef(lastView.search)
const category = shallowRef(lastView.category)
const sort = shallowRef(PRODUCT_SORTS.includes(lastView.sort) ? lastView.sort : 'mostSold')
const showHidden = shallowRef(lastView.showHidden)
const needsPhoto = shallowRef(lastView.needsPhoto)
const page = shallowRef(lastView.page)
const searchInput = useTemplateRef('searchInput')

const PER_PAGE = 30

watch([search, category, sort, showHidden, needsPhoto, page], ([nextSearch, nextCategory, nextSort, nextShowHidden, nextNeedsPhoto, nextPage]) => {
  Object.assign(lastView, { search: nextSearch, category: nextCategory, sort: nextSort, showHidden: nextShowHidden, needsPhoto: nextNeedsPhoto, page: nextPage })
})
// A new search, filter or sort starts from the first page.
watch([search, category, sort, showHidden, needsPhoto], () => (page.value = 1))

// Photos kept only until the window closes (a private window): say so once there's a reason to.
const photosAtRisk = shallowRef(false)

onMounted(() => {
  // With the API on, other devices change the list too: read it again on each visit (the list on
  // screen stays meanwhile).
  store.load({ force: API_ENABLED }).catch(() => {})
  if (!API_ENABLED) photosArePersistent().then((persistent) => (photosAtRisk.value = !persistent))
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

function onKeydown(event) {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName) || event.target?.isContentEditable
  if (typing || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('[role="dialog"]')) return
  if (event.key === '/') {
    event.preventDefault()
    searchInput.value?.focus()
  }
}

const hasProducts = computed(() => store.items.length > 0)

const categoryFilters = computed(() => [
  { value: '', label: t('productsPage.all'), count: store.onSale.length },
  ...store.categories.map((item) => ({ value: item.name, label: item.name, count: item.count })),
])

// A category that's gone (its last product was moved or hidden) stops filtering.
watch(
  () => store.categories,
  (categories) => {
    if (category.value && !categories.some((item) => item.name === category.value)) category.value = ''
  },
)

// With no hidden products left, the "Show hidden" box goes and so does its effect.
watch(
  () => store.hiddenCount,
  (count) => {
    if (!count) showHidden.value = false
  },
)

const filtered = computed(() => {
  const pool = showHidden.value ? store.items : store.onSale
  const wanted = category.value.toLocaleLowerCase()
  const matching = pool.filter(
    (product) =>
      (!wanted || product.category.toLocaleLowerCase() === wanted) &&
      (!needsPhoto.value || !product.hasPhoto) &&
      matchesProductSearch(product, search.value),
  )
  return ['mostSold', 'lastSale'].includes(sort.value) ? sortBySales(matching, sort.value, store.sales) : sortProducts(matching, sort.value)
})

const lastPage = computed(() => Math.max(1, Math.ceil(filtered.value.length / PER_PAGE)))
// Fewer products than before (a filter, an import elsewhere): stay on a page that exists.
watch(lastPage, (last) => {
  if (page.value > last) page.value = last
})
const pageStart = computed(() => (Math.min(page.value, lastPage.value) - 1) * PER_PAGE)
const shown = computed(() => filtered.value.slice(pageStart.value, pageStart.value + PER_PAGE))

function goToPage(next) {
  page.value = next
  document.querySelector('[data-products-list]')?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
}

const emptyMessage = computed(() => {
  if (search.value.trim()) return t('productsPage.noMatches', { query: search.value.trim() })
  if (needsPhoto.value) return t('productsPage.allHavePhotos')
  if (category.value) return t('productsPage.noMatchesInCategory', { category: category.value })
  return t('productsPage.noneOnSale')
})

// "Needs photo" goes when every product has one (and so does its effect).
watch(
  () => store.needsPhotoCount,
  (count) => {
    if (!count && needsPhoto.value && !search.value.trim()) needsPhoto.value = false
  },
)

function showNeedsPhoto() {
  category.value = ''
  search.value = ''
  needsPhoto.value = true
}

const saleLine = (product) => {
  const sales = salesOf(store.sales, product.id)
  return sales.sold ? t('productsPage.sold', { count: sales.sold }) : t('productsPage.noSales')
}
const lastSaleLine = (product) => {
  const day = salesOf(store.sales, product.id).lastSoldOn
  return day ? t('productsPage.lastSale', { date: formatSaleDay(day, locale.value) }) : ''
}

// ── Import ──────────────────────────────────────────────────────────────────

const importOpen = shallowRef(false)

function onImported({ created, linked }) {
  showToast(
    created
      ? {
          type: 'success',
          title: t('productToast.importedTitle', { count: created }, created),
          description: t('productToast.importedDescription'),
          action: store.needsPhotoCount ? { label: t('productsPage.showThem'), onClick: showNeedsPhoto } : undefined,
        }
      : { type: 'success', title: t('productToast.linkedTitle'), description: t('productToast.linkedDescription', { count: linked }, linked) },
    { duration: 6000 },
  )
}

// ── Form ────────────────────────────────────────────────────────────────────

const formOpen = shallowRef(false)
const editing = shallowRef(null)
const focusPhoto = shallowRef(false)

function openAdd() {
  editing.value = null
  focusPhoto.value = false
  formOpen.value = true
}

// `photo`: opened from "Add photo", so the photo comes first.
function openEdit(product, { photo = false } = {}) {
  editing.value = product
  focusPhoto.value = photo
  formOpen.value = true
}

function onSaved(product, { created }) {
  showToast(
    created
      ? { type: 'success', title: t('productToast.addedTitle'), description: t('productToast.addedDescription', { name: product.name }) }
      : { type: 'success', title: t('productToast.savedTitle'), description: t('productToast.savedDescription', { name: product.name }) },
  )
}

function failed(error) {
  // A refusal (403) already has the app's own message.
  if (error?.code === 'forbidden') return
  showToast({ type: 'error', title: t('productToast.saveFailedTitle'), description: productSaveError(t, error) }, { duration: 6000 })
}

async function hide(product) {
  try {
    const hidden = await store.hide(product.id)
    formOpen.value = false
    showToast(
      {
        type: 'success',
        title: t('productToast.hiddenTitle'),
        description: t('productToast.hiddenDescription', { name: hidden.name }),
        action: { label: t('ui.undo'), onClick: () => restore(hidden, { quiet: true }) },
      },
      { duration: 6000 },
    )
  } catch (error) {
    failed(error)
  }
}

// From the list, the form's footer, or the form's "Restore it instead" (a hidden product has the
// name being typed): then the form goes on with that product.
async function restore(product, { fromForm = false, quiet = false } = {}) {
  try {
    const restored = await store.restore(product.id)
    if (fromForm) editing.value = restored
    else if (formOpen.value && editing.value?.id === restored.id) formOpen.value = false
    if (!quiet) {
      showToast({ type: 'success', title: t('productToast.restoredTitle'), description: t('productToast.restoredDescription', { name: restored.name }) })
    }
  } catch (error) {
    failed(error)
  }
}

// Columns: product, price, (warranty from lg), sales, actions. Phones: product and actions.
const rowGrid = 'md:grid-cols-[minmax(0,1fr)_7rem_8.5rem_8.5rem] lg:grid-cols-[minmax(0,1fr)_8rem_10rem_9rem_8.5rem]'

const selectClass =
  'h-11 rounded-lg border border-[#eadfce] bg-white px-3 text-sm text-black outline-none transition focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:focus:ring-[#2a1f15] sm:h-10'
</script>

<template>
  <main
    class="bg-[#f7f7f7] px-4 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8"
    :class="API_ENABLED ? 'min-h-[calc(100svh-3.5rem)] pb-10 pt-6' : 'min-h-svh py-6'"
  >
    <div class="mx-auto flex max-w-7xl flex-col gap-6">
      <PageHeader v-if="!API_ENABLED" :title="t('productsPage.title')" :description="t('productsPage.description')" />
      <div v-else>
        <h1 class="text-2xl font-bold">{{ t('productsPage.title') }}</h1>
        <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('productsPage.description') }}</p>
      </div>

      <div
        v-if="store.stale"
        class="flex items-start gap-3 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900 dark:border-orange-900/60 dark:bg-orange-900/20 dark:text-orange-200"
        role="status"
        data-stale-notice
      >
        <CloudOff class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p class="flex-1">{{ t('productsPage.staleNotice') }}</p>
        <Button variant="outline" size="sm" class="shrink-0" @click="store.load({ force: true }).catch(() => {})">{{ t('productsPage.retry') }}</Button>
      </div>

      <div
        v-if="photosAtRisk && hasProducts"
        class="flex items-start gap-3 rounded-xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900 dark:border-orange-900/60 dark:bg-orange-900/20 dark:text-orange-200"
        role="status"
      >
        <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>{{ t('productsPage.photoStorageWarning') }}</p>
      </div>

      <div
        v-if="store.status === 'ready' && store.needsPhotoCount && !needsPhoto"
        class="flex flex-col gap-3 rounded-xl border border-[#f0d9b5] bg-[#fff8ed] p-4 text-sm text-[#5c4a40] dark:border-[#4a3a20] dark:bg-[#2a2115] dark:text-[#e8d9c8] sm:flex-row sm:items-center"
        role="status"
        data-needs-photo-banner
      >
        <Camera class="h-4 w-4 shrink-0 text-[#854836] dark:text-[#f0c27a]" aria-hidden="true" />
        <p class="flex-1">
          <strong class="font-semibold text-black dark:text-[#f7f7f7]">{{ t('productsPage.needsPhotoBanner', { count: store.needsPhotoCount }, store.needsPhotoCount) }}</strong>
          {{ t('productsPage.needsPhotoBannerHint') }}
        </p>
        <Button variant="outline" size="sm" class="shrink-0 self-start sm:self-auto" data-show-needs-photo @click="showNeedsPhoto">{{ t('productsPage.showThem') }}</Button>
      </div>

      <Card class="overflow-hidden">
        <div v-if="store.status === 'loading' || store.status === 'idle'" class="space-y-3 p-4 sm:p-6" :aria-label="t('ui.loading')">
          <Skeleton class="h-11 w-full" />
          <Skeleton v-for="n in 4" :key="n" class="h-14 w-full" />
        </div>

        <div v-else-if="store.status === 'error'" class="flex flex-col items-center gap-3 px-6 py-12 text-center" role="alert">
          <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
          <p class="font-semibold">{{ t('productsPage.loadFailed') }}</p>
          <Button variant="outline" @click="store.load({ force: true }).catch(() => {})">{{ t('productsPage.retry') }}</Button>
        </div>

        <EmptyState
          v-else-if="!hasProducts"
          :icon="Package"
          :title="t('productsPage.emptyTitle')"
          :description="t('productsPage.emptyDescription')"
        >
          <div class="flex flex-col gap-3 sm:flex-row">
            <Button data-add-product @click="openAdd">
              <Plus class="h-4 w-4" aria-hidden="true" />
              {{ t('productsPage.add') }}
            </Button>
            <Button variant="outline" data-import-products @click="importOpen = true">
              <History class="h-4 w-4" aria-hidden="true" />
              {{ t('productsPage.import') }}
            </Button>
          </div>
        </EmptyState>

        <template v-else>
          <div class="flex flex-col gap-3 p-4 sm:p-6">
            <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
              <label class="relative block flex-1">
                <span class="sr-only">{{ t('productsPage.searchLabel') }}</span>
                <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a0856e]" aria-hidden="true" />
                <input
                  ref="searchInput"
                  v-model="search"
                  type="search"
                  :placeholder="t('productsPage.searchPlaceholder')"
                  class="h-11 w-full rounded-lg border border-[#eadfce] bg-white pl-9 pr-10 text-base text-black outline-none transition placeholder:text-[#a0856e] focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:focus:ring-[#2a1f15] sm:text-sm"
                />
                <span class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"><KbdBadge keys="/" /></span>
              </label>
              <!-- On a phone the sort gets a line of its own, with Import and Add product under it. -->
              <div class="grid grid-cols-2 gap-3 sm:flex">
                <label class="sr-only" for="products-sort">{{ t('productsPage.sortLabel') }}</label>
                <select id="products-sort" v-model="sort" :class="[selectClass, 'col-span-2 min-w-0 sm:flex-none']">
                  <option v-for="option in PRODUCT_SORTS" :key="option" :value="option">{{ t(`productsPage.sort.${option}`) }}</option>
                </select>
                <Button
                  variant="outline"
                  class="h-11 shrink-0 sm:h-10"
                  :aria-label="t('productsPage.import')"
                  :title="t('productsPage.import')"
                  data-import-products
                  @click="importOpen = true"
                >
                  <History class="h-4 w-4" aria-hidden="true" />
                  <span class="hidden lg:inline">{{ t('productsPage.import') }}</span>
                  <span class="lg:hidden">{{ t('productsPage.importShort') }}</span>
                </Button>
                <Button class="h-11 shrink-0 sm:h-10" data-add-product @click="openAdd">
                  <Plus class="h-4 w-4" aria-hidden="true" />
                  {{ t('productsPage.add') }}
                </Button>
              </div>
            </div>

            <!-- One row of chips: the categories, then "Needs photo". The font sits on the row: the
                 app's base style gives every button its parent's font. -->
            <div
              v-if="store.categories.length || store.needsPhotoCount || needsPhoto"
              class="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 text-sm font-semibold"
            >
              <div v-if="store.categories.length" class="flex shrink-0 gap-2" role="group" :aria-label="t('productsPage.categoriesLabel')">
                <button
                  v-for="filter in categoryFilters"
                  :key="filter.value || '*'"
                  type="button"
                  :aria-pressed="category === filter.value"
                  class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] focus-visible:ring-offset-1 sm:h-9"
                  :class="
                    category === filter.value
                      ? 'border-[#FFB22C] bg-[#FFB22C] text-black'
                      : 'border-[#eadfce] bg-white text-black hover:bg-[#fff8ed] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]'
                  "
                  data-category-filter
                  @click="category = filter.value"
                >
                  {{ filter.label }}
                  <span class="text-xs font-medium" :class="category === filter.value ? 'text-[#3d2a00]' : 'text-[#6b5a50] dark:text-[#b09080]'">{{ filter.count }}</span>
                </button>
              </div>
              <span
                v-if="store.categories.length && (store.needsPhotoCount || needsPhoto)"
                class="mx-1 h-6 w-px shrink-0 bg-[#eadfce] dark:bg-[#3d2e28]"
                aria-hidden="true"
              />
              <button
                v-if="store.needsPhotoCount || needsPhoto"
                type="button"
                :aria-pressed="needsPhoto"
                class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] focus-visible:ring-offset-1 sm:h-9"
                :class="
                  needsPhoto
                    ? 'border-[#854836] bg-[#854836] text-white dark:border-[#f0c27a] dark:bg-[#f0c27a] dark:text-black'
                    : 'border-dashed border-[#d9b98a] bg-white text-black hover:bg-[#fff8ed] dark:border-[#6b5030] dark:bg-[#252320] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]'
                "
                data-needs-photo-filter
                @click="needsPhoto = !needsPhoto"
              >
                <ImageOff class="h-4 w-4" aria-hidden="true" />
                {{ t('productsPage.needsPhoto') }}
                <span class="text-xs font-medium" :class="needsPhoto ? '' : 'text-[#6b5a50] dark:text-[#b09080]'">{{ store.needsPhotoCount }}</span>
              </button>
            </div>

            <label v-if="store.hiddenCount" class="inline-flex min-h-9 items-center gap-2 self-start text-sm text-[#5c4a40] dark:text-[#d9c9bd]">
              <input v-model="showHidden" type="checkbox" class="h-4 w-4 accent-[#854836]" data-show-hidden />
              {{ t('productsPage.showHidden', { count: store.hiddenCount }) }}
            </label>
          </div>

          <div
            class="hidden gap-4 border-y border-[#eadfce] bg-[#faf9f7] px-6 py-2.5 text-xs font-bold uppercase tracking-wide text-[#854836] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f0c27a] md:grid"
            :class="rowGrid"
            aria-hidden="true"
          >
            <span>{{ t('productsPage.columns.product') }}</span>
            <span class="text-right">{{ t('productsPage.columns.price') }}</span>
            <span class="hidden lg:block">{{ t('productsPage.columns.warranty') }}</span>
            <span>{{ t('productsPage.columns.sales') }}</span>
            <span class="sr-only">{{ t('productsPage.columns.actions') }}</span>
          </div>

          <p v-if="!shown.length" class="border-t border-[#eadfce] px-6 py-10 text-center text-sm text-[#6b5a50] dark:border-[#3d2e28] dark:text-[#b09080] md:border-t-0">
            {{ emptyMessage }}
          </p>

          <ul
            v-else
            class="scroll-mt-4 divide-y divide-[#f1e8dc] border-t border-[#eadfce] dark:divide-[#3d2e28] dark:border-[#3d2e28] md:border-t-0"
            :aria-label="t('productsPage.listLabel')"
            data-products-list
          >
            <li
              v-for="product in shown"
              :key="product.id"
              class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6"
              :class="[rowGrid, product.hidden ? 'bg-[#faf9f7] dark:bg-[#1e1b18]' : '']"
              data-product-row
            >
              <button
                type="button"
                class="flex min-w-0 items-center gap-3 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
                @click="openEdit(product)"
              >
                <ProductThumb :product="product" class="h-12 w-12 rounded-lg text-sm" :style="product.hidden ? 'opacity: 0.55' : ''" />
                <span class="min-w-0">
                  <span class="block truncate font-semibold" :class="product.hidden ? 'text-[#6b5a50] dark:text-[#b09080]' : ''">{{ product.name }}</span>
                  <span class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6b5a50] dark:text-[#b09080]">
                    <span v-if="product.category">{{ product.category }}</span>
                    <span class="font-semibold text-[#854836] dark:text-[#f0c27a] md:hidden">{{ formatCents(product.priceCents) }}</span>
                    <span v-if="product.warranty" class="inline-flex items-center gap-1 lg:hidden">
                      <ShieldCheck class="h-3.5 w-3.5" aria-hidden="true" />{{ warrantyLength(t, product.warranty) }}
                    </span>
                    <span class="md:hidden" data-product-sales-short>{{ saleLine(product) }}</span>
                    <Badge v-if="!product.hasPhoto" tone="amber">{{ t('productsPage.needsPhoto') }}</Badge>
                    <Badge v-if="product.hidden" tone="neutral">{{ t('productsPage.hiddenBadge') }}</Badge>
                  </span>
                </span>
              </button>

              <span class="hidden text-right font-semibold tabular-nums md:block">{{ formatCents(product.priceCents) }}</span>
              <span class="hidden lg:block">
                <span
                  v-if="product.warranty"
                  class="inline-flex items-center gap-1.5 rounded-full bg-[#fff1d8] px-2.5 py-0.5 text-xs font-semibold text-[#6b3a2b] dark:bg-[#3a2a10] dark:text-[#ffd48a]"
                >
                  <ShieldCheck class="h-3.5 w-3.5" aria-hidden="true" />{{ warrantyLength(t, product.warranty) }}
                </span>
                <span v-else class="text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('productsPage.noWarranty') }}</span>
              </span>
              <span class="hidden text-sm md:block" data-product-sales>
                <span class="block font-semibold tabular-nums" :class="salesOf(store.sales, product.id).sold ? '' : 'font-normal text-[#6b5a50] dark:text-[#b09080]'">{{ saleLine(product) }}</span>
                <span v-if="lastSaleLine(product)" class="block text-xs text-[#6b5a50] dark:text-[#b09080]">{{ lastSaleLine(product) }}</span>
              </span>

              <div class="flex justify-end">
                <Button
                  v-if="product.hidden && canHide"
                  variant="outline"
                  size="sm"
                  :aria-label="t('productsPage.restoreLabel', { name: product.name })"
                  data-restore-row
                  @click="restore(product)"
                >
                  {{ t('productsPage.restore') }}
                </Button>
                <Button
                  v-else-if="!product.hasPhoto && !product.hidden"
                  variant="outline"
                  size="sm"
                  class="whitespace-nowrap"
                  :aria-label="t('productsPage.addPhotoLabel', { name: product.name })"
                  data-add-photo-row
                  @click="openEdit(product, { photo: true })"
                >
                  <Camera class="h-4 w-4" aria-hidden="true" />
                  {{ t('productsPage.addPhoto') }}
                </Button>
                <Button v-else variant="outline" size="sm" :aria-label="t('productsPage.editLabel', { name: product.name })" @click="openEdit(product)">
                  {{ t('productsPage.edit') }}
                </Button>
              </div>
            </li>
          </ul>

          <div v-if="lastPage > 1 || !API_ENABLED" class="flex flex-col gap-3 border-t border-[#eadfce] px-4 py-3 dark:border-[#3d2e28] sm:px-6">
            <Pagination
              v-if="lastPage > 1"
              :page="Math.min(page, lastPage)"
              :last-page="lastPage"
              :total="filtered.length"
              :from="pageStart + 1"
              :to="pageStart + shown.length"
              @change="goToPage"
            />
            <p v-if="!API_ENABLED" class="text-xs text-[#6b5a50] dark:text-[#b09080]" data-sales-note>{{ t('productsPage.salesNote') }}</p>
          </div>
        </template>
      </Card>
    </div>

    <ProductFormDialog
      v-model:open="formOpen"
      :product="editing"
      :can-hide="canHide"
      :focus-photo="focusPhoto"
      @saved="onSaved"
      @hide="hide"
      @restore="(product, options) => restore(product, options)"
      @open-product="openEdit"
    />

    <ImportProductsDialog v-model:open="importOpen" @imported="onImported" />

    <!-- With the API on, the app-wide toast is shown by the app's frame. -->
    <Toast v-if="!API_ENABLED" :toast="toast" @dismiss="dismissToast" />
  </main>
</template>
