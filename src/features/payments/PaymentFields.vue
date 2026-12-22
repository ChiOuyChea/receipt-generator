<script setup>
import { computed, nextTick, onBeforeUnmount, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertTriangle, Expand, Loader2, PartyPopper, X } from 'lucide-vue-next'
import ChipGroup from '../../components/ui/ChipGroup.vue'
import FileDrop from '../../components/ui/FileDrop.vue'
import Input from '../../components/ui/Input.vue'
import MoneyInput from '../../components/ui/MoneyInput.vue'
import Progress from '../../components/ui/Progress.vue'
import SlipViewerDialog from './SlipViewerDialog.vue'
import {
  addDaysIso,
  formatIsoDate,
  PAYMENT_METHODS,
  paymentWarnings,
  projectBalance,
  QUICK_AMOUNTS_CENTS,
  rielValueCents,
  SLIP_MAX_BYTES,
  SLIP_MAX_COUNT,
  slipCount,
  yesterdayIso,
} from './paymentModel'
import { useShopDefaults } from '../agreements/useShopDefaults'
import { shrinkImage } from '../../lib/images'
import { formatCents } from '../../lib/money'
import { localIsoDate } from '../../lib/receiptNumber'
import { centsToRiel, formatRiel, MAX_RATE, MIN_RATE, parseRiel, rielToCents } from '../../lib/riel'

const RIEL_QUICK_AMOUNTS = [40000, 100000, 200000, 400000]

// The fields of a payment (plan §5.5), shared by "Record / edit payment" and the approve dialog:
// big amount with quick chips and "Remaining", a live "after this payment" line, date with
// Today / Yesterday, method chips, note and slip photos. The parent owns the form and submits it.

const form = defineModel('form', { type: Object, required: true })
// emptySlips(): { existing: [{ id, url }], removedIds: [], added: [{ key, file, previewUrl }] }
const slips = defineModel('slips', { type: Object, required: true })

const props = defineProps({
  agreement: { type: Object, required: true },
  // The payment being edited (its old amount counts as available again), or null.
  editing: { type: Object, default: null },
  // Other payments on this agreement, for the double-entry warning.
  payments: { type: Array, default: () => [] },
  // Messages per field: { amount, paidOn, method, methodOther, note, slip }.
  errors: { type: Object, default: () => ({}) },
  available: { type: Number, required: true },
  idPrefix: { type: String, default: 'pay' },
})

const { t } = useI18n()
const amountInput = useTemplateRef('amountInput')
const today = localIsoDate()
const yesterday = yesterdayIso(today)
const preparingSlips = shallowRef(0)
const slipError = shallowRef('')

const methodOptions = computed(() => PAYMENT_METHODS.map((value) => ({ value, label: t(`payments.methods.${value}`) })))

const quickAmounts = computed(() => {
  const chips = QUICK_AMOUNTS_CENTS.filter((cents) => cents < props.available).map((cents) => ({ cents, label: formatCents(cents).replace('.00', '') }))
  if (props.available > 0) chips.push({ cents: props.available, label: t('payments.form.remainingChip', { amount: formatCents(props.available) }), remaining: true })
  return chips
})

const projection = computed(() => projectBalance(props.agreement, form.value.amountCents, props.editing))
const showProjection = computed(() => form.value.amountCents > 0 && !props.errors.amount)
const deliverBy = computed(() => {
  if (!projection.value.completes || !props.agreement.deliveryDays || !form.value.paidOn) return ''
  return formatIsoDate(addDaysIso(form.value.paidOn, props.agreement.deliveryDays))
})
const warnings = computed(() =>
  paymentWarnings(form.value, { approvedOn: props.agreement.approvedOn, payments: props.payments, editingId: props.editing?.id ?? null }),
)

// Saved photos first, then the new ones, in the order they will be kept.
const slipTiles = computed(() => [
  ...slips.value.existing.map((slip) => ({ key: `saved-${slip.id}`, id: slip.id, url: slip.url, saved: true })),
  ...slips.value.added.map((slip) => ({ key: slip.key, url: slip.previewUrl, saved: false })),
])
// Tapping a photo shows it large (over this form), to check it is the right, readable slip.
const slipSection = useTemplateRef('slipSection')
const preview = shallowRef({ open: false, start: 0 })
const previewSlips = computed(() => slipTiles.value.map((tile) => ({ key: tile.key, url: tile.url, tile })))

