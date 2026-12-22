import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'

// Phase 8c: payment confirmation on the agreement's screens (plan-phase8-today.md §5).

const paymentsApi = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  restore: vi.fn(),
  addSlips: vi.fn(),
  removeSlip: vi.fn(),
  confirm: vi.fn(),
  unconfirm: vi.fn(),
  confirmMany: vi.fn(),
}))
const agreementsApi = vi.hoisted(() => ({ transition: vi.fn(), list: vi.fn(), summary: vi.fn(), approve: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ paymentsApi, agreementsApi }))

const { confirmedDetailsChanged, formFromPayment, fromApiPayment, paymentsToConfirm } = await import('../../../src/features/payments/paymentModel')
const { describeActivity } = await import('../../../src/features/agreements/activityText')
const { usePaymentsStore } = await import('../../../src/stores/paymentsStore')
const { useSessionStore } = await import('../../../src/stores/sessionStore')
const { default: PaymentConfirmChip } = await import('../../../src/features/payments/PaymentConfirmChip.vue')
const { default: PaymentsPanel } = await import('../../../src/features/payments/PaymentsPanel.vue')
const { default: RecordPaymentDialog } = await import('../../../src/features/payments/RecordPaymentDialog.vue')
const { default: ConfirmReviewDialog } = await import('../../../src/features/payments/ConfirmReviewDialog.vue')
const { default: AgreementBalanceCard } = await import('../../../src/features/payments/AgreementBalanceCard.vue')
const { default: LifecycleDialogs } = await import('../../../src/features/agreements/lifecycle/LifecycleDialogs.vue')

const OWNER = { id: 1, name: 'Chi', username: 'chi', role: 'owner', permissions: ['payments.confirm'] }
const STAFF = { id: 2, name: 'Dara', username: 'dara', role: 'staff', permissions: [] }

const agreement = {
  id: 'a1',
  number: 'AGR-0013',
  status: 'active',
  model: 'iPhone 17 Pro Max',
  buyerName: 'Sokha',
  buyerPhone: '098 765 432',
  totalPriceCents: 100000,
  totalPaidCents: 35000,
  remainingCents: 65000,
  paymentCount: 3,
  progressPct: 35,
  approvedOn: '2026-11-01',
  deliveryDays: 7,
  attention: [],
  can: { record_payment: true, change_payments: true },
}

const ALL = { update: true, delete: true, add_slip: true, remove_slip: true, confirm: false, unconfirm: false }

// An API payment; `confirmed` sets who checked it.
function apiPayment(id, number, extra = {}) {
  return {
    id,
    agreement_id: 'a1',
    number,
    amount_cents: 10000 + number * 1000,
    currency: 'USD',
    paid_on: `2026-12-0${number}`,
    method: 'aba',
    note: null,
    slips: [],
    paid_after_cents: 0,
    remaining_after_cents: 50000,
    created_by: { name: 'Dara' },
    created_at: `2026-12-0${number}T09:00:00.000000+07:00`,
    confirmed_at: null,
    confirmed_by: null,
    confirmed_before_checks: false,
    version: `v-${id}`,
    can: { ...ALL, confirm: true },
    ...extra,
  }
}
const confirmedBy = (name) => ({ confirmed_at: '2026-12-10T13:40:00+07:00', confirmed_by: { name }, can: { ...ALL, unconfirm: true } })

let wrapper
let pinia
beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  localStorage.clear()
  Object.values(paymentsApi).forEach((fn) => fn.mockReset())
  Object.values(agreementsApi).forEach((fn) => fn.mockReset())
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

const signIn = (user) => useSessionStore().setUser(user)
const buttonByText = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text)
const confirmButton = () => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Confirm received'))

