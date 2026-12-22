// Receipts created while the server was unreachable, kept on this device until they sync
// (plan §6, "Offline receipts"). Each item: { payload, entry, queuedAt, error? }.
export const OUTBOX_KEY = 'receipt-pdf-creation-outbox-v1'

export const receiptOutbox = {
  load() {
    try {
      const items = JSON.parse(localStorage.getItem(OUTBOX_KEY) ?? '[]')
      return Array.isArray(items) ? items : []
    } catch {
      return []
    }
  },

  save(items) {
    try {
      if (items.length) localStorage.setItem(OUTBOX_KEY, JSON.stringify(items))
      else localStorage.removeItem(OUTBOX_KEY)
    } catch {
      // Storage full or blocked: the items stay in memory for this tab.
    }
  },
}
