<script setup>
import { computed } from 'vue'
import { CloudUpload, Copy, Eye, History, Loader2, Plus, RotateCcw, ShoppingBag, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import Button from '../ui/Button.vue'
import KbdBadge from '../ui/KbdBadge.vue'
import TicketLine from './TicketLine.vue'
import ReceiptOptions from './ReceiptOptions.vue'
import { useReceiptStore } from '../../stores/receiptStore'
import { useProductsStore } from '../../stores/productsStore'
import { useBusinessInfoStore } from '../../stores/businessInfoStore'
import { productMatchKey } from '../../lib/products'
import { formatCurrency } from '../../lib/utils'

// The ticket: what's on this receipt (plan: tap-to-add receipt screen). Its lines, the totals and
// warranty summary, the receipt's template and paper, and the way on (Preview, Copy image, History,
// Continue). On a wide screen it's the right-hand column; on a phone the page shows it as a sheet.
// The page does what needs a toast or a dialog; changes to a line go straight to the store.

const props = defineProps({
  // Past names, suggested while a custom item is typed.
  nameSuggestions: { type: Array, default: () => [] },
  // Lines whose warranty was filled from a past sale of the same name.
  autoFilledIds: { type: Set, default: () => new Set() },
  pendingCount: { type: Number, default: 0 },
  isSyncing: { type: Boolean, default: false },
  isCopying: { type: Boolean, default: false },
  isGenerating: { type: Boolean, default: false },
  canEditShop: { type: Boolean, default: true },
  // Whether there is anything to start over from (lines or customer details).
  hasContent: { type: Boolean, default: false },
})

const emit = defineEmits([
  'add-custom',
  'remove-line',
  'apply-warranty',
  'name-picked',
  'name-blur',
  'save-to-products',
  'start-over',
  'preview',
  'copy-image',
  'history',
  'continue',
  'sync',
  'add-terms',
  'close',
])

const { t } = useI18n()
const receipt = useReceiptStore()
const products = useProductsStore()
const businessInfo = useBusinessInfoStore()

const byId = computed(() => new Map(products.items.map((product) => [product.id, product])))
const byName = computed(() => new Map(products.onSale.map((product) => [productMatchKey(product.name), product])))

// Product names first, then names typed on past receipts, each once.
const suggestions = computed(() => {
  const seen = new Set()
  const names = []
  for (const name of [...products.onSale.map((product) => product.name), ...props.nameSuggestions]) {
    const key = productMatchKey(name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    names.push(name)
  }
  return names
})

const lineProduct = (line) => (line.productId ? (byId.value.get(line.productId) ?? null) : null)
const sameNameProduct = (line) => (line.productId ? null : (byName.value.get(productMatchKey(line.name)) ?? null))

const itemCount = computed(() => receipt.totalQuantity)
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <header class="flex items-start justify-between gap-3 border-b border-[#eadfce] px-4 py-4 dark:border-[#3d2e28] sm:px-5">
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-2">
          <h2 id="ticket-title" tabindex="-1" class="text-lg font-semibold text-black outline-none dark:text-[#f7f7f7]">{{ t('ticket.title') }}</h2>
          <span v-if="receipt.products.length" class="rounded-full bg-[#fff1d8] px-2.5 py-0.5 text-xs font-semibold text-[#854836] dark:bg-[#3a2a10] dark:text-[#FFB22C]" data-ticket-count>
            {{ t('ticket.items', itemCount) }}
          </span>
        </div>
        <p class="mt-1 truncate text-sm text-[#6b5a50] dark:text-[#b09080]">{{ receipt.receiptNumber }} · {{ t('app.draftSaved') }}</p>
      </div>
      <div class="flex shrink-0 items-center gap-1">
        <Button variant="ghost" size="sm" class="dark:text-[#f0c27a]" :disabled="!hasContent" :aria-label="t('ticket.startOverLabel')" data-start-over @click="emit('start-over')">
          <RotateCcw class="h-3.5 w-3.5" aria-hidden="true" />
          <span class="text-sm">{{ t('ticket.startOver') }}</span>
        </Button>
        <Button variant="ghost" size="icon" class="lg:hidden" :aria-label="t('ticket.close')" @click="emit('close')">
          <X class="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </header>

    <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain" data-ticket-body>
      <div v-if="pendingCount > 0" class="px-4 pt-4 sm:px-5">
        <button
          type="button"
          class="flex w-full items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2.5 text-left text-sm font-medium text-orange-900 transition-colors hover:bg-orange-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:opacity-60 dark:border-orange-900/60 dark:bg-orange-900/20 dark:text-orange-200"
          :disabled="isSyncing"
          @click="emit('sync')"
        >
          <Loader2 v-if="isSyncing" class="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          <CloudUpload v-else class="h-4 w-4 shrink-0" aria-hidden="true" />
          <span class="min-w-0 flex-1">{{ t('sync.pending', pendingCount) }}</span>
          <span class="shrink-0 underline underline-offset-2">{{ t('sync.now') }}</span>
        </button>
      </div>

      <div v-if="!receipt.products.length" class="flex flex-col items-center px-6 py-10 text-center" data-ticket-empty>
        <div class="grid h-12 w-12 place-items-center rounded-full bg-[#fff1d8] text-[#854836] dark:bg-[#3a2a10] dark:text-[#FFB22C]">
          <ShoppingBag class="h-6 w-6" aria-hidden="true" />
        </div>
        <p class="mt-3 font-semibold text-black dark:text-[#f7f7f7]">{{ t('ticket.emptyTitle') }}</p>
        <p class="mt-1 max-w-xs text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('ticket.emptyDescription') }}</p>
      </div>

      <TransitionGroup v-else name="ticket-line" tag="ul" class="divide-y divide-[#f1e8dc] dark:divide-[#3d2e28]" :aria-label="t('ticket.linesLabel')">
        <TicketLine
          v-for="line in receipt.products"
          :key="line.id"
          :line="line"
          :product="lineProduct(line)"
          :same-name-product="sameNameProduct(line)"
          :errors="receipt.productErrors[line.id]"
          :name-suggestions="suggestions"
          :issued-on="receipt.issuedOn"
          :can-apply-warranty="receipt.products.length > 1"
          :warranty-auto-filled="autoFilledIds.has(line.id)"
          draggable
          @update="receipt.updateProduct($event)"
          @step="receipt.stepLine"
          @remove="emit('remove-line', $event)"
          @apply-warranty="emit('apply-warranty', $event)"
          @name-picked="emit('name-picked', $event)"
          @name-blur="emit('name-blur', $event)"
          @save-to-products="emit('save-to-products', $event)"
          @use-product="receipt.linkLine"
          @reorder="receipt.reorderProducts"
        />
      </TransitionGroup>

      <div class="px-4 pb-4 sm:px-5" :class="receipt.products.length ? 'pt-1' : ''">
        <!-- The weight sits on the wrapper: style.css resets a button's font. -->
        <div class="text-sm font-semibold">
          <button
            type="button"
            class="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#d9c3a5] bg-[#fffcf6] px-3 text-[#854836] transition-colors hover:border-[#FFB22C] hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:border-[#5a4436] dark:bg-[#211c18] dark:text-[#FFB22C] dark:hover:bg-[#2a1f15]"
            data-ticket-add-custom
            @click="emit('add-custom')"
          >
            <Plus class="h-4 w-4" aria-hidden="true" />
            {{ t('picker.custom') }}
            <KbdBadge keys="Ctrl+Shift+Enter" />
          </button>
        </div>
      </div>

      <div class="border-t border-[#eadfce] px-4 py-4 dark:border-[#3d2e28] sm:px-5">
        <dl class="space-y-2.5 text-sm" data-ticket-totals>
          <div class="flex justify-between gap-4 text-[#6b5a50] dark:text-[#b09080]">
            <dt>{{ t('summary.subtotal') }}</dt>
            <dd class="font-medium tabular-nums text-black dark:text-[#f7f7f7]">{{ formatCurrency(receipt.subtotal) }}</dd>
          </div>
          <div class="flex justify-between gap-4 text-[#6b5a50] dark:text-[#b09080]">
            <dt>{{ t('summary.deliveryFee') }}</dt>
            <dd class="font-medium tabular-nums text-black dark:text-[#f7f7f7]">{{ formatCurrency(receipt.deliveryFee) }}</dd>
          </div>
          <div class="flex justify-between gap-4 text-[#6b5a50] dark:text-[#b09080]">
            <dt>{{ t('summary.discount') }}</dt>
            <dd class="font-medium tabular-nums text-black dark:text-[#f7f7f7]">{{ formatCurrency(receipt.discount) }}</dd>
          </div>
          <div v-if="receipt.warrantyCount" class="flex justify-between gap-4 text-[#6b5a50] dark:text-[#b09080]">
            <dt>{{ t('summary.warranty') }}</dt>
            <dd class="font-medium text-black dark:text-[#f7f7f7]">{{ t('summary.warrantyCount', { count: receipt.warrantyCount, total: receipt.products.length }) }}</dd>
          </div>
          <!-- Whether the shop's warranty conditions print, with a way to add them. -->
          <div v-if="receipt.warrantyCount" class="flex items-center justify-between gap-4 text-[#6b5a50] dark:text-[#b09080]">
            <dt>{{ t('summary.warrantyTerms') }}</dt>
            <dd v-if="businessInfo.warrantyTerms.trim()" class="font-medium text-black dark:text-[#f7f7f7]">{{ t('summary.warrantyTermsPrinted') }}</dd>
            <!-- The weight sits here: style.css resets a button's font (see the Tailwind layer note). -->
            <dd v-else-if="canEditShop" class="font-semibold">
              <button
                type="button"
                class="rounded text-[#854836] underline decoration-[#ffb22c] decoration-2 underline-offset-4 outline-none hover:text-black focus-visible:ring-2 focus-visible:ring-[#ffb22c] dark:text-[#f0c27a] dark:hover:text-white"
                :aria-label="t('summary.warrantyTermsAddLabel')"
                @click="emit('add-terms')"
              >
                {{ t('summary.warrantyTermsAdd') }}
              </button>
            </dd>
            <dd v-else class="font-medium text-black dark:text-[#f7f7f7]">{{ t('summary.warrantyTermsNone') }}</dd>
          </div>
        </dl>
      </div>

      <div class="border-t border-[#eadfce] px-4 py-4 dark:border-[#3d2e28] sm:px-5">
        <ReceiptOptions />
      </div>
    </div>

    <footer class="space-y-3 border-t border-[#eadfce] px-4 py-4 dark:border-[#3d2e28] sm:px-5">
      <!-- Always in view, however long the ticket. -->
      <dl>
        <div class="flex items-baseline justify-between gap-4 text-lg font-bold text-black dark:text-[#f7f7f7]">
          <dt>
            {{ t('summary.finalTotal') }}
            <span v-if="receipt.fixedTotal !== null" class="block text-xs font-medium text-[#6b5a50] dark:text-[#b09080]">{{ t('summary.fixedOverride') }}</span>
          </dt>
          <dd class="text-xl tabular-nums" data-final-total>{{ formatCurrency(receipt.finalTotal) }}</dd>
        </div>
      </dl>
      <div class="grid grid-cols-3 gap-2 text-xs font-semibold">
        <Button variant="outline" class="h-auto min-h-14 flex-col gap-1 px-1.5 py-2 text-center leading-tight" @click="emit('preview')">
          <Eye class="h-4 w-4" aria-hidden="true" />
          {{ t('app.preview') }}
        </Button>
        <Button variant="outline" class="h-auto min-h-14 flex-col gap-1 px-1.5 py-2 text-center leading-tight" :disabled="isCopying" @click="emit('copy-image')">
          <Loader2 v-if="isCopying" class="h-4 w-4 animate-spin" aria-hidden="true" />
          <Copy v-else class="h-4 w-4" aria-hidden="true" />
          {{ t('dialog.copyImage') }}
        </Button>
        <Button variant="outline" class="h-auto min-h-14 flex-col gap-1 px-1.5 py-2 text-center leading-tight" @click="emit('history')">
          <History class="h-4 w-4" aria-hidden="true" />
          {{ t('history.title') }}
        </Button>
      </div>
      <div class="text-base font-semibold">
        <Button class="h-12 w-full" :disabled="isGenerating" data-ticket-continue @click="emit('continue')">
          {{ t('app.continue') }}
        </Button>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.ticket-line-enter-active,
.ticket-line-leave-active {
  transition:
    opacity 160ms ease,
    transform 160ms ease;
}

.ticket-line-enter-from,
.ticket-line-leave-to {
  opacity: 0;
  transform: translateY(6px);
}

@media (prefers-reduced-motion: reduce) {
  .ticket-line-enter-active,
  .ticket-line-leave-active {
    transition: none;
  }
}
</style>
