<script>
// Back from an order, the list opens with the search, filters and page it was left on.
const FRESH_VIEW = { search: '', status: 'all', date: 'all', from: '', to: '', service: '', page: 1 }
const lastView = { ...FRESH_VIEW }

export function resetOrdersViewForTests() {
  Object.assign(lastView, FRESH_VIEW)
}
</script>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { AlertCircle, CloudUpload, Loader2, Plus, ReceiptText, Search } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import KbdBadge from '../../components/ui/KbdBadge.vue'
import Pagination from '../../components/ui/Pagination.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import Tabs from '../../components/ui/Tabs.vue'
import Toast from '../../components/ui/Toast.vue'
import PageHeader from '../../layouts/PageHeader.vue'
import OrderRow from './OrderRow.vue'
import ReceiptExporter from './ReceiptExporter.vue'
import { useOrders } from './useOrders'
import { API_ENABLED } from '../../config'
import { useToast } from '../../composables/useToast'
import { formatCents } from '../../lib/money'
import { DATE_FILTERS, ORDER_TABS, SERVICE_FILTERS, dateRange } from '../../lib/orders'
import { localIsoDate } from '../../lib/receiptNumber'
import './orderGrid.css'

// Order Histories (plan-order-histories.md §3.3): every order, newest first, in numbered pages.
// Search by number, customer or phone (`/`), filter by status, date and delivery service. The
// total is for everything that matches, not just the page shown.

const PAGE_SIZE = 20

const { t } = useI18n()
const router = useRouter()
const orders = useOrders()
const { pending } = orders
const { toast, dismissToast } = useToast()

const view = reactive({ ...lastView })
const list = shallowRef(null)
const state = shallowRef('loading') // loading | ready | error
// Rows from before stay on screen, dimmed, while the next ones load.
const busy = shallowRef(false)
const today = shallowRef(localIsoDate())
const changingId = shallowRef('')
const syncing = shallowRef(false)
const exporter = useTemplateRef('exporter')
const exporting = computed(() => exporter.value?.busy ?? '')
const searchInput = useTemplateRef('searchInput')
const listCard = useTemplateRef('listCard')
let timer = null
let request = 0

const items = computed(() => list.value?.items ?? [])
const tabs = computed(() => ORDER_TABS.map(({ value, label }) => ({ value, label: t(`orders.${label}`), count: list.value?.counts[value] })))
const filtering = computed(() => Boolean(view.search.trim() || view.service || view.date !== 'all'))
const hasCancelledRows = computed(() => list.value && view.status !== 'cancelled' && list.value.total > list.value.orders)

async function load() {
  const current = ++request
  clearTimeout(timer)
  busy.value = true
  today.value = localIsoDate()
  Object.assign(lastView, view)
  if (!list.value) state.value = 'loading'
  try {
    const result = await orders.list({
      search: view.search.trim(),
      status: view.status,
      service: view.service,
      ...dateRange(view.date, view, today.value),
      page: view.page,
      perPage: PAGE_SIZE,
    })
    if (current !== request) return
    // The page has emptied since: show the last one that has rows.
    if (!result.items.length && view.page > result.lastPage) {
      view.page = result.lastPage
      return await load()
    }
    list.value = result
    state.value = 'ready'
  } catch {
    if (current === request) state.value = 'error'
  } finally {
    if (current === request) busy.value = false
  }
}

// A new search or filter starts again at page 1.
function refilter() {
  view.page = 1
  load()
}

function onSearch() {
  clearTimeout(timer)
  timer = setTimeout(refilter, 300)
}

function goToPage(page) {
  view.page = page
  load()
  const top = listCard.value?.$el
  if (top && top.getBoundingClientRect().top < 0) {
    top.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
}

function setStatusTab(status) {
  view.status = status
  refilter()
}

function clearFilters() {
  Object.assign(view, FRESH_VIEW)
  load()
}

async function complete(order) {
  changingId.value = order.id
  await orders.setStatus(order, 'completed', { undo: true })
  changingId.value = ''
}

async function syncNow() {
  syncing.value = true
  try {
    await orders.sync()
  } finally {
    syncing.value = false
  }
}

function onKeydown(event) {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName) || event.target?.isContentEditable
  if (typing || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('[role="dialog"]')) return
  if (event.key === '/') {
    event.preventDefault()
    searchInput.value?.focus()
  }
}

