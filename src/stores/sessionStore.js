import { defineStore } from 'pinia'
import { isNetworkError } from '../api/errors'

// The HTTP client is loaded on first use, so browser-only builds never download it.
const loadApi = () => import('../api/endpoints')

// Remembers who was signed in, so the receipt page still opens when the API is unreachable
// (plan §6.6). It never grants anything the server wouldn't: every API call is still checked.
const CACHE_KEY = 'receipt-pdf-creation-session-v1'

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeCache(user) {
  try {
    if (user) localStorage.setItem(CACHE_KEY, JSON.stringify(user))
    else localStorage.removeItem(CACHE_KEY)
  } catch {
    // Storage blocked (private mode): the session still works for this tab.
  }
}

export const useSessionStore = defineStore('session', {
  state: () => ({
    user: null,
    // 'unknown' until checked · 'authenticated' · 'guest' · 'offline' (API unreachable, cached user)
    status: 'unknown',
  }),

  getters: {
    isAuthenticated: (state) => state.status === 'authenticated' || state.status === 'offline',
    isOffline: (state) => state.status === 'offline',
    isOwner: (state) => state.user?.role === 'owner',
    permissions: (state) => state.user?.permissions ?? [],
  },

  actions: {
    can(permission) {
      return this.permissions.includes(permission)
    },

    async fetchMe() {
      const { authApi } = await loadApi()
      try {
        this.setUser(await authApi.me())
      } catch (error) {
        const cached = readCache()
        if (isNetworkError(error) && cached) {
          this.user = cached
          this.status = 'offline'
          return
        }
        if (error.response?.status === 401 || isNetworkError(error)) {
          this.markSignedOut()
          return
        }
        throw error
      }
    },

    // The HTTP client fetches the CSRF cookie before this POST if it's missing.
    async login({ username, password, remember = true }) {
      const { authApi } = await loadApi()
      const user = await authApi.login({ username, password, remember })
      this.setUser(user)
      return user
    },

    // Signs out locally even if the request fails (e.g. offline), so the device is never left
    // looking signed in.
    async logout() {
      const { authApi } = await loadApi()
      try {
        await authApi.logout()
      } finally {
        this.markSignedOut()
      }
    },

    setUser(user) {
      this.user = user
      this.status = 'authenticated'
      writeCache(user)
    },

    markSignedOut() {
      this.user = null
      this.status = 'guest'
      writeCache(null)
    },
  },
})
