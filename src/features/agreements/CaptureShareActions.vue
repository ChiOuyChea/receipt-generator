<script setup>
import { nextTick, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { Copy, FileDown, Loader2, Share2 } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import { canShareFiles, usePdfGenerator } from '../../composables/usePdfGenerator'
import { showToast } from '../../composables/useToast'

// Copy image · PDF · Share for any document (agreement, payment confirmation, statement). The
// slot is rendered full size off screen and captured, so visible previews can be scaled freely.

const props = defineProps({
  // Capture CSS key registered with usePdfGenerator, e.g. 'agreement' or 'statement'.
  template: { type: String, required: true },
  // { widthMm, heightMm, widthPx, fitContent? }
  paper: { type: Object, required: true },
  // File name without extension, e.g. "AGR-0007".
  filename: { type: String, required: true },
  size: { type: String, default: 'default' },
  // Copy image as the main (filled) button, e.g. right after recording a payment.
  primaryCopy: { type: Boolean, default: false },
  // Called before exporting (the editor saves pending changes first).
  beforeExport: { type: Function, default: null },
})

const emit = defineEmits(['done'])

const { t } = useI18n()
const captureRoot = useTemplateRef('captureRoot')
const { isGenerating, isCopying, generatePdf, copyAsImage, shareAsImage } = usePdfGenerator()
const shareSupported = canShareFiles()

const COPY_MESSAGES = {
  copied: ['agreements.share.copiedTitle', 'agreements.share.copiedDescription'],
  shared: ['agreements.share.sharedTitle', null],
  downloaded: ['agreements.share.downloadedTitle', 'agreements.share.downloadedDescription'],
}

async function prepare() {
  await props.beforeExport?.()
  await nextTick()
  return captureRoot.value
}

function report(result) {
  const messages = COPY_MESSAGES[result]
  if (!messages) return
  showToast({ type: 'success', title: t(messages[0]), description: messages[1] ? t(messages[1]) : '' })
  emit('done', result)
}

function failed() {
  showToast({ type: 'error', title: t('agreements.share.failedTitle'), description: t('agreements.share.failedDescription') })
}

async function copyImage() {
  try {
    report(await copyAsImage(await prepare(), props.template, props.paper, { filename: props.filename }))
  } catch {
    failed()
  }
}

async function downloadPdf() {
  try {
    await generatePdf(await prepare(), props.filename, props.template, props.paper)
    showToast({ type: 'success', title: t('agreements.share.pdfTitle'), description: `${props.filename}.pdf` })
    emit('done', 'pdf')
  } catch {
    failed()
  }
}

async function share() {
  try {
    report(await shareAsImage(await prepare(), props.template, props.paper, { filename: props.filename, title: props.filename }))
  } catch {
    failed()
  }
}
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <Button :variant="primaryCopy ? 'default' : 'outline'" :size="size" :disabled="isCopying || isGenerating" @click="copyImage">
      <Loader2 v-if="isCopying" class="h-4 w-4 animate-spin" aria-hidden="true" />
      <Copy v-else class="h-4 w-4" aria-hidden="true" />
      {{ t('agreements.share.copyImage') }}
    </Button>
    <Button variant="outline" :size="size" :disabled="isCopying || isGenerating" @click="downloadPdf">
      <Loader2 v-if="isGenerating" class="h-4 w-4 animate-spin" aria-hidden="true" />
      <FileDown v-else class="h-4 w-4" aria-hidden="true" />
      {{ t('agreements.share.pdf') }}
    </Button>
    <Button v-if="shareSupported" variant="outline" :size="size" :disabled="isCopying || isGenerating" @click="share">
      <Share2 class="h-4 w-4" aria-hidden="true" />
      {{ t('agreements.share.share') }}
    </Button>

    <Teleport to="body">
      <div class="pointer-events-none fixed left-[-10000px] top-0" aria-hidden="true">
        <div ref="captureRoot">
          <slot />
        </div>
      </div>
    </Teleport>
  </div>
</template>
