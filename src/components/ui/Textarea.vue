<script setup>
import { computed, useTemplateRef } from 'vue'
import { cn } from '../../lib/utils'

// Multi-line counterpart of Input.vue, with the same look and v-model contract.

const model = defineModel()

const props = defineProps({
  invalid: { type: Boolean, default: false },
  rows: { type: Number, default: 3 },
  class: { type: String, default: '' },
})

const textareaRef = useTemplateRef('textarea')

const textareaClasses = computed(() =>
  cn(
    'w-full resize-y rounded-md border bg-white px-3 py-2 text-sm text-black outline-none transition placeholder:text-[#a0856e] focus:ring-2 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#1e1b18] dark:text-[#f7f7f7] dark:placeholder:text-[#7a6050]',
    props.invalid
      ? 'border-rose-500 bg-rose-50/50 dark:bg-rose-900/20'
      : 'border-[#eadfce] focus:border-[#FFB22C] focus:ring-[#fff1d8] dark:border-[#3d2e28] dark:focus:ring-[#2a1f15]',
    props.class,
  ),
)

function focus() {
  textareaRef.value?.focus()
}

defineExpose({ focus })
</script>

<template>
  <textarea ref="textarea" v-model="model" :rows="rows" :aria-invalid="invalid || undefined" :class="textareaClasses" />
</template>
