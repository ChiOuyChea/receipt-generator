import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createTestI18n, flushPromises } from '../../helpers'

const agreementsApi = vi.hoisted(() => ({ list: vi.fn(), summary: vi.fn(), approve: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ agreementsApi }))

const { useAgreementsStore } = await import('../../../src/stores/agreementsStore')
const { default: ApproveAgreementDialog } = await import('../../../src/features/agreements/ApproveAgreementDialog.vue')

const row = (id, extra = {}) => ({ id, number: `AGR-${id}`, status: 'draft', lock_version: 1, missing_fields: [], editable_fields: [], can: {}, ...extra })

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(agreementsApi).forEach((fn) => fn.mockReset())
  agreementsApi.summary.mockResolvedValue({ counts: { all: 3, draft: 2, active: 1, paid: 0, closed: 0 } })
})

describe('agreements store', () => {
  const page = (ids, info) => ({ items: ids.map((id) => row(id)), nextCursor: null, perPage: 20, ...info })

  it('loads a tab with its counts, one numbered page at a time', async () => {
    const store = useAgreementsStore()
    agreementsApi.list.mockResolvedValueOnce(page(['1', '2'], { page: 1, lastPage: 2, total: 3, from: 1, to: 2 }))
    await store.fetchList({ tab: 'draft', search: '' })

    expect(agreementsApi.list).toHaveBeenCalledWith({ status: 'draft', search: '', attention: '', sort: 'recent', page: 1, perPage: 20 })
    expect(store.listItems.map((a) => a.number)).toEqual(['AGR-1', 'AGR-2'])
    expect(store.list).toMatchObject({ page: 1, lastPage: 2, total: 3, from: 1, to: 2, status: 'ready' })
    expect(store.counts.draft).toBe(2)

    // The next page replaces the rows; the filters stay.
    agreementsApi.list.mockResolvedValueOnce(page(['3'], { page: 2, lastPage: 2, total: 3, from: 3, to: 3 }))
    await store.fetchList({ page: 2 })
    expect(agreementsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'draft', page: 2 }))
    expect(store.listItems.map((a) => a.number)).toEqual(['AGR-3'])
    expect(store.list).toMatchObject({ page: 2, from: 3, to: 3 })
  })

  it('shows the requested page at once, and goes back to the one on screen if it fails', async () => {
    const store = useAgreementsStore()
    agreementsApi.list.mockResolvedValueOnce(page(['1'], { page: 1, lastPage: 3, total: 41, from: 1, to: 20 }))
    await store.fetchList({ tab: 'all' })

    let fail
    agreementsApi.list.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
    const loading = store.fetchList({ page: 3 })
    expect(store.list.page).toBe(3)
    expect(store.list.status).toBe('loading')
    await flushPromises()
    fail(new Error('offline'))
    await expect(loading).rejects.toThrow('offline')
    expect(store.list).toMatchObject({ page: 1, status: 'error' })
    expect(store.listItems.map((a) => a.id)).toEqual(['1'])
  })

  it('steps back to the last page when the one asked for has emptied', async () => {
    const store = useAgreementsStore()
    agreementsApi.list
      .mockResolvedValueOnce(page([], { page: 3, lastPage: 2, total: 39, from: null, to: null }))
      .mockResolvedValueOnce(page(['21'], { page: 2, lastPage: 2, total: 39, from: 21, to: 39 }))
    await store.fetchList({ tab: 'all', page: 3 })

    expect(agreementsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))
    expect(store.list).toMatchObject({ page: 2, lastPage: 2, from: 21, to: 39, status: 'ready' })
    expect(store.listItems.map((a) => a.id)).toEqual(['21'])
  })

  it('ignores a slower, older list response', async () => {
    const store = useAgreementsStore()
    let finishOld
    agreementsApi.list.mockImplementationOnce(() => new Promise((resolve) => (finishOld = resolve)))
    const old = store.fetchList({ tab: 'all', search: 'old' })
    agreementsApi.list.mockResolvedValueOnce({ items: [row('new')], nextCursor: null })
    await store.fetchList({ tab: 'all', search: 'new' })
    finishOld({ items: [row('stale')], nextCursor: null })
    await old

    expect(store.listItems.map((a) => a.id)).toEqual(['new'])
  })
})

