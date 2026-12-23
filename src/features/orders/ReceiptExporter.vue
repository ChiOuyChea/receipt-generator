<script setup>
import { nextTick, shallowRef, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import SavedReceipt from './SavedReceipt.vue'
import { usePdfGenerator } from '../../composables/usePdfGenerator'
import { showToast } from '../../composables/useToast'
import { useSettingsStore } from '../../stores/settingsStore'

// Makes the PDF or image of a saved receipt: it is drawn off-screen, in the template it was made
// with, with today's shop info and paper size. Put one on a screen and call it through a ref:
//
//   exporter.value.downloadPdf(entry) · exporter.value.copyImage(entry)
//
// Both say how it went in a toast and resolve to whether it worked. One at a time: `busy` is
// 'pdf-<id>' or 'copy-<id>' meanwhile.

const props = defineProps({
  // (toast, options) => void; the app's toast by default.
  notify: { type: Function, default: showToast },
})

const { t } = useI18n()
const settings = useSettingsStore()
const { generatePdf, copyAsImage } = usePdfGenerator()
const element = useTemplateRef('element')
const entry = shallowRef(null)
const busy = shallowRef('')

// copyAsImage falls back to the share sheet or a download when the browser can't copy images.
// 'cancelled' (the share sheet was closed) has no message.
const COPY_RESULT_MESSAGES = {
  copied: { title: 'toast.imageCopiedTitle', description: 'toast.imageCopiedDescription' },
  shared: { title: 'toast.imageSharedTitle', description: 'toast.imageSharedDescription' },
  downloaded: { title: 'toast.imageDownloadedTitle', description: 'toast.imageDownloadedDescription' },
}

const paper = () => ({ widthMm: settings.paperSize.widthMm, heightMm: settings.paperSize.heightMm, widthPx: settings.receiptWidthPx })

async function withDrawn(receipt, kind, action) {
  if (busy.value) return false
  busy.value = `${kind}-${receipt.id}`
  entry.value = receipt
  try {
    await nextTick()
    return await action(element.value)
  } finally {
    entry.value = null
    busy.value = ''
  }
}

function downloadPdf(receipt) {
  return withDrawn(receipt, 'pdf', async (drawn) => {
    try {
      await generatePdf(drawn, receipt.receiptNumber, receipt.templateType, paper())
    } catch (error) {
      props.notify({ type: 'error', title: t('toast.failedTitle'), description: error instanceof Error ? error.message : t('toast.failedDescription') })
      return false
    }
    props.notify({ type: 'success', title: t('history.pdfDownloadedTitle'), description: receipt.receiptNumber })
    return true
  })
}

function copyImage(receipt) {
  return withDrawn(receipt, 'copy', async (drawn) => {
    let result
    try {
      result = await copyAsImage(drawn, receipt.templateType, paper(), { filename: receipt.receiptNumber })
    } catch {
      props.notify({ type: 'error', title: t('toast.copyFailedTitle'), description: t('toast.copyFailedDescription') })
      return false
    }
    const messages = COPY_RESULT_MESSAGES[result]
    if (!messages) return false
    props.notify({ type: 'success', title: t(messages.title), description: t(messages.description) })
    return true
  })
}

defineExpose({ busy, downloadPdf, copyImage })
</script>

<template>
  <div class="pointer-events-none fixed left-[-10000px] top-0" aria-hidden="true">
    <div ref="element">
      <SavedReceipt v-if="entry" :entry="entry" />
    </div>
  </div>
</template>
