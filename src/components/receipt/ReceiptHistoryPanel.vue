<script setup>
import { AlertCircle, CloudUpload, Copy, Eye, FileDown, Image as ImageIcon, Loader2, Search, ShieldCheck, Trash2, X } from 'lucide-vue-next'
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import Button from '../ui/Button.vue'
import Separator from '../ui/Separator.vue'
import Badge from '../ui/Badge.vue'
import Skeleton from '../ui/Skeleton.vue'
import { formatCurrency } from '../../lib/utils'
import { localIsoDate } from '../../lib/receiptNumber'
import { entryWarranties, formatWarrantyDate, receiptWarrantySummary, warrantyLength, warrantyTimeLeft } from '../../lib/warranty'

const open = defineModel('open', {
  type: Boolean,
  default: false,
})

const props = defineProps({
  history: {
    type: Array,
    required: true,
  },
  // API mode: server history with search, "Load more", re-download and sync status.
  // Without it the panel is exactly the browser-only one.
  remote: { type: Boolean, default: false },
  status: { type: String, default: 'ready' },
  hasMore: { type: Boolean, default: false },
  loadingMore: { type: Boolean, default: false },
  search: { type: String, default: '' },
  canDelete: { type: Boolean, default: true },
  busy: { type: Boolean, default: false },
})

const emit = defineEmits(['duplicate', 'delete', 'search', 'load-more', 'download-pdf', 'copy-image', 'retry-sync'])
const { t } = useI18n()
const expandedId = ref(null)

const searchText = shallowRef(props.search)
let searchTimer = null

watch(searchText, (value) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => emit('search', value), 300)
})

watch(open, (isOpen) => {
  if (isOpen && props.remote) searchText.value = props.search
})

// Warranties (W4): a badge on each receipt that has one, and each product's line in its details.
// "Today" is taken when the panel opens.
const today = shallowRef(localIsoDate())
watch(open, (isOpen) => {
  if (isOpen) today.value = localIsoDate()
})

const warrantySummaries = computed(() => new Map(props.history.map((entry) => [entry.id, receiptWarrantySummary(entry, today.value)])))

function warrantyBadge(entry) {
  const summary = warrantySummaries.value.get(entry.id)
  if (!summary) return null
  return summary.active
    ? { tone: 'green', text: t('history.warrantyActive', { date: formatWarrantyDate(summary.latestEnd) }) }
    : { tone: 'neutral', text: t('history.warrantyEnded') }
}

// The open receipt's products with a warranty: product → its line.
const expandedWarranties = computed(() => {
  const entry = props.history.find((item) => item.id === expandedId.value)
  if (!entry) return new Map()
  return new Map(
    entryWarranties(entry, today.value).map(({ product, end, status }) => [
      product,
      {
        active: status.active,
        text: `${t('history.warrantyLine', { length: warrantyLength(t, product.warranty), date: formatWarrantyDate(end) })} · ${warrantyTimeLeft(t, status)}`,
      },
    ]),
  )
})

function toggleDetails(id) {
  expandedId.value = expandedId.value === id ? null : id
}

// Receipts still on this device can always be discarded; saved ones need the owner.
function canDeleteEntry(entry) {
  return !props.remote || props.canDelete || Boolean(entry.syncStatus)
}