describe('approve dialog', () => {
  let wrapper
  afterEach(() => wrapper?.unmount())

  const agreement = {
    id: 'a1',
    number: 'AGR-0007',
    model: 'iPhone',
    totalPriceCents: 100000,
    buyerName: 'Sokha',
    buyerPhone: '098 765 432',
    sellerName: 'ChiOuy',
    sellerPhone: '017',
    deliveryDays: 7,
  }

  async function mountDialog() {
    const pinia = createPinia()
    setActivePinia(pinia)
    wrapper = mount(ApproveAgreementDialog, {
      props: { open: true, agreement, 'onUpdate:open': (value) => wrapper.setProps({ open: value }) },
      attachTo: document.body,
      global: { plugins: [pinia, createTestI18n()] },
    })
    await nextTick()
    await nextTick()
  }

  const buttonNamed = (text) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === text)
  const [consentBox, paymentToggle] = [() => document.querySelectorAll('input[type="checkbox"]')[0], () => document.querySelectorAll('input[type="checkbox"]')[1]]
  const submit = async () => {
    document.getElementById('approve-agreement-form').dispatchEvent(new Event('submit'))
    await flushPromises()
  }
  const typeAmount = async (value) => {
    const input = document.getElementById('first-pay-amount')
    input.value = value
    input.dispatchEvent(new Event('input'))
    await nextTick()
  }

  it('summarises what gets locked and needs the buyer-agreed tick', async () => {
    await mountDialog()
    expect(document.body.textContent).toContain('$1,000.00')
    expect(document.body.textContent).toContain('Sokha · 098 765 432')
    expect(buttonNamed('Approve & record payment').disabled).toBe(true)

    consentBox().click()
    await nextTick()
    expect(buttonNamed('Approve & record payment').disabled).toBe(false)
  })

  it('offers the first payment by default (clause 6), and can approve without it', async () => {
    agreementsApi.approve.mockResolvedValue(row('a1', { status: 'active', number: 'AGR-0007' }))
    await mountDialog()
    expect(paymentToggle().checked).toBe(true)
    expect(document.getElementById('first-pay-amount')).not.toBeNull()

    const date = document.getElementById('approve-date')
    date.value = '2026-01-02'
    date.dispatchEvent(new Event('input'))
    consentBox().click()
    paymentToggle().click()
    await nextTick()
    expect(document.getElementById('first-pay-amount')).toBeNull()
    expect(buttonNamed('Approve agreement')).toBeTruthy()

    await submit()

    expect(agreementsApi.approve).toHaveBeenCalledWith('a1', { approved_on: '2026-01-02', consent: true })
    expect(wrapper.emitted('approved')[0][0]).toMatchObject({ agreement: { status: 'active' }, firstPaymentId: null })
    expect(wrapper.emitted('update:open').at(-1)).toEqual([false])
  })

  it('approves and records the first payment together', async () => {
    agreementsApi.approve.mockResolvedValue(row('a1', { status: 'active', number: 'AGR-0007', total_paid_cents: 10000 }))
    await mountDialog()
    consentBox().click()
    await typeAmount('100')
    expect(document.body.textContent).toContain('Paid $100.00 · Remaining $900.00')

    await submit()

    const [, payload] = agreementsApi.approve.mock.calls[0]
    expect(payload).toMatchObject({ consent: true, first_payment: { amount: '100.00', method: null, note: null } })
    expect(payload.first_payment.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(payload.first_payment.paid_on).toBe(payload.approved_on)
    expect(wrapper.emitted('approved')[0][0].firstPaymentId).toBe(payload.first_payment.id)
  })

  it('asks for the first payment amount instead of sending an empty one', async () => {
    await mountDialog()
    consentBox().click()
    await nextTick()
    await submit()

    expect(agreementsApi.approve).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('Enter the amount paid.')
  })

  it('never lets the first payment exceed the price', async () => {
    await mountDialog()
    consentBox().click()
    await typeAmount('1000.01')
    await submit()

    expect(agreementsApi.approve).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain("can't be more than the remaining $1,000.00")
  })

  it('shows why the server refused', async () => {
    agreementsApi.approve.mockRejectedValue({ response: { status: 422, data: { errors: { buyer_phone: ["Add the buyer's phone number (8–20 digits)."] } } } })
    await mountDialog()
    consentBox().click()
    paymentToggle().click()
    await nextTick()
    await submit()

    expect(document.querySelector('[role="alert"]').textContent).toContain("Add the buyer's phone number")
  })
})
