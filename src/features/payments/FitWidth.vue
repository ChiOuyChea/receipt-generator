<script setup>
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue'

// Shows fixed-width content (a 480 px confirmation card, a 794 px statement) scaled down to the
// available width, keeping its height in step. Never scales up.

const props = defineProps({
  width: { type: Number, required: true },
})

const frame = useTemplateRef('frame')
const content = useTemplateRef('content')
const scale = shallowRef(1)
const height = shallowRef(0)
let observer = null

function measure() {
  const available = frame.value?.clientWidth ?? 0
  if (available > 0) scale.value = Math.min(1, available / props.width)
  height.value = content.value?.offsetHeight ?? 0
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(frame.value)
    observer.observe(content.value)
  }
})

onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="frame" class="w-full">
    <div
      class="relative mx-auto overflow-hidden rounded-md shadow-[0_8px_30px_rgba(133,72,54,0.12)] ring-1 ring-[#eadfce] dark:ring-[#3d2e28]"
      :style="{ width: `${width * scale}px`, height: height ? `${height * scale}px` : 'auto' }"
    >
      <div ref="content" class="absolute left-0 top-0 origin-top-left" :style="{ width: `${width}px`, transform: `scale(${scale})` }">
        <slot />
      </div>
    </div>
  </div>
</template>
