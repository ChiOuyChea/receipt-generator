<script setup>
import { computed, nextTick, onMounted, shallowRef, useTemplateRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { AlertCircle, ArrowLeft, ChevronRight, Copy, FileText, Phone, Plus, ShieldCheck } from 'lucide-vue-next'
import Badge from '../../components/ui/Badge.vue'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import AgreementListHeader from '../agreements/AgreementListHeader.vue'
import AgreementListRow from '../agreements/AgreementListRow.vue'
import PaymentDialogs from '../payments/PaymentDialogs.vue'
import ScheduleDialog from '../agreements/ScheduleDialog.vue'
import BuyerCancelFlow from '../agreements/lifecycle/BuyerCancelFlow.vue'
import { useDocumentShop } from '../agreements/useDocumentShop'
import { copyText } from '../agreements/lifecycle/reminderMessage'
import { formatIsoDate } from '../payments/paymentModel'
import { useAgreementsStore } from '../../stores/agreementsStore'
import { showToast } from '../../composables/useToast'
import { formatCents } from '../../lib/money'
import { isCancelled, orderStatusBadge } from '../../lib/orders'
import { localIsoDate } from '../../lib/receiptNumber'
import { normalizeWarranty, warrantyLength, warrantyStatus, warrantyTimeLeft } from '../../lib/warranty'

// One customer (Phase 6): what they owe and have paid, their agreements and receipts, and a quick
// way to start a new agreement for them.

const props = defineProps({
  phone: { type: String, required: true },
})

const { t } = useI18n()
const router = useRouter()
const agreementsStore = useAgreementsStore()
const state = shallowRef('loading')
const customer = shallowRef(null)

// Agreements go through the shared store, so payments recorded from here update the rows too.
const agreementIds = shallowRef([])
const agreements = computed(() => agreementIds.value.map((id) => agreementsStore.byId[id]).filter(Boolean))

async function fetchCustomer() {
  const { customersApi } = await import('../../api/endpoints')
  const data = await customersApi.get(props.phone)
  agreementIds.value = data.agreements.map((agreement) => agreementsStore.remember(agreement).id)
  customer.value = data
}

async function load() {
  state.value = 'loading'
  try {
    await fetchCustomer()
    state.value = 'ready'
  } catch (error) {
    state.value = error.response?.status === 404 ? 'notfound' : 'error'
  }
}

// "+ Payment" on an agreement row: the same dialogs as on the agreements list. Afterwards the
// totals above are fetched again quietly (the rows already follow the shared store).
const shop = useDocumentShop()
const paymentDialogs = useTemplateRef('paymentDialogs')
const payingId = shallowRef(null)
const payingAgreement = computed(() => (payingId.value ? agreementsStore.byId[payingId.value] : null))
const hasPaymentAction = computed(() => agreements.value.some((agreement) => agreement.can?.record_payment))
// "Set" on a row without a payment schedule (Phase 7): the row updates from the store.
const schedulingId = shallowRef(null)
const schedulingAgreement = computed(() => (schedulingId.value ? agreementsStore.byId[schedulingId.value] : null))
const isScheduleOpen = shallowRef(false)

function setSchedule(agreement) {
  schedulingId.value = agreement.id
  isScheduleOpen.value = true
}

async function recordPayment(agreement) {
  payingId.value = agreement.id
  await nextTick()
  paymentDialogs.value?.openRecord()
}

function onPaymentsChanged() {
  fetchCustomer().catch(() => {})
}

// "⋯ → Buyer cancels…" on an agreement row (plan-for-review C4): the letter shows, and the
// totals above are fetched again (the money stays paid, nothing more is owed).
const hasRowMenu = computed(() => agreements.value.some((agreement) => agreement.can?.buyer_cancel))
const buyerCancelFlow = useTemplateRef('buyerCancelFlow')

function buyerCancel(agreement) {
  buyerCancelFlow.value?.start(agreement)
}

async function reviewPayments(agreement) {
  if (!agreement) return
  payingId.value = agreement.id
  await nextTick()
  paymentDialogs.value?.openReview()
}

const stats = computed(() => {
  const c = customer.value
  if (!c) return []
  return [
    { label: t('customers.stats.owed'), value: formatCents(c.owed_cents), strong: c.owed_cents > 0 },
    { label: t('customers.stats.paid'), value: formatCents(c.paid_cents) },
    { label: t('customers.stats.agreements'), value: String(c.agreements_count), hint: t('customers.stats.active', { count: c.active_count }) },
    { label: t('customers.stats.receipts'), value: String(c.receipts_count), hint: formatCents(c.receipts_total_cents) },
  ]
})
const otherNames = computed(() => (customer.value?.names ?? []).filter((name) => name !== customer.value?.name))

// Warranties (plan-warranty.md §3.6): the ones still running first, soonest to end at the top; the
// ended ones folded away, most recently ended first.
const showEndedWarranties = shallowRef(false)
const warranties = computed(() => {
  const today = localIsoDate()
  const rows = (customer.value?.warranties ?? []).map((item, index) => {
    const status = warrantyStatus(item.warranty_ends_on, today)
    const quantity = Number(item.quantity)
    return {
      // One receipt can list the same product twice with the same length: the server's order tells them apart.
      key: `${item.receipt_id}-${index}`,
      orderId: item.receipt_id,
      name: item.name,
      quantity: Number.isFinite(quantity) && quantity !== 1 ? String(quantity) : '',
      meta: t('customers.warrantyMeta', {
        number: item.receipt_number,
        length: warrantyLength(t, normalizeWarranty({ value: item.warranty_value, unit: item.warranty_unit })),
      }),
      end: item.warranty_ends_on,
      active: Boolean(status?.active),
      badge: status?.active
        ? `${t('customers.warrantyUntil', { date: formatIsoDate(item.warranty_ends_on) })} · ${warrantyTimeLeft(t, status)}`
        : `${warrantyTimeLeft(t, status)} · ${formatIsoDate(item.warranty_ends_on)}`,
    }
  })
  return {
    active: rows.filter((row) => row.active).sort((a, b) => a.end.localeCompare(b.end)),
    ended: rows.filter((row) => !row.active).sort((a, b) => b.end.localeCompare(a.end)),
  }
})
const hasWarranties = computed(() => warranties.value.active.length + warranties.value.ended.length > 0)

// Each receipt with its status as an order.
const receipts = computed(() =>
  (customer.value?.receipts ?? []).map((receipt) => ({
    ...receipt,
    badge: orderStatusBadge({ status: receipt.status, customerInfo: { deliveryService: receipt.delivery_service } }),
    cancelled: isCancelled(receipt),
  })),
)

function newAgreement() {
  router.push({ name: 'agreement-new', query: { buyer_name: customer.value.name, buyer_phone: customer.value.phone } })
}

async function copyPhone() {
  const copied = await copyText(customer.value.phone)
  showToast(copied ? { type: 'success', title: t('customers.phoneCopied') } : { type: 'error', title: t('customers.phoneCopyFailed') })
}

watch(() => props.phone, load)
onMounted(load)
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 pb-10 pt-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8">
    <div class="mx-auto max-w-6xl">
      <RouterLink
        :to="{ name: 'customers' }"
        class="inline-flex min-h-10 items-center gap-1.5 rounded-md text-sm font-medium text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
      >
        <ArrowLeft class="h-4 w-4" aria-hidden="true" />
        {{ t('customers.title') }}
      </RouterLink>

      <div v-if="state === 'loading'" class="mt-4 space-y-3">
        <Skeleton class="h-8 w-56" />
        <Skeleton class="h-24 w-full" />
        <Skeleton class="h-48 w-full" />
      </div>
      <div v-else-if="!customer" class="mt-10 flex flex-col items-center gap-3 text-center" role="alert">
        <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
        <p class="font-semibold">{{ state === 'notfound' ? t('customers.notFound') : t('customers.loadFailed') }}</p>
        <Button variant="outline" @click="load">{{ t('team.retry') }}</Button>
      </div>

      <template v-else>
        <div class="mt-2 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div class="min-w-0">
            <h1 class="text-2xl font-bold">{{ customer.name || t('customers.noName') }}</h1>
            <p class="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#6b5a50] dark:text-[#b09080]">
              <a :href="`tel:${customer.phone_key}`" class="inline-flex min-h-10 items-center gap-1.5 font-medium tabular-nums text-[#854836] hover:underline dark:text-[#FFB22C]">
                <Phone class="h-4 w-4" aria-hidden="true" />
                {{ customer.phone }}
              </a>
              <button
                type="button"
                class="grid h-10 w-10 place-items-center rounded-md hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:hover:bg-[#2d2420]"
                :aria-label="t('customers.copyPhone')"
                @click="copyPhone"
              >
                <Copy class="h-4 w-4" aria-hidden="true" />
              </button>
            </p>
            <p v-if="otherNames.length" class="mt-1 text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('customers.alsoKnownAs', { names: otherNames.join(', ') }) }}</p>
          </div>
          <Button @click="newAgreement">
            <Plus class="h-4 w-4" aria-hidden="true" />
            {{ t('customers.newAgreement') }}
          </Button>
        </div>

        <div class="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div v-for="stat in stats" :key="stat.label" class="rounded-xl border border-[#eadfce] bg-white p-4 dark:border-[#3d2e28] dark:bg-[#252320]">
            <p class="text-xs font-medium text-[#6b5a50] dark:text-[#b09080]">{{ stat.label }}</p>
            <p class="mt-1 text-xl font-bold tabular-nums" :class="stat.strong ? 'text-[#854836] dark:text-[#FFB22C]' : 'text-black dark:text-[#f7f7f7]'">{{ stat.value }}</p>
            <p v-if="stat.hint" class="mt-0.5 text-xs text-[#a0856e] dark:text-[#7a6050]">{{ stat.hint }}</p>
          </div>
        </div>

        <Card class="mt-5 overflow-hidden">
          <h2 class="px-4 pt-4 text-sm font-semibold text-[#6b5a50] dark:text-[#b09080] sm:px-6">{{ t('customers.agreementsTitle') }}</h2>
          <p v-if="!agreements.length" class="px-4 py-6 text-sm text-[#6b5a50] dark:text-[#b09080] sm:px-6">{{ t('customers.noAgreements') }}</p>
          <template v-else>
            <AgreementListHeader class="mt-2 border-t" :action-column="hasPaymentAction" :menu-column="hasRowMenu" />
            <ul class="mt-2 divide-y divide-[#eadfce] border-t border-[#eadfce] dark:divide-[#3d2e28] dark:border-[#3d2e28] md:mt-0 md:border-t-0">
              <AgreementListRow
                v-for="agreement in agreements"
                :key="agreement.id"
                :agreement="agreement"
                :action-column="hasPaymentAction"
                :menu-column="hasRowMenu"
                @record-payment="recordPayment"
                @set-schedule="setSchedule"
                @buyer-cancel="buyerCancel"
              />
            </ul>
          </template>
        </Card>

        <Card v-if="hasWarranties" class="mt-5 overflow-hidden" data-customer-warranties>
          <h2 class="px-4 pt-4 text-sm font-semibold text-[#6b5a50] dark:text-[#b09080] sm:px-6">{{ t('customers.warrantiesTitle') }}</h2>
          <p v-if="!warranties.active.length" class="px-4 pb-1 pt-3 text-sm text-[#6b5a50] dark:text-[#b09080] sm:px-6">{{ t('customers.noActiveWarranties') }}</p>
          <ul v-else class="mt-2 divide-y divide-[#eadfce] border-t border-[#eadfce] dark:divide-[#3d2e28] dark:border-[#3d2e28]">
            <li v-for="item in warranties.active" :key="item.key" class="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm sm:px-6">
              <ShieldCheck class="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span class="min-w-0 flex-1 basis-48">
                <span class="block font-semibold text-black dark:text-[#f7f7f7]">{{ item.name }}<template v-if="item.quantity"> &times; {{ item.quantity }}</template></span>
                <RouterLink :to="{ name: 'order', params: { id: item.orderId } }" class="block w-fit rounded-sm text-xs text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]">{{ item.meta }}</RouterLink>
              </span>
              <Badge tone="green" class="ml-7 max-w-full whitespace-normal rounded-xl sm:ml-0">{{ item.badge }}</Badge>
            </li>
          </ul>
          <template v-if="warranties.ended.length">
            <button
              type="button"
              class="flex min-h-11 w-full items-center gap-1.5 border-t border-[#eadfce] px-4 text-left text-[#854836] hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FFB22C] dark:border-[#3d2e28] dark:text-[#FFB22C] dark:hover:bg-[#2a1f15] sm:px-6"
              :aria-expanded="showEndedWarranties"
              aria-controls="customer-ended-warranties"
              @click="showEndedWarranties = !showEndedWarranties"
            >
              <ChevronRight class="h-4 w-4 transition-transform" :class="{ 'rotate-90': showEndedWarranties }" aria-hidden="true" />
              <!-- The size sits on a span: style.css resets a button's font. -->
              <span class="text-sm font-medium">{{ showEndedWarranties ? t('customers.hideEnded') : t('customers.showEnded', { count: warranties.ended.length }) }}</span>
            </button>
            <ul
              v-show="showEndedWarranties"
              id="customer-ended-warranties"
              class="divide-y divide-[#eadfce] border-t border-[#eadfce] dark:divide-[#3d2e28] dark:border-[#3d2e28]"
            >
              <li v-for="item in warranties.ended" :key="item.key" class="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm sm:px-6">
                <ShieldCheck class="h-4 w-4 shrink-0 text-[#a0856e]" aria-hidden="true" />
                <span class="min-w-0 flex-1 basis-48">
                  <span class="block font-medium text-[#3d2e28] dark:text-[#d9c9bd]">{{ item.name }}<template v-if="item.quantity"> &times; {{ item.quantity }}</template></span>
                  <RouterLink :to="{ name: 'order', params: { id: item.orderId } }" class="block w-fit rounded-sm text-xs text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]">{{ item.meta }}</RouterLink>
                </span>
                <Badge tone="neutral" class="ml-7 max-w-full whitespace-normal rounded-xl sm:ml-0">{{ item.badge }}</Badge>
              </li>
            </ul>
          </template>
        </Card>

        <Card class="mt-5 overflow-hidden">
          <h2 class="px-4 pt-4 text-sm font-semibold text-[#6b5a50] dark:text-[#b09080] sm:px-6">{{ t('customers.receiptsTitle') }}</h2>
          <p v-if="!receipts.length" class="px-4 py-6 text-sm text-[#6b5a50] dark:text-[#b09080] sm:px-6">{{ t('customers.noReceipts') }}</p>
          <ul v-else class="mt-2 divide-y divide-[#eadfce] border-t border-[#eadfce] dark:divide-[#3d2e28] dark:border-[#3d2e28]">
            <li
              v-for="receipt in receipts"
              :key="receipt.id"
              class="relative flex items-center gap-3 px-4 py-3 text-sm transition-colors hover:bg-[#fff8ed] dark:hover:bg-[#2d2420] sm:px-6"
              :data-customer-receipt="receipt.id"
            >
              <FileText class="h-4 w-4 shrink-0 text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <!-- The link covers the row. -->
                <RouterLink
                  :to="{ name: 'order', params: { id: receipt.id } }"
                  class="block font-semibold text-[#854836] after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-[#FFB22C] dark:text-[#FFB22C]"
                  >{{ receipt.receipt_number }}</RouterLink
                >
                <span class="block text-xs text-[#6b5a50] dark:text-[#b09080]">{{ formatIsoDate(receipt.issued_on) }}<template v-if="receipt.customer_name"> · {{ receipt.customer_name }}</template></span>
              </span>
              <Badge :tone="receipt.badge.tone" data-order-status>{{ t(`orders.status.${receipt.badge.key}`) }}</Badge>
              <span class="shrink-0 font-semibold tabular-nums" :class="{ 'line-through opacity-60': receipt.cancelled }">{{ formatCents(receipt.final_total_cents ?? 0) }}</span>
            </li>
          </ul>
        </Card>
      </template>
    </div>
    <PaymentDialogs ref="paymentDialogs" :agreement="payingAgreement" :shop="shop" @changed="onPaymentsChanged" />
    <ScheduleDialog v-model:open="isScheduleOpen" :agreement="schedulingAgreement" />
    <BuyerCancelFlow ref="buyerCancelFlow" @done="onPaymentsChanged" @review="reviewPayments" />
  </main>
</template>
