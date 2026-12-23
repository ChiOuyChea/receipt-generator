<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { AlertCircle, ArrowDownUp, FilePlus2, FileText, Plus, Search, X } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import KbdBadge from '../../components/ui/KbdBadge.vue'
import Pagination from '../../components/ui/Pagination.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import Tabs from '../../components/ui/Tabs.vue'
import AgreementListHeader from './AgreementListHeader.vue'
import AgreementListRow from './AgreementListRow.vue'
import AgreementsDashboard from './AgreementsDashboard.vue'
import BlankTemplateDialog from './BlankTemplateDialog.vue'
import BuyerCancelFlow from './lifecycle/BuyerCancelFlow.vue'
import ScheduleDialog from './ScheduleDialog.vue'
import PaymentDialogs from '../payments/PaymentDialogs.vue'
import { useAgreementsStore } from '../../stores/agreementsStore'
import { useDocumentShop } from './useDocumentShop'
import { useShopDefaults } from './useShopDefaults'
import { loadTemplates } from './template'
import { listGridClass } from './listColumns'

// Agreements home (plan §5.2): tabs with counts, search, rows (with an inline "+ Payment" on
// active ones, and "⋯" with Buyer cancels on those with payments), numbered pages, blank
// template, new agreement.

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const store = useAgreementsStore()
const shopDefaults = useShopDefaults()
const shop = useDocumentShop()
const paymentDialogs = useTemplateRef('paymentDialogs')
const payingId = shallowRef(null)
const payingAgreement = computed(() => (payingId.value ? store.byId[payingId.value] : null))

async function recordPayment(agreement) {
  payingId.value = agreement.id
  await nextTick()
  paymentDialogs.value?.openRecord()
}

// Paid in full moves the row to another tab; refresh the counts without clearing the list.
function onPaymentsChanged() {
  store.refreshCounts().catch(() => {})
}

// "⋯ → Buyer cancels…" on a row (plan-for-review C4). Once saved, the letter shows and the list
// reloads: the agreement moves to Closed, and the counts change.
const buyerCancelFlow = useTemplateRef('buyerCancelFlow')

function buyerCancel(agreement) {
  buyerCancelFlow.value?.start(agreement)
}

function onBuyerCancelled() {
  load(store.list.page)
}

// "Review" in the Buyer cancels dialog (owner): the unconfirmed payments, on top of it.
async function reviewPayments(agreement) {
  if (!agreement) return
  payingId.value = agreement.id
  await nextTick()
  paymentDialogs.value?.openReview()
}

// "Set" on a row without a payment schedule (Phase 7). The row updates from the store; the
// dashboard counts (late, due soon) are refreshed.
const schedulingId = shallowRef(null)
const schedulingAgreement = computed(() => (schedulingId.value ? store.byId[schedulingId.value] : null))
const isScheduleOpen = shallowRef(false)

function setSchedule(agreement) {
  schedulingId.value = agreement.id
  isScheduleOpen.value = true
}

// Phase 8: `?status=` and `?attention=` open the list filtered (links from Today, bookmarks).
// Without them, the list opens as it was left.
const TABS = ['all', 'draft', 'active', 'paid', 'closed']
const ATTENTION_FLAGS = ['any', 'delivery', 'reminder_due', 'awaiting_reply', 'termination_eligible', 'delivery_due_soon', 'delivery_overdue', 'payment_late', 'payment_due_soon']
const queryValue = (name, allowed) => (typeof route.query[name] === 'string' && allowed.includes(route.query[name]) ? route.query[name] : null)
const queryAttention = queryValue('attention', ATTENTION_FLAGS)
const queryStatus = queryValue('status', TABS)

