import { defineStore } from 'pinia'
import { fromApiDay, mergeEvents } from '../features/today/dayModel'
import { isNetworkError } from '../api/errors'
import { useAgreementsStore } from './agreementsStore'
import { usePaymentsStore } from './paymentsStore'

const loadApi = () => import('../api/endpoints').then((module) => module.dayApi)

// Payment changes that move the day's figures: the day reloads quietly after them.
const CHANGES = ['record', 'update', 'remove', 'restore', 'addSlips', 'removeSlip', 'confirmMany', 'unconfirm']

// The Today screen's day (Phase 8, plan-phase8-today.md §4). One request brings the whole day;
// refreshes are silent (the day stays on screen), and changes made anywhere in the app (a confirm
// in review mode, an edit in a dialog) show here at once and are then checked with the server.
export const useDayStore = defineStore('day', {
  state: () => ({
    // The day asked for: null while following today (the server's today, even past midnight).
    date: null,
    day: null,
    // 'idle' | 'loading' | 'ready' | 'error'
    status: 'idle',
    error: null,
    refreshing: false,
    loadingMore: false,
    loadedAt: null,
    // The last request failed for lack of a connection (the last day loaded stays on screen).
    offline: false,
  }),

  actions: {
    // A new day shows a skeleton; the same day again (or `silent`) keeps what's on screen.
    async load(date = null, { silent = false } = {}) {
      const sameDay = this.day && (date ?? this.day.today) === this.day.date && date === this.date
      this.date = date
      if (!sameDay) {
        this.day = null
        this.status = 'loading'
      } else {
        this.refreshing = true
      }
      this.error = null
      const request = (this._request = (this._request ?? 0) + 1)
      try {
        const data = await (await loadApi()).get(date)
        if (request !== this._request) return this.day
        const agreements = useAgreementsStore()
        const fresh = fromApiDay(data, { rememberAgreement: (agreement) => agreements.remember(agreement) })
        // Keep the older timeline pages already loaded for this day.
        if (sameDay && this.day.date === fresh.date && this.day.events.length > fresh.events.length) {
          fresh.events = mergeEvents(fresh.events, this.day.events)
          fresh.eventsNextCursor = this.day.eventsNextCursor
        }
        this.day = fresh
        this.status = 'ready'
        this.offline = false
        this.loadedAt = Date.now()
        return fresh
      } catch (error) {
        if (request !== this._request) return this.day
        this.offline = isNetworkError(error)
        if (!this.day || !(silent || sameDay)) {
          this.status = 'error'
          this.error = error
        }
        throw error
      } finally {
        if (request === this._request) this.refreshing = false
      }
    },

    refresh() {
      if (this.status === 'idle') return Promise.resolve(null)
      return this.load(this.date, { silent: true }).catch(() => null)
    },

    // Several changes in a row (a review session) bring one refresh.
    refreshSoon(delay = 700) {
      clearTimeout(this._refreshTimer)
      this._refreshTimer = setTimeout(() => this.refresh(), delay)
    },

    async loadMoreEvents() {
      const day = this.day
      if (!day?.eventsNextCursor || this.loadingMore) return
      this.loadingMore = true
      try {
        const page = await (await loadApi()).events(day.date, day.eventsNextCursor)
        if (this.day !== day) return
        const known = new Set(day.events.map((entry) => entry.id))
        day.events = [...day.events, ...(page.data ?? []).filter((entry) => !known.has(entry.id))]
        day.eventsNextCursor = page.meta?.next_cursor ?? null
      } finally {
        this.loadingMore = false
      }
    },

    // ── Kept in step with payment changes made anywhere ─────────────────────────
    // Shows a confirm at once; returns how to undo it if the server refuses.
    markConfirmed(id, confirmed, by = '') {
      const day = this.day
      const index = day?.payments.findIndex((payment) => payment.id === id) ?? -1
      if (index === -1 || Boolean(day.payments[index].confirmedAt) === confirmed) return () => {}
      const before = day.payments[index]
      const totalsBefore = JSON.parse(JSON.stringify(day.totals))
      const sign = confirmed ? 1 : -1
      day.payments[index] = {
        ...before,
        confirmedAt: confirmed ? new Date().toISOString() : null,
        confirmedBy: confirmed ? by : '',
        can: { ...before.can, confirm: !confirmed, unconfirm: confirmed },
      }
      const totals = day.totals
      totals.toConfirmCount -= sign
      totals.toConfirmCents -= sign * before.amountCents
      totals.confirmedCount += sign
      totals.confirmedCents += sign * before.amountCents
      const row = totals.byMethod.find((item) => item.method === (before.method ?? null))
      if (row) {
        row.toConfirmCount -= sign
        row.toConfirmCents -= sign * before.amountCents
      }
      return () => {
        if (this.day !== day) return
        const at = day.payments.findIndex((payment) => payment.id === id)
        if (at !== -1) day.payments[at] = before
        day.totals = totalsBefore
      }
    },

    // A payment as the server now has it (its agreement and recorded day are kept).
    mergePayment(saved) {
      const day = this.day
      const index = day?.payments.findIndex((payment) => payment.id === saved?.id) ?? -1
      if (index === -1) return
      const before = day.payments[index]
      day.payments[index] = { ...before, ...saved, agreement: before.agreement, recordedOn: before.recordedOn, backDated: before.backDated }
    },

    hidePayment(id) {
      const day = this.day
      const index = day?.payments.findIndex((payment) => payment.id === id) ?? -1
      if (index === -1) return () => {}
      const [removed] = day.payments.splice(index, 1)
      return () => {
        if (this.day === day && !day.payments.some((payment) => payment.id === id)) day.payments.splice(index, 0, removed)
      }
    },

    // Call once while the screen is open; returns the function that stops it.
    connect() {
      const payments = usePaymentsStore()
      const stop = payments.$onAction(({ name, args, after, onError }) => {
        if (name === 'confirm') {
          const [payment, { by = '' } = {}] = args
          const undo = this.markConfirmed(payment.id, true, by)
          after((saved) => {
            if (saved) this.mergePayment(saved)
            this.refreshSoon()
          })
          onError(() => {
            undo()
            this.refreshSoon()
          })
        } else if (name === 'unconfirm') {
          const [payment] = args
          after((saved) => {
            this.markConfirmed(payment.id, false)
            if (saved) this.mergePayment(saved)
            this.refreshSoon()
          })
        } else if (name === 'remove') {
          const undo = this.hidePayment(args[0].id)
          after(() => this.refreshSoon())
          onError(() => {
            undo()
            this.refreshSoon()
          })
        } else if (CHANGES.includes(name)) {
          after(() => this.refreshSoon())
        }
      })
      return () => {
        stop()
        // A refresh still waiting has no screen to update.
        clearTimeout(this._refreshTimer)
      }
    },
  },
})
