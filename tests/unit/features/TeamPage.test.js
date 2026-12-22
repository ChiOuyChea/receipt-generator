import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createTestI18n, flushPromises } from '../../helpers'

const usersApi = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), resetPassword: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ usersApi }))

const { default: TeamPage } = await import('../../../src/features/team/TeamPage.vue')
const { useSessionStore } = await import('../../../src/stores/sessionStore')

const owner = { id: 1, name: 'Chi Ouy', username: 'chi', role: 'owner', is_active: true, last_login_at: new Date().toISOString() }
const dara = { id: 2, name: 'Dara', username: 'dara', role: 'staff', is_active: true, last_login_at: null }
const bopha = { id: 3, name: 'Bopha', username: 'bopha', role: 'staff', is_active: false, last_login_at: null }

let wrapper

async function mountTeam() {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().setUser({ ...owner, permissions: ['users.manage'] })
  wrapper = mount(TeamPage, { attachTo: document.body, global: { plugins: [pinia, createTestI18n()] } })
  await flushPromises()
  return wrapper
}

const rows = () => wrapper.findAll('li')
const rowFor = (name) => rows().find((row) => row.text().includes(name))
const dialog = () => document.querySelector('[role="dialog"]')
const dialogButton = (text) => [...dialog().querySelectorAll('button')].find((b) => b.textContent.trim() === text)

beforeEach(() => {
  Object.values(usersApi).forEach((fn) => fn.mockReset())
  usersApi.list.mockResolvedValue([owner, dara, bopha])
})
afterEach(() => wrapper?.unmount())

describe('team page', () => {
  it('lists everyone with role, status and last sign-in', async () => {
    await mountTeam()

    expect(rows()).toHaveLength(3)
    expect(rowFor('Dara').text()).toContain('@dara')
    expect(rowFor('Dara').text()).toContain('Staff')
    expect(rowFor('Dara').text()).toContain('never signed in')
    expect(rowFor('Bopha').text()).toContain('Deactivated')
    expect(rowFor('Bopha').text()).toContain('Reactivate')
  })

  it('marks the owner\'s own row and hides actions that would lock them out', async () => {
    await mountTeam()
    const self = rowFor('Chi Ouy')

    expect(self.text()).toContain('You')
    expect(self.text()).toContain('Owner')
    expect(self.text()).not.toContain('Reset password')
    expect(self.text()).not.toContain('Deactivate')
  })

  it('shows a retry when the list cannot load', async () => {
    usersApi.list.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValueOnce([owner])
    await mountTeam()

    expect(wrapper.text()).toContain("Couldn't load the team.")
    await wrapper.findAll('button').find((b) => b.text() === 'Try again').trigger('click')
    await flushPromises()
    expect(rows()).toHaveLength(1)
  })

  it('adds a staff member with a generated temporary password', async () => {
    usersApi.create.mockImplementation(async (payload) => ({ id: 4, ...payload, is_active: true, last_login_at: null }))
    await mountTeam()

    await wrapper.findAll('button').find((b) => b.text() === 'Add staff').trigger('click')
    await nextTick()
    await nextTick()

    const password = document.getElementById('user-password').value
    expect(password).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/)

    const name = document.getElementById('user-name')
    name.value = 'Sreyleak'
    name.dispatchEvent(new Event('input'))
    const username = document.getElementById('user-username')
    username.value = 'sreyleak'
    username.dispatchEvent(new Event('input'))
    document.getElementById('user-form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(usersApi.create).toHaveBeenCalledWith({ name: 'Sreyleak', username: 'sreyleak', password, role: 'staff' })
    expect(rowFor('Sreyleak')).toBeTruthy()
  })

  it('deactivates only after confirmation', async () => {
    usersApi.update.mockResolvedValue({ ...dara, is_active: false })
    await mountTeam()

    await rowFor('Dara').findAll('button').find((b) => b.text() === 'Deactivate').trigger('click')
    await nextTick()
    expect(dialog().textContent).toContain('Deactivate Dara?')
    expect(usersApi.update).not.toHaveBeenCalled()

    dialogButton('Deactivate').click()
    await flushPromises()

    expect(usersApi.update).toHaveBeenCalledWith(2, { is_active: false })
    expect(rowFor('Dara').text()).toContain('Deactivated')
  })

  it('resets a password with a fresh temporary one', async () => {
    usersApi.resetPassword.mockResolvedValue(dara)
    await mountTeam()

    await rowFor('Dara').findAll('button').find((b) => b.text() === 'Reset password').trigger('click')
    await nextTick()
    const password = document.getElementById('reset-password').value
    document.getElementById('reset-password-form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(usersApi.resetPassword).toHaveBeenCalledWith(2, password)
  })
})
