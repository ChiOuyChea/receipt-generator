import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createTestI18n, flushPromises } from '../../helpers'

// The buyer's link page after Buyer cancels (plan-for-review C5): the cancellation letter, ready
// to save, in place of the balance; nothing on the page says money is still owed.

const publicApi = vi.hoisted(() => ({ agreement: vi.fn() }))
const templatesApi = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ publicApi, templatesApi }))

const { default: BuyerViewPage } = await import('../../../src/features/buyer/BuyerViewPage.vue')

const letter = {
  version: 1,
  number: 'AGR-0042',
  buyer_name: 'Sokha Chan',
  buyer_phone: '012 ••• 678',
  model: 'Insta360 X4',
  total_price_cents: 48000,
  total_paid_cents: 21000,
  requested_on: '2026-12-20',
  recorded_by: null,
  recorded_at: '2026-12-22T14:05:00+07:00',
}
const payload = (agreement = {}, extra = {}) => ({
  shop: { name: 'ChiOuy', address: '', phone: '017 685 141', logo_url: null },
  agreement: {
    number: 'AGR-0042', status: 'cancelled', close_reason: 'buyer_request', closed_on: '2026-12-22', template_version: 1, title: 'Insta360 X4', model: 'Insta360 X4',
    total_price_cents: 48000, buyer_name: 'Sokha Chan', buyer_phone: '012 ••• 678', seller_name: 'ChiOuy', seller_phone: '017 685 141', delivery_days: 7,
    approved_on: '2026-10-05', total_paid_cents: 21000, remaining_cents: 27000, progress_pct: 44, payment_count: 2,
    ...agreement,
  },
  payments: [
    { id: 'p1', number: 1, paid_on: '2026-11-14', amount_cents: 16000, currency: 'USD', method: 'cash', paid_after_cents: 16000, remaining_after_cents: 32000 },
    { id: 'p2', number: 2, paid_on: '2026-11-30', amount_cents: 5000, currency: 'USD', method: 'cash', paid_after_cents: 21000, remaining_after_cents: 27000 },
  ],
  template: null,
  cancellation_letter: letter,
  ...extra,
})

let wrapper
beforeEach(() => {
  localStorage.clear()
  publicApi.agreement.mockReset()
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

async function open(data, locale = 'km') {
  publicApi.agreement.mockResolvedValue(data)
  if (locale !== 'km') localStorage.setItem('receipt-pdf-creation-locale', locale)
  wrapper = mount(BuyerViewPage, { props: { token: 'x'.repeat(43) }, global: { plugins: [createTestI18n(locale)] } })
  await flushPromises()
}

describe('buyer page after Buyer cancels', () => {
  it('shows the letter in place of the balance, in Khmer first', async () => {
    await open(payload())
    const text = wrapper.text()
    expect(text).toContain('បានលុបចោលតាមសំណើរបស់បង នៅថ្ងៃ 22-12-2026')

    const card = wrapper.find('[data-buyer-letter]')
    expect(card.attributes('aria-label')).toBe('លិខិតបញ្ជាក់ការលុបចោល')
    const shown = card.text()
    expect(shown).toContain('លិខិតបញ្ជាក់ការលុបចោលការបង់រំលោះ Insta360')
    expect(shown).toContain('Sokha Chan')
    expect(shown).toContain('012 ••• 678')
    expect(shown).toContain('$210.00')
    expect(shown).toContain('20-12-2026')
    expect(shown).toContain('ការលុបចោលនេះ មិនអាចដកវិញបានទេ')
    // Saved as an image or PDF like the other documents on the page.
    expect(card.findAll('button').map((button) => button.text()).join(' ')).toMatch(/PDF/)
    // The shop's staff stay private: the footer has the time only.
    expect(shown).toContain('22-12-2026 14:05')
    expect(shown).not.toContain('កត់ត្រាដោយ')
  })

  it('leaves out everything that says money is still owed', async () => {
    await open(payload(), 'en')
    const text = wrapper.text()
    expect(text).toContain('Cancelled at your request on 22-12-2026')
    expect(wrapper.find('[role="region"][aria-label="Balance"]').exists()).toBe(false)
    expect(text).not.toContain('$270.00')
    expect(text).not.toContain('left after')
    expect(text).not.toContain('Payment statement')
    // The payments and the agreement itself stay.
    expect(text).toContain('Payments (2)')
    expect(text).toContain('$160.00')
    expect(text).toContain('#2 · 30-11-2026')
    expect(text).toContain('Agreement')
    expect(text).toContain('From ChiOuy. Keep this letter for your records.')
    expect(text).not.toContain('check your balance')
  })

  it('still hides the balance if the letter is missing', async () => {
    await open(payload({}, { cancellation_letter: null }), 'en')
    expect(wrapper.find('[data-buyer-letter]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Cancelled at your request on 22-12-2026')
    expect(wrapper.text()).not.toContain('left after')
  })

  it('keeps the page as before for other closed agreements', async () => {
    await open(payload({ close_reason: null }, { cancellation_letter: null }), 'en')
    const text = wrapper.text()
    expect(wrapper.find('[data-buyer-letter]').exists()).toBe(false)
    expect(text).toContain('Cancelled on 22-12-2026')
    expect(text).toContain('$270.00')
    expect(text).toContain('$270.00 left after')
    expect(text).toContain('Kept up to date by ChiOuy.')
  })
})
