<script setup>
import { computed, nextTick, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { AlertTriangle, BadgeCheck, ChevronLeft, ChevronRight, Expand, ExternalLink, ImageOff, SkipForward } from 'lucide-vue-next'
import { formatDayAndClock } from '../../lib/time'
import Badge from '../../components/ui/Badge.vue'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import SlipViewerDialog from './SlipViewerDialog.vue'
import { formatIsoDate, fromApiPayment } from './paymentModel'
import { errorMessage } from '../../api/errors'
import { formatCents } from '../../lib/money'
import { formatRiel } from '../../lib/riel'
import { usePaymentsStore } from '../../stores/paymentsStore'
import { useSessionStore } from '../../stores/sessionStore'

// Review mode (Phase 8, plan-phase8-today.md §4.4): the owner goes through payments to confirm,
// oldest first, slip photo beside the details, and confirms each one that arrived in the bank app
// or the cash drawer. Enter confirms (focus stays on that button), S or → skips, ← goes back.
// Each confirm is saved at once, so closing halfway loses nothing.

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  // The payments to go through (app payments, each with agreementId and version).
  payments: { type: Array, default: () => [] },
  // The agreement they belong to, when it's the same for all (the agreement page).
  agreement: { type: Object, default: null },
  // Offer "Open agreement" (off on the agreement's own page).
  showAgreementLink: { type: Boolean, default: false },
})

const emit = defineEmits(['confirmed'])

const { t, locale } = useI18n()
const store = usePaymentsStore()
const session = useSessionStore()
const confirmButton = useTemplateRef('confirmButton')
const doneButton = useTemplateRef('doneButton')

const queue = shallowRef([])
const index = shallowRef(0)
// id → 'confirmed' | 'skipped' | 'changed' | 'failed'
const outcomes = shallowRef({})
const problems = shallowRef([])
const slipIndex = shallowRef(0)
const zoom = shallowRef(false)

const finished = computed(() => queue.value.length > 0 && index.value >= queue.value.length)
const current = computed(() => (finished.value ? null : (queue.value[index.value] ?? null)))
const currentAgreement = computed(() => current.value?.agreement ?? props.agreement)
const slips = computed(() => current.value?.slips ?? [])
const slip = computed(() => slips.value[slipIndex.value] ?? null)
const counts = computed(() => {
  const values = Object.values(outcomes.value)
  return {
    confirmed: values.filter((value) => value === 'confirmed').length,
    skipped: values.filter((value) => value === 'skipped').length,
    again: values.filter((value) => value === 'changed' || value === 'failed').length,
  }
})
const leftOver = computed(() => queue.value.filter((payment) => outcomes.value[payment.id] !== 'confirmed'))

const title = computed(() =>
  finished.value ? t('payments.review.doneTitle', { count: queue.value.length }, queue.value.length) : t('payments.review.title', { current: index.value + 1, total: queue.value.length }),
)
const description = computed(() => {
  const a = props.agreement
  return a ? [a.number, a.buyerName].filter(Boolean).join(' · ') : t('payments.review.description')
})

const methodLabel = (payment) =>
  !payment.method ? t('payments.review.noMethod') : payment.method === 'other' ? payment.methodOther || t('payments.methods.other') : t(`payments.methods.${payment.method}`)
const recordedAt = (payment) =>
  formatDayAndClock(payment.createdAt, locale.value)
const backDated = computed(() => {
  const payment = current.value
  if (!payment) return false
  if (payment.backDated !== undefined) return payment.backDated
  return Boolean(payment.createdAt) && payment.paidOn !== payment.createdAt.slice(0, 10)
})
const noSlipText = computed(() => {
  const payment = current.value
  if (!payment) return ''
  const amount = payment.currency === 'KHR' && payment.amountKhr ? formatRiel(payment.amountKhr) : formatCents(payment.amountCents)
  return payment.method && payment.method !== 'cash'
    ? t('payments.review.noSlipBank', { amount, bank: methodLabel(payment) })
    : t('payments.review.noSlip', { amount })
})

watch(open, (isOpen) => {
  if (!isOpen) return
  queue.value = [...props.payments]
  index.value = 0
  outcomes.value = {}
  problems.value = []
  slipIndex.value = 0
})

function focusMain() {
  nextTick(() => (finished.value ? doneButton.value : confirmButton.value)?.$el?.focus?.())
}

function go(to) {
  index.value = Math.max(0, Math.min(queue.value.length, to))
  slipIndex.value = 0
  focusMain()
}

function setOutcome(id, outcome) {
  outcomes.value = { ...outcomes.value, [id]: outcome }
}

