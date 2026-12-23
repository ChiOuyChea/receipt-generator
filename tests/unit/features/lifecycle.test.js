import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'

const agreementsApi = vi.hoisted(() => ({ transition: vi.fn(), list: vi.fn(), summary: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ agreementsApi }))

const { reminderMessage } = await import('../../../src/features/agreements/lifecycle/reminderMessage')
const { prefillReceiptFromAgreement, receiptDraftHasContent } = await import('../../../src/features/agreements/lifecycle/receiptPrefill')
const { agreementIdForReceipt, clearAgreementLink } = await import('../../../src/lib/agreementLink')
const { useReceiptStore } = await import('../../../src/stores/receiptStore')
const { default: LifecyclePanel } = await import('../../../src/features/agreements/lifecycle/LifecyclePanel.vue')
const { default: LifecycleDialogs } = await import('../../../src/features/agreements/lifecycle/LifecycleDialogs.vue')
const { default: AgreementsDashboard } = await import('../../../src/features/agreements/AgreementsDashboard.vue')
const { default: AgreementListRow } = await import('../../../src/features/agreements/AgreementListRow.vue')
const { default: AgreementActivityList } = await import('../../../src/features/agreements/AgreementActivityList.vue')

const base = {
  id: 'a1',
  number: 'AGR-0007',
  status: 'active',
  model: 'iPhone 17 Pro Max',
  buyerName: 'Sokha',
  buyerPhone: '098 765 432',
  totalPriceCents: 100000,
  totalPaidCents: 35000,
  remainingCents: 65000,
  paymentCount: 2,
  deliveryDays: 7,
  approvedOn: '2026-08-01',
  attention: [],
  can: {},
  updatedAt: new Date().toISOString(),
}

