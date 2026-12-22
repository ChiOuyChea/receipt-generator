import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createTestI18n, flushPromises } from '../../helpers'

// Warranty conditions (plan-warranty.md W3) with the API on: only the owner edits them, in the
// Business info dialog and on the Shop settings page.

vi.mock('../../../src/config', () => ({ API_ENABLED: true }))
const shopApi = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn(), uploadLogo: vi.fn(), deleteLogo: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ shopApi }))

const { default: BusinessInfoDialog } = await import('../../../src/components/receipt/BusinessInfoDialog.vue')
const { default: ShopSettingsPage } = await import('../../../src/features/settings/ShopSettingsPage.vue')
const { useSessionStore } = await import('../../../src/stores/sessionStore')
const { useBusinessInfoStore } = await import('../../../src/stores/businessInfoStore')

const TERMS = 'Covers factory defects only.\nNot water or screen damage.'
const OWNER = { id: 1, name: 'Chi', role: 'owner', permissions: ['shop.update'] }
const STAFF = { id: 2, name: 'Dara', role: 'staff', permissions: [] }
const server = (overrides = {}) => ({
  shop_name: 'ChiOuy Shop',
  shop_address: 'PP',
  shop_phone: '012',
  logo_url: null,
  receipt_number_prefix: 'ChiOuy',
  agreement_number_prefix: 'AGR',
  default_delivery_days: 7,
  default_payment_every: null,
  default_payment_unit: null,
  khr_rate: 4100,
  warranty_terms: TERMS,
  ...overrides,
})

let wrapper
function mountAs(component, user, props = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().setUser(user)
  useBusinessInfoStore().applyServer({ shopName: 'ChiOuy Shop', shopAddress: 'PP', shopPhone: '012', logoDataUrl: null, warrantyTerms: TERMS })
  wrapper = mount(component, {
    props: { ...props, 'onUpdate:open': (value) => wrapper.setProps({ open: value }) },
    attachTo: document.body,
    global: { plugins: [pinia, createTestI18n()] },
  })
  return wrapper
}

const textarea = (id) => document.getElementById(id)
function type(element, value) {
  element.value = value
  element.dispatchEvent(new Event('input'))
}

beforeEach(() => {
  Object.values(shopApi).forEach((fn) => fn.mockReset())
  shopApi.get.mockResolvedValue(server())
})
afterEach(() => wrapper?.unmount())

describe('Business info dialog', () => {
  it('shows staff the conditions read-only', () => {
    mountAs(BusinessInfoDialog, STAFF, { open: true })

    expect(textarea('biz-warranty-terms').value).toBe(TERMS)
    expect(textarea('biz-warranty-terms').disabled).toBe(true)
    expect(document.body.textContent).not.toContain('/1000')
  })

  it('saves the owner\'s conditions on the server, trimmed', async () => {
    mountAs(BusinessInfoDialog, OWNER, { open: true })
    shopApi.update.mockResolvedValue(server({ warranty_terms: 'Keep this receipt.' }))

    type(textarea('biz-warranty-terms'), '  Keep this receipt.  ')
    document.querySelector('form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(shopApi.update).toHaveBeenCalledWith({ shop_name: 'ChiOuy Shop', shop_address: 'PP', shop_phone: '012', warranty_terms: 'Keep this receipt.' })
    expect(useBusinessInfoStore().warrantyTerms).toBe('Keep this receipt.')
  })

  it('puts the old text back if the server refuses', async () => {
    mountAs(BusinessInfoDialog, OWNER, { open: true })
    shopApi.update.mockRejectedValue({ response: { status: 422, data: { message: 'The warranty terms field must not be greater than 1000 characters.' } } })

    type(textarea('biz-warranty-terms'), 'x'.repeat(10))
    document.querySelector('form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(useBusinessInfoStore().warrantyTerms).toBe(TERMS)
    expect(document.querySelector('[role="alert"]').textContent).toContain('1000 characters')
  })
})

describe('Shop settings page', () => {
  it('lets the owner edit the conditions with the rest of the shop settings', async () => {
    mountAs(ShopSettingsPage, OWNER)
    await flushPromises()

    expect(textarea('shop-warranty-terms').value).toBe(TERMS)
    expect(document.body.textContent).toContain(`${TERMS.length}/1000`)
    expect(document.getElementById('shop-warranty-terms-hint').textContent).toContain('Printed on receipts that include a warranty')

    shopApi.update.mockResolvedValue(server({ warranty_terms: 'Keep this receipt.' }))
    type(textarea('shop-warranty-terms'), '  Keep this receipt.  ')
    document.querySelector('form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(shopApi.update.mock.calls[0][0]).toMatchObject({ shop_name: 'ChiOuy Shop', warranty_terms: 'Keep this receipt.', khr_rate: 4100 })
    // The receipt page prints the new text straight away.
    expect(useBusinessInfoStore().warrantyTerms).toBe('Keep this receipt.')
  })

  it('shows the server\'s message under the box', async () => {
    mountAs(ShopSettingsPage, OWNER)
    await flushPromises()
    shopApi.update.mockRejectedValue({ response: { status: 422, data: { message: 'Invalid', errors: { warranty_terms: ['Too long.'] } } } })

    document.querySelector('form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(textarea('shop-warranty-terms').getAttribute('aria-invalid')).toBe('true')
    expect(document.body.textContent).toContain('Too long.')
  })

  it('is read-only for staff', async () => {
    mountAs(ShopSettingsPage, STAFF)
    await flushPromises()

    expect(textarea('shop-warranty-terms').value).toBe(TERMS)
    expect(textarea('shop-warranty-terms').disabled).toBe(true)
  })
})
