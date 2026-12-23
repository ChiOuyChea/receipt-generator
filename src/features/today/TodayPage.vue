<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { AlertCircle, AlertTriangle, BadgeCheck, CalendarX2, ChevronLeft, ChevronRight, CloudOff, FilePlus2, Loader2, Plus, ReceiptText } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import EmptyState from '../../components/ui/EmptyState.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import ConfirmReviewDialog from '../payments/ConfirmReviewDialog.vue'
import PaymentDialogs from '../payments/PaymentDialogs.vue'
import AgreementPicker from './AgreementPicker.vue'
import DayHeader from './DayHeader.vue'
import DayPaymentList from './DayPaymentList.vue'
import DayReceiptList from './DayReceiptList.vue'
import DayTimeline from './DayTimeline.vue'
import DayTotals from './DayTotals.vue'
import FollowUpList from './FollowUpList.vue'
import { chunk, isIsoDate } from './dayModel'
import { addDaysIso, formatIsoDate, fromApiPayment, paymentsToConfirm } from '../payments/paymentModel'
import { useDocumentShop } from '../agreements/useDocumentShop'
import { errorMessage } from '../../api/errors'
import { showToast } from '../../composables/useToast'
import { formatCents } from '../../lib/money'
import { isCancelled } from '../../lib/orders'
import { localIsoDate } from '../../lib/receiptNumber'
import { formatClock, formatDayLabel } from '../../lib/time'
import { useAgreementsStore } from '../../stores/agreementsStore'
import { useDayStore } from '../../stores/dayStore'
import { usePaymentsStore } from '../../stores/paymentsStore'
import { useSessionStore } from '../../stores/sessionStore'

// The Today screen (Phase 8, plan-phase8-today.md §4): what happened on a day (today by default),
// what's still to confirm, and who to follow up. `?date=` fixes a past day; without it the page
// follows today, past midnight too. On phones the sections are tabs (`?tab=`).

const REFRESH_MS = 60 * 1000
const TABS = ['payments', 'follow-up', 'receipts', 'activity']

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const store = useDayStore()
const session = useSessionStore()
const agreements = useAgreementsStore()
const payments = usePaymentsStore()
const shop = useDocumentShop()
const paymentDialogs = useTemplateRef('paymentDialogs')

const day = computed(() => store.day)
const canConfirm = computed(() => session.can('payments.confirm'))
const online = shallowRef(typeof navigator === 'undefined' ? true : navigator.onLine !== false)
const offline = computed(() => store.offline || session.isOffline || !online.value)
const method = shallowRef('')

// ── Which day ─────────────────────────────────────────────────────────────────
const requestedDate = computed(() => (isIsoDate(route.query.date) && route.query.date < localIsoDate() ? route.query.date : null))
const shownDate = computed(() => day.value?.date ?? requestedDate.value ?? localIsoDate())
const today = computed(() => day.value?.today ?? localIsoDate())

function go(date) {
  router.replace({ query: { ...route.query, date: date ?? undefined } })
}

watch(
  requestedDate,
  (date) => {
    method.value = ''
    // A future or malformed date in the link: show today, and say so in the address bar.
    if (route.query.date !== undefined && !date) router.replace({ query: { ...route.query, date: undefined } })
    store.load(date).catch(() => {})
  },
  { immediate: true },
)

const tab = computed({
  get: () => (TABS.includes(route.query.tab) ? route.query.tab : 'payments'),
  set: (value) => router.replace({ query: { ...route.query, tab: value === 'payments' ? undefined : value } }),
})

// ── Live: every minute while visible, on focus, when the connection comes back ──
let timer = null
let disconnect = null
function onVisible() {
  if (document.visibilityState === 'visible') store.refresh()
}
function onFocus() {
  store.refresh()
}
function onOnline() {
  online.value = true
  store.refresh()
}
function onOffline() {
  online.value = false
}
onMounted(() => {
  disconnect = store.connect()
  timer = setInterval(() => {
    if (document.visibilityState !== 'hidden') store.refresh()
  }, REFRESH_MS)
  window.addEventListener('focus', onFocus)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  disconnect?.()
  clearInterval(timer)
  window.removeEventListener('focus', onFocus)
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOffline)
  document.removeEventListener('visibilitychange', onVisible)
})

