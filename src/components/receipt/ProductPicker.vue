<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { Clock, CloudOff, Package, PenLine, Plus, RotateCw, Search } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import Button from '../ui/Button.vue'
import KbdBadge from '../ui/KbdBadge.vue'
import Skeleton from '../ui/Skeleton.vue'
import ProductThumb from '../../features/products/ProductThumb.vue'
import { matchesProductSearch } from '../../lib/products'
import { bestSellersFirst, recentlySold } from '../../lib/productSales'
import { formatCents } from '../../lib/money'
import { toNumber } from '../../lib/utils'
import { useProductsStore } from '../../stores/productsStore'
import { useReceiptStore } from '../../stores/receiptStore'

// The left side of the receipt screen: the shop's products as photo tiles to tap onto the ticket,
// best sellers first, with a search ("/" jumps to it), a "Recent" chip (the products sold most
// recently) and a chip per category. A tile already on the ticket shows how many. "Custom item"
// adds a typed line for something that isn't in the list.
// The page adds the line (`add`), so it can show it; this only says which product was tapped.

const emit = defineEmits(['add', 'add-custom', 'add-product', 'retry'])

const { t } = useI18n()
const products = useProductsStore()
const receipt = useReceiptStore()

// The "Recent" chip; any other chip is a category's name, or '' for All.
const RECENT = Symbol('recent')

const search = shallowRef('')
const category = shallowRef('')
const searchInput = useTemplateRef('searchInput')
// What screen readers hear after a tap ("Added …, 2 on the ticket").
const announcement = shallowRef('')

const loading = computed(() => !products.items.length && (products.status === 'idle' || products.status === 'loading'))
const failed = computed(() => !products.items.length && products.status === 'error')
const nothingOnSale = computed(() => products.status === 'ready' && !products.onSale.length)

const recent = computed(() => recentlySold(products.onSale, products.sales))

const chips = computed(() => [
  { value: '', label: t('picker.all'), count: products.onSale.length },
  ...(recent.value.length ? [{ value: RECENT, label: t('picker.recent'), count: recent.value.length, icon: Clock }] : []),
  ...products.categories.map((item) => ({ value: item.name, label: item.name, count: item.count })),
])

// A chip that's gone (its last product was moved or hidden, or nothing sold yet) stops filtering.
watch(
  [() => products.categories, () => recent.value.length],
  ([categories, recentCount]) => {
    if (category.value === RECENT ? !recentCount : category.value && !categories.some((item) => item.name === category.value)) category.value = ''
  },
)

const shown = computed(() => {
  if (category.value === RECENT) return recent.value.filter((product) => matchesProductSearch(product, search.value))
  const wanted = category.value.toLocaleLowerCase()
  const list = products.onSale.filter(
    (product) => (!wanted || product.category.toLocaleLowerCase() === wanted) && matchesProductSearch(product, search.value),
  )
  return bestSellersFirst(list, products.sales)
})

// How many of each product are on the ticket.
const onTicket = computed(() => {
  const counts = new Map()
  for (const line of receipt.products) {
    if (line.productId) counts.set(line.productId, (counts.get(line.productId) ?? 0) + toNumber(line.quantity))
  }
  return counts
})

const noMatchMessage = computed(() => {
  const query = search.value.trim()
  if (query) return t('picker.noMatches', { query })
  return ''
})

function tileLabel(product) {
  const count = onTicket.value.get(product.id) ?? 0
  const price = formatCents(product.priceCents)
  return count ? t('picker.addLabelOnTicket', { name: product.name, price, count }) : t('picker.addLabel', { name: product.name, price })
}

async function add(product) {
  emit('add', product)
  await nextTick()
  announcement.value = t('picker.added', { name: product.name, count: onTicket.value.get(product.id) ?? 1 })
}

// Enter in the search adds the product when only one matches.
function onSearchEnter() {
  if (search.value.trim() && shown.value.length === 1) add(shown.value[0])
}

function onSearchEscape(event) {
  if (!search.value) return
  event.stopPropagation()
  search.value = ''
}

function focusSearch() {
  searchInput.value?.focus()
}

// A dialog that's showing (the delivery dialog stays in the page, hidden, while it's closed).
const dialogShowing = () => [...document.querySelectorAll('[role="dialog"]')].some((element) => !element.closest('.hidden, [hidden]'))

