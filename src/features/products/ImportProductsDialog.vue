<script setup>
import { computed, reactive, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, History, Info, Loader2, Search } from 'lucide-vue-next'
import Dialog from '../../components/ui/Dialog.vue'
import Button from '../../components/ui/Button.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import AutocompleteInput from '../../components/ui/AutocompleteInput.vue'
import { API_ENABLED } from '../../config'
import { formatCents } from '../../lib/money'
import { matchesProductSearch, productSaveError } from '../../lib/products'
import { importCandidates, importPlan, tickedAtFirst } from '../../lib/productSales'
import { warrantyLength } from '../../lib/warranty'
import { formatSaleDay } from '../../lib/time'
import { useProductsStore } from '../../stores/productsStore'

// "Import from past receipts" (plan P4): the names typed on past receipts, one per product name
// (spellings that differ only in capitals or spaces together), most sold first, with the last
// price and warranty and how many sold. Ticked names join the products without a photo ("Needs
// photo"), and their past sales count toward them.
// - Ticked at first: sold 2+ times, not looking like another name.
// - A name that looks like another ("iPhone15 128" / "iPhone 15 128GB") offers "Count its sales
//   there" instead of becoming a second product.
// - Names already in the list aren't shown: their past sales are counted there on import.
// The page shows the toast (`imported`, with { created, linked }).

const open = defineModel('open', { type: Boolean, default: false })
const emit = defineEmits(['imported'])

const { t, locale } = useI18n()
const store = useProductsStore()

// 'loading' | 'ready' | 'error'
const status = shallowRef('loading')
const loadError = shallowRef('')
const candidates = shallowRef([])
const ticked = reactive(new Set())
const categories = reactive(new Map())
// key → { product } or { key }: the name's sales count there instead.
const merged = reactive(new Map())
const search = shallowRef('')
const saving = shallowRef(false)
const saveError = shallowRef('')

let loadId = 0
async function load() {
  const id = (loadId += 1)
  status.value = 'loading'
  loadError.value = ''
  ticked.clear()
  categories.clear()
  merged.clear()
  search.value = ''
  saveError.value = ''
  try {
    const rows = await store.pastSales()
    if (id !== loadId) return
    candidates.value = importCandidates(rows, store.items)
    for (const candidate of candidates.value) if (tickedAtFirst(candidate)) ticked.add(candidate.key)
    status.value = 'ready'
  } catch (error) {
    if (id !== loadId) return
    loadError.value = error?.code === 'network' ? t('productImport.offline') : t('productImport.loadFailed')
    status.value = 'error'
  }
}

watch(open, (isOpen) => isOpen && load(), { immediate: true })

const byKey = computed(() => new Map(candidates.value.map((candidate) => [candidate.key, candidate])))
// A field id per name (names may hold spaces, which ids can't).
const serial = computed(() => new Map(candidates.value.map((candidate, index) => [candidate.key, index])))
const importable = computed(() => candidates.value.filter((candidate) => !candidate.existing))
const alreadyCount = computed(() => candidates.value.length - importable.value.length)

const shown = computed(() =>
  importable.value.filter((candidate) => matchesProductSearch({ name: candidate.name, category: candidate.otherNames.join(' ') }, search.value)),
)

const isTicked = (candidate) => ticked.has(candidate.key) && !merged.has(candidate.key)
const tickedCount = computed(() => importable.value.filter(isTicked).length)
const linksToProducts = computed(() => [...merged.values()].some((target) => target.product))

// The header box ticks or unticks every name shown (names counted elsewhere stay as they are).
const tickable = computed(() => shown.value.filter((candidate) => !merged.has(candidate.key)))
const allShownTicked = computed(() => tickable.value.length > 0 && tickable.value.every(isTicked))
const someShownTicked = computed(() => tickable.value.some(isTicked))

function toggleAll() {
  const tick = !allShownTicked.value
  for (const candidate of tickable.value) {
    if (tick) ticked.add(candidate.key)
    else ticked.delete(candidate.key)
  }
}

function toggle(candidate) {
  if (ticked.has(candidate.key)) ticked.delete(candidate.key)
  else ticked.add(candidate.key)
}

function targetName(target) {
  return target.product ? target.product.name : (byKey.value.get(target.key)?.name ?? '')
}

// "Count its sales there": the name stops being a product of its own, and the other is ticked.
function countThere(candidate) {
  merged.set(candidate.key, candidate.lookalike)
  if (candidate.lookalike.key) ticked.add(candidate.lookalike.key)
}

function separate(candidate) {
  merged.delete(candidate.key)
}

// How many sold, with the names counted toward this one.
function soldWith(candidate) {
  let sold = candidate.sold
  for (const [key, target] of merged) if (target.key === candidate.key) sold += byKey.value.get(key)?.sold ?? 0
  return Math.round(sold * 1000) / 1000
}

const categorySuggestions = computed(() => {
  const names = new Set(store.items.map((product) => product.category).filter(Boolean))
  for (const value of categories.values()) if (value.trim()) names.add(value.trim())
  return [...names].sort((a, b) => a.localeCompare(b))
})