function openPreview(index) {
  preview.value = { open: true, start: index }
}

function setPreviewOpen(isOpen) {
  preview.value = { ...preview.value, open: isOpen }
}

function removePreviewedSlip(slip) {
  // Remember where it was, for the focus on close (below). The open viewer keeps its own place.
  preview.value = { ...preview.value, start: Math.max(0, slipTiles.value.findIndex((tile) => tile.key === slip.key)) }
  removeSlip(slip.tile)
}

// Closing the preview puts focus back on the photo it was opened from; if that photo was removed
// meanwhile, focus would stay in the closing preview (and drop to <body> once it fades out), so
// land on the nearest photo left, or the "Add slip photos" picker, instead.
watch(
  () => preview.value.open,
  async (isOpen) => {
    if (isOpen) return
    await nextTick()
    const home = slipSection.value?.closest('[role="dialog"]') ?? slipSection.value
    if (!home || home.contains(document.activeElement)) return
    const views = slipSection.value?.querySelectorAll('[data-slip-view]') ?? []
    const target = views[Math.min(preview.value.start, views.length - 1)] ?? slipSection.value?.querySelector('input[type="file"]')
    target?.focus()
  },
)

// How many more photos fit, counting those still being prepared.
const slipRoom = computed(() => Math.max(0, SLIP_MAX_COUNT - slipCount(slips.value) - preparingSlips.value))
let nextSlipKey = 0
let unmounted = false

// Photos are made smaller one at a time (phones run short of memory with several big decodes).
async function addSlips(files) {
  slipError.value = ''
  const taken = files.slice(0, slipRoom.value)
  const skipped = files.length - taken.length
  preparingSlips.value += taken.length
  const ready = []
  let failed = 0
  for (const file of taken) {
    try {
      const number = slipCount(slips.value) + ready.length + 1
      const shrunk = await shrinkImage(file, { maxBytes: SLIP_MAX_BYTES, name: `slip-${form.value.paidOn || today}-${number}.jpg` })
      ready.push({ key: `new-${(nextSlipKey += 1)}`, file: shrunk, previewUrl: URL.createObjectURL(shrunk) })
    } catch {
      failed += 1
    } finally {
      preparingSlips.value -= 1
    }
  }
  if (unmounted) {
    ready.forEach((slip) => URL.revokeObjectURL(slip.previewUrl))
    return
  }
  if (ready.length) slips.value = { ...slips.value, added: [...slips.value.added, ...ready] }
  if (failed) slipError.value = t('payments.form.slipTooLarge')
  else if (skipped) slipError.value = t('payments.form.slipsSkipped', { max: SLIP_MAX_COUNT, count: skipped }, skipped)
}

function removeSlip(tile) {
  slipError.value = ''
  if (tile.saved) {
    slips.value = {
      ...slips.value,
      existing: slips.value.existing.filter((slip) => slip.id !== tile.id),
      removedIds: [...slips.value.removedIds, tile.id],
    }
    return
  }
  const removed = slips.value.added.find((slip) => slip.key === tile.key)
  if (removed) URL.revokeObjectURL(removed.previewUrl)
  slips.value = { ...slips.value, added: slips.value.added.filter((slip) => slip.key !== tile.key) }
}

function setAmount(cents) {
  form.value.amountCents = cents
}

// ── Riel (Phase 6) ──────────────────────────────────────────────────────────
const shopDefaults = useShopDefaults()
shopDefaults.load()
const rielInput = useTemplateRef('rielInput')
const rielNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 })
const formatRielNumber = (value) => rielNumber.format(value || 0)
const isRiel = computed(() => form.value.currency === 'KHR')
const rielText = shallowRef(form.value.amountKhr ? formatRielNumber(form.value.amountKhr) : '')
const currencyOptions = computed(() => [
  { value: 'USD', label: t('payments.form.usd') },
  { value: 'KHR', label: t('payments.form.khr') },
])
const rielChips = computed(() => {
  const rate = form.value.khrRate
  if (!(rate >= MIN_RATE)) return []
  const chips = RIEL_QUICK_AMOUNTS.filter((riel) => rielToCents(riel, rate) < props.available).map((riel) => ({ riel, label: formatRiel(riel) }))
  const remaining = centsToRiel(props.available, rate)
  if (remaining > 0) chips.push({ riel: remaining, label: t('payments.form.remainingChip', { amount: formatRiel(remaining) }), remaining: true })
  return chips
})