describe('payment model: confirmation', () => {
  it('reads the confirmation fields, the version and every right (missing ones are "no")', () => {
    const payment = fromApiPayment(apiPayment('p1', 1, { ...confirmedBy('Chi'), can: { update: true, delete: false } }))
    expect(payment).toMatchObject({ confirmedAt: '2026-12-10T13:40:00+07:00', confirmedBy: 'Chi', confirmedBeforeChecks: false, version: 'v-p1' })
    expect(payment.can).toEqual({ update: true, delete: false, add_slip: false, remove_slip: false, confirm: false, unconfirm: false })

    const old = fromApiPayment({ id: 'p0', amount_cents: 100, paid_on: '2026-01-01' })
    expect(old).toMatchObject({ confirmedAt: null, confirmedBy: '', version: null })
    expect(old.can.confirm).toBe(false)
  })

  it('keeps the agreement and recorded day of a payment listed outside its agreement', () => {
    const payment = fromApiPayment(
      apiPayment('p1', 1, { recorded_on: '2026-12-11', back_dated: true, agreement: { id: 'a1', number: 'AGR-0013', status: 'active', buyer_name: 'Sokha', model: 'X', total_price_cents: 5 } }),
    )
    expect(payment.agreement).toMatchObject({ id: 'a1', number: 'AGR-0013', buyerName: 'Sokha', model: 'X', totalPriceCents: 5 })
    expect(payment).toMatchObject({ recordedOn: '2026-12-11', backDated: true })
  })

  it('knows when an edit changes what the owner checked', () => {
    const payment = fromApiPayment(apiPayment('p1', 1, confirmedBy('Chi')))
    const form = () => formFromPayment(payment)

    expect(confirmedDetailsChanged(form(), payment)).toBe(false)
    expect(confirmedDetailsChanged({ ...form(), note: 'new note' }, payment)).toBe(false)
    expect(confirmedDetailsChanged({ ...form(), amountCents: 99 }, payment)).toBe(true)
    expect(confirmedDetailsChanged({ ...form(), paidOn: '2026-12-09' }, payment)).toBe(true)
    expect(confirmedDetailsChanged({ ...form(), method: 'cash' }, payment)).toBe(true)
    expect(confirmedDetailsChanged({ ...form(), currency: 'KHR' }, payment)).toBe(true)
    // Not confirmed: nothing to reset.
    const open = fromApiPayment(apiPayment('p2', 2))
    expect(confirmedDetailsChanged({ ...formFromPayment(open), amountCents: 1 }, open)).toBe(false)
  })

  it('lists the payments to confirm, oldest recorded first', () => {
    const list = [apiPayment('p3', 3), apiPayment('p1', 1), apiPayment('p2', 2, confirmedBy('Chi'))].map(fromApiPayment)
    expect(paymentsToConfirm(list).map((p) => p.id)).toEqual(['p1', 'p3'])
  })
})

