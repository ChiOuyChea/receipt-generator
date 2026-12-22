import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createTestI18n, flushPromises } from '../../helpers'

vi.mock('../../../src/config', () => ({ API_ENABLED: true }))
const shopApi = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), uploadLogo: vi.fn(), deleteLogo: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ shopApi }))

const { default: BusinessInfoDialog } = await import('../../../src/components/receipt/BusinessInfoDialog.vue')
const { useSessionStore } = await import('../../../src/stores/sessionStore')
const { useBusinessInfoStore } = await import('../../../src/stores/businessInfoStore')

let wrapper

function mountAs(user) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().setUser(user)
  useBusinessInfoStore().applyServer({ shopName: 'ChiOuy Shop', shopAddress: 'PP', shopPhone: '012', logoDataUrl: null })
  wrapper = mount(BusinessInfoDialog, {
    props: { open: true, 'onUpdate:open': (value) => wrapper.setProps({ open: value }) },
    attachTo: document.body,
    global: { plugins: [pinia, createTestI18n()] },
  })
  return wrapper
}

const buttons = () => [...document.querySelectorAll('button')]
const byText = (text) => buttons().find((b) => b.textContent.trim() === text)

beforeEach(() => Object.values(shopApi).forEach((fn) => fn.mockReset()))
afterEach(() => wrapper?.unmount())

describe('shop info dialog with the API on', () => {
  it('is read-only for staff', () => {
    mountAs({ id: 2, name: 'Dara', role: 'staff', permissions: [] })

    expect(document.body.textContent).toContain('Only the shop owner can change shop info.')
    expect(document.getElementById('biz-shop-name').disabled).toBe(true)
    expect(byText('Save')).toBeUndefined()
    expect(byText('Reset to defaults')).toBeUndefined()
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect(byText('Close')).toBeTruthy()
  })

  it('lets the owner save to the server, then closes', async () => {
    mountAs({ id: 1, name: 'Chi', role: 'owner', permissions: ['shop.update'] })
    shopApi.update.mockResolvedValue({ shop_name: 'Renamed', shop_address: 'PP', shop_phone: '012', logo_url: null })

    const input = document.getElementById('biz-shop-name')
    input.value = 'Renamed'
    input.dispatchEvent(new Event('input'))
    document.querySelector('form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(shopApi.update).toHaveBeenCalledWith({ shop_name: 'Renamed', shop_address: 'PP', shop_phone: '012', warranty_terms: '' })
    expect(wrapper.emitted('update:open').at(-1)).toEqual([false])
  })

  it('keeps the dialog open and explains a failed save', async () => {
    mountAs({ id: 1, name: 'Chi', role: 'owner', permissions: ['shop.update'] })
    shopApi.update.mockRejectedValue({ response: { status: 422, data: { message: 'The shop name field must not be greater than 120 characters.' } } })

    document.querySelector('form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(document.querySelector('[role="alert"]').textContent).toContain('must not be greater than 120 characters')
    expect(wrapper.emitted('update:open')).toBeUndefined()
    expect(useBusinessInfoStore().shopName).toBe('ChiOuy Shop')
  })
})
