import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { AxiosError } from 'axios'

const authApi = vi.hoisted(() => ({ me: vi.fn() }))
vi.mock('../../src/api/endpoints', () => ({ authApi }))

const { createAppRouter } = await import('../../src/router')
const { useSessionStore } = await import('../../src/stores/sessionStore')
const { safeRedirect, redirectQuery } = await import('../../src/router/redirect')

const owner = { id: 1, name: 'Chi', role: 'owner', permissions: ['users.manage'] }
const staff = { id: 2, name: 'Dara', role: 'staff', permissions: [] }

function apiRouter() {
  return createAppRouter(createMemoryHistory(), { apiEnabled: true })
}

beforeEach(() => {
  setActivePinia(createPinia())
  authApi.me.mockReset()
})

describe('router with the API on', () => {
  it('asks the server who is signed in on the first navigation', async () => {
    authApi.me.mockResolvedValue(owner)
    const router = apiRouter()
    await router.push('/')
    expect(authApi.me).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.name).toBe('today')

    await router.push('/settings/team')
    expect(authApi.me).toHaveBeenCalledTimes(1)
  })

  it('sends guests to sign in and remembers where they were going', async () => {
    authApi.me.mockRejectedValue(new AxiosError('x', 'ERR', {}, null, { status: 401, data: {}, headers: {}, config: {} }))
    const router = apiRouter()

    await router.push('/settings/team')

    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query.redirect).toBe('/settings/team')
  })

  it('sends signed-in users away from the sign-in page', async () => {
    authApi.me.mockResolvedValue(owner)
    const router = apiRouter()

    await router.push('/login?redirect=/settings/team')
    expect(router.currentRoute.value.name).toBe('team')
  })

  it('keeps staff out of owner-only screens', async () => {
    useSessionStore().setUser(staff)
    const router = apiRouter()

    await router.push('/settings/team')
    expect(router.currentRoute.value.name).toBe('today')
  })

  // Phase 8: everyone lands on Today; the receipt page moves to /receipts.
  it('opens Today at /, the receipt page at /receipts, and Today for unknown paths', async () => {
    useSessionStore().setUser(staff)
    const router = apiRouter()
    await router.push('/receipts')
    expect(router.currentRoute.value.name).toBe('receipts')
    await router.push('/?date=2026-12-10')
    expect(router.currentRoute.value.name).toBe('today')
    expect(router.currentRoute.value.query.date).toBe('2026-12-10')
    await router.push('/does/not/exist')
    expect(router.currentRoute.value.fullPath).toBe('/')
    expect(router.currentRoute.value.name).toBe('today')
  })

  it('lands on Today after signing in without a redirect', async () => {
    authApi.me.mockResolvedValue(owner)
    const router = apiRouter()
    await router.push('/login')
    expect(router.currentRoute.value.name).toBe('today')
  })

  it('has no sign-in or team screens when the API is off', async () => {
    const router = createAppRouter(createMemoryHistory(), { apiEnabled: false })
    await router.push('/login')
    expect(router.currentRoute.value.name).toBe('receipts')
    expect(authApi.me).not.toHaveBeenCalled()
  })
})

describe('redirect helpers', () => {
  it.each([
    ['/settings/team', '/settings/team'],
    [['/a', '/b'], '/a'],
    ['//evil.example', '/'],
    ['https://evil.example', '/'],
    [undefined, '/'],
  ])('safeRedirect(%j) → %s', (value, expected) => {
    expect(safeRedirect(value)).toBe(expected)
  })

  it('omits the redirect for the home page', () => {
    expect(redirectQuery('/')).toEqual({})
    expect(redirectQuery('/settings/team')).toEqual({ redirect: '/settings/team' })
  })
})