// ── What the day holds ──────────────────────────────────────────────────────
// Nothing recorded, and (today) nobody to follow up either.
const isEmpty = computed(() => {
  const d = day.value
  if (!d || d.payments.length || d.receipts.length || d.events.length) return false
  const follow = d.followUp
  return !follow || (!follow.lateCount && !follow.dueSoonCount && !follow.otherAttention?.total)
})
// The day's payments the owner can still confirm, oldest first (Review covers the whole day, as
// the To confirm card counts it; Confirm all in the list follows the list's filters).
const dayToConfirm = computed(() => (day.value ? paymentsToConfirm(day.value.payments).filter((payment) => payment.can.confirm) : []))
const tabs = computed(() => {
  const d = day.value
  if (!d) return []
  return [
    { value: 'payments', label: t('today.tabs.payments'), count: d.payments.length },
    ...(d.followUp ? [{ value: 'follow-up', label: t('today.tabs.followUp'), count: d.followUp.lateCount + d.followUp.dueSoonCount }] : []),
    { value: 'receipts', label: t('today.tabs.receipts'), count: d.receipts.filter((entry) => !isCancelled(entry)).length },
    { value: 'activity', label: t('today.tabs.activity'), count: d.events.length },
  ]
})
// On phones one section shows at a time (Follow up only exists for today); wider, all of them.
const activeTab = computed(() => (tabs.value.some((item) => item.value === tab.value) ? tab.value : 'payments'))
const phoneHidden = (name) => (activeTab.value === name ? '' : 'max-md:hidden')
const other = computed(() => (canConfirm.value ? day.value?.otherDaysToConfirm : null))
const otherOldest = computed(() => (other.value?.oldestRecordedAt ? formatIsoDate(localIsoDate(new Date(other.value.oldestRecordedAt))) : ''))
const emptyTitle = computed(() =>
  day.value?.isToday
    ? t('today.empty.today')
    : t('today.empty.day', { date: formatDayLabel(shownDate.value, locale.value, { long: false }) }),
)

function retry() {
  store.load(requestedDate.value).catch(() => {})
}

// ── Payment actions ─────────────────────────────────────────────────────────
// Dialogs that work on the agreement (edit, share, delete, record) load it first.
const activeAgreementId = shallowRef(null)
const activeAgreement = computed(() => (activeAgreementId.value ? agreements.byId[activeAgreementId.value] : null))

async function withAgreement(id, action) {
  try {
    if (!agreements.byId[id]) await agreements.fetch(id)
    activeAgreementId.value = id
    await nextTick()
    action(paymentDialogs.value)
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t) })
  }
}

function onAction(name, payment) {
  const dialogs = paymentDialogs.value
  if (name === 'open') router.push({ name: 'agreement', params: { id: payment.agreementId } })
  else if (name === 'slips') dialogs?.openSlip(payment)
  else if (name === 'unconfirm') dialogs?.openUnconfirm(payment)
  else if (name === 'add-slips') dialogs?.openAddSlips(payment)
  else if (name === 'share') withAgreement(payment.agreementId, (d) => d?.openConfirmation(payment))
  else if (name === 'edit') withAgreement(payment.agreementId, (d) => d?.openEdit(payment))
  else if (name === 'delete') withAgreement(payment.agreementId, (d) => d?.openDelete(payment))
}

function confirmOne(payment) {
  paymentDialogs.value?.confirmPayment(payment)
}

function recordFor(agreement) {
  withAgreement(agreement.id, (d) => d?.openRecord())
}

const isPickerOpen = shallowRef(false)

// ── Review and Confirm all ──────────────────────────────────────────────────
const review = reactive({ open: false, payments: [], loading: false })

