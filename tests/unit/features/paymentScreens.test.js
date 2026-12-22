import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'
import { localIsoDate } from '../../../src/lib/receiptNumber'

const paymentsApi = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), restore: vi.fn(), addSlips: vi.fn(), removeSlip: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ paymentsApi, agreementsApi: {} }))

const { default: RecordPaymentDialog } = await import('../../../src/features/payments/RecordPaymentDialog.vue')
const { default: PaymentConfirmationCard } = await import('../../../src/features/payments/PaymentConfirmationCard.vue')
const { default: PaymentStatement } = await import('../../../src/features/payments/PaymentStatement.vue')
const { default: AgreementListRow } = await import('../../../src/features/agreements/AgreementListRow.vue')
const { default: AgreementActivityList } = await import('../../../src/features/agreements/AgreementActivityList.vue')
const { default: SlipViewerDialog } = await import('../../../src/features/payments/SlipViewerDialog.vue')
const { getCaptureCss } = await import('../../../src/composables/usePdfGenerator')

const agreement = {
  id: 'a1',
  number: 'AGR-0013',
  status: 'active',
  model: 'iPhone 17 Pro Max 256GB',
  buyerName: 'Sokha Lim',
  buyerPhone: '098 765 432',
  totalPriceCents: 100000,
  totalPaidCents: 35000,
  remainingCents: 65000,
  paymentCount: 3,
  approvedOn: '2026-11-01',
  deliveryDays: 7,
  can: { record_payment: true, change_payments: true },
}
const shop = { name: 'ChiOuy', phone: '017 685 141', address: '', logoUrl: '' }
const payment = {
  id: 'p4',
  agreementId: 'a1',
  number: 4,
  amountCents: 5000,
  paidOn: '2026-12-08',
  method: 'aba',
  methodOther: '',
  note: 'secret note',
  paidAfterCents: 40000,
  remainingAfterCents: 60000,
  createdBy: 'Dara',
  createdAt: '2026-12-08T14:32:00.123456+07:00',
}

let wrapper
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})
beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(paymentsApi).forEach((fn) => fn.mockReset())
})

