import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import axios, { AxiosError } from 'axios'
import { http, ensureCsrfCookie } from '../../../src/api/http'
import { setHttpHandlers } from '../../../src/api/handlers'
import { errorMessage, fieldErrors, isNetworkError } from '../../../src/api/errors'
import { i18n } from '../../../src/i18n'

const respond = (data, status = 200) => (config) => Promise.resolve({ data, status, statusText: 'OK', headers: {}, config })
const fail = (status, data = {}) => (config) =>
  Promise.reject(new AxiosError(`HTTP ${status}`, 'ERR_BAD_RESPONSE', config, null, { status, data, headers: {}, config, statusText: '' }))

function setXsrfCookie(present) {
  document.cookie = present ? 'XSRF-TOKEN=token; path=/' : 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
}

let adapter
let csrfGet
let handlers

beforeEach(() => {
  adapter = vi.fn(respond({ data: { ok: true } }))
  http.defaults.adapter = adapter
  csrfGet = vi.spyOn(axios, 'get').mockImplementation(async () => {
    setXsrfCookie(true)
    return { status: 204 }
  })
  setXsrfCookie(false)
  handlers = { onUnauthorized: vi.fn(), onForbidden: vi.fn() }
  setHttpHandlers(handlers)
})

afterEach(() => {
  i18n.global.locale.value = 'en'
})

describe('http client', () => {
  it('calls the versioned API on the same origin and sends the app language', async () => {
    i18n.global.locale.value = 'km'
    await http.get('/me')

    const config = adapter.mock.calls[0][0]
    expect(config.baseURL).toBe('/api/v1')
    expect(config.withCredentials).toBe(true)
    expect(config.headers['Accept-Language']).toBe('km')
    expect(config.headers.Accept).toBe('application/json')
  })

  it('gets the CSRF cookie before the first change, and only when it is missing', async () => {
    await http.get('/shop')
    expect(csrfGet).not.toHaveBeenCalled()

    await http.put('/shop', { shop_name: 'A' })
    expect(csrfGet).toHaveBeenCalledWith('/sanctum/csrf-cookie', { withCredentials: true })

    await http.put('/shop', { shop_name: 'B' })
    expect(csrfGet).toHaveBeenCalledTimes(1)
  })

  it('shares one CSRF request between simultaneous changes', async () => {
    await Promise.all([http.post('/a'), http.post('/b'), ensureCsrfCookie()])
    expect(csrfGet).toHaveBeenCalledTimes(1)
  })

  it('refreshes an expired CSRF token once and retries (419)', async () => {
    setXsrfCookie(true)
    adapter.mockImplementationOnce(fail(419)).mockImplementationOnce(respond({ data: { saved: true } }))

    const response = await http.put('/shop', { shop_name: 'A' })

    expect(response.data.data.saved).toBe(true)
    expect(csrfGet).toHaveBeenCalledTimes(1)
    expect(adapter).toHaveBeenCalledTimes(2)
  })

  it('gives up after one CSRF retry', async () => {
    setXsrfCookie(true)
    adapter.mockImplementation(fail(419))
    await expect(http.put('/shop', {})).rejects.toMatchObject({ response: { status: 419 } })
    expect(adapter).toHaveBeenCalledTimes(2)
  })

  it('reports 401 and 403 to the app-wide handlers', async () => {
    adapter.mockImplementationOnce(fail(401))
    await expect(http.get('/shop')).rejects.toBeTruthy()
    expect(handlers.onUnauthorized).toHaveBeenCalledTimes(1)

    adapter.mockImplementationOnce(fail(403))
    await expect(http.get('/users')).rejects.toBeTruthy()
    expect(handlers.onForbidden).toHaveBeenCalledTimes(1)
  })

  it('lets a request opt out of the sign-in redirect', async () => {
    adapter.mockImplementationOnce(fail(401))
    await expect(http.get('/me', { skipAuthRedirect: true })).rejects.toBeTruthy()
    expect(handlers.onUnauthorized).not.toHaveBeenCalled()
  })
})

describe('error helpers', () => {
  const t = (key) => key

  it('maps Laravel validation errors to one message per field', () => {
    const error = { response: { status: 422, data: { message: 'x', errors: { username: ['Taken.', 'Other'], role: ['Bad.'] } } } }
    expect(fieldErrors(error)).toEqual({ username: 'Taken.', role: 'Bad.' })
    expect(fieldErrors(new Error('boom'))).toEqual({})
  })

  it('explains network failures and falls back to a generic message', () => {
    expect(isNetworkError(new AxiosError('Network Error'))).toBe(true)
    expect(errorMessage(new AxiosError('Network Error'), t)).toBe('errors.network')
    expect(errorMessage({ response: { data: { message: 'Too many sign-in attempts.' } } }, t)).toBe('Too many sign-in attempts.')
    expect(errorMessage({ response: { data: {} } }, t)).toBe('errors.unknown')
  })
})