describe('activity text', () => {
  const t = createTestI18n().global.t
  const text = (event, properties = {}, causer = { name: 'Dara' }) => describeActivity({ id: 1, event, properties, causer, created_at: new Date().toISOString() }, { t, locale: 'en' }).text

  // Pinned: moving the text into activityText.js must not change what existing entries say.
  it('says the same as before for every existing event', () => {
    const cases = [
      ['created', {}, 'Created by Dara'],
      ['updated', {}, 'Dara edited'],
      ['approved', { approved_on: '2026-12-01' }, 'Dara approved it (approval date 01-12-2026)'],
      ['reverted', {}, 'Dara moved it back to draft'],
      ['deleted', {}, 'Dara deleted it'],
      ['restored', {}, 'Dara restored it'],
      ['created', { duplicated_from: 'AGR-0002' }, 'Created by Dara (copy of AGR-0002)'],
      ['payment_recorded', { amount_cents: 5000, paid_on: '2026-12-08' }, 'Dara recorded a payment of $50.00 (08-12-2026)'],
      ['payment_recorded', { amount_cents: 1000, currency: 'KHR', amount_khr: 41000, paid_on: '2026-12-08' }, 'Dara recorded a payment of $10.00 (41,000៛) (08-12-2026)'],
      ['payment_updated', {}, 'Dara edited a payment'],
      ['payment_deleted', { amount_cents: 5000, paid_on: '2026-12-08' }, 'Dara deleted the $50.00 payment of 08-12-2026'],
      ['payment_restored', { amount_cents: 5000, paid_on: '2026-12-08' }, 'Dara restored the $50.00 payment of 08-12-2026'],
      ['paid_in_full', { paid_in_full_on: '2026-12-08' }, 'Paid in full (08-12-2026)'],
      ['reopened_balance', {}, 'Back to active: a payment change reopened the balance'],
      ['payment_slip_added', { count: 2 }, 'Dara added 2 slip photos'],
      ['payment_slip_replaced', {}, 'Dara replaced a slip photo'],
      ['payment_slip_removed', {}, 'Dara removed a slip photo'],
      ['reminder_sent', { sent_on: '2026-12-02' }, 'Dara marked the clause 4 reminder sent (02-12-2026)'],
      ['buyer_replied', { replied_on: '2026-12-03' }, 'Dara noted that the buyer replied (03-12-2026)'],
      ['terminated', { reason: 'inactivity', closed_on: '2026-12-04' }, `Dara terminated it: ${t('lifecycle.reasons.inactivity')} (04-12-2026)`],
      ['refunded', { amount_cents: 35000, refunded_on: '2026-12-05' }, 'Dara recorded a refund of $350.00 (05-12-2026)'],
      ['cancelled', {}, 'Dara cancelled it'],
      ['reopened', { to: 'active', reason: 'mistake' }, 'Dara reopened it → Active'],
      ['handed_over', { handed_over_on: '2026-12-06' }, 'Dara marked the goods handed over (06-12-2026)'],
      ['hand_over_undone', {}, 'Dara undid the hand-over'],
      ['receipt_created', { receipt_number: 'R-0009' }, 'Dara made receipt R-0009'],
      ['swapped_to', { to: 'AGR-0020', model: 'Pixel 10' }, 'Dara swapped it to AGR-0020 (Pixel 10)'],
      ['swapped_from', { from: 'AGR-0013' }, 'Dara created it from AGR-0013 (model swap)'],
      ['share_enabled', {}, 'Dara turned on the buyer link'],
      ['share_disabled', {}, 'Dara turned off the buyer link'],
      ['wording_upgraded', { from: 1, to: 2 }, 'Dara switched the wording from version 1 to 2'],
    ]
    for (const [event, properties, expected] of cases) expect(text(event, properties), event).toBe(expected)
    expect(text('created', {}, null)).toBe('Created by System')
  })

  it('describes confirming, un-confirming (with the reason) and what needs confirming again', () => {
    const at = new Date().toISOString()
    const describe = (event, properties) => describeActivity({ id: 1, event, properties, causer: { name: 'Chi' }, created_at: at }, { t, locale: 'en' })

    expect(describe('payment_confirmed', { amount_cents: 5000, paid_on: '2026-12-08' }).text).toBe('Chi confirmed receiving the $50.00 payment of 08-12-2026')
    const unconfirmed = describe('payment_unconfirmed', { amount_cents: 5000, paid_on: '2026-12-08', reason: 'Not in the bank app' })
    expect(unconfirmed.text).toBe('Chi marked the $50.00 payment of 08-12-2026 as to confirm')
    expect(unconfirmed.quote).toBe('Not in the bank app')
    expect(describe('payment_recorded', { amount_cents: 5000, paid_on: '2026-12-08', confirmed: true }).text).toBe('Chi recorded a payment of $50.00 (08-12-2026) · money checked')
    expect(describe('payment_updated', { confirmation_cleared: true }).text).toBe('Chi edited a payment · needs confirming again')
  })
})

describe('confirmation chip', () => {
  const mountChip = (payment, locale = 'en') => mount(PaymentConfirmChip, { props: { payment }, global: { plugins: [createTestI18n(locale)] } })

  it('says To confirm, or Received with who checked it and when', () => {
    wrapper = mountChip(fromApiPayment(apiPayment('p1', 1)))
    expect(wrapper.text()).toContain('To confirm')
    expect(wrapper.attributes('title')).toBe("The owner hasn't checked this money yet.")
    wrapper.unmount()

    wrapper = mountChip(fromApiPayment(apiPayment('p1', 1, confirmedBy('Chi'))))
    expect(wrapper.text()).toContain('Received')
    expect(wrapper.attributes('title')).toMatch(/^Confirmed by Chi · /)
    wrapper.unmount()

    wrapper = mountChip(fromApiPayment(apiPayment('p1', 1, { confirmed_at: '2026-12-01T00:00:00+07:00', confirmed_before_checks: true })))
    expect(wrapper.attributes('title')).toBe('Confirmed before checks started')
    wrapper.unmount()

    wrapper = mountChip(fromApiPayment(apiPayment('p1', 1)), 'km')
    expect(wrapper.text()).toContain('រង់ចាំបញ្ជាក់')
  })
})

