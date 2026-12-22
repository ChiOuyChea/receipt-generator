<script setup>
import { computed, nextTick, shallowRef, useTemplateRef } from 'vue'
import { CalendarCheck, CopyCheck, History, Pencil, ShieldCheck } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import ChipGroup from '../ui/ChipGroup.vue'
import Input from '../ui/Input.vue'
import {
  WARRANTY_PRESETS,
  WARRANTY_UNITS,
  WARRANTY_UNIT_NAMES,
  clampWarrantyValue,
  formatWarrantyDate,
  isValidWarranty,
  loadLastWarranty,
  presetKey,
  presetToWarranty,
  rememberWarranty,
  warrantyEndDate,
  warrantyKey,
  warrantyCount,
  warrantyLength,
} from '../../lib/warranty'

// One product's warranty on the receipt page (plan-warranty.md §3.1): a "Warranty" tick box that
// opens the length (number + unit), the common lengths as chips, and the end date it will print.
// Ticking starts with the last length picked on this device.
//
// The model is the product's warranty: null, or { value: '6', unit: 'month' } with the count as
// typed, so a half-typed box is kept (and flagged when the receipt is checked).

const warranty = defineModel({ type: Object, default: null })

const props = defineProps({
  // The product's id, for element ids.
  id: { type: String, required: true },
  productName: { type: String, default: '' },
  // The receipt date (ISO): the end date is counted from it.
  issuedOn: { type: String, default: '' },
  error: { type: String, default: '' },
  // Offer "Apply to all products" (the receipt has more than one product).
  canApplyToAll: { type: Boolean, default: false },
  // The warranty was filled from the last sale of this product's name (W4).
  autoFilled: { type: Boolean, default: false },
  // The tick box's words ('' for "Warranty"), e.g. "Default warranty" on a product's form.
  label: { type: String, default: '' },
  // Whether a length picked here becomes the one the next tick starts with. A product's form leaves
  // receipts' starting length alone.
  remember: { type: Boolean, default: true },
  // Show a usable warranty as one line ("1 year · until Dec 22, 2027") with Change, which opens the
  // length (a ticket line tapped from the product list: its warranty comes from the product).
  collapsible: { type: Boolean, default: false },
})

const emit = defineEmits(['apply-all', 'focus-next'])

const { t } = useI18n()
const countInput = useTemplateRef('countInput')
const changeButton = useTemplateRef('changeButton')

const enabled = computed(() => Boolean(warranty.value))
const valid = computed(() => isValidWarranty(warranty.value))
const unit = computed(() => (warranty.value?.unit in WARRANTY_UNITS ? warranty.value.unit : 'month'))
// The unit names follow the count: "1 year", "2 years" (plural while the box is empty).
const unitCount = computed(() => warrantyCount(warranty.value) ?? 2)
// A stale "check the warranty" message disappears as soon as the length is fixed.
const showError = computed(() => enabled.value && Boolean(props.error) && !valid.value)

// Collapsible: the length shows only once asked for (Change, or ticking the box), or while it
// needs fixing.
const opened = shallowRef(false)
const collapsed = computed(() => props.collapsible && enabled.value && valid.value && !opened.value)

async function openLength() {
  opened.value = true
  await nextTick()
  countInput.value?.focus()
}

async function closeLength() {
  opened.value = false
  await nextTick()
  changeButton.value?.focus()
}

const visibleLabel = computed(() => props.label || t('warranty.label'))
const checkboxLabel = computed(() => {
  if (props.label) return props.label
  return props.productName.trim() ? t('warranty.labelFor', { name: props.productName.trim() }) : t('warranty.label')
})

// The count as typed, when leaving the box just brought it into range ("90" months → "60"). The
// number box comes before the unit, so "90" then Days must give 90 days, not 60: picking another
// unit right after uses what was typed. Any other change forgets it.
let typedBeforeClamp = null

function change(next) {
  typedBeforeClamp = null
  warranty.value = next
  if (props.remember && isValidWarranty(next)) rememberWarranty(next)
}

