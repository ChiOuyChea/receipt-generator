<script setup>
import { onBeforeUnmount, onMounted, shallowRef, useTemplateRef } from 'vue'
import SavedReceipt from './SavedReceipt.vue'

// A saved receipt scaled down to the width there is (never up), as tall as the receipt is long.

defineProps({
  entry: { type: Object, required: true },
})

const frame = useTemplateRef('frame')
const paper = useTemplateRef('paper')
const size = shallowRef({ scale: 1, width: 0, height: 0 })
let observer = null

function measure() {
  const available = frame.value?.clientWidth ?? 0
  const width = paper.value?.offsetWidth ?? 0
  const height = paper.value?.offsetHeight ?? 0
  if (available && width) size.value = { scale: Math.min(1, available / width), width, height }
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver(measure)
  observer.observe(frame.value)
  observer.observe(paper.value)
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="frame" class="w-full overflow-hidden">
    <div class="relative mx-auto" :style="size.width ? { width: `${size.width * size.scale}px`, height: `${size.height * size.scale}px` } : {}">
      <div ref="paper" class="w-fit origin-top-left bg-white" :class="{ 'absolute left-0 top-0': size.width }" :style="{ transform: `scale(${size.scale})` }">
        <SavedReceipt :entry="entry" />
      </div>
    </div>
  </div>
</template>