describe('record payment dialog', () => {
  async function mountDialog(props = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)
    wrapper = mount(RecordPaymentDialog, {
      props: { open: true, agreement, payments: [], 'onUpdate:open': (value) => wrapper.setProps({ open: value }), ...props },
      attachTo: document.body,
      global: { plugins: [pinia, createTestI18n()] },
    })
    await nextTick()
    await nextTick()
  }
  const amount = () => document.getElementById('pay-amount')
  const typeAmount = async (value) => {
    amount().value = value
    amount().dispatchEvent(new Event('input'))
    await nextTick()
  }
  const button = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text)
  const reply = (extra = {}) => ({
    data: { id: 'x', agreement_id: 'a1', number: 4, amount_cents: 5000, paid_on: localIsoDate(), paid_after_cents: 40000, remaining_after_cents: 60000, ...extra },
    agreement: { id: 'a1', number: 'AGR-0013', status: 'active', total_price_cents: 100000, total_paid_cents: 40000, remaining_cents: 60000 },
    payments: [],
  })

  it('shows the balance, the next number and only the quick amounts that fit', async () => {
    await mountDialog({ agreement: { ...agreement, remainingCents: 3000 } })
    expect(document.body.textContent).toContain('Record payment #1')
    expect(document.body.textContent).toContain('AGR-0013 · iPhone 17 Pro Max 256GB · Sokha Lim')
    const chips = [...document.querySelectorAll('[aria-label="Quick amounts"] button')].map((b) => b.textContent.trim())
    expect(chips).toEqual(['$10', '$20', 'Remaining $30.00'])
  })

  it('previews the totals after this payment and celebrates the last one', async () => {
    await mountDialog()
    await typeAmount('50')
    expect(document.body.textContent).toContain('Paid $400.00 · Remaining $600.00 (40%)')

    button('Remaining $650.00').click()
    await nextTick()
    expect(amount().value).toBe('650.00')
    expect(document.body.textContent).toContain('This completes the agreement.')
  })

  it('blocks more than the remaining balance, with the reason', async () => {
    await mountDialog()
    await typeAmount('650.01')
    document.getElementById('payment-form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(paymentsApi.create).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain("can't be more than the remaining $650.00")
  })

  it('saves and asks to share the confirmation (clause 1)', async () => {
    paymentsApi.create.mockResolvedValue(reply())
    await mountDialog()
    await typeAmount('50')
    ;[...document.querySelectorAll('[role="radio"]')].find((radio) => radio.textContent.trim() === 'Cash').click()
    await nextTick()
    document.getElementById('payment-form').dispatchEvent(new Event('submit'))
    await flushPromises()

    const [agreementId, body, slips] = paymentsApi.create.mock.calls[0]
    expect(agreementId).toBe('a1')
    expect(body).toMatchObject({ amount: '50.00', paid_on: localIsoDate(), method: 'cash' })
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(slips).toEqual([])
    expect(wrapper.emitted('saved')[0][0]).toMatchObject({ share: true, created: true, payment: { number: 4 } })
  })

  describe('slip photos', () => {
    const photo = (name) => new File(['x'], name, { type: 'image/jpeg' })
    const pickPhotos = async (...files) => {
      const input = document.querySelector('input[type="file"]')
      Object.defineProperty(input, 'files', { value: files, configurable: true })
      input.dispatchEvent(new Event('change'))
      await flushPromises()
    }
    const tiles = () => [...document.querySelectorAll('[aria-labelledby="pay-slips-label"] img')]
    const ariaButton = (label) => document.querySelector(`button[aria-label="${label}"]`)

    beforeEach(() => {
      let next = 0
      vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:preview-${(next += 1)}`)
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    })

    it('records a payment with several slips, in the order they show', async () => {
      paymentsApi.create.mockResolvedValue(reply())
      await mountDialog()
      await typeAmount('50')

      await pickPhotos(photo('a.jpg'), photo('b.jpg'))
      expect(tiles()).toHaveLength(2)
      expect(document.body.textContent).toContain('2 of 5')
      expect(document.body.textContent).toContain('Add more slips')

      ariaButton('Remove slip 1').click()
      await nextTick()
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview-1')
      await pickPhotos(photo('c.jpg'))
      expect(tiles().map((img) => img.getAttribute('src'))).toEqual(['blob:preview-2', 'blob:preview-3'])

      document.getElementById('payment-form').dispatchEvent(new Event('submit'))
      await flushPromises()
      expect(paymentsApi.create.mock.calls[0][2].map((file) => file.name)).toEqual(['b.jpg', 'c.jpg'])
    })

    it('stops at 5 photos and says how many were left out', async () => {
      await mountDialog()
      await pickPhotos(...['1', '2', '3', '4', '5', '6', '7'].map((n) => photo(`${n}.jpg`)))

      expect(tiles()).toHaveLength(5)
      expect(document.body.textContent).toContain("Only 5 slips fit on one payment, so 2 photos weren't added.")
      expect(document.querySelector('input[type="file"]')).toBeNull()

      ariaButton('Remove slip 5').click()
      await nextTick()
      expect(document.querySelector('input[type="file"]')).not.toBeNull()
    })

    it('shows a photo large when tapped, over the form, and can remove photos from there', async () => {
      await mountDialog()
      await pickPhotos(photo('a.jpg'), photo('b.jpg'), photo('c.jpg'))
      const dialogs = () => document.querySelectorAll('[role="dialog"]')
      const viewer = () => (dialogs().length > 1 ? dialogs()[dialogs().length - 1] : null)
      const shown = () => viewer().querySelector('img').getAttribute('src')
      const removeInViewer = () => [...viewer().querySelectorAll('button')].find((b) => b.textContent.trim() === 'Remove this slip').click()
      const viewSlip = async (number) => {
        ariaButton(`View slip ${number}`).focus()
        ariaButton(`View slip ${number}`).click()
        await nextTick()
        await nextTick()
      }

      await viewSlip(2)
      expect(shown()).toBe('blob:preview-2')
      expect(viewer().textContent).toContain('Transfer slips')
      expect(viewer().textContent).toContain('2 of 3')

      // Esc closes only the preview, and the form is as it was.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await nextTick()
      expect(viewer()).toBeNull()
      expect(dialogs()).toHaveLength(1)
      expect(tiles()).toHaveLength(3)

      await viewSlip(2)
      ariaButton('Next slip').click()
      await nextTick()
      expect(shown()).toBe('blob:preview-3')

      // Removing the last photo shows the one before it; the form follows.
      removeInViewer()
      await nextTick()
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview-3')
      expect(tiles().map((img) => img.getAttribute('src'))).toEqual(['blob:preview-1', 'blob:preview-2'])
      expect(shown()).toBe('blob:preview-2')
      expect(viewer().textContent).toContain('2 of 2')

      removeInViewer()
      await nextTick()
      expect(shown()).toBe('blob:preview-1')
      expect(ariaButton('Next slip')).toBeNull()

      // Removing the only one left closes the preview and lands on the photo picker.
      removeInViewer()
      await flushPromises()
      expect(viewer()).toBeNull()
      expect(dialogs()).toHaveLength(1)
      expect(tiles()).toHaveLength(0)
      expect(document.activeElement).toBe(document.querySelector('input[type="file"]'))
    })

    it('when editing, removes the slips taken off before adding the new ones', async () => {
      const saved = [
        { id: 's1', url: '/api/v1/payments/p4/slips/s1' },
        { id: 's2', url: '/api/v1/payments/p4/slips/s2' },
      ]
      const added = { id: 's3', url: '/api/v1/payments/p4/slips/s3' }
      paymentsApi.update.mockResolvedValue(reply({ id: 'p4', slips: saved }))
      paymentsApi.removeSlip.mockResolvedValue(reply({ id: 'p4', slips: [saved[1]] }))
      paymentsApi.addSlips.mockResolvedValue(reply({ id: 'p4', slips: [saved[1], added] }))
      await mountDialog({ payment: { ...payment, slips: saved, hasSlip: true, can: { update: true, delete: true } } })
      expect(tiles().map((img) => img.getAttribute('src'))).toEqual(saved.map((slip) => slip.url))

      ariaButton('Remove slip 1').click()
      await nextTick()
      await pickPhotos(photo('new.jpg'))
      document.getElementById('payment-form').dispatchEvent(new Event('submit'))
      await flushPromises()

      expect(paymentsApi.removeSlip).toHaveBeenCalledWith('p4', 's1')
      expect(paymentsApi.addSlips.mock.calls[0][0]).toBe('p4')
      expect(paymentsApi.addSlips.mock.calls[0][1].map((file) => file.name)).toEqual(['new.jpg'])
      expect(paymentsApi.removeSlip.mock.invocationCallOrder[0]).toBeLessThan(paymentsApi.addSlips.mock.invocationCallOrder[0])
      expect(wrapper.emitted('saved')[0][0].payment.slips).toEqual([saved[1], added])
    })

    it("doesn't remove a slip twice when saving again after an error", async () => {
      const saved = [{ id: 's1', url: '/u/s1' }]
      paymentsApi.update.mockResolvedValue(reply({ id: 'p4', slips: saved }))
      paymentsApi.removeSlip.mockResolvedValue(reply({ id: 'p4', slips: [] }))
      paymentsApi.addSlips.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValueOnce(reply({ id: 'p4', slips: [{ id: 's9', url: '/u/s9' }] }))
      await mountDialog({ payment: { ...payment, slips: saved, hasSlip: true, can: { update: true, delete: true } } })

      ariaButton('Remove slip 1').click()
      await nextTick()
      await pickPhotos(photo('new.jpg'))
      document.getElementById('payment-form').dispatchEvent(new Event('submit'))
      await flushPromises()
      expect(wrapper.emitted('saved')).toBeUndefined()

      document.getElementById('payment-form').dispatchEvent(new Event('submit'))
      await flushPromises()
      expect(paymentsApi.removeSlip).toHaveBeenCalledTimes(1)
      expect(paymentsApi.addSlips).toHaveBeenCalledTimes(2)
      expect(wrapper.emitted('saved')).toHaveLength(1)
    })
  })

  it('retries with the same id after a network error, so nothing is recorded twice', async () => {
    paymentsApi.create.mockRejectedValueOnce(new Error('Network Error')).mockResolvedValueOnce(reply())
    await mountDialog()
    await typeAmount('50')
    button('Save').click()
    await flushPromises()

    expect(document.body.textContent).toContain("won't be recorded twice")
    button('Save').click()
    await flushPromises()

    expect(paymentsApi.create).toHaveBeenCalledTimes(2)
    expect(paymentsApi.create.mock.calls[1][1].id).toBe(paymentsApi.create.mock.calls[0][1].id)
    expect(wrapper.emitted('saved')[0][0]).toMatchObject({ share: false })
  })

  it("shows the server's reason on the field", async () => {
    paymentsApi.create.mockRejectedValue({ response: { status: 422, data: { errors: { amount: ['The amount cannot be more than the remaining $10.00.'] } } } })
    await mountDialog()
    await typeAmount('50')
    button('Save').click()
    await flushPromises()

    expect(document.getElementById('pay-amount-error').textContent).toContain('remaining $10.00')
  })

  it('edits a payment, counting its old amount as available', async () => {
    paymentsApi.update.mockResolvedValue(reply({ id: 'p4', amount_cents: 70000 }))
    await mountDialog({ payment })
    expect(document.body.textContent).toContain('Edit payment #4')
    expect(amount().value).toBe('50.00')
    await typeAmount('700')
    button('Save changes').click()
    await flushPromises()

    expect(paymentsApi.update).toHaveBeenCalledWith('p4', expect.objectContaining({ amount: '700.00' }))
    expect(wrapper.emitted('saved')[0][0]).toMatchObject({ created: false, share: false })
  })

  it('warns about a probable double entry without blocking it', async () => {
    await mountDialog({ payments: [{ ...payment, paidOn: localIsoDate() }] })
    await typeAmount('50')
    expect(document.body.textContent).toContain('is already recorded')
  })
})

describe('payment confirmation card', () => {
  it('shows this payment, the totals as of this payment, in fixed Khmer, without team notes', () => {
    wrapper = mount(PaymentConfirmationCard, { props: { agreement, payment, shop } })
    const text = wrapper.text()
    expect(text).toContain('បញ្ជាក់ការបង់ប្រាក់')
    expect(text).toContain('លើកទី ៤')
    expect(text).toContain('$50.00')
    expect(text).toContain('AGR-0013')
    expect(text).toContain('Sokha Lim · 098 765 432')
    expect(text).toContain('08-12-2026')
    expect(text).toContain('ABA')
    expect(text).toContain('$400.00')
    expect(text).toContain('$600.00')
    expect(text).toContain('កត់ត្រាដោយ Dara')
    expect(text).toContain('តាមចំណុចទី១')
    expect(text).not.toContain('secret note')
    expect(text).not.toMatch(/NaN|Invalid/)
    expect(text).toMatch(/08-12-2026 \d\d:\d\d/)
    expect(text).not.toContain('បានបង់គ្រប់ចំនួន')
    expect(wrapper.find('.doc-bar__fill').attributes('style')).toContain('width: 40%')
  })

  it('says paid in full with the delivery deadline on the last payment', () => {
    wrapper = mount(PaymentConfirmationCard, { props: { agreement, payment: { ...payment, paidAfterCents: 100000, remainingAfterCents: 0 }, shop } })
    expect(wrapper.text()).toContain('បានបង់គ្រប់ចំនួន · ប្រគល់ទំនិញមុនថ្ងៃ 15-12-2026')
  })

  it('captures with its own stylesheet and keeps the Khmer web font', () => {
    expect(getCaptureCss('payment-confirmation', 480)).toContain('.pay-doc')
    expect(getCaptureCss('statement', 794)).toContain('.stm-doc')
    expect(getCaptureCss('payment-confirmation', 480)).not.toMatch(/letter-spacing|text-transform/)
  })
})

describe('payment statement', () => {
  it('lists every payment with the running balance and totals', () => {
    const payments = [
      { ...payment, id: 'p1', number: 1, amountCents: 30000, paidOn: '2026-11-02', method: 'cash', paidAfterCents: 30000, remainingAfterCents: 70000 },
      { ...payment, id: 'p2', number: 2, amountCents: 10000, paidOn: '2026-12-01', method: 'other', methodOther: 'Pi Pay', paidAfterCents: 40000, remainingAfterCents: 60000 },
    ]
    wrapper = mount(PaymentStatement, { props: { agreement, payments, shop, madeOn: '2026-12-09' } })
    const rows = wrapper.findAll('tbody tr').map((row) => row.findAll('td').map((cell) => cell.text()))
    expect(rows).toEqual([
      ['១', '02-11-2026', 'សាច់ប្រាក់', '$300.00', '$300.00', '$700.00'],
      ['២', '01-12-2026', 'Pi Pay', '$100.00', '$400.00', '$600.00'],
    ])
    expect(wrapper.text()).toContain('របាយការណ៍ការបង់ប្រាក់')
    expect(wrapper.text()).toContain('ធ្វើនៅថ្ងៃ 09-12-2026')
    expect(wrapper.text()).not.toContain('secret note')
  })
})

describe('agreements list row', () => {
  it('shows progress and an inline "+ Payment" on active agreements', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/a/:id', name: 'agreement', component: { template: '<div />' } }] })
    wrapper = mount(AgreementListRow, {
      props: { agreement: { ...agreement, updatedAt: new Date().toISOString(), lastPaymentOn: null } },
      global: { plugins: [createTestI18n(), router] },
    })
    expect(wrapper.text()).toContain('$350.00 of $1,000.00 · $650.00 left')
    expect(wrapper.find('[role="progressbar"]').exists()).toBe(true)

    await wrapper.find('button[aria-label="Record a payment for AGR-0013"]').trigger('click')
    expect(wrapper.emitted('record-payment')[0][0]).toMatchObject({ id: 'a1' })
  })

  it('has no payment button on drafts', () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/a/:id', name: 'agreement', component: { template: '<div />' } }] })
    wrapper = mount(AgreementListRow, {
      props: { agreement: { ...agreement, status: 'draft', can: {}, updatedAt: new Date().toISOString() } },
      global: { plugins: [createTestI18n(), router] },
    })
    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.find('[role="progressbar"]').exists()).toBe(false)
  })
})

describe('activity timeline', () => {
  it('describes payment events with amounts, dates and before → after', () => {
    wrapper = mount(AgreementActivityList, {
      props: {
        entries: [
          { id: 1, event: 'payment_recorded', causer: { name: 'Dara' }, properties: { amount_cents: 5000, paid_on: '2026-12-08' }, created_at: new Date().toISOString() },
          { id: 2, event: 'payment_updated', causer: { name: 'Chi' }, properties: { changes: { amount_cents: { old: 5000, new: 7000 }, method: { old: 'cash', new: 'aba' } } }, created_at: new Date().toISOString() },
          { id: 3, event: 'paid_in_full', causer: { name: 'Dara' }, properties: { paid_in_full_on: '2026-12-08' }, created_at: new Date().toISOString() },
        ],
      },
      global: { plugins: [createTestI18n()] },
    })
    const text = wrapper.text()
    expect(text).toContain('Dara recorded a payment of $50.00 (08-12-2026)')
    expect(text).toContain('Chi edited a payment')
    expect(text).toContain('Amount: $50.00 → $70.00')
    expect(text).toContain('Method: Cash → ABA')
    expect(text).toContain('Paid in full (08-12-2026)')
  })

  it('says how many slip photos were added or removed', () => {
    const at = new Date().toISOString()
    wrapper = mount(AgreementActivityList, {
      props: {
        entries: [
          { id: 1, event: 'payment_slip_added', causer: { name: 'Dara' }, properties: { payment_id: 'p', count: 3 }, created_at: at },
          { id: 2, event: 'payment_slip_added', causer: { name: 'Chi' }, properties: { payment_id: 'p' }, created_at: at },
          { id: 3, event: 'payment_slip_removed', causer: { name: 'Dara' }, properties: { payment_id: 'p', count: 1 }, created_at: at },
        ],
      },
      global: { plugins: [createTestI18n()] },
    })
    const text = wrapper.text()
    expect(text).toContain('Dara added 3 slip photos')
    expect(text).toContain('Chi added a slip photo')
    expect(text).toContain('Dara removed a slip photo')
  })
})

describe('slip viewer', () => {
  const slips = [
    { id: 's1', url: '/u/s1' },
    { id: 's2', url: '/u/s2' },
    { id: 's3', url: '/u/s3' },
  ]
  const shown = () => document.querySelector('[role="dialog"] img').getAttribute('src')
  const press = async (key) => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key }))
    await nextTick()
  }

  it('flips through every slip with the buttons, the arrow keys and the thumbnails', async () => {
    wrapper = mount(SlipViewerDialog, {
      props: { open: true, payment: { ...payment, slips } },
      attachTo: document.body,
      global: { plugins: [createTestI18n()] },
    })
    await nextTick()
    expect(shown()).toBe('/u/s1')
    expect(document.body.textContent).toContain('1 of 3')

    document.querySelector('button[aria-label="Next slip"]').click()
    await nextTick()
    expect(shown()).toBe('/u/s2')
    await press('ArrowRight')
    expect(shown()).toBe('/u/s3')
    await press('ArrowRight')
    expect(shown()).toBe('/u/s1')
    await press('ArrowLeft')
    expect(document.body.textContent).toContain('3 of 3')

    document.querySelector('button[aria-label="Show slip 2 of 3"]').click()
    await nextTick()
    expect(shown()).toBe('/u/s2')

    await wrapper.setProps({ open: false })
    await press('ArrowRight')
    await wrapper.setProps({ open: true })
    expect(shown()).toBe('/u/s1')
  })

  it('can start at a given slip, from a list of its own, with a Remove action', async () => {
    wrapper = mount(SlipViewerDialog, {
      props: { open: false, slips: slips.map((slip) => ({ key: slip.id, url: slip.url })), start: 2, title: 'Transfer slips', removable: true },
      attachTo: document.body,
      global: { plugins: [createTestI18n()] },
    })
    await wrapper.setProps({ open: true })
    expect(shown()).toBe('/u/s3')
    expect(document.querySelector('[role="dialog"] img').getAttribute('alt')).toBe('Slip 3')
    expect(document.querySelector('[role="dialog"] h2').textContent).toBe('Transfer slips')

    ;[...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.trim() === 'Remove this slip').click()
    expect(wrapper.emitted('remove')[0][0]).toEqual({ key: 's3', url: '/u/s3' })

    await wrapper.setProps({ slips: [] })
    expect(wrapper.emitted('update:open').at(-1)).toEqual([false])
  })

  it('has no Remove action on a saved payment', async () => {
    wrapper = mount(SlipViewerDialog, {
      props: { open: true, payment: { ...payment, slips } },
      attachTo: document.body,
      global: { plugins: [createTestI18n()] },
    })
    await nextTick()
    expect(document.body.textContent).not.toContain('Remove this slip')
    expect(document.querySelector('[role="dialog"] h2').textContent).toBe('Slips · payment #4')
  })

  it('shows a single slip without the navigation', async () => {
    wrapper = mount(SlipViewerDialog, {
      props: { open: true, payment: { ...payment, slips: [slips[0]] } },
      attachTo: document.body,
      global: { plugins: [createTestI18n()] },
    })
    await nextTick()
    expect(shown()).toBe('/u/s1')
    expect(document.querySelector('button[aria-label="Next slip"]')).toBeNull()
    expect(document.body.textContent).not.toContain('1 of 1')
  })
})
