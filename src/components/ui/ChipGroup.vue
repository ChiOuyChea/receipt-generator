<script setup>
import { useTemplateRef } from 'vue'

// Single-choice chips (segmented control), e.g. payment method or a status filter.
// Behaves as an ARIA radio group: one tab stop, arrow keys move and select.
// `clearable` lets a second click on the selected chip clear an optional choice.

const selected = defineModel({ type: [String, Number], default: null })

const props = defineProps({
  // [{ value, label, icon? }]
  options: { type: Array, required: true },
  label: { type: String, required: true },
  clearable: { type: Boolean, default: false },
  // In a dialog: the chosen chip (or the first) gets focus when it opens.
  autofocus: { type: Boolean, default: false },
  // 'sm': compact chips for inline use (e.g. a product row's warranty). Still 36px tall on phones.
  size: { type: String, default: 'md' },
})

const SIZE_CLASSES = {
  md: 'h-11 gap-2 px-4 text-sm sm:h-9 sm:px-3',
  sm: 'h-9 gap-1.5 px-3 text-xs sm:h-7 sm:px-2.5',
}

const group = useTemplateRef('group')

function isSelected(option) {
  return option.value === selected.value
}

function tabIndexFor(option, index) {
  const hasSelection = props.options.some(isSelected)
  return isSelected(option) || (!hasSelection && index === 0) ? 0 : -1
}

function choose(option) {
  selected.value = props.clearable && isSelected(option) ? null : option.value
}

function onKeydown(event) {
  const forward = ['ArrowRight', 'ArrowDown'].includes(event.key)
  const backward = ['ArrowLeft', 'ArrowUp'].includes(event.key)
  if (!forward && !backward) return

  event.preventDefault()
  const count = props.options.length
  const current = Math.max(0, props.options.findIndex(isSelected))
  const nextIndex = (current + (forward ? 1 : -1) + count) % count

  selected.value = props.options[nextIndex].value
  group.value?.querySelectorAll('[role="radio"]')[nextIndex]?.focus()
}
</script>

<template>
  <div ref="group" role="radiogroup" :aria-label="label" class="flex flex-wrap gap-2" @keydown="onKeydown">
    <button
      v-for="(option, index) in options"
      :key="option.value"
      type="button"
      role="radio"
      :aria-checked="isSelected(option)"
      :tabindex="tabIndexFor(option, index)"
      :data-autofocus="autofocus && tabIndexFor(option, index) === 0 ? '' : undefined"
      class="inline-flex items-center rounded-full border font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] focus-visible:ring-offset-2"
      :class="[
        SIZE_CLASSES[size] ?? SIZE_CLASSES.md,
        isSelected(option)
          ? 'border-[#FFB22C] bg-[#fff1d8] text-black dark:bg-[#3a2a10] dark:text-[#f7f7f7]'
          : 'border-[#eadfce] bg-white text-[#6b5a50] hover:border-[#FFB22C] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#b09080]',
      ]"
      @click="choose(option)"
    >
      <component :is="option.icon" v-if="option.icon" class="h-4 w-4" aria-hidden="true" />
      {{ option.label }}
    </button>
  </div>
</template>
