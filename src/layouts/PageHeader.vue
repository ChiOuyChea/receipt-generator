<script setup>
import { useI18n } from 'vue-i18n'
import { Moon, Sun } from 'lucide-vue-next'
import Button from '../components/ui/Button.vue'
import AppLanguageSwitcher from '../components/receipt/AppLanguageSwitcher.vue'
import SectionSwitch from './SectionSwitch.vue'
import { API_ENABLED } from '../config'
import { useSettingsStore } from '../stores/settingsStore'
import appLogo from '@/assets/receipt-generator.png'

// The heading of the receipt and products screens: logo, title and description, then the
// screen's own buttons (`actions` slot), dark mode and language. Browser-only mode also puts the
// Receipt | Products switch here, as it has no top bar.

defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
})

const { t } = useI18n()
const settings = useSettingsStore()
</script>

<template>
  <header class="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
    <div class="flex items-start gap-4">
      <img :src="appLogo" :alt="t('app.title')" class="h-12 w-12 rounded-lg sm:h-14 sm:w-14" />
      <div>
        <h1 class="text-3xl font-semibold text-[#854836] sm:text-4xl text-shadow">{{ title }}</h1>
        <p v-if="description" class="mt-3 max-w-2xl text-sm text-[#6b5a50] dark:text-[#b09080] sm:text-base">
          {{ description }}
        </p>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-3">
      <SectionSwitch v-if="!API_ENABLED" />
      <slot name="actions" />
      <Button variant="outline" size="icon" :aria-label="settings.isDark ? 'Switch to light mode' : 'Switch to dark mode'" @click="settings.toggleDark()">
        <Sun v-if="settings.isDark" class="h-4 w-4" aria-hidden="true" />
        <Moon v-else class="h-4 w-4" aria-hidden="true" />
      </Button>
      <AppLanguageSwitcher />
    </div>
  </header>
</template>