const description = computed(() => {
  if (status.value !== 'ready' || !importable.value.length) return t('productImport.descriptionShort')
  return t('productImport.description', { count: importable.value.length }, importable.value.length)
})

const footerText = computed(() =>
  tickedCount.value ? t('productImport.footerTicked', { count: tickedCount.value }, tickedCount.value) : t('productImport.footerNone'),
)
const canImport = computed(() => status.value === 'ready' && (tickedCount.value > 0 || linksToProducts.value) && !saving.value)

async function submit() {
  if (!canImport.value) return
  saving.value = true
  saveError.value = ''
  try {
    const plan = importPlan(candidates.value, { ticked: new Set(importable.value.filter(isTicked).map((c) => c.key)), categories, merged })
    const result = await store.importProducts(plan)
    emit('imported', result)
    open.value = false
  } catch (error) {
    saveError.value = productSaveError(t, error)
  } finally {
    saving.value = false
  }
}

const soldLabel = (candidate) => t('productImport.sold', { count: soldWith(candidate) })
const dayLabel = (candidate) => (candidate.lastSoldOn ? formatSaleDay(candidate.lastSoldOn, locale.value) : '')
const quoted = (names) => names.map((name) => `“${name}”`).join(', ')

const linkButton =
  'rounded font-semibold text-[#854836] underline decoration-[#ffb22c] decoration-2 underline-offset-4 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#f0c27a] dark:hover:text-white'
const rowGrid = 'md:grid-cols-[2rem_minmax(0,1fr)_11rem_6rem_7rem_7.5rem]'
</script>

