import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import { mount } from '@vue/test-utils'
import { AxiosError } from 'axios'
import { createTestI18n, flushPromises } from '../../helpers'

const authApi = vi.hoisted(() => ({ me: vi.fn(), login: vi.fn(), logout: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ authApi }))

const { default: LoginPage } = await import('../../../src/features/auth/LoginPage.vue')
const { createAppRouter } = await import('../../../src/router')
const { useSessionStore } = await import('../../../src/stores/sessionStore')

let wrapper
let router

async function mountLogin(path = '/login') {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().markSignedOut()
  router = createAppRouter(createMemoryHistory(), { apiEnabled: true })
  await router.push(path)
  wrapper = mount(LoginPage, { attachTo: document.body, global: { plugins: [pinia, createTestI18n(), router] } })
  return wrapper
}

async function fillAndSubmit(username, password) {
  await wrapper.get('#login-username').setValue(username)
  await wrapper.get('#login-password').setValue(password)
  await wrapper.get('form').trigger('submit')
  await flushPromises()
}

beforeEach(() => Object.values(authApi).forEach((fn) => fn.mockReset()))
afterEach(() => wrapper?.unmount())

describe('sign-in page', () => {
  it('focuses the username field and keeps "remember me" on by default', async () => {
    await mountLogin()
    expect(document.activeElement.id).toBe('login-username')
    expect(wrapper.get('input[type="checkbox"]').element.checked).toBe(true)
    expect(wrapper.get('#login-username').attributes('autocomplete')).toBe('username')
    expect(wrapper.get('#login-password').attributes('autocomplete')).toBe('current-password')
  })

  it('asks for both fields before calling the server', async () => {
    await mountLogin()
    await wrapper.get('form').trigger('submit')

    expect(wrapper.text()).toContain('Enter your username.')
    expect(wrapper.text()).toContain('Enter your password.')
    expect(authApi.login).not.toHaveBeenCalled()
  })

  it('signs in and returns to the page the user wanted', async () => {
    authApi.login.mockResolvedValue({ id: 1, name: 'Chi', role: 'owner', permissions: [] })
    await mountLogin('/login?redirect=/')

    await fillAndSubmit('chi', 'secret-pass')

    expect(authApi.login).toHaveBeenCalledWith({ username: 'chi', password: 'secret-pass', remember: true })
    // With the API on, / is Today (Phase 8 decision 8), a lazily loaded screen.
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('today'), { timeout: 10000 })
  })

  it('shows the server message under the username and clears the password', async () => {
    authApi.login.mockRejectedValue(
      new AxiosError('x', 'ERR', {}, null, {
        status: 422,
        data: { message: 'x', errors: { username: ['The username or password is incorrect.'] } },
        headers: {},
        config: {},
      }),
    )
    await mountLogin()

    await fillAndSubmit('chi', 'wrong')

    expect(wrapper.get('#login-username-error').text()).toBe('The username or password is incorrect.')
    expect(wrapper.get('#login-username').attributes('aria-invalid')).toBe('true')
    expect(wrapper.get('#login-password').element.value).toBe('')
  })

  it('explains when the server cannot be reached', async () => {
    authApi.login.mockRejectedValue(new AxiosError('Network Error'))
    await mountLogin()

    await fillAndSubmit('chi', 'secret-pass')

    expect(wrapper.get('[role="alert"]').text()).toContain("Can't reach the server.")
  })

  it('lets people see what they typed', async () => {
    await mountLogin()
    const toggle = wrapper.get('button[aria-label="Show password"]')
    await toggle.trigger('click')
    expect(wrapper.get('#login-password').attributes('type')).toBe('text')
    expect(wrapper.get('button[aria-label="Hide password"]').attributes('aria-pressed')).toBe('true')
  })
})