const tab = shallowRef(queryStatus ?? (queryAttention ? 'all' : store.list.tab))
const searchText = shallowRef(queryAttention || queryStatus ? '' : store.list.search)
const attention = shallowRef(queryAttention ?? (queryStatus ? '' : store.list.attention))
const sort = shallowRef(queryAttention?.startsWith('payment_') ? 'next_payment' : store.list.sort)
// Back from an agreement, the list opens on the page it was on; a link's filter starts at page 1.
const firstPage = queryAttention || queryStatus ? 1 : store.list.page
const isBlankOpen = shallowRef(false)
const sortOptions = computed(() => [
  { value: 'recent', label: t('lifecycle.sort.recent') },
  { value: 'remaining', label: t('lifecycle.sort.remaining') },
  { value: 'paid', label: t('lifecycle.sort.paid') },
  { value: 'inactive', label: t('lifecycle.sort.inactive') },
  { value: 'next_payment', label: t('lifecycle.sort.nextPayment') },
])
const searchInput = useTemplateRef('searchInput')
let searchTimer = null

const tabs = computed(() => [
  { value: 'all', label: t('agreements.tabs.all'), count: store.counts.all },
  { value: 'draft', label: t('agreements.tabs.draft'), count: store.counts.draft },
  { value: 'active', label: t('agreements.tabs.active'), count: store.counts.active },
  { value: 'paid', label: t('agreements.tabs.paid'), count: store.counts.paid },
  { value: 'closed', label: t('agreements.tabs.closed'), count: store.counts.closed },
])

const items = computed(() => store.listItems)
const hasPaymentAction = computed(() => items.value.some((agreement) => agreement.can?.record_payment))
const hasRowMenu = computed(() => items.value.some((agreement) => agreement.can?.buyer_cancel))
const showSkeleton = computed(() => store.list.status === 'loading' && items.value.length === 0)
// Rows from the page before stay on screen, dimmed, while the next one loads.
const isRefreshing = computed(() => store.list.status === 'loading' && items.value.length > 0)
const pageFailed = computed(() => store.list.status === 'error' && items.value.length > 0)
const isFirstRun = computed(() => store.list.status === 'ready' && store.counts.all === 0)
const listCard = useTemplateRef('listCard')
let requestedPage = 1

// A new filter, sort or search starts again at page 1.
function load(page = 1) {
  requestedPage = page
  store.fetchList({ tab: tab.value, search: searchText.value.trim(), attention: attention.value, sort: sort.value, page }).catch(() => {})
}

// A new page starts at the top of the list, not wherever the pager was.
function goToPage(page) {
  load(page)
  const top = listCard.value?.$el
  if (top && top.getBoundingClientRect().top < 0) {
    top.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
}

watch([tab, attention, sort], () => load())

// Once the filters change on the page, the link's filter no longer describes the list: drop it.
watch([tab, attention], () => {
  if (route.query.status === undefined && route.query.attention === undefined) return
  const query = { ...route.query }
  delete query.status
  delete query.attention
  router.replace({ query })
})

// Attention covers active and paid agreements, so filtering by it shows all tabs. The payment
// chips also sort by next payment, most late first: who to check today, in order.
function filterAttention(flag) {
  attention.value = flag
  if (flag) tab.value = 'all'
  if (flag.startsWith('payment_')) sort.value = 'next_payment'
}
watch(searchText, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => load(), 300)
})

function newAgreement() {
  router.push({ name: 'agreement-new' })
}

// N: new agreement · /: search (ignored while typing in a field).
function onKeydown(event) {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName) || event.target?.isContentEditable
  if (typing || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('[role="dialog"]')) return
  if (event.key === 'n' || event.key === 'N') {
    event.preventDefault()
    newAgreement()
  } else if (event.key === '/') {
    event.preventDefault()
    searchInput.value?.focus()
  }
}

