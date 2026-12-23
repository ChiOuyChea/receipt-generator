<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { History, Package, ReceiptText } from 'lucide-vue-next'

// Browser-only mode has no top bar, so its screens switch here: Receipt | Order Histories | Products.
// (API mode lists Products in the top bar instead.)

const { t } = useI18n()
const route = useRoute()

const links = computed(() => [
  { name: 'receipts', label: t('nav.receipt'), icon: ReceiptText },
  { name: 'orders', label: t('nav.orders'), icon: History },
  { name: 'products', label: t('nav.products'), icon: Package },
])
</script>

<template>
  <nav
    :aria-label="t('nav.sections')"
    class="flex w-full gap-1 rounded-lg border border-[#eadfce] bg-[#faf9f7] p-1 dark:border-[#3d2e28] dark:bg-[#1e1b18] sm:w-auto"
    data-section-switch
  >
    <RouterLink v-for="link in links" :key="link.name" v-slot="{ href, navigate }" :to="{ name: link.name }" custom>
      <a
        :href="href"
        :aria-current="route.name === link.name ? 'page' : undefined"
        class="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-md px-2 text-center leading-tight sm:px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] sm:h-9 sm:flex-none"
        :class="
          route.name === link.name
            ? 'bg-[#ffb22c] text-black shadow-sm'
            : 'text-[#6b5a50] hover:bg-white hover:text-black dark:text-[#b09080] dark:hover:bg-[#2d2420] dark:hover:text-[#f7f7f7]'
        "
        @click="navigate"
      >
        <component :is="link.icon" class="hidden h-4 w-4 shrink-0 sm:block" aria-hidden="true" />
        {{ link.label }}
      </a>
    </RouterLink>
  </nav>
</template>