describe('payments tab', () => {
  async function mountPanel(user, payments) {
    signIn(user)
    paymentsApi.list.mockResolvedValue(payments)
    wrapper = mount(PaymentsPanel, { props: { agreement }, attachTo: document.body, global: { plugins: [pinia, createTestI18n()] } })
    await flushPromises()
  }
  const row = (id) => wrapper.find(`tr[data-payment-id="${id}"]`)

  it('lets the owner confirm a row, review the rest, or un-confirm', async () => {
    await mountPanel(OWNER, [apiPayment('p1', 1, confirmedBy('Chi')), apiPayment('p2', 2), apiPayment('p3', 3)])

    expect(wrapper.find('[data-to-confirm-banner]').text()).toContain('2 payments ($250.00) to confirm')
    expect(row('p1').find('[data-confirm-payment]').exists()).toBe(false)
    expect(row('p1').find('[data-unconfirm-payment]').exists()).toBe(true)
    expect(row('p1').find('[data-confirm-lock]').exists()).toBe(false)

    await row('p2').find('[data-confirm-payment]').trigger('click')
    expect(wrapper.emitted('confirm')[0][0].id).toBe('p2')
    await row('p1').find('[data-unconfirm-payment]').trigger('click')
    expect(wrapper.emitted('unconfirm')[0][0].id).toBe('p1')
    await wrapper.find('[data-to-confirm-banner] button').trigger('click')
    expect(wrapper.emitted('review')).toHaveLength(1)
  })

  it('shows staff the status and a lock on confirmed rows, with Add slip instead of Edit and Delete', async () => {
    const lockedForStaff = { ...confirmedBy('Chi'), can: { update: false, delete: false, add_slip: true, remove_slip: false, confirm: false, unconfirm: false } }
    await mountPanel(STAFF, [apiPayment('p1', 1, lockedForStaff), apiPayment('p2', 2, { can: ALL })])

    expect(wrapper.find('[data-to-confirm-banner]').exists()).toBe(false)
    expect(wrapper.find('[data-confirm-payment]').exists()).toBe(false)
    expect(row('p1').text()).toContain('Received')
    expect(row('p1').find('[data-confirm-lock]').attributes('title')).toBe('Confirmed by the owner. Ask the owner to change it.')
    expect(row('p1').find('[aria-label="Edit payment #1"]').exists()).toBe(false)
    await row('p1').find('[data-add-slips]').trigger('click')
    expect(wrapper.emitted('add-slips')[0][0].id).toBe('p1')

    expect(row('p2').text()).toContain('To confirm')
    expect(row('p2').find('[aria-label="Edit payment #2"]').exists()).toBe(true)
    expect(row('p2').find('[data-add-slips]').exists()).toBe(false)
  })

  it('shows no lock when the agreement itself is locked (handed over or closed)', async () => {
    signIn(STAFF)
    paymentsApi.list.mockResolvedValue([apiPayment('p1', 1, { ...confirmedBy('Chi'), can: { update: false, delete: false } })])
    wrapper = mount(PaymentsPanel, { props: { agreement: { ...agreement, can: { change_payments: false } } }, global: { plugins: [pinia, createTestI18n()] } })
    await flushPromises()
    expect(wrapper.find('[data-confirm-lock]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Payments on this agreement are locked.')
  })
})

describe('payments store: confirm', () => {
  it('shows the row confirmed at once, then stores what the server says', async () => {
    const store = usePaymentsStore()
    store.apply('a1', { payments: [apiPayment('p1', 1)] })
    let resolve
    paymentsApi.confirm.mockReturnValue(new Promise((r) => (resolve = r)))

    const pending = store.confirm(store.itemsFor('a1')[0], { by: 'Chi' })
    expect(store.itemsFor('a1')[0]).toMatchObject({ confirmedBy: 'Chi', can: { confirm: false, unconfirm: true } })
    expect(store.itemsFor('a1')[0].confirmedAt).toBeTruthy()
    await flushPromises()
    expect(paymentsApi.confirm).toHaveBeenCalledWith('p1', 'v-p1')

    resolve({ data: apiPayment('p1', 1, confirmedBy('Chi')), payments: [apiPayment('p1', 1, confirmedBy('Chi'))] })
    const saved = await pending
    expect(saved.confirmedAt).toBe('2026-12-10T13:40:00+07:00')
  })

  it('goes back when refused, and reloads the list when the payment changed (409)', async () => {
    const store = usePaymentsStore()
    store.apply('a1', { payments: [apiPayment('p1', 1)] })
    paymentsApi.confirm.mockRejectedValue({ response: { status: 409, data: { message: 'changed' } } })
    paymentsApi.list.mockResolvedValue([apiPayment('p1', 1, { amount_cents: 999, version: 'v2' })])

    await expect(store.confirm(store.itemsFor('a1')[0])).rejects.toBeTruthy()
    expect(store.itemsFor('a1')[0].confirmedAt).toBeNull()
    await flushPromises()
    expect(paymentsApi.list).toHaveBeenCalledWith('a1')
    expect(store.itemsFor('a1')[0]).toMatchObject({ amountCents: 999, version: 'v2' })
  })

  it('confirms many with the versions shown, refreshing the lists already loaded', async () => {
    const store = usePaymentsStore()
    store.apply('a1', { payments: [apiPayment('p1', 1)] })
    paymentsApi.confirmMany.mockResolvedValue({ confirmed: [{ id: 'p1' }], skipped: [{ id: 'p9', reason: 'changed' }] })
    paymentsApi.list.mockResolvedValue([apiPayment('p1', 1, confirmedBy('Chi'))])

    const result = await store.confirmMany([{ id: 'p1', version: 'v-p1', agreementId: 'a1' }, { id: 'p9', version: 'v-p9', agreementId: 'b2' }])
    expect(paymentsApi.confirmMany).toHaveBeenCalledWith([{ id: 'p1', version: 'v-p1' }, { id: 'p9', version: 'v-p9' }])
    expect(result.skipped).toEqual([{ id: 'p9', reason: 'changed' }])
    await flushPromises()
    expect(paymentsApi.list).toHaveBeenCalledTimes(1)
    expect(store.itemsFor('a1')[0].confirmedBy).toBe('Chi')
  })

  it('sends the owner tick and "keep confirmed" only when set', async () => {
    const store = usePaymentsStore()
    paymentsApi.create.mockResolvedValue({ data: apiPayment('p1', 1), payments: [] })
    paymentsApi.update.mockResolvedValue({ data: apiPayment('p1', 1), payments: [] })
    const form = formFromPayment(fromApiPayment(apiPayment('p1', 1)))

    await store.record('a1', { id: 'p1', form })
    expect(paymentsApi.create.mock.calls[0][1]).not.toHaveProperty('confirmed')
    await store.record('a1', { id: 'p1', form, confirmed: true })
    expect(paymentsApi.create.mock.calls[1][1]).toMatchObject({ confirmed: 1 })

    await store.update({ id: 'p1', agreementId: 'a1' }, form)
    expect(paymentsApi.update.mock.calls[0][1]).not.toHaveProperty('keep_confirmed')
    await store.update({ id: 'p1', agreementId: 'a1' }, form, { keepConfirmed: true })
    expect(paymentsApi.update.mock.calls[1][1]).toMatchObject({ keep_confirmed: true })
  })
})

describe('record and edit dialog: owner check', () => {
  async function mountDialog(user, props = {}) {
    signIn(user)
    wrapper = mount(RecordPaymentDialog, {
      props: { open: true, agreement, payments: [], 'onUpdate:open': (value) => wrapper.setProps({ open: value }), ...props },
      attachTo: document.body,
      global: { plugins: [pinia, createTestI18n()] },
    })
    await nextTick()
    await nextTick()
  }
  const tick = () => document.getElementById('pay-checked-money')
  const typeAmount = async (value) => {
    const input = document.getElementById('pay-amount')
    input.value = value
    input.dispatchEvent(new Event('input'))
    await nextTick()
  }

  it('offers the owner "I\'ve checked the money", off at first, then as last chosen on this device', async () => {
    paymentsApi.create.mockResolvedValue({ data: apiPayment('x', 4), agreement: null, payments: [] })
    await mountDialog(OWNER)
    expect(document.body.textContent).toContain("I've checked the money")
    expect(tick().checked).toBe(false)

    tick().click()
    await nextTick()
    await typeAmount('50')
    buttonByText('Save').click()
    await flushPromises()
    expect(paymentsApi.create.mock.calls[0][1]).toMatchObject({ confirmed: 1 })

    wrapper.unmount()
    document.body.innerHTML = ''
    await mountDialog(OWNER)
    expect(tick().checked).toBe(true)
  })

  it('never shows staff the tick', async () => {
    localStorage.setItem('receipt-pdf-creation-payments-checked-v1', '1')
    paymentsApi.create.mockResolvedValue({ data: apiPayment('x', 4), agreement: null, payments: [] })
    await mountDialog(STAFF)
    expect(tick()).toBeNull()
    await typeAmount('50')
    buttonByText('Save').click()
    await flushPromises()
    expect(paymentsApi.create.mock.calls[0][1]).not.toHaveProperty('confirmed')
  })

  it('warns when an edit sends a confirmed payment back to To confirm, and can keep it confirmed', async () => {
    const payment = fromApiPayment(apiPayment('p2', 2, confirmedBy('Chi')))
    paymentsApi.update.mockResolvedValue({ data: apiPayment('p2', 2), agreement: null, payments: [] })
    await mountDialog(OWNER, { payment })

    expect(tick()).toBeNull()
    expect(document.querySelector('[data-confirm-reset]')).toBeNull()
    document.getElementById('pay-note').value = 'just a note'
    document.getElementById('pay-note').dispatchEvent(new Event('input'))
    await nextTick()
    expect(document.querySelector('[data-confirm-reset]')).toBeNull()

    await typeAmount('130')
    expect(document.querySelector('[data-confirm-reset]').textContent).toContain('Saving will mark this payment To confirm')
    document.querySelector('[data-keep-confirmed]').click()
    await nextTick()
    document.getElementById('payment-form').dispatchEvent(new Event('submit'))
    await flushPromises()
    expect(paymentsApi.update.mock.calls[0][1]).toMatchObject({ amount: '130.00', keep_confirmed: true, note: 'just a note' })
  })
})

describe('review mode', () => {
  async function mountReview(payments) {
    signIn(OWNER)
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }, { path: '/agreements/:id', name: 'agreement', component: { template: '<div />' } }] })
    wrapper = mount(ConfirmReviewDialog, {
      props: { open: false, payments, agreement, 'onUpdate:open': (value) => wrapper.setProps({ open: value }) },
      attachTo: document.body,
      global: { plugins: [pinia, createTestI18n(), router] },
    })
    await wrapper.setProps({ open: true })
    await nextTick()
  }
  const shown = () => document.querySelector('[data-review-payment]')?.getAttribute('data-review-payment')
  const press = async (key) => {
    document.querySelector('[role="dialog"]').dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await nextTick()
  }

  it('goes through the payments: confirm, skip (S), back (←), then says what happened', async () => {
    const store = usePaymentsStore()
    store.apply('a1', { payments: [apiPayment('p1', 1), apiPayment('p2', 2), apiPayment('p3', 3)] })
    paymentsApi.confirm.mockImplementation((id) => Promise.resolve({ data: apiPayment(id, 1, confirmedBy('Chi')), payments: store.itemsFor('a1').map((p) => apiPayment(p.id, p.number)) }))
    await mountReview(paymentsToConfirm(store.itemsFor('a1')))

    expect(document.body.textContent).toContain('Review payment 1 of 3')
    expect(shown()).toBe('p1')
    expect(document.body.textContent).toContain('No slip photo. Check $110.00 in ABA.')
    confirmButton().click()
    await flushPromises()
    expect(paymentsApi.confirm).toHaveBeenCalledWith('p1', 'v-p1')
    expect(shown()).toBe('p2')

    await press('s')
    expect(shown()).toBe('p3')
    await press('ArrowLeft')
    expect(shown()).toBe('p2')
    await press('ArrowRight')
    confirmButton().click()
    await flushPromises()

    expect(document.body.textContent).toContain('Reviewed 3 payments')
    expect(document.body.textContent).toContain('2 payments confirmed')
    expect(document.body.textContent).toContain('1 skipped, still to confirm')
    buttonByText('Review the 1 left').click()
    await nextTick()
    expect(shown()).toBe('p2')
  })

  it('marks a payment that changed meanwhile (409) to check again, with its new details', async () => {
    usePaymentsStore().apply('a1', { payments: [apiPayment('p1', 1)] })
    paymentsApi.confirm.mockRejectedValue({ response: { status: 409, data: { message: 'This payment changed (Dara edited it). Check it again.', data: apiPayment('p1', 1, { amount_cents: 777 }) } } })
    paymentsApi.list.mockResolvedValue([apiPayment('p1', 1, { amount_cents: 777 })])
    await mountReview([fromApiPayment(apiPayment('p1', 1))])

    confirmButton().click()
    await flushPromises()
    expect(document.body.textContent).toContain('1 changed or failed: check it again')
    expect(document.body.textContent).toContain('This payment changed (Dara edited it). Check it again.')
    buttonByText('Review the 1 left').click()
    await nextTick()
    expect(document.body.textContent).toContain('$7.77')
  })
})