function confirmCurrent() {
  const payment = current.value
  if (!payment || outcomes.value[payment.id] === 'confirmed') {
    go(index.value + 1)
    return
  }
  setOutcome(payment.id, 'confirmed')
  go(index.value + 1)
  store
    .confirm(payment, { by: session.user?.name ?? '' })
    .then((saved) => emit('confirmed', saved ?? payment))
    .catch((error) => {
      const fresh = error.response?.status === 409 && error.response.data?.data ? fromApiPayment(error.response.data.data) : null
      if (fresh) queue.value = queue.value.map((item) => (item.id === payment.id ? { ...item, ...fresh, agreement: item.agreement } : item))
      setOutcome(payment.id, fresh ? 'changed' : 'failed')
      problems.value = [...problems.value, { id: payment.id, text: `#${payment.number ?? ''} ${formatCents(payment.amountCents)}: ${errorMessage(error, t)}` }]
    })
}

function skipCurrent() {
  const payment = current.value
  if (payment && !outcomes.value[payment.id]) setOutcome(payment.id, 'skipped')
  go(index.value + 1)
}

// Go through what wasn't confirmed again: skipped ones, and those that changed or failed.
function reviewLeftOver() {
  queue.value = leftOver.value
  outcomes.value = {}
  problems.value = []
  go(0)
}

function onKeydown(event) {
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target?.tagName)
  if (typing || event.ctrlKey || event.metaKey || event.altKey || finished.value) return
  if (event.key === 's' || event.key === 'S' || event.key === 'ArrowRight') {
    event.preventDefault()
    skipCurrent()
  } else if (event.key === 'ArrowLeft' && index.value > 0) {
    event.preventDefault()
    go(index.value - 1)
  }
}
</script>

