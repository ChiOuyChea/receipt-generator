<script setup>
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ChipGroup from '../../components/ui/ChipGroup.vue'
import Input from '../../components/ui/Input.vue'
import {
  CUSTOM_START,
  SCHEDULE_PRESETS,
  SCHEDULE_UNITS,
  UNIT_NAMES,
  clampEvery,
  daysFromToday,
  dueStatus,
  formatIsoDate,
  hasSchedule,
  intervalLabel,
  isPreset,
  nextPaymentDate,
  scheduleKey,
  scheduleLabel,
} from './schedule'

// Picks a payment schedule (Phase 7, team only): None, a few common ones, or Custom (every N days,
// weeks or months). Used in the editor, the Set/Change schedule dialog and shop settings.
// The two values always change together, so a half-set schedule is never sent: while the count
// box is empty the last valid count is kept.
//
// `from`: { date, kind: 'approval' | 'payment' } to preview the next payment date, or null to
// explain the rule instead (drafts, the shop default).

const every = defineModel('every', { type: Number, default: null })
const unit = defineModel('unit', { type: String, default: null })

const props = defineProps({
  id: { type: String, required: true },
  label: { type: String, required: true },
  from: { type: Object, default: null },
  disabled: { type: Boolean, default: false },
  error: { type: String, default: '' },
  // In a dialog: focus the chosen schedule when it opens.
  autofocus: { type: Boolean, default: false },
})

const { t } = useI18n()

// Custom stays open once chosen, even when the count typed matches a common schedule.
const customOpen = shallowRef(hasSchedule(every.value, unit.value) && !isPreset(every.value, unit.value))

const options = computed(() => [
  { value: 'none', label: t('schedule.none') },
  ...SCHEDULE_PRESETS.map((preset) => ({ value: scheduleKey(preset.every, preset.unit), label: scheduleLabel(t, preset.every, preset.unit) })),
  { value: 'custom', label: t('schedule.custom') },
])

const choice = computed({
  get: () => (customOpen.value || (hasSchedule(every.value, unit.value) && !isPreset(every.value, unit.value)) ? 'custom' : scheduleKey(every.value, unit.value)),
  set(value) {
    if (value === 'custom') {
      customOpen.value = true
      if (!hasSchedule(every.value, unit.value)) set(CUSTOM_START.every, CUSTOM_START.unit)
      return
    }
    customOpen.value = false
    const preset = SCHEDULE_PRESETS.find((item) => scheduleKey(item.every, item.unit) === value)
    set(preset?.every ?? null, preset?.unit ?? null)
  },
})

function set(nextEvery, nextUnit) {
  every.value = nextEvery
  unit.value = nextUnit
}

// The count box: what's typed, committed only when it's a valid count.
const countText = shallowRef(every.value ? String(every.value) : '')
watch(every, (value) => {
  if (value && Number.parseInt(countText.value, 10) !== value) countText.value = String(value)
})

function onCount(value) {
  countText.value = String(value ?? '')
  const count = clampEvery(value, unit.value)
  if (count) every.value = count
}

function onCountBlur() {
  countText.value = every.value ? String(every.value) : ''
}

function onUnit(event) {
  const nextUnit = event.target.value
  set(clampEvery(every.value ?? 1, nextUnit), nextUnit)
}

const max = computed(() => SCHEDULE_UNITS[unit.value] ?? 365)

// Next payment preview, or the rule in words.
const preview = computed(() => {
  if (!hasSchedule(every.value, unit.value)) return { text: t('schedule.hintNone') }
  const interval = intervalLabel(t, every.value, unit.value)
  if (!props.from?.date) return { text: t('schedule.hintRule', { interval }) }
  const next = nextPaymentDate(props.from.date, every.value, unit.value)
  const status = dueStatus(t, daysFromToday(next))
  return {
    lead: t('schedule.nextPreview', { date: formatIsoDate(next), status: status.text }),
    tone: status.tone,
    text: t(props.from.kind === 'payment' ? 'schedule.afterPayment' : 'schedule.afterApproval', { interval, date: formatIsoDate(props.from.date) }),
  }
})

const hintId = computed(() => `${props.id}-hint`)
const selectClass =
  'h-10 rounded-md border border-[#eadfce] bg-white px-3 text-sm text-black outline-none focus:border-[#FFB22C] focus:ring-2 focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:bg-[#1e1b18] dark:text-[#f7f7f7]'
</script>

<template>
  <div>
    <!-- Locked (paid or closed): the schedule is kept, shown as text. -->
    <p v-if="disabled" :id="id" class="text-sm font-medium text-black dark:text-[#f7f7f7]">
      {{ scheduleLabel(t, every, unit) || t('schedule.none') }}
    </p>
    <template v-else>
      <ChipGroup :id="id" v-model="choice" :options="options" :label="label" :autofocus="autofocus" :aria-describedby="hintId" />
      <div v-if="choice === 'custom'" class="mt-3 flex flex-wrap items-center gap-2 text-sm text-black dark:text-[#f7f7f7]">
        <span>{{ t('schedule.everyWord') }}</span>
        <Input
          :id="`${id}-count`"
          :model-value="countText"
          type="number"
          inputmode="numeric"
          min="1"
          :max="max"
          class="w-20 text-center tabular-nums"
          :aria-label="t('schedule.countLabel')"
          :invalid="Boolean(error)"
          @update:model-value="onCount"
          @blur="onCountBlur"
        />
        <select :id="`${id}-unit`" :value="unit" :class="selectClass" :aria-label="t('schedule.unitLabel')" @change="onUnit">
          <option v-for="name in UNIT_NAMES" :key="name" :value="name">{{ t(`schedule.units.${name}`) }}</option>
        </select>
      </div>
    </template>
    <p v-if="error" class="mt-1.5 text-sm text-rose-600">{{ error }}</p>
    <p :id="hintId" class="mt-2 text-xs text-[#6b5a50] dark:text-[#b09080]">
      <span
        v-if="preview.lead"
        class="block text-sm font-medium"
        :class="preview.tone === 'late' ? 'text-rose-700 dark:text-rose-300' : preview.tone === 'soon' ? 'text-orange-700 dark:text-orange-300' : 'text-black dark:text-[#f7f7f7]'"
      >
        {{ preview.lead }}
      </span>
      {{ preview.text }}
    </p>
  </div>
</template>
