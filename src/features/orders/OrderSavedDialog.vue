<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, CloudUpload, Copy, FileDown, Loader2, Plus, ReceiptText } from 'lucide-vue-next'
import Badge from '../../components/ui/Badge.vue'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import { deliveryServiceName, isPickup, orderStatus, orderStatusBadge } from '../../lib/orders'
import { formatCurrency } from '../../lib/utils'

// Shown once an order is saved: send its image, download its PDF, open it, or start the next one.
// The receipt form behind it is already empty, so closing this in any way loses nothing.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  // The saved order (a history entry).
  order: { type: Object, default: null },
  // Saved on this device only, until the connection is back.
  queued: { type: Boolean, default: false },
  // 'pdf-<id>' or 'copy-<id>' while one is being made.
  busy: { type: String, default: '' },
  // What has been done with this order: the buttons say so.
  copied: { type: Boolean, default: false },
  downloaded: { type: Boolean, default: false },
  changingStatus: { type: Boolean, default: false },
  canView: { type: Boolean, default: false },
})

const emit = defineEmits(['copy-image', 'download-pdf', 'view', 'set-status'])
const { t } = useI18n()

const badge = computed(() => (props.order ? orderStatusBadge(props.order) : null))
const isOpen = computed(() => orderStatus(props.order) === 'open')
const rows = computed(() =>
  props.order
    ? [
        { label: t('orders.saved.customer'), value: props.order.customerInfo.customerName?.trim() || t('pdf.walkIn') },
        { label: t('orders.saved.delivery'), value: deliveryServiceName(t, props.order.customerInfo) || '–' },
      ]
    : [],
)
</script>

<template>
  <Dialog v-model:open="open" :title="t('orders.saved.title')" :description="order?.receiptNumber ?? ''" sheet-on-mobile :close-on-backdrop="false" data-order-saved>
    <div v-if="order" class="space-y-5">
      <div class="grid place-items-center">
        <span class="grid h-14 w-14 place-items-center rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
          <Check class="h-7 w-7" aria-hidden="true" />
        </span>
      </div>

      <p
        v-if="queued"
        class="flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2.5 text-sm text-orange-900 dark:border-orange-900/60 dark:bg-orange-900/20 dark:text-orange-200"
        role="status"
        data-order-queued
      >
        <CloudUpload class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {{ t('orders.saved.queued') }}
      </p>

      <dl class="space-y-2.5 rounded-xl border border-[#eadfce] bg-[#faf9f7] p-4 text-sm dark:border-[#3d2e28] dark:bg-[#1e1b18]">
        <div v-for="row in rows" :key="row.label" class="flex justify-between gap-4">
          <dt class="shrink-0 text-[#6b5a50] dark:text-[#b09080]">{{ row.label }}</dt>
          <dd class="min-w-0 break-words text-right font-semibold text-black dark:text-[#f7f7f7]">{{ row.value }}</dd>
        </div>
        <div class="flex items-center justify-between gap-4">
          <dt class="text-[#6b5a50] dark:text-[#b09080]">{{ t('orders.saved.status') }}</dt>
          <dd aria-live="polite"><Badge :tone="badge.tone" data-order-status>{{ t(`orders.status.${badge.key}`) }}</Badge></dd>
        </div>
        <div class="flex items-baseline justify-between gap-4 border-t border-[#eadfce] pt-2.5 dark:border-[#3d2e28]">
          <dt class="text-[#6b5a50] dark:text-[#b09080]">{{ t('orders.saved.total') }}</dt>
          <dd class="text-xl font-bold tabular-nums text-black dark:text-[#f7f7f7]">{{ formatCurrency(order.totals.finalTotal) }}</dd>
        </div>
        <!-- A pickup starts completed. Its status is on the server, so it waits for the sync. -->
        <div v-if="isPickup(order.customerInfo) && !queued" class="text-sm font-semibold">
          <Button variant="outline" class="h-11 w-full" :disabled="changingStatus" data-order-waiting @click="emit('set-status', isOpen ? 'completed' : 'open')">
            <Loader2 v-if="changingStatus" class="h-4 w-4 animate-spin" aria-hidden="true" />
            {{ isOpen ? t('orders.saved.pickedUp') : t('orders.saved.notPickedUp') }}
          </Button>
        </div>
      </dl>

      <div class="space-y-2">
        <div class="text-base font-semibold">
          <Button class="h-12 w-full" :disabled="Boolean(busy)" data-autofocus data-order-copy @click="emit('copy-image')">
            <Loader2 v-if="busy.startsWith('copy-')" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <Check v-else-if="copied" class="h-4 w-4" aria-hidden="true" />
            <Copy v-else class="h-4 w-4" aria-hidden="true" />
            {{ copied ? t('orders.saved.copied') : t('dialog.copyImage') }}
          </Button>
        </div>
        <div class="grid gap-2 text-sm font-semibold" :class="canView ? 'grid-cols-2' : 'grid-cols-1'">
          <Button variant="outline" class="h-11 px-2" :disabled="Boolean(busy)" data-order-pdf @click="emit('download-pdf')">
            <Loader2 v-if="busy.startsWith('pdf-')" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <Check v-else-if="downloaded" class="h-4 w-4" aria-hidden="true" />
            <FileDown v-else class="h-4 w-4" aria-hidden="true" />
            {{ downloaded ? t('history.pdfDownloadedTitle') : t('orders.saved.pdf') }}
          </Button>
          <Button v-if="canView" variant="outline" class="h-11 px-2" data-order-view @click="emit('view')">
            <ReceiptText class="h-4 w-4" aria-hidden="true" />
            {{ t('orders.saved.view') }}
          </Button>
        </div>
        <div class="text-sm font-semibold">
          <Button variant="ghost" class="h-11 w-full shadow-none dark:text-[#FFB22C]" data-order-new @click="open = false">
            <Plus class="h-4 w-4" aria-hidden="true" />
            {{ t('orders.saved.newReceipt') }}
          </Button>
        </div>
      </div>
    </div>
  </Dialog>
</template>