<template>
  <Dialog v-model:open="open" :title="title" :description="description" size="lg" sheet-on-mobile @keydown="onKeydown">
    <div v-if="current" class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_15rem]" :data-review-payment="current.id">
      <!-- The slip, as large as fits; tap to zoom. -->
      <div class="flex flex-col gap-2">
        <div class="relative grid h-64 place-items-center overflow-hidden rounded-lg bg-[#1e1b18] sm:h-80">
          <button
            v-if="slip"
            type="button"
            class="group h-full w-full cursor-zoom-in! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FFB22C]"
            :aria-label="t('payments.review.zoom')"
            @click="zoom = true"
          >
            <img :src="slip.url" :alt="t('payments.form.slipAlt', { number: slipIndex + 1 })" class="h-full w-full object-contain" />
            <span class="pointer-events-none absolute bottom-2 right-2 grid h-7 w-7 place-items-center rounded-full bg-black/65 text-white" aria-hidden="true">
              <Expand class="h-4 w-4" />
            </span>
          </button>
          <div v-else class="flex flex-col items-center gap-2 px-6 text-center text-sm text-[#d9cbbb]">
            <ImageOff class="h-6 w-6" aria-hidden="true" />
            <p>{{ noSlipText }}</p>
          </div>
        </div>
        <div v-if="slips.length > 1" class="flex items-center justify-center gap-2 text-xs tabular-nums text-[#6b5a50] dark:text-[#b09080]">
          <Button variant="ghost" size="sm" :aria-label="t('payments.slip.previous')" :disabled="slipIndex === 0" @click="slipIndex -= 1">
            <ChevronLeft class="h-4 w-4" aria-hidden="true" />
          </Button>
          {{ t('payments.slip.counter', { current: slipIndex + 1, total: slips.length }) }}
          <Button variant="ghost" size="sm" :aria-label="t('payments.slip.next')" :disabled="slipIndex >= slips.length - 1" @click="slipIndex += 1">
            <ChevronRight class="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <!-- What to check it against. -->
      <dl class="space-y-2 text-sm">
        <div>
          <dt class="sr-only">{{ t('payments.panel.amount') }}</dt>
          <dd class="text-3xl font-bold tabular-nums text-black dark:text-[#f7f7f7]">
            <template v-if="current.currency === 'KHR' && current.amountKhr">
              {{ formatRiel(current.amountKhr) }}
              <span class="block text-sm font-medium text-[#6b5a50] dark:text-[#b09080]">= {{ formatCents(current.amountCents) }}</span>
            </template>
            <template v-else>{{ formatCents(current.amountCents) }}</template>
          </dd>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <dt class="sr-only">{{ t('payments.panel.method') }}</dt>
          <dd><Badge tone="neutral">{{ methodLabel(current) }}</Badge></dd>
          <dd class="text-[#6b5a50] dark:text-[#b09080]">{{ t('payments.review.paidOn', { date: formatIsoDate(current.paidOn) }) }}</dd>
          <dd v-if="backDated"><Badge tone="orange">{{ t('payments.review.backDated') }}</Badge></dd>
        </div>
        <div v-if="currentAgreement">
          <dt class="sr-only">{{ t('payments.review.agreement') }}</dt>
          <dd class="font-semibold text-black dark:text-[#f7f7f7]">{{ [currentAgreement.number, currentAgreement.buyerName].filter(Boolean).join(' · ') }}</dd>
          <dd class="text-[#6b5a50] dark:text-[#b09080]">{{ currentAgreement.model }}</dd>
        </div>
        <div v-if="current.number">
          <dt class="sr-only">{{ t('payments.panel.balanceAfter') }}</dt>
          <dd class="text-[#6b5a50] dark:text-[#b09080]">{{ t('payments.review.ledger', { number: current.number, left: formatCents(current.remainingAfterCents ?? 0) }) }}</dd>
        </div>
        <div>
          <dt class="sr-only">{{ t('payments.panel.by') }}</dt>
          <dd class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.review.recorded', { name: current.createdBy || t('agreements.activity.system'), when: recordedAt(current) }) }}</dd>
        </div>
        <div v-if="current.note">
          <dt class="sr-only">{{ t('payments.panel.note') }}</dt>
          <dd class="border-l-2 border-[#eadfce] pl-2 text-xs italic text-[#6b5a50] dark:border-[#3d2e28] dark:text-[#b09080]">“{{ current.note }}”</dd>
        </div>
        <p v-if="outcomes[current.id] === 'changed'" role="alert" class="flex items-start gap-1.5 rounded-md bg-orange-50 p-2 text-xs text-orange-800 dark:bg-orange-900/20 dark:text-orange-200">
          <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {{ t('payments.review.changed') }}
        </p>
      </dl>
    </div>

    <!-- Done: what happened, and what's left. -->
    <div v-else-if="finished" class="space-y-3 text-sm" role="status">
      <p class="flex items-center gap-2 text-base font-semibold text-black dark:text-[#f7f7f7]">
        <BadgeCheck class="h-5 w-5 text-emerald-600" aria-hidden="true" />
        {{ t('payments.review.doneConfirmed', { count: counts.confirmed }, counts.confirmed) }}
      </p>
      <p v-if="counts.skipped" class="text-[#6b5a50] dark:text-[#b09080]">{{ t('payments.review.doneSkipped', { count: counts.skipped }, counts.skipped) }}</p>
      <p v-if="counts.again" class="text-orange-800 dark:text-orange-200">{{ t('payments.review.doneAgain', { count: counts.again }, counts.again) }}</p>
    </div>

    <ul v-if="problems.length" class="mt-3 space-y-1 rounded-lg bg-rose-50 p-3 text-xs text-rose-800 dark:bg-rose-900/20 dark:text-rose-200" role="alert">
      <li v-for="problem in problems" :key="problem.id">{{ problem.text }}</li>
    </ul>

    <SlipViewerDialog v-if="current" v-model:open="zoom" :payment="current" :start="slipIndex" :title="t('payments.form.slips')" />

    <template #footer>
      <template v-if="current">
        <RouterLink
          v-if="showAgreementLink && currentAgreement?.id"
          :to="{ name: 'agreement', params: { id: currentAgreement.id } }"
          class="mr-auto inline-flex h-10 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
          @click="open = false"
        >
          <ExternalLink class="h-4 w-4" aria-hidden="true" />
          {{ t('payments.review.openAgreement') }}
        </RouterLink>
        <Button v-if="index > 0" variant="ghost" :aria-label="t('payments.review.back')" @click="go(index - 1)">
          <ChevronLeft class="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button variant="outline" @click="skipCurrent">
          <SkipForward class="h-4 w-4" aria-hidden="true" />
          {{ t('payments.review.skip') }}
          <kbd class="ml-1 hidden rounded border border-[#eadfce] px-1 text-[10px] font-normal sm:inline dark:border-[#3d2e28]" aria-hidden="true">S</kbd>
        </Button>
        <Button ref="confirmButton" data-autofocus class="bg-emerald-700 text-white hover:bg-emerald-800" @click="confirmCurrent">
          <BadgeCheck class="h-4 w-4" aria-hidden="true" />
          {{ t('payments.confirm.action') }}
          <kbd class="ml-1 hidden rounded border border-white/40 px-1 text-[10px] font-normal sm:inline" aria-hidden="true">⏎</kbd>
        </Button>
      </template>
      <template v-else>
        <Button v-if="leftOver.length" variant="outline" @click="reviewLeftOver">{{ t('payments.review.again', { count: leftOver.length }, leftOver.length) }}</Button>
        <Button ref="doneButton" data-autofocus @click="open = false">{{ t('payments.review.done') }}</Button>
      </template>
    </template>
  </Dialog>
</template>
