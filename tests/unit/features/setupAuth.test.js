import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { flushPromises } from '../../helpers'

vi.mock('../../../src/api/endpoints', () => ({ authApi: { me: vi.fn() } }))

const { setupAuth } = await import('../../../src/features/auth/setupAuth')
const { httpHandlers } = await import('../../../src/api/handlers')
const { createAppRouter } = await import('../../../src/router')
const { useSessionStore } = await import('../../../src/stores/sessionStore')
const { useToast, dismissToast } = await import('../../../src/composables/useToast')

let router
let session

beforeEach(async () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  session = useSessionStore()
  session.setUser({ id: 2, name: 'Dara', role: 'staff', permissions: [] })
  router = createAppRouter(createMemoryHistory(), { apiEnabled: true })
  setupAuth({ router, pinia })
  await router.push('/')
  dismissToast()
})

describe('app-wide sign-in handling', () => {
  it('signs out and goes to sign-in when the session ends, explaining why', async () => {
    httpHandlers.onUnauthorized({ response: { status: 401, data: { message: 'This account has been deactivated. Ask the shop owner to reactivate it.' } } })

    expect(session.status).toBe('guest')
    // The sign-in screen is lazy-loaded, so the navigation finishes a little later.
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('login'))
    expect(useToast().toast.value.description).toBe('This account has been deactivated. Ask the shop owner to reactivate it.')
  })

  it('uses a friendly message instead of "Unauthenticated."', async () => {
    httpHandlers.onUnauthorized({ response: { status: 401, data: { message: 'Unauthenticated.' } } })
    await flushPromises()
    expect(useToast().toast.value.description).toBe('Your session ended. Please sign in again.')
  })

  it('tells staff when an action is owner-only', () => {
    httpHandlers.onForbidden({ response: { status: 403 } })
    expect(useToast().toast.value).toMatchObject({ type: 'error', title: 'Not allowed', description: 'Only the shop owner can do that.' })
  })
})
