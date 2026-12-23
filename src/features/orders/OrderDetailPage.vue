<script setup>
import { computed, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { AlertCircle, ArrowLeft, Check, Copy, CopyPlus, FileDown, Loader2, RotateCcw, ShieldCheck, Trash2 } from 'lucide-vue-next'
import Badge from '../../components/ui/Badge.vue'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import Toast from '../../components/ui/Toast.vue'
import ReceiptExporter from './ReceiptExporter.vue'
import ScaledReceipt from './ScaledReceipt.vue'
import { useOrders } from './useOrders'
import { receiptDraftHasContent } from '../agreements/lifecycle/receiptPrefill'
import { API_ENABLED } from '../../config'
import { useToast } from '../../composables/useToast'
import { deliveryServiceName, isPickup, orderStatus, orderStatusBadge, orderWhen } from '../../lib/orders'
import { localIsoDate } from '../../lib/receiptNumber'
import { formatDayAndClock } from '../../lib/time'
import { formatCurrency } from '../../lib/utils'
import { entryWarranties, formatWarrantyDate, warrantyLength, warrantyTimeLeft } from '../../lib/warranty'
import { useReceiptStore } from '../../stores/receiptStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useSettingsStore } from '../../stores/settingsStore'

// One order (plan-order-histories.md §3.4): its receipt as it prints, its details, and what can be
// done with it. A saved order can't be edited: duplicate it, then cancel this one.

const props = defineProps({
  id: { type: String, required: true },
})

const { t, locale } = useI18n()
const router = useRouter()
const receipt = useReceiptStore()
const session = useSessionStore()
const settings = useSettingsStore()
const orders = useOrders()
const { toast, showToast, dismissToast } = useToast()

const state = shallowRef('loading') // loading | ready | notfound | error
const order = shallowRef(null)
const changing = shallowRef(false)
// '' | 'cancel' | 'duplicate' | 'discard'
const asking = shallowRef('')
const exporter = useTemplateRef('exporter')
const exporting = computed(() => exporter.value?.busy ?? '')
let request = 0

async function load() {
  const current = ++request
  state.value = 'loading'
  try {
    const found = await orders.get(props.id)
    if (current !== request) return
    order.value = found
    state.value = found ? 'ready' : 'notfound'
  } catch {
    if (current === request) state.value = 'error'
  }
}
onMounted(load)
watch(() => props.id, load)
// Waiting on this device until now: it has reached the server, or the server refused it.
watch(
  () => orders.pending.value.find((entry) => entry.id === props.id)?.syncError,
  () => order.value?.syncStatus && load(),
)
watch(
  () => orders.pending.value.some((entry) => entry.id === props.id),
  (waiting) => !waiting && order.value?.syncStatus && !leaving && load(),
)

const waiting = computed(() => Boolean(order.value?.syncStatus))
const status = computed(() => orderStatus(order.value))
const badge = computed(() => orderStatusBadge(order.value))
const info = computed(() => order.value.customerInfo ?? {})
const customer = computed(() => info.value.customerName?.trim() || t('pdf.walkIn'))
const phoneKey = computed(() => (info.value.phoneNumber ?? '').replace(/\D/g, ''))
const canDelete = computed(() => !API_ENABLED || waiting.value || session.can('records.delete'))
const created = computed(() => [orderWhen(t, order.value, locale.value), order.value.createdBy ? t('history.by', { name: order.value.createdBy }) : ''].filter(Boolean).join(' · '))
const statusChange = computed(() => {
  const { statusChangedAt, statusChangedBy } = order.value
  if (!statusChangedAt) return ''
  const when = formatDayAndClock(statusChangedAt, locale.value)
  return statusChangedBy ? t('orders.detail.changedBy', { name: statusChangedBy, when }) : t('orders.detail.changed', { when })
})
const items = computed(() => {
  const warranties = new Map(entryWarranties(order.value, localIsoDate()).map((item) => [item.product, item]))
  return order.value.products.map((product, index) => {
    const warranty = warranties.get(product)
    return {
      key: product.id ?? index,
      name: product.name,
      quantity: product.quantity,
      total: formatCurrency(Number(product.quantity) * Number(product.unitPrice)),
      active: Boolean(warranty?.status.active),
      warranty: warranty
        ? `${t('history.warrantyLine', { length: warrantyLength(t, product.warranty), date: formatWarrantyDate(warranty.end) })} · ${warrantyTimeLeft(t, warranty.status)}`
        : '',
    }
  })
})
const sums = computed(() => {
  const { subtotal, deliveryFee, discount } = order.value.totals
  return [
    { label: t('summary.subtotal'), value: subtotal },
    { label: t('summary.deliveryFee'), value: deliveryFee },
    { label: t('summary.discount'), value: discount },
  ].filter((row, index) => index === 0 || Number(row.value) > 0)
})

async function setStatus(next) {
  if (changing.value) return
  changing.value = true
  const changed = await orders.setStatus(order.value, next)
  changing.value = false
  asking.value = ''
  if (changed) order.value = changed
}

function duplicate() {
  if (asking.value !== 'duplicate' && receiptDraftHasContent(receipt)) {
    asking.value = 'duplicate'
    return
  }
  asking.value = ''
  receipt.duplicateFrom(order.value)
  settings.selectedTemplate = order.value.templateType || 'standard'
  if (API_ENABLED) showToast({ type: 'success', title: t('toast.duplicatedTitle'), description: t('toast.duplicatedDescription') })
  router.push({ name: 'receipts' })
}

let leaving = false
async function remove() {
  // Not on the server yet, so there's no getting it back: ask first.
  if (waiting.value && asking.value !== 'discard') {
    asking.value = 'discard'
    return
  }
  if (changing.value) return
  changing.value = true
  leaving = true
  const gone = await orders.remove(order.value)
  changing.value = false
  asking.value = ''
  if (gone) router.push({ name: 'orders' })
  else leaving = false
}
const isAsking = (question) => computed({ get: () => asking.value === question, set: (open) => (asking.value = open ? question : '') })
const askCancel = isAsking('cancel')
const askDuplicate = isAsking('duplicate')
const askDiscard = isAsking('discard')

const linkClass = 'text-[#854836] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]'
const headingClass = 'text-sm font-semibold text-[#6b5a50] dark:text-[#b09080]'
</script>

<template>
  <main
    class="bg-[#f7f7f7] px-4 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8"
    :class="API_ENABLED ? 'min-h-[calc(100svh-3.5rem)] pb-10 pt-4' : 'min-h-svh pb-10 pt-4'"
  >
    <div class="mx-auto max-w-6xl">
      <RouterLink :to="{ name: 'orders' }" class="inline-flex min-h-11 items-center gap-1.5 rounded-md text-sm font-medium" :class="linkClass" data-back-to-orders>
        <ArrowLeft class="h-4 w-4" aria-hidden="true" />
        {{ t('orders.list.title') }}
      </RouterLink>

      <div v-if="state === 'loading' && !order" class="mt-4 space-y-3" :aria-label="t('ui.loading')">
        <Skeleton class="h-8 w-56" />
        <Skeleton class="h-96 w-full" />
      </div>
      <div v-else-if="state === 'notfound' || !order" class="mt-10 flex flex-col items-center gap-3 text-center" role="alert">
        <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
        <p class="font-semibold">{{ state === 'notfound' ? t('orders.detail.notFound') : t('orders.detail.loadFailed') }}</p>
        <Button v-if="state !== 'notfound'" variant="outline" @click="load">{{ t('history.retry') }}</Button>
      </div>

      <template v-else>
        <div class="mt-1 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div class="min-w-0">
            <h1 class="break-words text-xl font-bold sm:text-2xl">{{ order.receiptNumber }}</h1>
            <p class="mt-0.5 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ created }}</p>
          </div>
          <div class="grid grid-cols-2 gap-2 text-sm font-semibold sm:flex sm:flex-wrap">
            <Button class="h-11 px-3" :disabled="Boolean(exporting)" data-order-copy @click="exporter.copyImage(order)">
              <Loader2 v-if="exporting.startsWith('copy-')" class="h-4 w-4 animate-spin" aria-hidden="true" />
              <Copy v-else class="h-4 w-4" aria-hidden="true" />
              {{ t('history.copyImage') }}
            </Button>
            <Button variant="outline" class="h-11 px-3" :disabled="Boolean(exporting)" data-order-pdf @click="exporter.downloadPdf(order)">
              <Loader2 v-if="exporting.startsWith('pdf-')" class="h-4 w-4 animate-spin" aria-hidden="true" />
              <FileDown v-else class="h-4 w-4" aria-hidden="true" />
              {{ t('orders.saved.pdf') }}
            </Button>
            <Button variant="outline" class="h-11 px-3" data-order-duplicate @click="duplicate">
              <CopyPlus class="h-4 w-4" aria-hidden="true" />
              {{ t('history.duplicate') }}
            </Button>
            <Button v-if="canDelete" variant="outline" class="h-11 px-3 text-rose-700 dark:text-rose-300" :disabled="changing" data-order-delete @click="remove">
              <Trash2 class="h-4 w-4" aria-hidden="true" />
              {{ t('history.delete') }}
            </Button>
          </div>
        </div>

        <div class="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div class="space-y-4 lg:col-start-2 lg:row-start-1">
            <Card class="p-4" data-order-status-card>
              <h2 :class="headingClass">{{ t('orders.saved.status') }}</h2>
              <div class="mt-2" aria-live="polite">
                <Badge v-if="waiting" :tone="order.syncStatus === 'failed' ? 'rose' : 'orange'">{{ order.syncStatus === 'failed' ? t('history.syncFailed') : t('history.pending') }}</Badge>
                <Badge v-else :tone="badge.tone" class="px-3 py-1 text-sm" data-order-status>{{ t(`orders.status.${badge.key}`) }}</Badge>
                <p v-if="statusChange" class="mt-2 text-xs text-[#6b5a50] dark:text-[#b09080]" data-status-change>{{ statusChange }}</p>
              </div>
              <template v-if="waiting">
                <p v-if="order.syncError" class="mt-2 text-sm text-rose-700 dark:text-rose-300">{{ order.syncError }}</p>
                <p class="mt-2 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('orders.detail.waiting') }}</p>
              </template>
              <div v-else-if="status === 'open'" class="mt-4 flex flex-wrap gap-2 text-sm font-semibold">
                <Button class="h-11 flex-1 whitespace-nowrap px-3" :disabled="changing" data-order-complete @click="setStatus('completed')">
                  <Loader2 v-if="changing" class="h-4 w-4 animate-spin" aria-hidden="true" />
                  <Check v-else class="h-4 w-4" aria-hidden="true" />
                  {{ t('orders.detail.complete') }}
                </Button>
                <Button variant="outline" class="h-11 whitespace-nowrap px-3" :disabled="changing" data-order-cancel @click="asking = 'cancel'">{{ t('orders.detail.cancel') }}</Button>
              </div>
              <div v-else class="mt-4 flex flex-wrap gap-2 text-sm font-semibold">
                <Button variant="outline" class="h-11 flex-1 whitespace-nowrap px-3" :disabled="changing" data-order-reopen @click="setStatus('open')">
                  <RotateCcw class="h-4 w-4" aria-hidden="true" />
                  {{ status === 'completed' && isPickup(info) ? t('orders.saved.notPickedUp') : t('orders.detail.reopen') }}
                </Button>
                <Button v-if="status === 'completed'" variant="outline" class="h-11 whitespace-nowrap px-3" :disabled="changing" data-order-cancel @click="asking = 'cancel'">{{ t('orders.detail.cancel') }}</Button>
              </div>
            </Card>

            <Card class="p-4 text-sm">
              <h2 :class="headingClass">{{ t('orders.saved.customer') }}</h2>
              <p class="mt-2 text-base font-semibold">
                <RouterLink v-if="API_ENABLED && phoneKey && !waiting" :to="{ name: 'customer', params: { phone: phoneKey } }" :class="linkClass" data-order-customer>{{ customer }}</RouterLink>
                <template v-else>{{ customer }}</template>
              </p>
              <a v-if="phoneKey" :href="`tel:${phoneKey}`" class="mt-1 inline-block tabular-nums" :class="linkClass">{{ info.phoneNumber }}</a>
            </Card>

            <Card class="p-4 text-sm">
              <h2 :class="headingClass">{{ t('orders.saved.delivery') }}</h2>
              <p class="mt-2 font-medium">{{ deliveryServiceName(t, info) || '–' }}</p>
              <p v-if="info.deliveryAddress" class="mt-1 whitespace-pre-line break-words text-[#6b5a50] dark:text-[#b09080]">{{ info.deliveryAddress }}</p>
            </Card>

            <Card class="p-4 text-sm">
              <h2 :class="headingClass">{{ t('orders.detail.items') }}</h2>
              <ul class="mt-2 space-y-2">
                <li v-for="item in items" :key="item.key">
                  <div class="flex justify-between gap-4">
                    <span class="min-w-0 break-words">{{ item.name }} &times; {{ item.quantity }}</span>
                    <span class="shrink-0 font-medium tabular-nums">{{ item.total }}</span>
                  </div>
                  <p v-if="item.warranty" class="mt-0.5 flex items-start gap-1.5 text-xs font-medium" :class="item.active ? 'text-emerald-700 dark:text-emerald-300' : 'text-[#6b5a50] dark:text-[#b09080]'" data-warranty-detail>
                    <ShieldCheck class="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {{ item.warranty }}
                  </p>
                </li>
              </ul>
              <dl class="mt-3 space-y-1.5 border-t border-[#eadfce] pt-3 dark:border-[#3d2e28]">
                <div v-for="row in sums" :key="row.label" class="flex justify-between gap-4 text-[#6b5a50] dark:text-[#b09080]">
                  <dt>{{ row.label }}</dt>
                  <dd class="tabular-nums">{{ formatCurrency(row.value) }}</dd>
                </div>
                <div class="flex items-baseline justify-between gap-4 text-lg font-bold">
                  <dt>{{ t('orders.saved.total') }}</dt>
                  <dd class="tabular-nums" data-order-total>{{ formatCurrency(order.totals.finalTotal) }}</dd>
                </div>
              </dl>
            </Card>

            <Card v-if="info.notes || order.agreementId" class="p-4 text-sm">
              <h2 :class="headingClass">{{ t('dialog.notes') }}</h2>
              <p v-if="info.notes" class="mt-2 whitespace-pre-line break-words">{{ info.notes }}</p>
              <RouterLink v-if="API_ENABLED && order.agreementId" :to="{ name: 'agreement', params: { id: order.agreementId } }" class="mt-2 inline-block font-medium" :class="linkClass" data-order-agreement>{{ t('orders.detail.agreement') }}</RouterLink>
            </Card>
          </div>

          <section class="overflow-hidden rounded-xl border border-[#eadfce] bg-white dark:border-[#3d2e28] lg:col-start-1 lg:row-start-1" :aria-label="t('orders.detail.receipt')" data-order-receipt>
            <ScaledReceipt :entry="order" />
          </section>
        </div>
      </template>
    </div>

    <ConfirmDialog v-model:open="askCancel" :title="t('orders.detail.cancelTitle')" :description="t('orders.detail.cancelDescription')" :confirm-label="t('orders.detail.cancel')" :cancel-label="t('orders.detail.keep')" destructive :loading="changing" @confirm="setStatus('cancelled')" />
    <ConfirmDialog v-model:open="askDuplicate" :title="t('orders.detail.replaceTitle')" :description="t('orders.detail.replaceDescription')" :confirm-label="t('orders.detail.replace')" @confirm="duplicate" />
    <ConfirmDialog v-model:open="askDiscard" :title="t('orders.detail.discardTitle')" :description="t('orders.detail.discardDescription')" :confirm-label="t('history.delete')" destructive :loading="changing" @confirm="remove" />
    <ReceiptExporter ref="exporter" />
    <Toast v-if="!API_ENABLED" :toast="toast" @dismiss="dismissToast" />
  </main>
</template>