function reviewDay() {
  review.payments = dayToConfirm.value
  if (review.payments.length) review.open = true
}

// Every unconfirmed payment, from any day, oldest first (the safety net for skipped days).
async function reviewAll() {
  if (review.loading) return
  review.loading = true
  try {
    const { paymentsApi } = await import('../../api/endpoints')
    const found = []
    let cursor = null
    for (let page = 0; page < 5; page += 1) {
      const response = await paymentsApi.toConfirm({ cursor, perPage: 100 })
      found.push(...(response.data ?? []).map(fromApiPayment))
      cursor = response.meta?.next_cursor ?? null
      if (!cursor) break
    }
    review.payments = found.filter((payment) => payment.can.confirm)
    if (review.payments.length) review.open = true
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t) })
  } finally {
    review.loading = false
  }
}

const confirmAll = reactive({ open: false, payments: [], busy: false })
const confirmAllCents = computed(() => confirmAll.payments.reduce((sum, payment) => sum + payment.amountCents, 0))
// The dialog lists what it's about to confirm (the first few), so the owner can check it.
const CONFIRM_ALL_SHOWN = 6
const confirmAllMore = computed(() => Math.max(0, confirmAll.payments.length - CONFIRM_ALL_SHOWN))

function openConfirmAll(list) {
  confirmAll.payments = list
  confirmAll.open = true
}

async function runConfirmAll() {
  if (confirmAll.busy) return
  confirmAll.busy = true
  let confirmed = 0
  const skipped = { changed: 0, already: 0, gone: 0 }
  try {
    for (const part of chunk(confirmAll.payments)) {
      const result = await payments.confirmMany(part)
      confirmed += result.confirmed?.length ?? 0
      for (const item of result.skipped ?? []) skipped[item.reason] = (skipped[item.reason] ?? 0) + 1
    }
    confirmAll.open = false
    const notes = [
      skipped.changed ? t('today.confirmAll.changed', { count: skipped.changed }, skipped.changed) : '',
      skipped.already ? t('today.confirmAll.already', { count: skipped.already }, skipped.already) : '',
      skipped.gone ? t('today.confirmAll.gone', { count: skipped.gone }, skipped.gone) : '',
    ].filter(Boolean)
    showToast({ type: skipped.changed ? 'info' : 'success', title: t('today.confirmAll.done', { count: confirmed }, confirmed), description: notes.join(' · ') })
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t), description: confirmed ? t('today.confirmAll.done', { count: confirmed }, confirmed) : '' })
  } finally {
    confirmAll.busy = false
    store.refreshSoon()
  }
}