// Whether the warranty was on when a pointer pressed the tick box (or its label). Pressing it moves
// focus out of the name field, and leaving that field can fill in (or take off) the warranty from
// the product's last sale before the click lands; the click then means "the opposite of what it
// was at the press", not a second flip. The keyboard clears it: Space toggles what's shown.
let enabledAtPress = null

function onPress() {
  enabledAtPress = enabled.value
}

function forgetPress() {
  enabledAtPress = null
}

async function onToggle(event) {
  const wanted = enabledAtPress === null ? event.target.checked : !enabledAtPress
  enabledAtPress = null
  if (!wanted) {
    if (enabled.value) warranty.value = null
    else event.target.checked = false // auto-fill took it off first
    return
  }
  if (enabled.value) event.target.checked = true // auto-fill got there first: keep its length
  else change(loadLastWarranty())
  opened.value = true
  await nextTick()
  countInput.value?.focus()
}

// Digits only, at most 3 (the largest count is 365 days).
function onCount(event) {
  const value = event.target.value.replace(/\D/g, '').slice(0, 3)
  if (event.target.value !== value) event.target.value = value
  change({ value, unit: unit.value })
}

// Out of range counts are brought into range ("99 months" → "60"); an empty box stays empty.
function onCountBlur() {
  if (!warranty.value) return
  const typed = warranty.value.value
  const clamped = clampWarrantyValue(typed, unit.value)
  if (clamped && clamped !== typed) {
    change({ value: clamped, unit: unit.value })
    typedBeforeClamp = { typed, clamped }
  }
}

function onUnit(event) {
  const nextUnit = event.target.value
  const current = warranty.value?.value ?? ''
  const typed = typedBeforeClamp?.clamped === current ? typedBeforeClamp.typed : current
  change({ value: clampWarrantyValue(typed, nextUnit) || typed, unit: nextUnit })
}

const presetOptions = computed(() =>
  WARRANTY_PRESETS.map((preset) => ({
    value: presetKey(preset),
    label: warrantyLength(t, { value: String(preset.value), unit: preset.unit }),
  })),
)

const chosenPreset = computed({
  get() {
    const key = warrantyKey(warranty.value)
    return presetOptions.value.some((option) => option.value === key) ? key : null
  },
  set(key) {
    const next = presetToWarranty(key)
    if (next) change(next)
  },
})

// "until Jun 13, 2027" (the Standard receipt's date style), or the allowed range while the box
// holds something unusable.
const preview = computed(() => {
  if (!enabled.value) return null
  if (!valid.value) return { tone: 'hint', text: t(`warranty.range.${unit.value}`) }
  const end = warrantyEndDate(props.issuedOn, warranty.value)
  return end ? { tone: 'date', text: t('warranty.until', { date: formatWarrantyDate(end) }) } : null
})

const ids = computed(() => ({
  checkbox: `warranty-${props.id}`,
  count: `warranty-count-${props.id}`,
  unit: `warranty-unit-${props.id}`,
  hint: `warranty-hint-${props.id}`,
  error: `warranty-error-${props.id}`,
}))

const selectClass =
  'h-9 rounded-md border bg-white px-2 text-sm text-black outline-none transition focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:focus:ring-[#2a1f15]'
</script>

