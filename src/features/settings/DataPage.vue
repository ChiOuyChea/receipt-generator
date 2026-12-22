<script setup>
import { useI18n } from 'vue-i18n'
import { Download, FileJson, FileSpreadsheet } from 'lucide-vue-next'
import Card from '../../components/ui/Card.vue'

// Export (plan §5.7, owner): everything as one JSON file to keep as a backup, or agreements,
// payments and products (plan P5) as CSV for a spreadsheet. Plain links: the browser downloads
// them with the session.

const { t } = useI18n()

const exports = [
  { href: '/api/v1/export', icon: FileJson, title: 'data.json.title', text: 'data.json.text' },
  { href: '/api/v1/export/agreements.csv', icon: FileSpreadsheet, title: 'data.agreements.title', text: 'data.agreements.text' },
  { href: '/api/v1/export/payments.csv', icon: FileSpreadsheet, title: 'data.payments.title', text: 'data.payments.text' },
  { href: '/api/v1/export/products.csv', icon: FileSpreadsheet, title: 'data.products.title', text: 'data.products.text' },
]
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 pb-10 pt-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8">
    <div class="mx-auto max-w-3xl">
      <h1 class="text-2xl font-bold">{{ t('data.title') }}</h1>
      <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('data.description') }}</p>

      <Card class="mt-6 divide-y divide-[#eadfce] overflow-hidden dark:divide-[#3d2e28]">
        <a
          v-for="item in exports"
          :key="item.href"
          :href="item.href"
          download
          class="flex items-center gap-4 px-4 py-4 transition-colors hover:bg-[#fff8ed] focus-visible:bg-[#fff8ed] focus-visible:outline-none dark:hover:bg-[#2d2420] sm:px-6"
        >
          <component :is="item.icon" class="h-6 w-6 shrink-0 text-[#854836] dark:text-[#FFB22C]" aria-hidden="true" />
          <span class="min-w-0 flex-1">
            <span class="block font-semibold">{{ t(item.title) }}</span>
            <span class="block text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t(item.text) }}</span>
          </span>
          <Download class="h-5 w-5 shrink-0 text-[#a0856e]" aria-hidden="true" />
        </a>
      </Card>

      <p class="mt-4 text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('data.privacy') }}</p>
    </div>
  </main>
</template>
