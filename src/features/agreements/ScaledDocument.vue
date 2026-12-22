<script setup>
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue'
import { DOCUMENT_HEIGHT_PX, DOCUMENT_WIDTH_PX } from './documentCss'

// Shows the A4 document scaled to the available width (live preview, document tab).
// For PDF/image capture, render a separate full-size copy off screen instead.

const frame = useTemplateRef('frame')
const scale = shallowRef(0.5)
let observer = null

function measure() {
  const width = frame.value?.clientWidth ?? 0
  if (width > 0) scale.value = Math.min(1, width / DOCUMENT_WIDTH_PX)
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined') {
    observer = new ResizeObserver(measure)
    observer.observe(frame.value)
  }
})

onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="frame" class="w-full">
    <div
      class="relative overflow-hidden rounded-md shadow-[0_8px_30px_rgba(133,72,54,0.12)] ring-1 ring-[#eadfce] dark:ring-[#3d2e28]"
      :style="{ height: `${DOCUMENT_HEIGHT_PX * scale}px`, width: `${DOCUMENT_WIDTH_PX * scale}px` }"
    >
      <div class="absolute left-0 top-0 origin-top-left" :style="{ transform: `scale(${scale})` }">
        <slot />
      </div>
    </div>
  </div>
</template>
