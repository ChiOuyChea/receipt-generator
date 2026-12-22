<script>
// Back from a customer, the list opens with the search and page it was left on.
const lastView = { search: '', page: 1 }
</script>

<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, shallowRef, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, ChevronRight, Search, Users } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import KbdBadge from '../../components/ui/KbdBadge.vue'
import Pagination from '../../components/ui/Pagination.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import { formatCents } from '../../lib/money'
import { formatRelativeTime } from '../../lib/time'

// Customers (Phase 6): everyone who has an agreement or a receipt, recognised by phone number,
// newest activity first, in numbered pages. Search by name or phone (`/`).

const PAGE_SIZE = 30

const { t, locale } = useI18n()
const state = shallowRef('loading')
const search = shallowRef(lastView.search)
const list = reactive({ items: [], page: lastView.page, lastPage: 1, total: 0, from: null, to: null })
// Rows from the page before stay on screen, dimmed, while the next one loads.
const busy = shallowRef(false)
const searchInput = useTemplateRef('searchInput')
const listCard = useTemplateRef('listCard')
const pageFailed = computed(() => state.value === 'error' && list.items.length > 0)
let timer = null
let request = 0
let requestedPage = 1

const loadApi = () => import('../../api/endpoints').then((module) => module.customersApi)

// A new search starts again at page 1.
async function load(page = 1) {
  const current = ++request
  const term = search.value.trim()
  requestedPage = page
  busy.value = true
  // With rows on screen they stay (dimmed); a failed page's message goes while it retries.
  state.value = list.items.length ? 'ready' : 'loading'
  try {
    const result = await (await loadApi()).list({ search: term, page, perPage: PAGE_SIZE })
    if (current !== request) return
    // The page has emptied since: show the last page that has rows.
    if (!result.items.length && page > 1 && (result.lastPage ?? 1) < page) return await load(result.lastPage ?? 1)
    list.items = result.items
    list.page = result.page ?? page
    list.lastPage = result.lastPage ?? 1
    list.total = result.total ?? result.items.length
    list.from = result.from ?? null
    list.to = result.to ?? null
    lastView.search = term
    lastView.page = list.page
    state.value = 'ready'
  } catch {
    if (current === request) state.value = 'error'
  } finally {
    if (current === request) busy.value = false
  }
}

// A new page starts at the top of the list, not wherever the pager was.
function goToPage(page) {
  load(page)
  const top = listCard.value?.$el
  if (top && top.getBoundingClientRect().top < 0) {
    top.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
}

function onSearch() {
  clearTimeout(timer)
  timer = setTimeout(() => load(), 300)
}

function onKeydown(event) {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName) || event.target?.isContentEditable
  if (typing || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('[role="dialog"]')) return
  if (event.key === '/') {
    event.preventDefault()
    searchInput.value?.focus()
  }
}

onMounted(() => {
  load(lastView.page)
  window.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  clearTimeout(timer)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 pb-10 pt-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8">
    <div class="mx-auto max-w-5xl">
      <h1 class="text-2xl font-bold">{{ t('customers.title') }}</h1>
      <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('customers.description') }}</p>

      <Card ref="listCard" class="mt-6 scroll-mt-4 overflow-hidden">
        <div class="px-4 pt-4 sm:px-6">
          <label class="relative block">
            <span class="sr-only">{{ t('customers.searchLabel') }}</span>
            <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a0856e]" aria-hidden="true" />
            <input
              ref="searchInput"
              v-model="search"
              type="search"
              :placeholder="t('customers.searchPlaceholder')"
              class="h-11 w-full rounded-lg border border-[#eadfce] bg-white pl-9 pr-10 text-sm text-black outline-none transition placeholder:text-[#a0856e] focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:focus:ring-[#2a1f15]"
              @input="onSearch"
            />
            <span class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"><KbdBadge keys="/" /></span>
          </label>
        </div>

        <div v-if="state === 'loading'" class="space-y-3 p-4 sm:p-6" :aria-label="t('ui.loading')">
          <Skeleton v-for="n in 4" :key="n" class="h-12 w-full" />
        </div>
        <div v-else-if="state === 'error' && !list.items.length" class="flex flex-col items-center gap-3 px-6 py-12 text-center" role="alert">
          <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
          <p class="font-semibold">{{ t('customers.loadFailed') }}</p>
          <Button variant="outline" @click="load(requestedPage)">{{ t('team.retry') }}</Button>
        </div>
        <EmptyState
          v-else-if="!list.items.length"
          :icon="Users"
          :title="search.trim() ? t('customers.noMatches', { query: search.trim() }) : t('customers.emptyTitle')"
          :description="search.trim() ? '' : t('customers.emptyDescription')"
        />
        <template v-else>
          <ul
            class="mt-3 divide-y divide-[#eadfce] border-t border-[#eadfce] transition-opacity dark:divide-[#3d2e28] dark:border-[#3d2e28]"
            :class="{ 'pointer-events-none opacity-50': busy }"
            :aria-busy="busy"
          >
            <li v-for="customer in list.items" :key="customer.phone_key">
              <RouterLink
                :to="{ name: 'customer', params: { phone: customer.phone_key } }"
                class="flex items-center gap-4 px-4 py-4 transition-colors hover:bg-[#fff8ed] focus-visible:bg-[#fff8ed] focus-visible:outline-none dark:hover:bg-[#2d2420] sm:px-6"
              >
                <span class="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#fff1d8] text-sm font-bold text-[#854836] dark:bg-[#3a2a10] dark:text-[#FFB22C]" aria-hidden="true">
                  {{ (customer.name || '?').trim().charAt(0).toUpperCase() }}
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate font-semibold text-black dark:text-[#f7f7f7]">{{ customer.name || t('customers.noName') }}</span>
                  <span class="block truncate text-sm tabular-nums text-[#6b5a50] dark:text-[#b09080]">
                    {{ customer.phone }} · {{ t('customers.counts', { agreements: customer.agreements_count, receipts: customer.receipts_count }) }}
                  </span>
                </span>
                <span class="hidden shrink-0 text-right sm:block">
                  <span v-if="customer.owed_cents > 0" class="block font-semibold tabular-nums text-[#854836] dark:text-[#FFB22C]">{{ t('customers.owes', { amount: formatCents(customer.owed_cents) }) }}</span>
                  <span class="block text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('customers.lastSeen', { time: formatRelativeTime(customer.last_seen_at, locale) }) }}</span>
                </span>
                <ChevronRight class="h-4 w-4 shrink-0 text-[#a0856e]" aria-hidden="true" />
              </RouterLink>
            </li>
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
            :page="list.page"
            :last-page="list.lastPage"
            :total="list.total"
            :from="list.from"
            :to="list.to"
            :busy="busy"
            @change="goToPage"
          />
        </template>
      </Card>
    </div>
  </main>
</template>
