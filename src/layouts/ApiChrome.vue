<script setup>
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import Toast from '../components/ui/Toast.vue'
import AppTopBar from './AppTopBar.vue'
import LegacyImportBanner from '../features/import/LegacyImportBanner.vue'
import { useToast } from '../composables/useToast'
import { useShopSync } from '../composables/useShopSync'
import { useRemoteReceiptHistory } from '../composables/useRemoteReceiptHistory'
import { useSessionStore } from '../stores/sessionStore'

const route = useRoute()
const session = useSessionStore()
const { toast, dismissToast } = useToast()
const receiptHistory = useRemoteReceiptHistory()

useShopSync()

// Receipts saved on this device while offline go up as soon as possible: after sign-in, and
// whenever the connection or the tab comes back.
receiptHistory.startAutoSync(() => session.status === 'authenticated')
watch(
  () => session.status,
  (status) => {
    if (status === 'authenticated') receiptHistory.syncOutbox().catch(() => {})
  },
  { immediate: true },
)

// No top bar on the sign-in screen, or before the first route has resolved.
const showTopBar = computed(() => session.isAuthenticated && route.matched.length > 0 && !route.meta.bare)
</script>

<template>
  <AppTopBar v-if="showTopBar" />
  <LegacyImportBanner v-if="showTopBar && !session.isOffline" />
  <slot />
  <Toast :toast="toast" @dismiss="dismissToast" />
</template>