function setCurrency(currency) {
  if (form.value.currency === currency) return
  if (currency === 'KHR') {
    form.value.khrRate ||= shopDefaults.khrRate.value
    form.value.amountKhr = form.value.amountCents > 0 ? centsToRiel(form.value.amountCents, form.value.khrRate) : null
    rielText.value = form.value.amountKhr ? formatRielNumber(form.value.amountKhr) : ''
  }
  form.value.currency = currency
}

function setRiel(riel) {
  form.value.amountKhr = riel
  rielText.value = formatRielNumber(riel)
}

function onRielInput(event) {
  rielText.value = event.target.value
  form.value.amountKhr = parseRiel(event.target.value)
}

// In riel the dollar value that counts follows the riel amount and the rate.
watch(
  () => [form.value.currency, form.value.amountKhr, form.value.khrRate, props.available],
  ([currency, riel, rate, available]) => {
    if (currency !== 'KHR') return
    form.value.amountCents = riel > 0 && rate >= MIN_RATE ? rielValueCents(riel, rate, available) : null
  },
  { immediate: true },
)
// The form can be replaced from outside (dialog reopened): show its riel amount.
watch(
  () => form.value.amountKhr,
  (riel) => {
    if (parseRiel(rielText.value) !== riel) rielText.value = riel ? formatRielNumber(riel) : ''
  },
)

watch(
  () => form.value.method,
  (method) => {
    if (method !== 'other') form.value.methodOther = ''
  },
)

onBeforeUnmount(() => {
  unmounted = true
  slips.value.added.forEach((slip) => URL.revokeObjectURL(slip.previewUrl))
})

defineExpose({ focusAmount: () => (isRiel.value ? rielInput.value?.focus() : amountInput.value?.focus()) })
</script>