// An order changed (Undo included), or one waiting here reached the server.
watch(orders.version, load)
watch(
  () => pending.value.length,
  (count, before) => count < before && load(),
)

onMounted(() => {
  load()
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  request += 1
  window.removeEventListener('keydown', onKeydown)
})

const fieldClass =
  'h-11 w-full rounded-lg border border-[#eadfce] bg-white px-3 text-sm text-black outline-none transition focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:focus:ring-[#2a1f15]'
</script>

<template>
  <main
    class="bg-[#f7f7f7] px-4 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8"
    :class="API_ENABLED ? 'min-h-[calc(100svh-3.5rem)] pb-10 pt-6' : 'min-h-svh py-6'"
  >
    <div class="mx-auto max-w-7xl">
      <PageHeader v-if="!API_ENABLED" :title="t('orders.list.title')" :description="t('orders.list.localDescription')" />
      <div v-else class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold">{{ t('orders.list.title') }}</h1>
          <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('orders.list.description') }}</p>
        </div>
        <!-- On a phone the menu has it, and the list needs the room. -->
        <div class="hidden text-sm font-semibold sm:block">
          <Button class="h-11" data-new-receipt @click="router.push({ name: 'receipts' })">
            <Plus class="h-4 w-4" aria-hidden="true" />
            {{ t('orders.saved.newReceipt') }}
          </Button>
        </div>
      </div>

      <section
        v-if="pending.length"
        class="mt-6 overflow-hidden rounded-xl border border-orange-200 bg-white dark:border-orange-900/60 dark:bg-[#252320]"
        :aria-label="t('orders.sync.title', { count: pending.length }, pending.length)"
        data-pending-orders
      >
        <div class="flex flex-wrap items-center gap-3 bg-orange-50 px-4 py-3 text-sm text-orange-900 dark:bg-orange-900/20 dark:text-orange-200 sm:px-6">
          <CloudUpload class="h-4 w-4 shrink-0" aria-hidden="true" />
          <p class="min-w-0 flex-1 font-medium">{{ t('orders.sync.title', { count: pending.length }, pending.length) }}</p>
          <Button variant="outline" size="sm" :disabled="syncing" data-sync-now @click="syncNow">
            <Loader2 v-if="syncing" class="h-4 w-4 animate-spin" aria-hidden="true" />
            {{ t('history.syncNow') }}
          </Button>
        </div>
        <ul class="divide-y divide-[#eadfce] dark:divide-[#3d2e28]">
          <OrderRow v-for="order in pending" :key="order.id" :order="order" :today="today" :busy="exporting" @copy-image="exporter.copyImage(order)" @download-pdf="exporter.downloadPdf(order)" />
        </ul>
      </section>

      <Card ref="listCard" class="mt-6 scroll-mt-4 overflow-hidden">
        <div class="grid grid-cols-2 gap-3 px-4 pb-2 pt-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_12rem_12rem]">
          <label class="relative col-span-2 block lg:col-span-1">
            <span class="sr-only">{{ t('orders.list.searchLabel') }}</span>
            <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a0856e]" aria-hidden="true" />
            <input ref="searchInput" v-model="view.search" type="search" :placeholder="t('history.searchPlaceholder')" :class="[fieldClass, 'pl-9! pr-10! placeholder:text-[#a0856e]']" data-order-search @input="onSearch" />
            <span class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"><KbdBadge keys="/" /></span>
          </label>
          <select v-model="view.date" :class="fieldClass" :aria-label="t('orders.list.dateLabel')" data-order-date @change="refilter">
            <option v-for="value in DATE_FILTERS" :key="value" :value="value">{{ t(`orders.list.date.${value}`) }}</option>
          </select>
          <select v-model="view.service" :class="fieldClass" :aria-label="t('dialog.deliveryService')" data-order-service @change="refilter">
            <option value="">{{ t('orders.list.allDelivery') }}</option>
            <option v-for="value in SERVICE_FILTERS" :key="value" :value="value">{{ value === 'other' ? t('dialog.deliveryServiceOther') : t(`pdf.services.${value}`) }}</option>
          </select>
          <div v-if="view.date === 'range'" class="col-span-2 grid grid-cols-2 gap-3 lg:col-span-3 lg:max-w-md" data-order-range>
            <label class="text-xs font-medium text-[#6b5a50] dark:text-[#b09080]">
              {{ t('orders.list.from') }}
              <input v-model="view.from" type="date" :class="[fieldClass, 'mt-1']" data-order-from @change="refilter" />
            </label>
            <label class="text-xs font-medium text-[#6b5a50] dark:text-[#b09080]">
              {{ t('orders.list.to') }}
              <input v-model="view.to" type="date" :class="[fieldClass, 'mt-1']" data-order-to @change="refilter" />
            </label>
          </div>
        </div>

        <Tabs :model-value="view.status" :tabs="tabs" :label="t('orders.saved.status')" @update:model-value="setStatusTab">
          <div v-if="state === 'loading'" class="space-y-3 p-4 sm:p-6" :aria-label="t('ui.loading')">
            <Skeleton v-for="n in 5" :key="n" class="h-12 w-full" />
          </div>
          <div v-else-if="state === 'error'" class="flex flex-col items-center gap-3 px-6 py-12 text-center" role="alert">
            <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
            <p class="font-semibold">{{ t('orders.list.loadFailed') }}</p>
            <Button variant="outline" :disabled="busy" data-order-retry @click="load">{{ t('history.retry') }}</Button>
          </div>
          <template v-else>
            <p v-if="list.total" class="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-3 text-sm sm:px-6" aria-live="polite" data-order-totals>
              <span>{{ t('orders.list.count', { count: list.orders }, list.orders) }} · <strong class="text-base tabular-nums">{{ formatCents(list.totalCents) }}</strong></span>
              <span v-if="hasCancelledRows" class="text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('orders.list.cancelledLeftOut') }}</span>
            </p>
            <EmptyState
              v-if="!items.length"
              :icon="ReceiptText"
              :title="filtering ? t('orders.list.noMatches') : view.status !== 'all' ? t('orders.list.emptyTab') : t('orders.list.emptyTitle')"
              :description="filtering || view.status !== 'all' ? '' : t('orders.list.emptyDescription')"
            >
              <Button v-if="filtering" variant="outline" data-clear-filters @click="clearFilters">{{ t('orders.list.clear') }}</Button>
              <Button v-else-if="view.status === 'all'" @click="router.push({ name: 'receipts' })">{{ t('orders.saved.newReceipt') }}</Button>
            </EmptyState>
            <div v-else class="transition-opacity" :class="{ 'pointer-events-none opacity-50': busy }" :aria-busy="busy">
              <div class="order-heading order-grid border-y border-[#eadfce] px-6 py-2 text-xs font-semibold text-[#6b5a50] dark:border-[#3d2e28] dark:text-[#b09080]" aria-hidden="true">
                <span>{{ t('orders.list.columns.order') }}</span>
                <span>{{ t('orders.saved.customer') }}</span>
                <span>{{ t('orders.detail.items') }}</span>
                <span>{{ t('orders.saved.delivery') }}</span>
                <span>{{ t('orders.saved.status') }}</span>
                <span class="text-right">{{ t('orders.saved.total') }}</span>
                <span />
              </div>
              <ul class="divide-y divide-[#eadfce] border-t border-[#eadfce] dark:divide-[#3d2e28] dark:border-[#3d2e28] lg:border-t-0">
                <OrderRow
                  v-for="order in items"
                  :key="order.id"
                  :order="order"
                  :today="today"
                  :busy="exporting"
                  :changing="changingId === order.id"
                  @complete="complete(order)"
                  @copy-image="exporter.copyImage(order)"
                  @download-pdf="exporter.downloadPdf(order)"
                />
              </ul>
            </div>
            <Pagination :page="list.page" :last-page="list.lastPage" :total="list.total" :from="list.from" :to="list.to" :busy="busy" @change="goToPage" />
          </template>
        </Tabs>
      </Card>
    </div>

    <ReceiptExporter ref="exporter" />
    <Toast v-if="!API_ENABLED" :toast="toast" @dismiss="dismissToast" />
  </main>
</template>

<style scoped>
.order-heading {
  grid-template-areas: none;
}

@media (max-width: 1023px) {
  .order-heading {
    display: none;
  }
}
</style>
