import { defineStore } from 'pinia'
import { fromApiPayment, toApiPayment, withLedger } from '../features/payments/paymentModel'
import { useAgreementsStore } from './agreementsStore'

const loadApi = () => import('../api/endpoints').then((module) => module.paymentsApi)

// Payments per agreement. Every server reply carries the whole list and the agreement's new
// totals, and both are stored together so the list, balance card and badges always agree.
//
// Recording and editing wait for the server (the confirmation sent to the buyer must show
// confirmed totals); deleting is instant and rolled back if the server refuses (plan §4.2).
export const usePaymentsStore = defineStore('payments', {
  state: () => ({
    byAgreement: {},
  }),

  getters: {
    itemsFor: (state) => (agreementId) => state.byAgreement[agreementId]?.items ?? [],
    statusFor: (state) => (agreementId) => state.byAgreement[agreementId]?.status ?? 'idle',
  },

  actions: {
    entry(agreementId) {
      this.byAgreement[agreementId] ??= { items: [], status: 'idle' }
      return this.byAgreement[agreementId]
    },

    // { data, agreement, payments } → the payment (or null), with list and agreement stored.
    apply(agreementId, response) {
      const entry = this.entry(agreementId)
      entry.items = (response.payments ?? []).map(fromApiPayment)
      entry.status = 'ready'
      if (response.agreement) useAgreementsStore().remember(response.agreement)
      return response.data ? fromApiPayment(response.data) : null
    },

    async fetch(agreementId) {
      const entry = this.entry(agreementId)
      if (!entry.items.length) entry.status = 'loading'
      const request = (entry._request = (entry._request ?? 0) + 1)
      try {
        const items = (await (await loadApi()).list(agreementId)).map(fromApiPayment)
        if (request !== entry._request) return entry.items
        entry.items = items
        entry.status = 'ready'
        return items
      } catch (error) {
        if (request === entry._request && !entry.items.length) entry.status = 'error'
        throw error
      }
    },

    // `id` comes from the form and stays the same across retries, so nothing is recorded twice.
    // `confirmed`: the owner has already checked the money (ignored by the server for staff).
    async record(agreementId, { id, form, slips = [], confirmed = false }) {
      const response = await (await loadApi()).create(agreementId, { id, ...toApiPayment(form), ...(confirmed ? { confirmed: 1 } : {}) }, slips)
      return this.apply(agreementId, response)
    },

    // `keepConfirmed`: the owner checked the new details too, so the payment stays confirmed.
    async update(payment, form, { keepConfirmed = false } = {}) {
      const response = await (await loadApi()).update(payment.id, { ...toApiPayment(form), ...(keepConfirmed ? { keep_confirmed: true } : {}) })
      return this.apply(payment.agreementId, response)
    },

    // ── Confirmation (Phase 8, owner only) ───────────────────────────────────────
    // Instant: the row shows confirmed at once, and goes back if the server refuses. A 409 means
    // the payment changed since it was shown: its list is reloaded so the new details show.
    async confirm(payment, { by = '' } = {}) {
      const entry = this.entry(payment.agreementId)
      const previousItems = entry.items
      entry.items = previousItems.map((item) =>
        item.id === payment.id ? { ...item, confirmedAt: new Date().toISOString(), confirmedBy: by, can: { ...item.can, confirm: false, unconfirm: true } } : item,
      )
      try {
        return this.apply(payment.agreementId, await (await loadApi()).confirm(payment.id, payment.version))
      } catch (error) {
        entry.items = previousItems
        if (error.response?.status === 409) this.fetch(payment.agreementId).catch(() => {})
        throw error
      }
    },

    async unconfirm(payment, reason = null) {
      return this.apply(payment.agreementId, await (await loadApi()).unconfirm(payment.id, reason))
    },

    // "Confirm all": payments as shown ({ id, version, agreementId }). Lists of the agreements
    // involved that are already loaded are refreshed. → { confirmed, skipped }
    async confirmMany(payments) {
      const result = await (await loadApi()).confirmMany(payments.map((payment) => ({ id: payment.id, version: payment.version })))
      const agreementIds = new Set(payments.map((payment) => payment.agreementId))
      agreementIds.forEach((agreementId) => {
        if (this.byAgreement[agreementId]?.status === 'ready') this.fetch(agreementId).catch(() => {})
      })
      return result
    },

    // Instant: the row disappears and the totals drop at once; restored if the server refuses.
    async remove(payment) {
      const agreements = useAgreementsStore()
      const entry = this.entry(payment.agreementId)
      const previousItems = entry.items
      const previousAgreement = agreements.byId[payment.agreementId]

      if (previousAgreement) {
        const totalPaid = Math.max(0, previousAgreement.totalPaidCents - payment.amountCents)
        const remaining = Math.max(0, (previousAgreement.totalPriceCents ?? 0) - totalPaid)
        agreements.byId[payment.agreementId] = {
          ...previousAgreement,
          totalPaidCents: totalPaid,
          remainingCents: remaining,
          paymentCount: Math.max(0, previousAgreement.paymentCount - 1),
          progressPct: previousAgreement.totalPriceCents > 0 ? Math.floor((totalPaid * 100) / previousAgreement.totalPriceCents) : 0,
          status: previousAgreement.status === 'paid' && remaining > 0 ? 'active' : previousAgreement.status,
        }
      }
      entry.items = withLedger(
        previousItems.filter((item) => item.id !== payment.id),
        previousAgreement?.totalPriceCents ?? 0,
      )

      try {
        return this.apply(payment.agreementId, await (await loadApi()).remove(payment.id))
      } catch (error) {
        entry.items = previousItems
        if (previousAgreement) agreements.byId[payment.agreementId] = previousAgreement
        throw error
      }
    },

    async restore(payment) {
      return this.apply(payment.agreementId, await (await loadApi()).restore(payment.id))
    },

    async addSlips(payment, slips) {
      return this.apply(payment.agreementId, await (await loadApi()).addSlips(payment.id, slips))
    },

    async removeSlip(payment, slipId) {
      return this.apply(payment.agreementId, await (await loadApi()).removeSlip(payment.id, slipId))
    },
  },
})