function formatHistoryDate(iso) {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return iso
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="history-panel-title"
    >
      <div class="flex max-h-[90svh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#252320]">
        <div class="flex items-start justify-between gap-4 p-6">
          <div>
            <h2 id="history-panel-title" class="text-lg font-semibold text-black dark:text-[#f7f7f7]">{{ t('history.title') }}</h2>
            <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('history.description') }}</p>
          </div>
          <Button variant="ghost" size="icon" :aria-label="t('history.close')" @click="open = false">
            <X class="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        <div v-if="remote" class="px-6 pb-4">
          <label class="relative block">
            <span class="sr-only">{{ t('history.searchLabel') }}</span>
            <Search class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#a0856e]" aria-hidden="true" />
            <input
              v-model="searchText"
              type="search"
              :placeholder="t('history.searchPlaceholder')"
              class="h-11 w-full rounded-lg border border-[#eadfce] bg-white pl-9 pr-3 text-sm text-black outline-none transition placeholder:text-[#a0856e] focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:focus:ring-[#2a1f15]"
            />
          </label>
        </div>

        <Separator />

        <div class="flex-1 overflow-y-auto p-6">
          <div v-if="remote && status === 'loading' && !history.length" class="space-y-3" :aria-label="t('ui.loading')">
            <div v-for="n in 3" :key="n" class="rounded-lg border border-[#eadfce] p-4 dark:border-[#3d2e28]">
              <Skeleton class="h-4 w-40" />
              <Skeleton class="mt-2 h-3 w-64" />
            </div>
          </div>

          <div
            v-else-if="remote && status === 'error' && !history.length"
            class="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[#eadfce] p-8 text-center text-sm text-[#6b5a50] dark:border-[#3d2e28] dark:text-[#b09080]"
            role="alert"
          >
            <AlertCircle class="h-5 w-5 text-rose-600" aria-hidden="true" />
            {{ t('history.loadFailed') }}
            <Button variant="outline" size="sm" @click="emit('search', searchText)">{{ t('history.retry') }}</Button>
          </div>

          <div v-else-if="!history.length" class="rounded-xl border border-dashed border-[#eadfce] bg-[#fff8ed] p-8 text-center text-sm text-[#6b5a50] dark:border-[#3d2e28] dark:bg-[#2a1f15] dark:text-[#b09080]">
            {{ remote && search ? t('history.noMatches', { query: search }) : t('history.empty') }}
          </div>

          <div v-else class="space-y-3">
            <div
              v-for="entry in history"
              :key="entry.id"
              class="rounded-lg border border-[#eadfce] bg-white p-4 dark:border-[#3d2e28] dark:bg-[#1e1b18]"
            >
              <div class="flex items-center justify-between gap-4">
                <div class="min-w-0 flex-1">
                  <p class="font-semibold text-black dark:text-[#f7f7f7]">
                    {{ entry.receiptNumber }}
                    <template v-if="remote">
                      <Badge v-if="entry.syncStatus === 'pending'" tone="orange" class="ml-1 align-middle">{{ t('history.pending') }}</Badge>
                      <Badge v-else-if="entry.syncStatus === 'failed'" tone="rose" class="ml-1 align-middle">{{ t('history.syncFailed') }}</Badge>
                    </template>
                  </p>
                  <p class="mt-0.5 text-sm text-[#6b5a50] dark:text-[#b09080]">
                    {{ entry.customerInfo?.customerName || t('pdf.walkIn') }}
                    <span class="mx-1">&middot;</span>
                    <span class="font-medium text-black dark:text-[#f7f7f7]">{{ formatCurrency(entry.totals?.finalTotal || 0) }}</span>
                    <span class="mx-1">&middot;</span>
                    <span class="capitalize">{{ entry.templateType }}</span>
                  </p>
                  <p v-if="warrantyBadge(entry)" class="mt-1.5">
                    <!-- Wraps inside its column on a phone instead of running under the buttons. -->
                    <Badge :tone="warrantyBadge(entry).tone" class="max-w-full whitespace-normal rounded-xl" data-warranty-badge>
                      <ShieldCheck class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {{ warrantyBadge(entry).text }}
                    </Badge>
                  </p>
                  <p class="mt-0.5 text-xs text-[#a0856e] dark:text-[#7a6050]">
                    {{ t('history.createdAt') }}: {{ formatHistoryDate(entry.createdAt) }}
                    <template v-if="remote && entry.createdBy">· {{ t('history.by', { name: entry.createdBy }) }}</template>
                  </p>
                  <p v-if="remote && entry.syncError" class="mt-1 text-xs text-rose-600">{{ entry.syncError }}</p>
                </div>
                <div class="flex flex-wrap justify-end gap-1">
                  <Button variant="ghost" size="icon" :aria-label="t('history.viewDetails')" @click="toggleDetails(entry.id)">
                    <Eye class="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <Button variant="ghost" size="icon" :aria-label="t('history.duplicate')" @click="emit('duplicate', entry)">
                    <Copy class="h-4 w-4" aria-hidden="true" />
                  </Button>
                  <template v-if="remote">
                    <Button
                      variant="ghost"
                      size="icon"
                      :aria-label="t('history.downloadPdf')"
                      :title="t('history.downloadPdf')"
                      :disabled="busy"
                      @click="emit('download-pdf', entry)"
                    >
                      <FileDown class="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      :aria-label="t('history.copyImage')"
                      :title="t('history.copyImage')"
                      :disabled="busy"
                      @click="emit('copy-image', entry)"
                    >
                      <ImageIcon class="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      v-if="entry.syncStatus"
                      variant="ghost"
                      size="icon"
                      :aria-label="t('history.syncNow')"
                      :title="t('history.syncNow')"
                      @click="emit('retry-sync')"
                    >
                      <CloudUpload class="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </template>
                  <Button v-if="canDeleteEntry(entry)" variant="ghost" size="icon" class="text-rose-600 hover:text-rose-700" :aria-label="t('history.delete')" @click="emit('delete', entry.id)">
                    <Trash2 class="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              <div v-if="expandedId === entry.id" class="mt-3 border-t border-[#eadfce] pt-3 dark:border-[#3d2e28]">
                <div class="space-y-1 text-sm text-[#6b5a50] dark:text-[#b09080]">
                  <p><span class="font-medium text-black dark:text-[#f7f7f7]">{{ t('dialog.phoneNumber') }}:</span> {{ entry.customerInfo?.phoneNumber }}</p>
                  <p><span class="font-medium text-black dark:text-[#f7f7f7]">{{ t('dialog.deliveryAddress') }}:</span> {{ entry.customerInfo?.deliveryAddress }}</p>
                  <p v-if="entry.customerInfo?.notes"><span class="font-medium text-black dark:text-[#f7f7f7]">{{ t('dialog.notes') }}:</span> {{ entry.customerInfo.notes }}</p>
                </div>
                <div class="mt-2 space-y-1">
                  <div v-for="product in entry.products" :key="product.id" class="text-sm">
                    <div class="flex justify-between gap-3">
                      <span class="text-black dark:text-[#f7f7f7]">{{ product.name }} &times; {{ product.quantity }}</span>
                      <span class="text-[#6b5a50] dark:text-[#b09080]">{{ formatCurrency(Number(product.quantity) * Number(product.unitPrice)) }}</span>
                    </div>
                    <p
                      v-if="expandedWarranties.get(product)"
                      class="mt-0.5 flex items-start gap-1.5 text-xs font-medium"
                      :class="expandedWarranties.get(product).active ? 'text-emerald-700 dark:text-emerald-300' : 'text-[#6b5a50] dark:text-[#b09080]'"
                      data-warranty-detail
                    >
                      <ShieldCheck class="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {{ expandedWarranties.get(product).text }}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div v-if="remote && hasMore" class="pt-2 text-center">
              <Button variant="outline" :disabled="loadingMore" @click="emit('load-more')">
                <Loader2 v-if="loadingMore" class="h-4 w-4 animate-spin" aria-hidden="true" />
                {{ t('history.loadMore') }}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
