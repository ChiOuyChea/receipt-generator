import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useBusinessInfoStore } from '../stores/businessInfoStore'
import { useSessionStore } from '../stores/sessionStore'

const MIN_INTERVAL_MS = 15_000

// Keeps shop info in step across devices: refreshes after sign-in and whenever the tab
// comes back into view (at most every 15 s), so a change made on the owner's phone shows up
// on the shop computer without a reload.
export function useShopSync() {
  const session = useSessionStore()
  const businessInfo = useBusinessInfoStore()
  let lastRefresh = 0

  function refresh({ force = false } = {}) {
    if (!session.isAuthenticated || session.isOffline) return
    if (!force && Date.now() - lastRefresh < MIN_INTERVAL_MS) return
    lastRefresh = Date.now()
    businessInfo.refresh().catch(() => {
      // Keep showing the cached shop info; the next refresh tries again.
      lastRefresh = 0
    })
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') refresh()
  }

  watch(
    () => session.status,
    (status) => {
      if (status === 'authenticated') refresh({ force: true })
    },
    { immediate: true },
  )

  onMounted(() => document.addEventListener('visibilitychange', onVisibilityChange))
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisibilityChange))
}