<template>
  <Dialog
    v-model:open="open"
    :title="t('productImport.title')"
    :description="description"
    size="xl"
    sheet-on-mobile
    :dismissible="!saving"
    data-import-dialog
  >
    <div v-if="status === 'loading'" class="flex flex-col gap-3" role="status" :aria-label="t('productImport.loading')">
      <Skeleton class="h-11 w-full" />
      <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
    </div>

    <div v-else-if="status === 'error'" class="flex flex-col items-center gap-3 py-10 text-center" role="alert" data-import-failed>
      <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
      <p class="font-semibold">{{ loadError }}</p>
      <Button variant="outline" @click="load">{{ t('productImport.retry') }}</Button>
    </div>

    <div v-else-if="!importable.length" class="flex flex-col items-center gap-2 py-10 text-center" data-import-empty>
      <span class="grid h-12 w-12 place-items-center rounded-full bg-[#fff1d8] text-[#854836] dark:bg-[#3a2a10] dark:text-[#FFB22C]">
        <History class="h-6 w-6" aria-hidden="true" />
      </span>
      <p class="mt-1 font-semibold">{{ t('productImport.emptyTitle') }}</p>
      <p class="max-w-sm text-sm text-[#6b5a50] dark:text-[#b09080]">
        {{ alreadyCount ? t('productImport.emptyAllAdded') : t('productImport.emptyNoReceipts') }}
      </p>
    </div>

    <div v-else class="flex flex-col gap-4">
      <div class="flex flex-col gap-2">
        <label class="relative block">
          <span class="sr-only">{{ t('productImport.searchLabel') }}</span>
          <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a0856e]" aria-hidden="true" />
          <input
            v-model="search"
            type="search"
            :placeholder="t('productImport.searchPlaceholder')"
            class="h-11 w-full rounded-lg border border-[#eadfce] bg-white pl-9 pr-3 text-base text-black outline-none transition placeholder:text-[#a0856e] focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:focus:ring-[#2a1f15] sm:h-10 sm:text-sm"
            data-import-search
          />
        </label>
        <p v-if="alreadyCount || !API_ENABLED" class="flex items-start gap-2 text-xs text-[#6b5a50] dark:text-[#b09080]">
          <Info class="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>
            <template v-if="!API_ENABLED">{{ t('productImport.browserOnlyNote') }}</template>
            <template v-if="alreadyCount"> {{ t('productImport.alreadyNote', { count: alreadyCount }, alreadyCount) }}</template>
          </span>
        </p>
      </div>

      <div class="overflow-hidden rounded-xl border border-[#eadfce] dark:border-[#3d2e28]">
        <div
          class="grid grid-cols-[2rem_minmax(0,1fr)] items-center gap-x-3 border-b border-[#eadfce] bg-[#faf9f7] px-3 py-2.5 text-xs font-bold uppercase tracking-wide text-[#854836] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f0c27a] sm:px-4"
          :class="rowGrid"
        >
          <input
            type="checkbox"
            class="h-4 w-4 justify-self-center accent-[#854836]"
            :checked="allShownTicked"
            :indeterminate="someShownTicked && !allShownTicked"
            :disabled="!tickable.length"
            :aria-label="t('productImport.tickAll')"
            data-import-tick-all
            @change="toggleAll"
          />
          <span>{{ t('productImport.columns.name') }}</span>
          <span class="hidden md:block">{{ t('productImport.columns.category') }}</span>
          <span class="hidden text-right md:block">{{ t('productImport.columns.price') }}</span>
          <span class="hidden md:block">{{ t('productImport.columns.warranty') }}</span>
          <span class="hidden text-right md:block">{{ t('productImport.columns.sold') }}</span>
        </div>

        <p v-if="!shown.length" class="px-4 py-8 text-center text-sm text-[#6b5a50] dark:text-[#b09080]">
          {{ t('productImport.noMatches', { query: search.trim() }) }}
        </p>

        <ul v-else class="divide-y divide-[#f1e8dc] dark:divide-[#3d2e28]" :aria-label="t('productImport.listLabel')">
          <li
            v-for="candidate in shown"
            :key="candidate.key"
            class="grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-3 py-3 sm:px-4 md:items-center"
            :class="[rowGrid, merged.has(candidate.key) ? 'bg-[#faf9f7] dark:bg-[#1e1b18]' : '']"
            :data-import-row="candidate.key"
          >
            <input
              type="checkbox"
              class="mt-0.5 h-4 w-4 justify-self-center accent-[#854836] md:mt-0"
              :checked="isTicked(candidate)"
              :disabled="merged.has(candidate.key)"
              :aria-label="t('productImport.importLabel', { name: candidate.name })"
              data-import-tick
              @change="toggle(candidate)"
            />

            <div class="min-w-0">
              <p class="break-words font-semibold" :class="merged.has(candidate.key) ? 'text-[#6b5a50] dark:text-[#b09080]' : ''">{{ candidate.name }}</p>
              <p v-if="candidate.otherNames.length" class="mt-0.5 break-words text-xs text-[#6b5a50] dark:text-[#b09080]">
                {{ t('productImport.alsoTyped', { names: quoted(candidate.otherNames) }) }}
              </p>
              <p v-if="merged.has(candidate.key)" class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5c4a40] dark:text-[#d9c9bd]" data-import-counted>
                <span>{{ t('productImport.countedIn', { name: targetName(merged.get(candidate.key)) }) }}</span>
                <button type="button" :class="linkButton" @click="separate(candidate)">{{ t('productImport.separate') }}</button>
              </p>
              <p v-else-if="candidate.lookalike" class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-amber-800 dark:text-amber-300" data-import-lookalike>
                <span>{{ t('productImport.looksLike', { name: targetName(candidate.lookalike) }) }}</span>
                <button type="button" :class="linkButton" data-import-count-there @click="countThere(candidate)">{{ t('productImport.countThere') }}</button>
              </p>
              <!-- Phones: price, warranty and sales under the name. -->
              <p class="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-[#6b5a50] dark:text-[#b09080] md:hidden">
                <span class="font-semibold text-[#854836] dark:text-[#f0c27a]">{{ formatCents(candidate.priceCents) }}</span>
                <span v-if="candidate.warranty">{{ warrantyLength(t, candidate.warranty) }}</span>
                <span>{{ soldLabel(candidate) }}<template v-if="dayLabel(candidate)"> · {{ dayLabel(candidate) }}</template></span>
              </p>
            </div>

            <div class="col-start-2 md:col-start-auto">
              <template v-if="isTicked(candidate)">
                <label :for="`import-category-${serial.get(candidate.key)}`" class="sr-only">{{ t('productImport.categoryLabel', { name: candidate.name }) }}</label>
                <AutocompleteInput
                  :id="`import-category-${serial.get(candidate.key)}`"
                  :model-value="categories.get(candidate.key) ?? ''"
                  :suggestions="categorySuggestions"
                  :placeholder="t('productImport.categoryPlaceholder')"
                  data-import-category
                  @update:model-value="(value) => categories.set(candidate.key, value)"
                />
              </template>
            </div>

            <span class="hidden text-right font-semibold tabular-nums md:block">{{ formatCents(candidate.priceCents) }}</span>
            <span class="hidden text-sm md:block" :class="candidate.warranty ? '' : 'text-[#6b5a50] dark:text-[#b09080]'">
              {{ candidate.warranty ? warrantyLength(t, candidate.warranty) : t('productImport.noWarranty') }}
            </span>
            <span class="hidden text-right text-sm md:block">
              <span class="block font-semibold tabular-nums">{{ soldLabel(candidate) }}</span>
              <span v-if="dayLabel(candidate)" class="block text-xs text-[#6b5a50] dark:text-[#b09080]">{{ dayLabel(candidate) }}</span>
            </span>
          </li>
        </ul>
      </div>
    </div>

    <template #footer>
      <p v-if="status === 'ready' && importable.length" class="text-sm text-[#5c4a40] dark:text-[#d9c9bd] sm:mr-auto" aria-live="polite" data-import-summary>
        {{ footerText }}
      </p>
      <p v-if="saveError" class="text-sm text-rose-600 sm:mr-auto" role="alert">{{ saveError }}</p>
      <Button variant="outline" :disabled="saving" @click="open = false">{{ t('productImport.cancel') }}</Button>
      <Button v-if="status === 'ready' && importable.length" :disabled="!canImport" data-import-submit @click="submit">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ tickedCount ? t('productImport.submit', { count: tickedCount }, tickedCount) : t('productImport.submitLinks') }}
      </Button>
    </template>
  </Dialog>
</template>