<template>
  <div class="space-y-5">
    <div>
      <div class="mb-1 flex items-center justify-between gap-3">
        <label :for="`${idPrefix}-amount`" class="block text-sm font-medium text-[#854836]">
          {{ t('payments.form.amount') }} <span class="text-rose-600" aria-hidden="true">*</span>
        </label>
        <!-- Dollars or riel (Phase 6). -->
        <div role="radiogroup" :aria-label="t('payments.form.currency')" class="inline-flex rounded-full border border-[#eadfce] p-0.5 dark:border-[#3d2e28]">
          <button
            v-for="option in currencyOptions"
            :key="option.value"
            type="button"
            role="radio"
            :aria-checked="form.currency === option.value"
            class="h-8 rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
            :class="form.currency === option.value ? 'bg-[#FFB22C] text-black' : 'text-[#6b5a50] hover:text-black dark:text-[#b09080] dark:hover:text-[#f7f7f7]'"
            @click="setCurrency(option.value)"
          >
            {{ option.label }}
          </button>
        </div>
      </div>
      <MoneyInput
        v-if="!isRiel"
        :id="`${idPrefix}-amount`"
        ref="amountInput"
        v-model="form.amountCents"
        :invalid="Boolean(errors.amount)"
        :aria-describedby="errors.amount ? `${idPrefix}-amount-error` : undefined"
        class="h-12 text-lg font-semibold"
        data-autofocus
      />
      <template v-else>
        <div class="grid grid-cols-[minmax(0,1fr)_9.5rem] gap-2">
          <div class="relative">
            <input
              :id="`${idPrefix}-amount`"
              ref="rielInput"
              :value="rielText"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              placeholder="0"
              :aria-invalid="Boolean(errors.amount) || undefined"
              :aria-describedby="`${idPrefix}-riel-value${errors.amount ? ` ${idPrefix}-amount-error` : ''}`"
              class="h-12 w-full rounded-md border bg-white py-2 pl-3 pr-8 text-lg font-semibold tabular-nums text-black outline-none focus:ring-2 dark:bg-[#1e1b18] dark:text-[#f7f7f7]"
              :class="errors.amount ? 'border-rose-500' : 'border-[#eadfce] focus:border-[#FFB22C] focus:ring-[#fff1d8] dark:border-[#3d2e28]'"
              data-autofocus
              @input="onRielInput"
              @blur="rielText = form.amountKhr ? formatRielNumber(form.amountKhr) : ''"
            />
            <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-lg font-semibold text-[#854836] dark:text-[#FFB22C]" aria-hidden="true">៛</span>
          </div>
          <div class="relative">
            <label :for="`${idPrefix}-rate`" class="sr-only">{{ t('payments.form.rate') }}</label>
            <input
              :id="`${idPrefix}-rate`"
              v-model.number="form.khrRate"
              type="number"
              inputmode="numeric"
              :min="MIN_RATE"
              :max="MAX_RATE"
              step="1"
              :aria-invalid="Boolean(errors.khrRate) || undefined"
              class="h-12 w-full rounded-md border bg-white pl-3 pr-14 text-sm tabular-nums text-black outline-none focus:ring-2 dark:bg-[#1e1b18] dark:text-[#f7f7f7]"
              :class="errors.khrRate ? 'border-rose-500' : 'border-[#eadfce] focus:border-[#FFB22C] focus:ring-[#fff1d8] dark:border-[#3d2e28]'"
            />
            <!-- The rate, in words: riel per dollar. -->
            <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-[#6b5a50] dark:text-[#b09080]" aria-hidden="true">៛ = $1</span>
          </div>
        </div>
        <p :id="`${idPrefix}-riel-value`" class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">
          {{ t('payments.form.rielValue', { amount: formatCents(form.amountCents ?? 0), rate: formatRielNumber(form.khrRate || 0) }) }}
        </p>
        <p v-if="errors.khrRate" role="alert" class="mt-1 text-sm text-rose-600">{{ errors.khrRate }}</p>
      </template>
      <div v-if="isRiel && rielChips.length" class="mt-2 flex flex-wrap gap-2" role="group" :aria-label="t('payments.form.quickAmounts')">
        <button
          v-for="chip in rielChips"
          :key="chip.riel + (chip.remaining ? 'r' : '')"
          type="button"
          class="inline-flex h-9 items-center rounded-full border px-3 text-sm font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
          :class="
            form.amountKhr === chip.riel
              ? 'border-[#FFB22C] bg-[#fff1d8] text-black dark:bg-[#3a2a10] dark:text-[#f7f7f7]'
              : chip.remaining
                ? 'border-[#854836]/30 bg-white text-[#854836] hover:border-[#FFB22C] dark:border-[#FFB22C]/30 dark:bg-[#252320] dark:text-[#FFB22C]'
                : 'border-[#eadfce] bg-white text-[#6b5a50] hover:border-[#FFB22C] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#b09080]'
          "
          :aria-pressed="form.amountKhr === chip.riel"
          @click="setRiel(chip.riel)"
        >
          {{ chip.label }}
        </button>
      </div>
      <div v-if="!isRiel && quickAmounts.length" class="mt-2 flex flex-wrap gap-2" role="group" :aria-label="t('payments.form.quickAmounts')">
        <button
          v-for="chip in quickAmounts"
          :key="chip.cents + (chip.remaining ? 'r' : '')"
          type="button"
          class="inline-flex h-9 items-center rounded-full border px-3 text-sm font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
          :class="
            form.amountCents === chip.cents
              ? 'border-[#FFB22C] bg-[#fff1d8] text-black dark:bg-[#3a2a10] dark:text-[#f7f7f7]'
              : chip.remaining
                ? 'border-[#854836]/30 bg-white text-[#854836] hover:border-[#FFB22C] dark:border-[#FFB22C]/30 dark:bg-[#252320] dark:text-[#FFB22C]'
                : 'border-[#eadfce] bg-white text-[#6b5a50] hover:border-[#FFB22C] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#b09080]'
          "
          :aria-pressed="form.amountCents === chip.cents"
          @click="setAmount(chip.cents)"
        >
          {{ chip.label }}
        </button>
      </div>
      <p v-if="errors.amount" :id="`${idPrefix}-amount-error`" role="alert" class="mt-1 text-sm text-rose-600">{{ errors.amount }}</p>
    </div>

    <div v-if="showProjection" class="rounded-lg border border-[#eadfce] bg-[#fff8ed] p-3 dark:border-[#3d2e28] dark:bg-[#2a1f15]" aria-live="polite">
      <p class="text-xs font-medium text-[#6b5a50] dark:text-[#b09080]">{{ t('payments.form.after') }}</p>
      <p class="mt-0.5 text-sm text-black dark:text-[#f7f7f7]">
        <strong class="font-semibold text-emerald-700 dark:text-emerald-300">{{ t('payments.form.paidAfter', { amount: formatCents(projection.paidCents) }) }}</strong>
        ·
        <strong class="font-semibold">{{ t('payments.form.remainingAfter', { amount: formatCents(projection.remainingCents) }) }}</strong>
        <span class="text-[#6b5a50] dark:text-[#b09080]"> ({{ projection.percent }}%)</span>
      </p>
      <Progress
        class="mt-2"
        :value="projection.paidCents"
        :max="agreement.totalPriceCents || 1"
        :tone="projection.completes ? 'green' : 'amber'"
        :label="t('payments.balance.progressLabel')"
      />
      <p v-if="projection.completes" class="mt-2 flex items-start gap-2 text-sm font-medium text-emerald-800 dark:text-emerald-200">
        <PartyPopper class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {{ t('payments.form.completes') }}
          <template v-if="deliverBy">{{ t('payments.form.deliverBy', { date: deliverBy, days: agreement.deliveryDays }) }}</template>
        </span>
      </p>
    </div>

    <div class="grid gap-5 sm:grid-cols-2">
      <div>
        <label :for="`${idPrefix}-date`" class="mb-1 block text-sm font-medium text-[#854836]">
          {{ t('payments.form.date') }} <span class="text-rose-600" aria-hidden="true">*</span>
        </label>
        <input
          :id="`${idPrefix}-date`"
          v-model="form.paidOn"
          type="date"
          :max="today"
          min="2000-01-01"
          :aria-invalid="Boolean(errors.paidOn) || undefined"
          :aria-describedby="errors.paidOn ? `${idPrefix}-date-error` : undefined"
          class="h-10 w-full rounded-md border bg-white px-3 text-sm text-black outline-none focus:ring-2 dark:bg-[#1e1b18] dark:text-[#f7f7f7]"
          :class="errors.paidOn ? 'border-rose-500' : 'border-[#eadfce] focus:border-[#FFB22C] focus:ring-[#fff1d8] dark:border-[#3d2e28]'"
        />
        <div class="mt-2 flex gap-2">
          <button
            v-for="[value, label] in [[today, t('payments.form.today')], [yesterday, t('payments.form.yesterday')]]"
            :key="value"
            type="button"
            class="inline-flex h-9 items-center rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
            :class="
              form.paidOn === value
                ? 'border-[#FFB22C] bg-[#fff1d8] text-black dark:bg-[#3a2a10] dark:text-[#f7f7f7]'
                : 'border-[#eadfce] bg-white text-[#6b5a50] hover:border-[#FFB22C] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#b09080]'
            "
            :aria-pressed="form.paidOn === value"
            @click="form.paidOn = value"
          >
            {{ label }}
          </button>
        </div>
        <p v-if="errors.paidOn" :id="`${idPrefix}-date-error`" role="alert" class="mt-1 text-sm text-rose-600">{{ errors.paidOn }}</p>
        <p v-else-if="warnings.beforeApproval" class="mt-1 flex items-start gap-1.5 text-sm text-orange-700 dark:text-orange-300">
          <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          {{ t('payments.form.beforeApproval', { date: formatIsoDate(agreement.approvedOn) }) }}
        </p>
      </div>

      <div>
        <span :id="`${idPrefix}-method-label`" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('payments.form.method') }}</span>
        <ChipGroup v-model="form.method" :options="methodOptions" :label="t('payments.form.method')" clearable />
        <Input
          v-if="form.method === 'other'"
          v-model="form.methodOther"
          class="mt-2"
          maxlength="60"
          :placeholder="t('payments.form.methodOtherPlaceholder')"
          :aria-label="t('payments.form.methodOther')"
        />
        <p v-if="errors.method || errors.methodOther" role="alert" class="mt-1 text-sm text-rose-600">{{ errors.method || errors.methodOther }}</p>
      </div>
    </div>

    <div>
      <label :for="`${idPrefix}-note`" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('payments.form.note') }}</label>
      <Input :id="`${idPrefix}-note`" v-model="form.note" maxlength="500" :placeholder="t('payments.form.notePlaceholder')" :aria-describedby="`${idPrefix}-note-hint`" />
      <p :id="`${idPrefix}-note-hint`" class="mt-1 text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.form.teamOnly') }}</p>
      <p v-if="errors.note" role="alert" class="mt-1 text-sm text-rose-600">{{ errors.note }}</p>
    </div>

    <div ref="slipSection">
      <div class="mb-1 flex items-baseline justify-between gap-3">
        <span :id="`${idPrefix}-slips-label`" class="block text-sm font-medium text-[#854836]">{{ t('payments.form.slips') }}</span>
        <span v-if="slipTiles.length" class="text-xs tabular-nums text-[#6b5a50] dark:text-[#b09080]">
          {{ t('payments.form.slipCount', { count: slipTiles.length, max: SLIP_MAX_COUNT }) }}
        </span>
      </div>
      <ul v-if="slipTiles.length || preparingSlips" class="mb-2 grid grid-cols-3 gap-2 sm:grid-cols-5" :aria-labelledby="`${idPrefix}-slips-label`">
        <li
          v-for="(tile, index) in slipTiles"
          :key="tile.key"
          class="relative aspect-square overflow-hidden rounded-lg border border-[#eadfce] bg-[#f7f3ee] dark:border-[#3d2e28] dark:bg-[#1e1b18]"
        >
          <button
            type="button"
            data-slip-view
            class="group block h-full w-full cursor-zoom-in! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#FFB22C]"
            :aria-label="t('payments.form.viewSlipNumber', { number: index + 1 })"
            @click="openPreview(index)"
          >
            <img :src="tile.url" :alt="t('payments.form.slipAlt', { number: index + 1 })" class="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105 motion-reduce:transition-none motion-reduce:group-hover:scale-100" />
            <span class="pointer-events-none absolute inset-0 bg-black/0 transition-colors group-hover:bg-black/20" aria-hidden="true" />
            <span class="pointer-events-none absolute bottom-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-black/65 text-white" aria-hidden="true">
              <Expand class="h-3.5 w-3.5" />
            </span>
          </button>
          <span v-if="!tile.saved" class="pointer-events-none absolute bottom-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[11px] font-semibold leading-4 text-white">
            {{ t('payments.form.slipNew') }}
          </span>
          <button
            type="button"
            class="absolute right-1 top-1 grid h-9 w-9 place-items-center rounded-full bg-black/65 text-white hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
            :aria-label="t('payments.form.removeSlipNumber', { number: index + 1 })"
            @click="removeSlip(tile)"
          >
            <X class="h-4 w-4" aria-hidden="true" />
          </button>
        </li>
        <li
          v-for="n in preparingSlips"
          :key="`preparing-${n}`"
          class="grid aspect-square place-items-center rounded-lg border border-dashed border-[#eadfce] text-[#854836] dark:border-[#3d2e28] dark:text-[#FFB22C]"
          role="status"
          :aria-label="t('payments.form.slipPreparing')"
        >
          <Loader2 class="h-5 w-5 animate-spin" aria-hidden="true" />
        </li>
      </ul>
      <FileDrop
        v-if="slipRoom > 0"
        multiple
        accept="image/jpeg,image/png,image/webp"
        :max-size-mb="25"
        :label="slipTiles.length ? t('payments.form.addMoreSlips') : t('payments.form.addSlips')"
        @select="addSlips"
      />
      <p class="mt-1 text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.form.slipsHint', { max: SLIP_MAX_COUNT }) }}</p>
      <p v-if="slipError || errors.slip" role="alert" class="mt-1 text-sm text-rose-600">{{ slipError || errors.slip }}</p>

      <SlipViewerDialog
        :open="preview.open"
        :slips="previewSlips"
        :start="preview.start"
        :title="t('payments.form.slips')"
        removable
        @update:open="setPreviewOpen"
        @remove="removePreviewedSlip"
      />
    </div>

    <p v-if="warnings.duplicate" class="flex items-start gap-2 rounded-lg bg-orange-50 p-3 text-sm text-orange-800 dark:bg-orange-900/20 dark:text-orange-200" role="status">
      <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {{ t('payments.form.duplicate', { amount: formatCents(warnings.duplicate.amountCents), date: formatIsoDate(warnings.duplicate.paidOn) }) }}
    </p>
  </div>
</template>