<template>
  <div class="text-sm" data-warranty-field>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
      <label
        :for="ids.checkbox"
        class="inline-flex min-h-9 cursor-pointer select-none items-center gap-2 font-medium transition-colors sm:min-h-8"
        :class="enabled ? 'text-[#854836] dark:text-[#FFB22C]' : 'text-[#6b5a50] hover:text-black dark:text-[#b09080] dark:hover:text-[#f7f7f7]'"
        @pointerdown="onPress"
        @pointercancel="forgetPress"
      >
        <input
          :id="ids.checkbox"
          type="checkbox"
          class="h-4 w-4 cursor-pointer accent-[#FFB22C]"
          :checked="enabled"
          :aria-label="checkboxLabel"
          @keydown="forgetPress"
          @change="onToggle"
        />
        <ShieldCheck class="h-4 w-4" aria-hidden="true" />
        {{ visibleLabel }}
      </label>

      <!-- Collapsed: the length and end date, which open the length when pressed. The weight sits
           on the wrapper: style.css resets a button's font. -->
      <span v-if="collapsed" class="font-medium">
        <button
          ref="changeButton"
          type="button"
          class="-mx-1 inline-flex min-h-8 items-center gap-1.5 rounded-md px-1 text-left text-[#854836] hover:bg-[#fff1d8] hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420] dark:hover:text-white"
          data-warranty-change
          @click="openLength"
        >
          <span data-warranty-summary>{{ warrantyLength(t, warranty) }}<template v-if="preview"> · {{ preview.text }}</template></span>
          <span class="sr-only">{{ ` ${t('warranty.change')}` }}</span>
          <Pencil class="h-3.5 w-3.5 shrink-0 text-[#a0856e]" aria-hidden="true" />
        </button>
      </span>

      <template v-else-if="enabled">
        <div class="flex items-center gap-2">
          <Input
            :id="ids.count"
            ref="countInput"
            :model-value="warranty.value"
            inputmode="numeric"
            maxlength="3"
            autocomplete="off"
            class="h-9 w-16 text-center tabular-nums"
            :invalid="showError"
            :aria-label="t('warranty.lengthLabel')"
            :aria-describedby="showError ? `${ids.hint} ${ids.error}` : ids.hint"
            @input="onCount"
            @blur="onCountBlur"
            @keydown.enter.prevent="emit('focus-next')"
          />
          <select
            :id="ids.unit"
            :value="unit"
            :class="[selectClass, showError ? 'border-rose-500' : 'border-[#eadfce] dark:border-[#3d2e28]']"
            :aria-label="t('warranty.unitLabel')"
            @change="onUnit"
          >
            <option v-for="name in WARRANTY_UNIT_NAMES" :key="name" :value="name">{{ t(`warranty.units.${name}`, unitCount) }}</option>
          </select>
        </div>
        <span
          v-if="preview"
          :id="ids.hint"
          class="inline-flex items-center gap-1.5"
          :class="preview.tone === 'date' ? 'font-medium text-[#854836] dark:text-[#FFB22C]' : 'text-xs text-[#6b5a50] dark:text-[#b09080]'"
          data-warranty-preview
        >
          <CalendarCheck v-if="preview.tone === 'date'" class="h-4 w-4" aria-hidden="true" />
          {{ preview.text }}
        </span>
      </template>
    </div>

    <div v-if="enabled && !collapsed" class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 pl-6">
      <ChipGroup v-model="chosenPreset" size="sm" :options="presetOptions" :label="t('warranty.presetsLabel')" />
      <button
        v-if="canApplyToAll && valid"
        type="button"
        class="inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 text-xs font-semibold text-[#854836] underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
        @click="emit('apply-all', { ...warranty })"
      >
        <CopyCheck class="h-3.5 w-3.5" aria-hidden="true" />
        {{ t('warranty.applyAll') }}
      </button>
      <span v-if="collapsible && valid" class="text-xs font-semibold">
        <button
          type="button"
          class="min-h-8 rounded-md px-2 text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
          data-warranty-done
          @click="closeLength"
        >
          {{ t('warranty.done') }}
        </button>
      </span>
    </div>

    <p v-if="showError" :id="ids.error" class="mt-1.5 pl-6 text-xs text-rose-600">{{ error }}</p>

    <!-- Always there (empty), so screen readers hear the hint when auto-fill opens the warranty. -->
    <div role="status">
      <p v-if="enabled && autoFilled" class="mt-1.5 flex items-center gap-1.5 pl-6 text-xs text-[#6b5a50] dark:text-[#b09080]" data-warranty-auto-filled>
        <History class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {{ t('warranty.autoFilled') }}
      </p>
    </div>
  </div>
</template>
