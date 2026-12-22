import axios from 'axios'
import { i18n } from '../i18n'
import { httpHandlers } from './handlers'

// HTTP client for the Laravel API (plan §4.2 "Data layer"). Same-origin cookie session:
// Sanctum sets the XSRF-TOKEN cookie, and axios echoes it back as the X-XSRF-TOKEN header.

export const http = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  withXSRFToken: true,
  headers: {
    Accept: 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
})

const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete'])

let csrfRequest = null

function hasCsrfCookie() {
  return typeof document !== 'undefined' && document.cookie.split('; ').some((c) => c.startsWith('XSRF-TOKEN='))
}

// Makes sure the XSRF-TOKEN cookie exists. `force` fetches a fresh one (after a 419).
// Simultaneous callers share one request.
export function ensureCsrfCookie({ force = false } = {}) {
  if (!force && hasCsrfCookie()) return Promise.resolve()
  csrfRequest ??= axios.get('/sanctum/csrf-cookie', { withCredentials: true }).finally(() => {
    csrfRequest = null
  })
  return csrfRequest
}

http.interceptors.request.use(async (config) => {
  // Server messages follow the language chosen in the app.
  config.headers['Accept-Language'] = i18n.global.locale.value

  if (MUTATING_METHODS.has(config.method)) await ensureCsrfCookie()
  return config
})

http.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status
    const config = error.config ?? {}

    // 419: the CSRF token expired (e.g. the tab sat open for hours). Refresh it and retry once.
    if (status === 419 && !config._csrfRetried) {
      config._csrfRetried = true
      await ensureCsrfCookie({ force: true })
      return http(config)
    }

    if (status === 401 && !config.skipAuthRedirect) httpHandlers.onUnauthorized?.(error)
    if (status === 403 && !config.skipForbiddenToast) httpHandlers.onForbidden?.(error)

    return Promise.reject(error)
  },
)