describe('balance card', () => {
  it('adds "Received ✓ … · N to confirm" while something is unconfirmed', async () => {
    const store = usePaymentsStore()
    store.apply('a1', { payments: [apiPayment('p1', 1, confirmedBy('Chi')), apiPayment('p2', 2)] })
    wrapper = mount(AgreementBalanceCard, { props: { agreement }, global: { plugins: [pinia, createTestI18n()] } })
    expect(wrapper.find('[data-balance-confirm]').text()).toBe('Received ✓ $110.00 of $350.00 paid · 1 to confirm')

    store.apply('a1', { payments: [apiPayment('p1', 1, confirmedBy('Chi'))] })
    await nextTick()
    expect(wrapper.find('[data-balance-confirm]').exists()).toBe(false)
  })

  it('loads the payments itself when no other part of the page did', async () => {
    paymentsApi.list.mockResolvedValue([apiPayment('p1', 1)])
    wrapper = mount(AgreementBalanceCard, { props: { agreement }, global: { plugins: [pinia, createTestI18n()] } })
    await flushPromises()
    expect(paymentsApi.list).toHaveBeenCalledWith('a1')
    expect(wrapper.find('[data-balance-confirm]').text()).toContain('1 to confirm')
  })
})

describe('hand-over and refund: unconfirmed money', () => {
  async function openStep(user, step) {
    signIn(user)
    wrapper = mount(LifecycleDialogs, { props: { agreement: { ...agreement, can: {} } }, attachTo: document.body, global: { plugins: [pinia, createTestI18n()] } })
    wrapper.vm.openStep(step)
    await flushPromises()
  }

  it('warns the owner before handing over, with Review', async () => {
    paymentsApi.list.mockResolvedValue([apiPayment('p1', 1), apiPayment('p2', 2), apiPayment('p3', 3, confirmedBy('Chi'))])
    await openStep(OWNER, 'handOver')
    const warning = document.querySelector('[data-unconfirmed-warning]')
    expect(warning.textContent).toContain("2 payments ($230.00) haven't been confirmed yet. Check the money before handing over.")
    warning.querySelector('button').click()
    expect(wrapper.emitted('review')).toHaveLength(1)
    // A warning, not a block.
    expect(document.querySelector('button[form="lifecycle-form"]').disabled).toBe(false)
  })

  it('tells staff to ask the owner, before a refund', async () => {
    paymentsApi.list.mockResolvedValue([apiPayment('p1', 1)])
    await openStep(STAFF, 'refund')
    const warning = document.querySelector('[data-unconfirmed-warning]')
    expect(warning.textContent).toContain("1 payment ($110.00) hasn't been confirmed yet. Check the money before refunding. Ask the owner to confirm.")
    expect(warning.querySelector('button')).toBeNull()
  })

  it('says nothing when everything is confirmed, or for other steps', async () => {
    paymentsApi.list.mockResolvedValue([apiPayment('p1', 1, confirmedBy('Chi'))])
    await openStep(OWNER, 'handOver')
    expect(document.querySelector('[data-unconfirmed-warning]')).toBeNull()
    wrapper.vm.openStep('cancel')
    await flushPromises()
    expect(document.querySelector('[data-unconfirmed-warning]')).toBeNull()
  })
})
