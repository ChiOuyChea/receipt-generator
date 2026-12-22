// Local (browser-only) storage for receipt history: the behaviour the app has always had.
// useReceiptHistory() talks to this adapter only, so an API-backed adapter can replace it
// later (plan §4.2) without touching ReceiptPage or ReceiptHistoryPanel.

export const RECEIPT_HISTORY_KEY = 'receipt-pdf-history'
export const RECEIPT_HISTORY_LIMIT = 50

export const receiptHistoryLocal = {
  load() {
    try {
      const raw = localStorage.getItem(RECEIPT_HISTORY_KEY)
      const entries = raw ? JSON.parse(raw) : []
      return Array.isArray(entries) ? entries : []
    } catch {
      return []
    }
  },

  save(entries) {
    localStorage.setItem(RECEIPT_HISTORY_KEY, JSON.stringify(entries))
  },
}