onMounted(() => {
  load(firstPage)
  loadTemplates()
  shopDefaults.load()
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  clearTimeout(searchTimer)
})
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 pb-24 pt-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 sm:pb-10 lg:px-8">
    <div class="mx-auto max-w-6xl">
      <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 class="text-2xl font-bold">{{ t('agreements.list.title') }}</h1>
          <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('agreements.list.description') }}</p>
        </div>
        <div class="flex gap-2">
          <Button variant="outline" class="h-11 flex-1 sm:h-10 sm:flex-none" @click="isBlankOpen = true">
            <FileText class="h-4 w-4" aria-hidden="true" />
            {{ t('agreements.list.blankTemplate') }}
          </Button>
          <Button class="hidden h-10 sm:inline-flex" @click="newAgreement">
            <Plus class="h-4 w-4" aria-hidden="true" />
            {{ t('agreements.list.new') }}
            <KbdBadge keys="N" />
          </Button>
        </div>
      </div>

      <AgreementsDashboard
        v-if="store.counts.all > 0"
        class="mt-6"
        :kpis="store.kpis"
        :counts="store.counts"
        :attention="attention"
        @filter="filterAttention"
      />

      <Card ref="listCard" class="mt-6 scroll-mt-4 overflow-hidden">
        <div class="flex flex-col gap-3 px-4 pt-4 sm:flex-row sm:items-center sm:px-6">
          <label class="relative block flex-1">
            <span class="sr-only">{{ t('agreements.list.searchLabel') }}</span>
            <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a0856e]" aria-hidden="true" />
            <input
              ref="searchInput"
              v-model="searchText"
              type="search"
              :placeholder="t('agreements.list.searchPlaceholder')"
              class="h-11 w-full rounded-lg border border-[#eadfce] bg-white pl-9 pr-10 text-sm text-black outline-none transition placeholder:text-[#a0856e] focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:focus:ring-[#2a1f15]"
            />
            <span class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"><KbdBadge keys="/" /></span>
          </label>
          <label class="flex items-center gap-2 text-sm text-[#6b5a50] dark:text-[#b09080]">
            <ArrowDownUp class="h-4 w-4 shrink-0" aria-hidden="true" />
            <span class="sr-only">{{ t('lifecycle.sort.label') }}</span>
            <select
              v-model="sort"
              class="h-11 w-full rounded-lg border border-[#eadfce] bg-white px-3 text-sm text-black outline-none focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7] sm:w-auto"
              :aria-label="t('lifecycle.sort.label')"
            >
              <option v-for="option in sortOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
            </select>
          </label>
        </div>
        <div v-if="attention" class="flex flex-wrap items-center gap-2 px-4 pt-3 text-sm sm:px-6">
          <span class="text-[#6b5a50] dark:text-[#b09080]">{{ t('lifecycle.filter.showing') }}</span>
          <button
            type="button"
            class="inline-flex h-9 items-center gap-1.5 rounded-full border border-orange-300 bg-orange-50 px-3 font-medium text-orange-800 hover:bg-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:border-orange-800 dark:bg-orange-900/20 dark:text-orange-200"
            :aria-label="t('lifecycle.filter.clear', { filter: t(`lifecycle.filter.flags.${attention}`) })"
            @click="filterAttention('')"
          >
            {{ t(`lifecycle.filter.flags.${attention}`) }}
            <X class="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <Tabs v-model="tab" :tabs="tabs" :label="t('agreements.list.tabsLabel')" class="mt-3 [&>[role=tablist]]:px-2 sm:[&>[role=tablist]]:px-4">
          <ul v-if="showSkeleton" class="divide-y divide-[#eadfce] dark:divide-[#3d2e28]" :aria-label="t('ui.loading')">
            <li
              v-for="n in 4"
              :key="n"
              class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-4 md:px-6"
              :class="listGridClass(false)"
            >
              <div class="space-y-2">
                <Skeleton class="h-4 w-36 max-w-full" />
                <Skeleton class="h-3 w-48 max-w-full" />
              </div>
              <div class="hidden space-y-2 md:block">
                <Skeleton class="h-3 w-28 max-w-full" />
                <Skeleton class="h-2 w-44 max-w-full" />
              </div>
              <Skeleton class="hidden h-3 w-20 xl:block" />
              <div class="hidden space-y-2 md:block">
                <Skeleton class="h-3 w-20 max-w-full" />
                <Skeleton class="h-2 w-16 max-w-full" />
              </div>
              <Skeleton class="h-4 w-20 justify-self-end" />
            </li>
          </ul>

          <div v-else-if="store.list.status === 'error' && !items.length" class="flex flex-col items-center gap-3 px-6 py-12 text-center" role="alert">
            <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
            <p class="font-semibold">{{ t('agreements.list.loadFailed') }}</p>
            <Button variant="outline" @click="load(requestedPage)">{{ t('team.retry') }}</Button>
          </div>

          <EmptyState
            v-else-if="isFirstRun"
            :icon="FilePlus2"
            :title="t('agreements.list.emptyTitle')"
            :description="t('agreements.list.emptyDescription')"
          >
            <Button @click="newAgreement">
              <Plus class="h-4 w-4" aria-hidden="true" />
              {{ t('agreements.list.createFirst') }}
            </Button>
            <Button variant="outline" @click="isBlankOpen = true">{{ t('agreements.list.shareBlank') }}</Button>
          </EmptyState>

          <p v-else-if="!items.length" class="px-6 py-12 text-center text-sm text-[#6b5a50] dark:text-[#b09080]">
            {{
              searchText.trim()
                ? t('agreements.list.noMatches', { query: searchText.trim() })
                : attention
                  ? t('lifecycle.filter.empty')
                  : t('agreements.list.emptyTab')
            }}
          </p>

          <template v-else>
            <AgreementListHeader :action-column="hasPaymentAction" :menu-column="hasRowMenu" />
            <ul
              class="divide-y divide-[#eadfce] transition-opacity dark:divide-[#3d2e28]"
              :class="{ 'pointer-events-none opacity-50': isRefreshing }"
              :aria-busy="isRefreshing"
            >
              <AgreementListRow
                v-for="agreement in items"
                :key="agreement.id"
                :agreement="agreement"
                :action-column="hasPaymentAction"
                :menu-column="hasRowMenu"
                copy-phone
                @record-payment="recordPayment"
                @set-schedule="setSchedule"
                @buyer-cancel="buyerCancel"
              />
            </ul>
            <div
              v-if="pageFailed"
              class="flex flex-wrap items-center justify-center gap-3 border-t border-[#eadfce] px-4 py-3 text-sm text-rose-700 dark:border-[#3d2e28] dark:text-rose-300"
              role="alert"
            >
              <AlertCircle class="h-4 w-4 shrink-0" aria-hidden="true" />
              {{ t('ui.pagination.failed') }}
              <Button variant="outline" size="sm" @click="load(requestedPage)">{{ t('team.retry') }}</Button>
            </div>
            <Pagination
              :page="store.list.page"
              :last-page="store.list.lastPage"
              :total="store.list.total"
              :from="store.list.from"
              :to="store.list.to"
              :busy="isRefreshing"
              @change="goToPage"
            />
          </template>
        </Tabs>
      </Card>
    </div>

    <!-- Phones: the main action stays in reach. -->
    <button
      type="button"
      class="fixed bottom-5 right-5 z-30 inline-flex h-14 items-center gap-2 rounded-full bg-[#FFB22C] px-5 text-sm font-semibold text-black shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#854836] focus-visible:ring-offset-2 sm:hidden"
      @click="newAgreement"
    >
      <Plus class="h-5 w-5" aria-hidden="true" />
      {{ t('agreements.list.new') }}
    </button>

    <BlankTemplateDialog v-model:open="isBlankOpen" :default-delivery-days="shopDefaults.deliveryDays.value" />
    <PaymentDialogs ref="paymentDialogs" :agreement="payingAgreement" :shop="shop" @changed="onPaymentsChanged" />
    <ScheduleDialog v-model:open="isScheduleOpen" :agreement="schedulingAgreement" @saved="onPaymentsChanged" />
    <BuyerCancelFlow ref="buyerCancelFlow" @done="onBuyerCancelled" @review="reviewPayments" />
  </main>
</template>
