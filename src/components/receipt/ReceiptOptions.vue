<script setup>
import { useI18n } from 'vue-i18n'
import Input from '../ui/Input.vue'
import { useSettingsStore } from '../../stores/settingsStore'

// The receipt's template and paper size, at the foot of the ticket. They're kept on this device
// (settings store) and used by every receipt made here.

const { t } = useI18n()
const settings = useSettingsStore()

const paperSizeOptions = ['a4', 'a5', 'a6', 'custom']

function pickPaper(size) {
  if (size === 'custom') settings.setCustomSize(settings.paperSize.widthMm, settings.paperSize.heightMm)
  else settings.setPaperSize(size)
}

function handleCustomWidth(event) {
  const val = Number(event.target.value)
  if (val > 0) settings.setCustomSize(val, settings.paperSize.heightMm)
}

function handleCustomHeight(event) {
  const val = Number(event.target.value)
  if (val > 0) settings.setCustomSize(settings.paperSize.widthMm, val)
}

const segmentClass = (on) =>
  on ? 'bg-[#ffb22c] text-black shadow-sm' : 'text-[#6b5a50] hover:text-black dark:text-[#b09080] dark:hover:text-[#f7f7f7]'
</script>

<template>
  <div class="space-y-4">
    <div>
      <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-[#854836] dark:text-[#f0c27a]">{{ t('template.label') }}</p>
      <div class="flex gap-1 rounded-lg border border-[#eadfce] bg-[#faf9f7] p-1 text-sm font-medium dark:border-[#3d2e28] dark:bg-[#1e1b18]">
        <button
          type="button"
          class="min-h-9 flex-1 rounded-md px-3 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
          :class="segmentClass(settings.selectedTemplate === 'standard')"
          :aria-pressed="settings.selectedTemplate === 'standard'"
          @click="settings.selectedTemplate = 'standard'"
        >
          {{ t('template.standard') }}
        </button>
        <button
          type="button"
          class="min-h-9 flex-1 rounded-md px-3 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
          :class="segmentClass(settings.selectedTemplate === 'elderly')"
          :aria-pressed="settings.selectedTemplate === 'elderly'"
          @click="settings.selectedTemplate = 'elderly'"
        >
          {{ t('template.elderly') }}
        </button>
      </div>
    </div>

    <div>
      <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-[#854836] dark:text-[#f0c27a]">{{ t('paperSize.label') }}</p>
      <div class="flex gap-1 rounded-lg border border-[#eadfce] bg-[#faf9f7] p-1 text-sm font-medium dark:border-[#3d2e28] dark:bg-[#1e1b18]">
        <button
          v-for="size in paperSizeOptions"
          :key="size"
          type="button"
          class="min-h-9 flex-1 rounded-md px-2 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
          :class="segmentClass(settings.paperSize.preset === size)"
          :aria-pressed="settings.paperSize.preset === size"
          @click="pickPaper(size)"
        >
          {{ t(`paperSize.${size}`) }}
        </button>
      </div>
      <div v-if="settings.paperSize.preset === 'custom'" class="mt-3 grid grid-cols-2 gap-3">
        <div>
          <label class="mb-1 block text-xs font-medium text-[#6b5a50] dark:text-[#b09080]" for="paper-width">{{ t('paperSize.width') }}</label>
          <Input id="paper-width" type="number" inputmode="numeric" :model-value="settings.paperSize.widthMm" @change="handleCustomWidth" />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-[#6b5a50] dark:text-[#b09080]" for="paper-height">{{ t('paperSize.height') }}</label>
          <Input id="paper-height" type="number" inputmode="numeric" :model-value="settings.paperSize.heightMm" @change="handleCustomHeight" />
        </div>
      </div>
    </div>
  </div>
</template>
