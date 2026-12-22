<script setup>
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import { cn } from '../../lib/utils'
import { formatCentsForInput, parseMoneyToCents } from '../../lib/money'

// USD amount field. v-model is integer cents (or null when empty/invalid), so callers never
// handle float dollars. Opens the numeric keypad on phones and tidies to "1,250.00" on blur.

defineOptions({ inheritAttrs: false })

const cents = defineModel({ type: Number, default: null })

const props = defineProps({
  invalid: { type: Boolean, default: false },
  placeholder: { type: String, default: '0.00' },
  class: { type: String, default: '' },
})

const inputRef = useTemplateRef('input')
const text = shallowRef(formatCentsForInput(cents.value))

// Outside changes (a quick-amount chip, a form reset) replace the text; typing doesn't.
watch(cents, (value) => {
  if (parseMoneyToCents(text.value) !== value) text.value = formatCentsForInput(value)
})

const inputClasses = computed(() =>
  cn(
    'h-10 w-full rounded-md border bg-white py-2 pl-7 pr-3 text-sm tabular-nums text-black outline-none transition placeholder:text-[#a0856e] focus:ring-2 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:placeholder:text-[#7a6050]',
    props.invalid
      ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-900/20'
      : 'border-[#eadfce] focus:border-[#FFB22C] focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:focus:ring-[#2a1f15]',
    props.class,
  ),
)

function onInput(event) {
  text.value = event.target.value
  cents.value = parseMoneyToCents(text.value)
}

function onBlur() {
  const parsed = parseMoneyToCents(text.value)
  if (parsed !== null) text.value = formatCentsForInput(parsed)
}

function focus() {
  inputRef.value?.focus()
}

defineExpose({ focus })
</script>

<template>
  <div class="relative">
    <span
      class="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm font-semibold text-[#854836] dark:text-[#FFB22C]"
      aria-hidden="true"
    >
      $
    </span>
    <input
      ref="input"
      v-bind="$attrs"
      :value="text"
      type="text"
      inputmode="decimal"
      autocomplete="off"
      :placeholder="placeholder"
      :aria-invalid="invalid || undefined"
      :class="inputClasses"
      @input="onInput"
      @blur="onBlur"
    />
  </div>
</template>