function scrollToFollowUp() {
  tab.value = 'follow-up'
  nextTick(() => document.querySelector('[data-follow-up]')?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
}
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 pb-28 pt-5 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 md:pb-10 lg:px-8">
    <div class="mx-auto max-w-7xl space-y-4">
      <DayHeader :date="shownDate" :today="today" :loaded-at="store.loadedAt" :refreshing="store.refreshing" @go="go" @refresh="store.refresh()" />

      <div class="flex flex-wrap gap-2">
        <Button :variant="offline ? 'default' : 'outline'" class="h-11 sm:h-10" @click="router.push({ name: 'receipts' })">
          <ReceiptText class="h-4 w-4" aria-hidden="true" />
          {{ t('today.actions.newReceipt') }}
        </Button>
        <Button variant="outline" class="h-11 sm:h-10" :disabled="offline" data-record-payment @click="isPickerOpen = true">
          <Plus class="h-4 w-4" aria-hidden="true" />
          {{ t('today.actions.recordPayment') }}
        </Button>
        <Button variant="outline" class="h-11 sm:h-10" :disabled="offline" @click="router.push({ name: 'agreement-new' })">
          <FilePlus2 class="h-4 w-4" aria-hidden="true" />
          {{ t('today.actions.newAgreement') }}
        </Button>
      </div>

      <p v-if="offline" class="flex items-start gap-2 rounded-lg bg-orange-50 p-3 text-sm text-orange-900 dark:bg-orange-900/20 dark:text-orange-100" role="status" data-offline>
        <CloudOff class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{{ [t('today.offline.message'), day ? t('today.offline.lastLoaded') : ''].filter(Boolean).join(' ') }}</span>
      </p>

      <!-- First load of a day -->
      <div v-if="store.status === 'loading' && !day" class="space-y-4" :aria-label="t('ui.loading')" role="status">
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Skeleton v-for="n in 4" :key="n" class="h-24 rounded-xl" />
        </div>
        <Skeleton class="h-64 rounded-xl" />
      </div>

      <div v-else-if="store.status === 'error' && !day" class="flex flex-col items-center gap-3 rounded-xl border border-[#eadfce] bg-white py-12 text-center dark:border-[#3d2e28] dark:bg-[#252320]" role="alert">
        <component :is="store.offline ? CloudOff : AlertCircle" class="h-6 w-6 text-rose-600" aria-hidden="true" />
        <p class="font-semibold">{{ store.offline ? t('today.offline.failed') : t('today.failed') }}</p>
        <div class="flex gap-2">
          <Button variant="outline" @click="retry">{{ t('team.retry') }}</Button>
          <Button v-if="store.offline" @click="router.push({ name: 'receipts' })">{{ t('today.actions.newReceipt') }}</Button>
        </div>
      </div>

      <template v-else-if="day">
        <DayTotals v-model:method="method" :totals="day.totals" :follow-up="day.followUp" :can-confirm="canConfirm" :offline="offline" @review="reviewDay" @follow-up="scrollToFollowUp" />

        <!-- Owner: unconfirmed payments from other days never drop out of sight. -->
        <div
          v-if="other?.count"
          class="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-100 sm:flex-row sm:items-center sm:justify-between"
          role="status"
          data-other-days
        >
          <p class="flex items-start gap-2">
            <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {{ t('today.otherDays.message', { count: other.count, amount: formatCents(other.totalCents), date: otherOldest }, other.count) }}
          </p>
          <Button variant="outline" size="sm" class="h-11 shrink-0 sm:h-9" :disabled="offline || review.loading" data-review-all @click="reviewAll">
            <Loader2 v-if="review.loading" class="h-4 w-4 animate-spin" aria-hidden="true" />
            <BadgeCheck v-else class="h-4 w-4" aria-hidden="true" />
            {{ t('today.otherDays.review') }}
          </Button>
        </div>

        <EmptyState v-if="isEmpty" :icon="CalendarX2" :title="emptyTitle" :description="day.isToday ? t('today.empty.todayHint') : ''" class="rounded-xl border border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320]">
          <div class="flex flex-wrap justify-center gap-2">
            <Button variant="outline" @click="go(addDaysIso(shownDate, -1))">
              <ChevronLeft class="h-4 w-4" aria-hidden="true" />
              {{ t('today.empty.previous') }}
            </Button>
            <Button v-if="!day.isToday" variant="outline" @click="go(null)">
              {{ t('today.header.today') }}
              <ChevronRight class="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </EmptyState>

        <template v-if="!isEmpty">
        <!-- Phones: one section at a time. -->
        <div class="flex gap-1 overflow-x-auto border-b border-[#eadfce] md:hidden dark:border-[#3d2e28]" role="group" :aria-label="t('today.tabs.label')">
          <button
            v-for="item in tabs"
            :key="item.value"
            type="button"
            class="-mb-px inline-flex h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FFB22C]"
            :class="activeTab === item.value ? 'border-[#FFB22C] text-black dark:text-[#f7f7f7]' : 'border-transparent text-[#6b5a50] dark:text-[#b09080]'"
            :aria-pressed="activeTab === item.value"
            :data-day-tab="item.value"
            @click="tab = item.value"
          >
            <span class="text-sm font-semibold">{{ item.label }}</span>
            <span class="rounded-full bg-[#f3eee8] px-1.5 text-xs font-semibold tabular-nums text-[#5c4a40] dark:bg-[#2d2723] dark:text-[#d9c9bd]">{{ item.count }}</span>
          </button>
        </div>

        <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div class="min-w-0 space-y-4">
            <DayPaymentList
              :class="phoneHidden('payments')"
              :payments="day.payments"
              :method="method"
              :can-confirm="canConfirm"
              :offline="offline"
              :limited="day.totals.paymentCount > day.payments.length"
              @confirm="confirmOne"
              @confirm-all="openConfirmAll"
              @action="onAction"
              @clear-method="method = ''"
            />
            <DayReceiptList :class="phoneHidden('receipts')" :receipts="day.receipts" />
          </div>
          <div class="min-w-0 space-y-4">
            <FollowUpList v-if="day.followUp" :class="phoneHidden('follow-up')" :follow-up="day.followUp" :offline="offline" @record="recordFor" />
            <DayTimeline
              :class="phoneHidden('activity')"
              :events="day.events"
              :receipts="day.receipts"
              :has-more="Boolean(day.eventsNextCursor)"
              :loading-more="store.loadingMore"
              @more="store.loadMoreEvents().catch(() => {})"
            />
          </div>
        </div>
        </template>
      </template>
    </div>

    <!-- Phones, owner: the review is one tap away wherever the page is scrolled. -->
    <div v-if="canConfirm && dayToConfirm.length" class="fixed inset-x-0 bottom-0 z-30 border-t border-[#eadfce] bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:hidden dark:border-[#3d2e28] dark:bg-[#252320]/95">
      <Button class="h-12 w-full bg-emerald-700 text-white hover:bg-emerald-800" :disabled="offline" data-sticky-review @click="reviewDay">
        <BadgeCheck class="h-4 w-4" aria-hidden="true" />
        {{ t('today.sticky.review', { count: dayToConfirm.length }, dayToConfirm.length) }}
        <ChevronRight class="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>

    <PaymentDialogs ref="paymentDialogs" :agreement="activeAgreement" :shop="shop" @changed="store.refreshSoon()" />
    <ConfirmReviewDialog v-model:open="review.open" :payments="review.payments" show-agreement-link />
    <AgreementPicker v-model:open="isPickerOpen" @pick="recordFor" />
    <ConfirmDialog
      v-model:open="confirmAll.open"
      :title="t('today.confirmAll.title', { count: confirmAll.payments.length }, confirmAll.payments.length)"
      :description="t('today.confirmAll.description', { amount: formatCents(confirmAllCents) })"
      :confirm-label="t('today.confirmAll.confirm', { count: confirmAll.payments.length }, confirmAll.payments.length)"
      :loading="confirmAll.busy"
      @confirm="runConfirmAll"
    >
      <ul class="max-h-56 space-y-1.5 overflow-y-auto text-sm" data-confirm-all-list>
        <li v-for="payment in confirmAll.payments.slice(0, CONFIRM_ALL_SHOWN)" :key="payment.id" class="flex items-baseline justify-between gap-3">
          <span class="min-w-0 truncate text-[#6b5a50] dark:text-[#b09080]">
            <span class="tabular-nums">{{ formatClock(payment.createdAt) }}</span> ·
            {{ [payment.agreement?.number, payment.agreement?.buyerName].filter(Boolean).join(' · ') }}
            <template v-if="payment.method"> · {{ payment.method === 'other' ? payment.methodOther || t('payments.methods.other') : t(`payments.methods.${payment.method}`) }}</template>
          </span>
          <span class="shrink-0 font-semibold tabular-nums text-black dark:text-[#f7f7f7]">{{ formatCents(payment.amountCents) }}</span>
        </li>
        <li v-if="confirmAllMore" class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('today.confirmAll.more', { count: confirmAllMore }) }}</li>
      </ul>
    </ConfirmDialog>
  </main>
</template>