let wrapper
beforeEach(() => {
  setActivePinia(createPinia())
  localStorage.clear()
  Object.values(agreementsApi).forEach((fn) => fn.mockReset())
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

describe('clause 4 reminder message', () => {
  it('is the fixed Khmer text with the buyer, model, remaining and a 7-day deadline', () => {
    const text = reminderMessage(base, { today: '2026-12-08' })
    expect(text).toBe(
      'សួស្តីបង Sokha។ យើងមិនទាន់ទទួលបានការបង់ប្រាក់សម្រាប់ iPhone 17 Pro Max រយៈពេល ៣ ខែហើយ (នៅសល់ $650.00)។ ' +
        'សូមបង់ប្រាក់ ឬឆ្លើយតបមកវិញ មុនថ្ងៃ 15-12-2026។ បើមិនដូច្នោះទេ កិច្ចព្រមព្រៀងនឹងត្រូវចាត់ទុកថាបានបញ្ចប់ តាមចំណុចទី៤។ សូមអរគុណ!',
    )
    expect(reminderMessage(base, { sentOn: '2026-12-01', today: '2026-12-08' })).toContain('មុនថ្ងៃ 08-12-2026')
  })
})

describe('receipt at hand-over', () => {
  it('fills the receipt draft from the agreement and links it while the note names the agreement', () => {
    const store = useReceiptStore()
    expect(receiptDraftHasContent(store)).toBe(false)

    prefillReceiptFromAgreement(base, 'Paid in installments · AGR-0007', store)

    expect(store.products).toHaveLength(1)
    expect(store.products[0]).toMatchObject({ name: 'iPhone 17 Pro Max', quantity: '1', unitPrice: '1000.00' })
    expect(store.customerInfo).toMatchObject({ customerName: 'Sokha', phoneNumber: '098 765 432', deliveryFee: '0', notes: 'Paid in installments · AGR-0007' })
    expect(receiptDraftHasContent(store)).toBe(true)
    expect(agreementIdForReceipt('Paid in installments · AGR-0007')).toBe('a1')
    expect(agreementIdForReceipt('Something else')).toBeNull()

    clearAgreementLink()
    expect(agreementIdForReceipt('Paid in installments · AGR-0007')).toBeNull()
  })

  // Plan P5: the model is sold as its product, so it counts toward that product's sales.
  it("makes the line the model's product: its spelling and warranty, at the agreement's price", () => {
    const store = useReceiptStore()
    const year = { value: '1', unit: 'year' }
    const products = [
      { id: 'p-old', name: 'iPhone 17 Pro Max', priceCents: 99000, warranty: year, hidden: true },
      { id: 'p1', name: 'iPhone 17  PRO MAX', priceCents: 120000, warranty: year, hidden: false },
      { id: 'p2', name: 'Case', priceCents: 1000, warranty: null, hidden: false },
    ]

    prefillReceiptFromAgreement(base, 'Paid in installments · AGR-0007', store, products)

    expect(store.products).toEqual([expect.objectContaining({ productId: 'p1', name: 'iPhone 17  PRO MAX', unitPrice: '1000.00', warranty: year })])
    // The product's warranty wins: nothing waits for the last sale's.
    expect(store.warrantyAutoFillIds).toEqual([])
  })

  it('keeps the warranty of the last sale for a product without one, and a typed line when none matches', () => {
    const store = useReceiptStore()
    prefillReceiptFromAgreement(base, 'Note', store, [{ id: 'p1', name: 'iphone 17 pro max', priceCents: 1, warranty: null, hidden: false }])
    expect(store.products[0]).toMatchObject({ productId: 'p1', name: 'iphone 17 pro max', warranty: null })
    expect(store.warrantyAutoFillIds).toEqual([store.products[0].id])

    prefillReceiptFromAgreement(base, 'Note', store, [{ id: 'p9', name: 'iPhone 16', priceCents: 1, warranty: null, hidden: false }])
    expect(store.products[0]).not.toHaveProperty('productId')
    expect(store.products[0].name).toBe('iPhone 17 Pro Max')
  })
})

describe('lifecycle panel', () => {
  const mountPanel = (agreement, props = {}) => {
    wrapper = mount(LifecyclePanel, { props: { agreement: { ...base, ...agreement }, ...props }, global: { plugins: [createTestI18n()] } })
    return wrapper
  }
  const buttons = () => wrapper.findAll('button').map((b) => b.text())

  it('shows nothing when no step is waiting', () => {
    expect(mountPanel({}).find('section').exists()).toBe(false)
  })

  it('walks through clause 4: reminder due, waiting for a reply, can terminate', async () => {
    mountPanel({ attention: ['reminder_due'], activityAnchor: '2026-09-01' })
    expect(wrapper.text()).toContain('No payment for 3 months (since 01-09-2026)')
    expect(buttons()).toEqual(['Copy reminder message', 'Mark reminder sent'])
    await wrapper.findAll('button')[1].trigger('click')
    expect(wrapper.emitted('action')[0]).toEqual(['send-reminder'])

    mountPanel({ attention: ['awaiting_reply'], reminderSentOn: '2026-12-05', replyBy: '2026-12-12', replyDaysLeft: 4 })
    expect(wrapper.text()).toContain('Reminder sent 05-12-2026 · waiting until 12-12-2026')
    expect(wrapper.text()).toContain('4 days left to pay or reply.')
    expect(buttons()).toEqual(['Copy message again', 'Buyer replied'])

    mountPanel({ attention: ['termination_eligible'], reminderSentOn: '2026-11-25', replyBy: '2026-12-02' })
    expect(buttons()).toEqual(['Buyer replied', 'Terminate…'])
  })

  it('counts down to delivery and offers the hand-over', () => {
    mountPanel(
      { status: 'paid', paidInFullOn: '2026-12-05', deliveryDueOn: '2026-12-12', deliveryDaysLeft: 4, can: { hand_over: true } },
      { hasPayments: true },
    )
    expect(wrapper.text()).toContain('Paid in full on 05-12-2026 · deliver by 12-12-2026')
    expect(wrapper.text()).toContain('4 days left.')
    expect(buttons()).toEqual(['Share paid-in-full confirmation', 'Mark handed over'])
  })

  it('offers a receipt after hand-over until one is made', () => {
    mountPanel({ status: 'paid', handedOverOn: '2026-12-08', handedOverBy: 'Dara', receipt: null })
    expect(wrapper.text()).toContain('Handed over on 08-12-2026 by Dara')
    expect(buttons()).toEqual(['Create receipt'])

    mountPanel({ status: 'paid', handedOverOn: '2026-12-08', handedOverBy: 'Dara', receipt: { id: 'r', number: 'ChiOuy-20261208' } })
    expect(wrapper.text()).toContain('Receipt ChiOuy-20261208 was made for it.')
    expect(buttons()).toEqual(['View order'])
  })

  it('says when that receipt was cancelled, and offers a new one', () => {
    mountPanel({ status: 'paid', handedOverOn: '2026-12-08', handedOverBy: 'Dara', receipt: { id: 'r', number: 'ChiOuy-20261208', status: 'cancelled' } })
    expect(wrapper.text()).toContain('Receipt ChiOuy-20261208 was cancelled.')
    expect(buttons()).toEqual(['View order', 'Create receipt'])
  })

  it('says how it was closed, with the refund, and offers to reopen', () => {
    mountPanel({ status: 'refunded', closedOn: '2026-12-08', closeReason: 'seller_refund', refundAmountCents: 35000, refundMethod: 'aba', closeNote: 'Out of stock', can: { reopen: true } })
    expect(wrapper.text()).toContain('Refunded on 08-12-2026 · Seller refunded (clause 5)')
    expect(wrapper.text()).toContain('Refunded $350.00 · ABA · Out of stock')
    expect(buttons()).toEqual(['Reopen…'])
  })
})

describe('lifecycle dialogs', () => {
  async function mountDialogs(agreement = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)
    wrapper = mount(LifecycleDialogs, { props: { agreement: { ...base, ...agreement } }, attachTo: document.body, global: { plugins: [pinia, createTestI18n()] } })
    await nextTick()
    return wrapper
  }
  const submit = async () => {
    document.getElementById('lifecycle-form').dispatchEvent(new Event('submit'))
    await flushPromises()
  }
  const submitButton = () => document.querySelector('button[form="lifecycle-form"]')

  it('terminates only with a reason and the tick, warning when clause 4 is not met', async () => {
    agreementsApi.transition.mockResolvedValue({ ...base, id: 'a1', number: 'AGR-0007', status: 'terminated' })
    await mountDialogs()
    wrapper.vm.openStep('terminate')
    await nextTick()
    await nextTick()

    expect(document.body.textContent).toContain('The $350.00 paid is kept and not refunded')
    expect(submitButton().disabled).toBe(true)
    ;[...document.querySelectorAll('[role="radio"]')].find((b) => b.textContent.includes('clause 4')).click()
    await nextTick()
    expect(document.body.textContent).toContain("Clause 4 isn't met yet")
    document.querySelector('input[type="checkbox"]').click()
    await nextTick()
    expect(submitButton().disabled).toBe(false)

    await submit()
    expect(agreementsApi.transition).toHaveBeenCalledWith('a1', 'terminate', expect.objectContaining({ reason: 'inactivity', confirm: true, note: null }))
    expect(wrapper.emitted('done')[0][0]).toMatchObject({ step: 'terminate' })
  })

  it('refunds the total paid by default and never more', async () => {
    agreementsApi.transition.mockResolvedValue({ id: 'a1', number: 'AGR-0007', status: 'refunded' })
    await mountDialogs()
    wrapper.vm.openStep('refund')
    await nextTick()
    await nextTick()

    const amount = document.getElementById('refund-amount')
    expect(amount.value).toBe('350.00')
    amount.value = '350.01'
    amount.dispatchEvent(new Event('input'))
    await nextTick()
    expect(document.body.textContent).toContain("can't be more than $350.00")
    expect(submitButton().disabled).toBe(true)

    amount.value = '350'
    amount.dispatchEvent(new Event('input'))
    await nextTick()
    await submit()
    expect(agreementsApi.transition).toHaveBeenCalledWith('a1', 'refund', expect.objectContaining({ amount: '350.00', method: null }))
  })

  it('needs a reason to reopen, and says where it goes back to', async () => {
    agreementsApi.transition.mockResolvedValue({ id: 'a1', number: 'AGR-0007', status: 'active' })
    await mountDialogs({ status: 'terminated' })
    wrapper.vm.openStep('reopen')
    await nextTick()
    await nextTick()

    expect(document.body.textContent).toContain('It goes back to Active.')
    expect(submitButton().disabled).toBe(true)
    const reason = document.getElementById('lifecycle-reason')
    reason.value = 'Buyer came back'
    reason.dispatchEvent(new Event('input'))
    await nextTick()
    await submit()
    expect(agreementsApi.transition).toHaveBeenCalledWith('a1', 'reopen', { reason: 'Buyer came back' })
  })

  it('hands over and asks for the receipt, warning before replacing a draft', async () => {
    agreementsApi.transition.mockResolvedValue({ id: 'a1', number: 'AGR-0007', status: 'paid', handed_over_on: '2026-12-08' })
    await mountDialogs({ status: 'paid', deliveryDueOn: '2026-12-12' })
    useReceiptStore().customerInfo.phoneNumber = '012 000 000'
    wrapper.vm.openStep('handOver')
    await nextTick()
    await nextTick()

    expect(document.body.textContent).toContain('due by 12-12-2026')
    expect(document.body.textContent).toContain('The receipt you are working on will be replaced.')
    await submit()
    expect(agreementsApi.transition).toHaveBeenCalledWith('a1', 'hand-over', expect.objectContaining({ note: null }))
    expect(wrapper.emitted('done')[0][0]).toMatchObject({ step: 'handOver', createReceipt: true })
  })

  it("shows the server's reason when it refuses", async () => {
    agreementsApi.transition.mockRejectedValue({ response: { status: 422, data: { errors: { status: ['No reminder is due yet.'] } } } })
    await mountDialogs()
    wrapper.vm.openStep('reminder')
    await nextTick()
    await nextTick()
    await submit()
    expect(document.querySelector('[role="alert"]').textContent).toContain('No reminder is due yet.')
  })
})

describe('agreements dashboard', () => {
  it('shows the figures and one chip per kind of attention, which filter the list', async () => {
    wrapper = mount(AgreementsDashboard, {
      props: {
        kpis: { outstandingCents: 110000, collectedThisMonthCents: 30000, attention: { total: 3, reminder_due: 2, awaiting_reply: 0, termination_eligible: 0, delivery_due_soon: 0, delivery_overdue: 1 } },
        counts: { active: 4, paid: 2 },
      },
      global: { plugins: [createTestI18n()] },
    })
    const text = wrapper.text()
    expect(text).toContain('$1,100.00')
    expect(text).toContain('$300.00')
    expect(text).toContain('2 paid in full')
    expect(text).toContain('2 need a reminder')
    expect(text).toContain('1 delivery overdue')
    expect(text).not.toContain('waiting for a reply')

    await wrapper.findAll('button').find((b) => b.text().includes('need a reminder')).trigger('click')
    expect(wrapper.emitted('filter')[0]).toEqual(['reminder_due'])
    await wrapper.setProps({ attention: 'reminder_due' })
    await wrapper.findAll('button').find((b) => b.text().includes('need a reminder')).trigger('click')
    expect(wrapper.emitted('filter')[1]).toEqual([''])
  })
})

describe('list row badges', () => {
  const router = () => createRouter({ history: createMemoryHistory(), routes: [{ path: '/a/:id', name: 'agreement', component: { template: '<div />' } }] })

  it('shows the most pressing step and "Handed over"', () => {
    wrapper = mount(AgreementListRow, { props: { agreement: { ...base, attention: ['awaiting_reply'], replyBy: '2026-12-12' } }, global: { plugins: [createTestI18n(), router()] } })
    expect(wrapper.text()).toContain('Reply by 12-12-2026')

    wrapper = mount(AgreementListRow, { props: { agreement: { ...base, status: 'paid', handedOverOn: '2026-12-08' } }, global: { plugins: [createTestI18n(), router()] } })
    expect(wrapper.text()).toContain('Handed over')
    expect(wrapper.text()).not.toContain('Paid in full')
  })
})

describe('activity timeline', () => {
  it('describes the clause outcomes, with notes and reasons', () => {
    const at = new Date().toISOString()
    wrapper = mount(AgreementActivityList, {
      props: {
        entries: [
          { id: 1, event: 'reminder_sent', causer: { name: 'Dara' }, properties: { sent_on: '2026-12-01' }, created_at: at },
          { id: 2, event: 'buyer_replied', causer: { name: 'Dara' }, properties: { replied_on: '2026-12-03', note: 'Will pay Friday' }, created_at: at },
          { id: 3, event: 'terminated', causer: { name: 'Chi' }, properties: { reason: 'inactivity', closed_on: '2026-12-08' }, created_at: at },
          { id: 4, event: 'reopened', causer: { name: 'Chi' }, properties: { reason: 'Buyer came back', to: 'active' }, created_at: at },
          { id: 5, event: 'refunded', causer: { name: 'Chi' }, properties: { amount_cents: 35000, refunded_on: '2026-12-09' }, created_at: at },
          { id: 6, event: 'receipt_created', causer: { name: 'Dara' }, properties: { receipt_number: 'ChiOuy-20261209' }, created_at: at },
        ],
      },
      global: { plugins: [createTestI18n()] },
    })
    const text = wrapper.text()
    expect(text).toContain('Dara marked the clause 4 reminder sent (01-12-2026)')
    expect(text).toContain('“Will pay Friday”')
    expect(text).toContain('Chi terminated it: No payment or reply (clause 4) (08-12-2026)')
    expect(text).toContain('Chi reopened it → Active')
    expect(text).toContain('“Buyer came back”')
    expect(text).toContain('Chi recorded a refund of $350.00 (09-12-2026)')
    expect(text).toContain('Dara made receipt ChiOuy-20261209')
  })
})