function onKeydown(event) {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName) || event.target?.isContentEditable
  if (typing || event.ctrlKey || event.metaKey || event.altKey || dialogShowing()) return
  if (event.key === '/') {
    event.preventDefault()
    focusSearch()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

defineExpose({ focusSearch })
</script>

<template>
  <section
    class="rounded-xl border border-[#eadfce] bg-white shadow-sm dark:border-[#3d2e28] dark:bg-[#252320]"
    aria-labelledby="picker-title"
    data-product-picker
  >
    <h2 id="picker-title" class="sr-only">{{ t('picker.title') }}</h2>

    <div class="flex flex-col gap-3 border-b border-[#eadfce] p-4 dark:border-[#3d2e28] sm:p-5">
      <label class="relative block">
        <span class="sr-only">{{ t('picker.searchLabel') }}</span>
        <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a0856e]" aria-hidden="true" />
        <input
          ref="searchInput"
          v-model="search"
          type="search"
          autocomplete="off"
          :placeholder="t('picker.searchPlaceholder')"
          class="h-11 w-full rounded-lg border border-[#eadfce] bg-white pl-9 pr-10 text-base text-black outline-none transition placeholder:text-[#a0856e] focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:focus:ring-[#2a1f15] sm:text-sm"
          data-picker-search
          @keydown.enter.prevent="onSearchEnter"
          @keydown.esc="onSearchEscape"
        />
        <span class="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"><KbdBadge keys="/" /></span>
      </label>

      <!-- The font sits on the group: the app's base style gives every button its parent's font. -->
      <div
        v-if="chips.length > 1"
        class="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 text-sm font-semibold"
        role="group"
        :aria-label="t('picker.categoriesLabel')"
      >
        <button
          v-for="chip in chips"
          :key="chip.value === RECENT ? '@recent' : chip.value || '*'"
          type="button"
          :aria-pressed="category === chip.value"
          class="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] focus-visible:ring-offset-1 sm:h-9"
          :class="
            category === chip.value
              ? 'border-[#FFB22C] bg-[#FFB22C] text-black'
              : 'border-[#eadfce] bg-white text-black hover:bg-[#fff8ed] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]'
          "
          data-picker-category
          :data-picker-recent="chip.value === RECENT || undefined"
          @click="category = chip.value"
        >
          <component :is="chip.icon" v-if="chip.icon" class="h-3.5 w-3.5" aria-hidden="true" />
          {{ chip.label }}
          <span class="text-xs font-medium" :class="category === chip.value ? 'text-[#3d2a00]' : 'text-[#6b5a50] dark:text-[#b09080]'">{{ chip.count }}</span>
        </button>
      </div>

      <p v-if="products.stale" class="flex items-start gap-2 text-xs text-[#6b5a50] dark:text-[#b09080]" data-picker-stale>
        <CloudOff class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {{ t('picker.stale') }}
      </p>
    </div>

    <div class="p-4 sm:p-5">
      <!-- Loading -->
      <div v-if="loading" class="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(9.25rem,1fr))]" role="status" :aria-label="t('picker.loading')">
        <div v-for="n in 8" :key="n" class="overflow-hidden rounded-xl border border-[#eadfce] dark:border-[#3d2e28]">
          <Skeleton class="aspect-square w-full rounded-none" />
          <div class="space-y-2 p-2.5">
            <Skeleton class="h-3.5 w-3/4" />
            <Skeleton class="h-3.5 w-1/3" />
          </div>
        </div>
      </div>

      <!-- Couldn't load, and no copy on this device -->
      <div v-else-if="failed" class="flex flex-col items-center px-4 py-10 text-center" data-picker-failed>
        <div class="grid h-12 w-12 place-items-center rounded-full bg-[#fff1d8] text-[#854836] dark:bg-[#3a2a10] dark:text-[#FFB22C]">
          <CloudOff class="h-6 w-6" aria-hidden="true" />
        </div>
        <p class="mt-3 font-semibold text-black dark:text-[#f7f7f7]">{{ t('picker.loadFailedTitle') }}</p>
        <p class="mt-1 max-w-sm text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('picker.loadFailedDescription') }}</p>
        <div class="mt-5 flex flex-wrap justify-center gap-3 text-sm font-semibold">
          <Button variant="outline" @click="emit('retry')">
            <RotateCw class="h-4 w-4" aria-hidden="true" />
            {{ t('picker.retry') }}
          </Button>
          <Button @click="emit('add-custom')">
            <PenLine class="h-4 w-4" aria-hidden="true" />
            {{ t('picker.custom') }}
          </Button>
        </div>
      </div>

      <!-- No products yet -->
      <div v-else-if="nothingOnSale" class="flex flex-col items-center px-4 py-10 text-center" data-picker-empty>
        <div class="grid h-12 w-12 place-items-center rounded-full bg-[#fff1d8] text-[#854836] dark:bg-[#3a2a10] dark:text-[#FFB22C]">
          <Package class="h-6 w-6" aria-hidden="true" />
        </div>
        <p class="mt-3 font-semibold text-black dark:text-[#f7f7f7]">{{ t('picker.emptyTitle') }}</p>
        <p class="mt-1 max-w-sm text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('picker.emptyDescription') }}</p>
        <div class="mt-5 flex flex-wrap justify-center gap-3 text-sm font-semibold">
          <Button data-picker-add-product @click="emit('add-product')">
            <Plus class="h-4 w-4" aria-hidden="true" />
            {{ t('picker.addProduct') }}
          </Button>
          <Button variant="outline" @click="emit('add-custom')">
            <PenLine class="h-4 w-4" aria-hidden="true" />
            {{ t('picker.custom') }}
          </Button>
        </div>
      </div>

      <template v-else>
        <p v-if="!shown.length && noMatchMessage" class="mb-4 rounded-lg bg-[#faf9f7] px-4 py-3 text-sm text-[#6b5a50] dark:bg-[#1e1b18] dark:text-[#b09080]" data-picker-no-match>
          {{ noMatchMessage }}
        </p>
        <ul class="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fill,minmax(9.25rem,1fr))]" :aria-label="t('picker.listLabel')">
          <li v-for="product in shown" :key="product.id" class="flex">
            <button
              type="button"
              class="picker-tile relative flex w-full flex-col overflow-hidden rounded-xl border-[1.5px] bg-white text-left transition-[border-color,box-shadow,transform] hover:border-[#FFB22C] hover:shadow-[0_6px_18px_rgba(133,72,54,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] focus-visible:ring-offset-2 active:scale-[0.98] dark:bg-[#1e1b18] dark:focus-visible:ring-offset-[#252320]"
              :class="onTicket.get(product.id) ? 'border-[#FFB22C]' : 'border-[#eadfce] dark:border-[#3d2e28]'"
              :aria-label="tileLabel(product)"
              :data-product-tile="product.id"
              @click="add(product)"
            >
              <ProductThumb :product="product" class="aspect-square w-full rounded-none text-2xl" />
              <span
                v-if="onTicket.get(product.id)"
                :key="onTicket.get(product.id)"
                class="tile-badge absolute right-2 top-2 rounded-full bg-[#FFB22C] px-2 py-0.5 text-xs font-bold text-black shadow-sm"
                aria-hidden="true"
                data-tile-count
              >
                ×{{ onTicket.get(product.id) }}
              </span>
              <span class="flex flex-1 flex-col gap-1 p-2.5">
                <span class="line-clamp-2 text-sm font-semibold leading-snug text-black dark:text-[#f7f7f7]">{{ product.name }}</span>
                <span class="mt-auto text-sm font-bold tabular-nums text-[#854836] dark:text-[#FFB22C]">{{ formatCents(product.priceCents) }}</span>
              </span>
            </button>
          </li>
          <li class="flex">
            <button
              type="button"
              class="flex min-h-40 w-full flex-col items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-[#d9c3a5] bg-[#fffcf6] p-3 text-center text-[#854836] transition-[border-color,background-color] hover:border-[#FFB22C] hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] focus-visible:ring-offset-2 dark:border-[#5a4436] dark:bg-[#211c18] dark:text-[#FFB22C] dark:hover:bg-[#2a1f15] dark:focus-visible:ring-offset-[#252320]"
              data-picker-custom
              @click="emit('add-custom')"
            >
              <PenLine class="h-6 w-6" aria-hidden="true" />
              <span class="text-sm font-semibold">{{ t('picker.custom') }}</span>
              <span class="text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('picker.customHint') }}</span>
            </button>
          </li>
        </ul>
      </template>
    </div>

    <p class="sr-only" aria-live="polite" data-picker-announce>{{ announcement }}</p>
  </section>
</template>

<style scoped>
.tile-badge {
  animation: tile-pop 220ms ease-out;
}

@keyframes tile-pop {
  0% {
    transform: scale(0.6);
  }
  70% {
    transform: scale(1.12);
  }
  100% {
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .tile-badge {
    animation: none;
  }
}
</style>
