// Local (browser-only) storage for shop info: the behaviour the app has always had.
// useBusinessInfoStore() talks to this adapter only, so an API-backed adapter can replace it
// later (plan §4.2) without changing the store's state shape or getters.

export const BUSINESS_INFO_KEY = 'receipt-pdf-creation-business-info'

export const businessInfoLocal = {
  load() {
    try {
      const raw = localStorage.getItem(BUSINESS_INFO_KEY)
      return raw ? JSON.parse(raw) : null
    } catch {
      return null
    }
  },

  save(info) {
    localStorage.setItem(BUSINESS_INFO_KEY, JSON.stringify(info))
  },
}
