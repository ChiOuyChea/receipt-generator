import { defineStore } from 'pinia'
import { usePaymentsStore } from './paymentsStore'

const loadApi = () => import('../api/endpoints').then((module) => module.paymentsApi)

// Payment changes after which the count may have moved.
const CHANGES = ['record', 'update', 'remove', 'restore', 'confirm', 'unconfirm', 'confirmMany']
export const BADGE_REFRESH_MS = 2 * 60 * 1000

// The owner's "to confirm" badge (Phase 8, plan-phase8-today.md §4.6): unconfirmed payments from
// every day, refreshed every 2 minutes, when the window gets focus, and after payment changes.
export const useToConfirmStore = defineStore('toConfirm', {
  state: () => ({
    count: 0,
    totalCents: 0,
    oldestRecordedAt: null,
    loaded: false,
  }),

  actions: {
    async refresh() {
      const request = (this._request = (this._request ?? 0) + 1)
      try {
        const summary = await (await loadApi()).toConfirmSummary()
        if (request !== this._request) return
        this.count = summary?.count ?? 0
        this.totalCents = summary?.total_cents ?? 0
        this.oldestRecordedAt = summary?.oldest_recorded_at ?? null
        this.loaded = true
      } catch {
        // Offline or signed out: keep the last count.
      }
    },

    refreshSoon(delay = 800) {
      clearTimeout(this._timer)
      this._timer = setTimeout(() => this.refresh(), delay)
    },

    // Starts the refreshes; returns the function that stops them. Owners only (the caller checks).
    start() {
      this.refresh()
      const interval = setInterval(() => {
        if (document.visibilityState !== 'hidden') this.refresh()
      }, BADGE_REFRESH_MS)
      const onFocus = () => this.refreshSoon(200)
      window.addEventListener('focus', onFocus)
      const stopWatching = usePaymentsStore().$onAction(({ name, after }) => {
        if (CHANGES.includes(name)) after(() => this.refreshSoon())
      })
      return () => {
        clearInterval(interval)
        clearTimeout(this._timer)
        window.removeEventListener('focus', onFocus)
        stopWatching()
      }
    },
  },
})
