<script setup>
import { computed } from 'vue'
import { cn } from '../../lib/utils'

// Loading placeholder. Size it with classes, e.g. <Skeleton class="h-4 w-32" />.
const props = defineProps({
  class: { type: String, default: '' },
})

const skeletonClasses = computed(() =>
  cn('animate-pulse rounded-md bg-[#efe6da] motion-reduce:animate-none dark:bg-[#2d2723]', props.class),
)
</script>

<template>
  <div :class="skeletonClasses" aria-hidden="true" />
</template>
