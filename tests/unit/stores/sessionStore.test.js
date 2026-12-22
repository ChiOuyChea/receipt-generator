import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { AxiosError } from 'axios'

const authApi = vi.hoisted(() => ({ me: vi.fn(), login: vi.fn(), logout: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ authApi }))

const { useSessionStore } = await import('../../../src/stores/sessionStore')

const CACHE_KEY = 'receipt-pdf-creation-session-v1'
const owner = { id: 1, name: 'Chi', username: 'chi', role: 'owner', permissions: ['shop.update', 'users.manage'] }
const staff = { id: 2, name: 'Dara', username: 'dara', role: 'staff', permissions: [] }

function httpError(status) {
  return new AxiosError(`HTTP ${status}`, 'ERR_BAD_RESPONSE', {}, null, { status, data: {}, headers: {}, config: {} })
}

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(authApi).forEach((fn) => fn.mockReset())
})

describe('session store', () => {
  it('starts unknown and signs in from GET /me', async () => {
    const session = useSessionStore()
    expect(session.status).toBe('unknown')

    authApi.me.mockResolvedValue(owner)
    await session.fetchMe()

    expect(session.isAuthenticated).toBe(true)
    expect(session.isOwner).toBe(true)
    expect(session.can('users.manage')).toBe(true)
    expect(JSON.parse(localStorage.getItem(CACHE_KEY))).toEqual(owner)
  })

  it('treats 401 as signed out and clears the cached user', async () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify(owner))
    authApi.me.mockRejectedValue(httpError(401))

    const session = useSessionStore()
    await session.fetchMe()

    expect(session.status).toBe('guest')
    expect(session.user).toBeNull()
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()
  })

  it('keeps working offline with the last signed-in user', async () => {
    localStorage.setItem(CACHE_KEY, JSON.stringify(staff))
    authApi.me.mockRejectedValue(new AxiosError('Network Error'))

    const session = useSessionStore()
    await session.fetchMe()

    expect(session.status).toBe('offline')
    expect(session.isAuthenticated).toBe(true)
    expect(session.user.name).toBe('Dara')
    expect(session.can('users.manage')).toBe(false)
  })

  it('sends a first-time visitor to sign in when the server is unreachable', async () => {
    authApi.me.mockRejectedValue(new AxiosError('Network Error'))
    const session = useSessionStore()
    await session.fetchMe()
    expect(session.status).toBe('guest')
  })

  it('rethrows unexpected server errors', async () => {
    authApi.me.mockRejectedValue(httpError(500))
    await expect(useSessionStore().fetchMe()).rejects.toMatchObject({ response: { status: 500 } })
  })

  it('signs in and remembers the user', async () => {
    authApi.login.mockResolvedValue(staff)
    const session = useSessionStore()

    await session.login({ username: 'dara', password: 'secret-pass', remember: true })

    expect(authApi.login).toHaveBeenCalledWith({ username: 'dara', password: 'secret-pass', remember: true })
    expect(session.user).toEqual(staff)
    expect(session.can('shop.update')).toBe(false)
  })

  it('signs out locally even when the request fails', async () => {
    authApi.logout.mockRejectedValue(new AxiosError('Network Error'))
    const session = useSessionStore()
    session.setUser(owner)

    await expect(session.logout()).rejects.toBeTruthy()

    expect(session.status).toBe('guest')
    expect(localStorage.getItem(CACHE_KEY)).toBeNull()
  })
})
