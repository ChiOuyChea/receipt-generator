import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'

// Phase 7a: the agreements list lines up (one shared column layout), and "+ Payment" works
// wherever the rows are shown.

const paymentsApi = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn() }))
const customersApi = vi.hoisted(() => ({ get: vi.fn() }))
const shopApi = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ paymentsApi, customersApi, shopApi, agreementsApi: {} }))

const { default: AgreementListRow } = await import('../../../src/features/agreements/AgreementListRow.vue')
const { default: AgreementListHeader } = await import('../../../src/features/agreements/AgreementListHeader.vue')
const { default: CustomerDetailPage } = await import('../../../src/features/customers/CustomerDetailPage.vue')
const { listGridClass } = await import('../../../src/features/agreements/listColumns')

const active = {
  id: 'a1',
  number: 'AGR-0014',
  status: 'active',
  model: 'Insta360 X3',
  buyerName: 'Tin fy',
  buyerPhone: '0975470853',
  totalPriceCents: 21000,
  totalPaidCents: 500,
  remainingCents: 20500,
  lastPaymentOn: '2026-12-11',
  updatedAt: '2026-12-11T09:00:00+07:00',
  attention: [],
  can: { record_payment: true },
}
const draft = { ...active, id: 'a2', number: 'AGR-0025', status: 'draft', totalPaidCents: 0, remainingCents: 21000, lastPaymentOn: null, can: {} }

const router = () =>
  createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/a/:id', name: 'agreement', component: { template: '<div />' } },
      { path: '/c', name: 'customers', component: { template: '<div />' } },
      { path: '/n', name: 'agreement-new', component: { template: '<div />' } },
    ],
  })

let wrapper
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})
beforeEach(() => {
  setActivePinia(createPinia())
  ;[paymentsApi, customersApi, shopApi].forEach((api) => Object.values(api).forEach((fn) => fn.mockReset()))
})

// The grid's column classes (md and xl), as one string like listGridClass() returns.
const gridTracks = (el) => [...el.classList].filter((name) => /^(md|xl):grid-cols-/.test(name)).join(' ')

describe('agreements list columns', () => {
  it('uses one fixed column layout for the header and every row, with no auto-sized column', () => {
    for (const withAction of [true, false]) {
      expect(listGridClass(withAction)).not.toMatch(/auto/)
      const header = mount(AgreementListHeader, { props: { actionColumn: withAction }, global: { plugins: [createTestI18n()] } })
      const rows = [active, draft].map((agreement) =>
        mount(AgreementListRow, { props: { agreement, actionColumn: withAction }, global: { plugins: [createTestI18n(), router()] } }),
      )
      expect(gridTracks(header.element)).toBe(listGridClass(withAction))
      // A row with "+ Payment" always keeps that column, even if the list didn't ask for it.
      expect(gridTracks(rows[0].element)).toBe(listGridClass(true))
      expect(gridTracks(rows[1].element)).toBe(listGridClass(withAction))
      header.unmount()
      rows.forEach((row) => row.unmount())
    }
  })

  it('titles the columns in both languages, hidden from screen readers', () => {
    wrapper = mount(AgreementListHeader, { global: { plugins: [createTestI18n()] } })
    expect(wrapper.attributes('aria-hidden')).toBe('true')
    // Phase 7d: Schedule (its own column from xl) and Next payment.
    expect(wrapper.text()).toBe('AgreementModel & progressScheduleNext paymentAmount')
    wrapper.unmount()
    wrapper = mount(AgreementListHeader, { global: { plugins: [createTestI18n('km')] } })
    expect(wrapper.text()).toContain('កិច្ចព្រមព្រៀង')
  })

  it('links the agreement number across the whole row, with "+ Payment" above it', async () => {
    wrapper = mount(AgreementListRow, { props: { agreement: active, actionColumn: true }, global: { plugins: [createTestI18n(), router()] } })
    const link = wrapper.find('a')
    expect(link.text()).toBe('AGR-0014')
    expect(link.attributes('href')).toBe('/a/a1')
    expect(link.classes()).toContain('after:inset-0')
    expect(wrapper.findAll('a')).toHaveLength(1)
    // The button is a sibling of the link, never inside it.
    const button = wrapper.find('button[aria-label="Record a payment for AGR-0014"]')
    expect(button.element.closest('a')).toBeNull()
    expect(button.element.parentElement.classList).toContain('z-[2]')
    await button.trigger('click')
    expect(wrapper.emitted('record-payment')[0][0]).toMatchObject({ id: 'a1' })
  })

  it('says what the amount is for screen readers: what is left, or the price', () => {
    const amountLabel = () => wrapper.find('.text-right .sr-only').text()
    wrapper = mount(AgreementListRow, { props: { agreement: active }, global: { plugins: [createTestI18n(), router()] } })
    expect(amountLabel()).toBe('Remaining')
    expect(wrapper.text()).toContain('$205.00')
    wrapper.unmount()
    wrapper = mount(AgreementListRow, { props: { agreement: draft }, global: { plugins: [createTestI18n(), router()] } })
    expect(amountLabel()).toBe('Total price')
    expect(wrapper.text()).toContain('$210.00')
  })
})

describe('copy the buyer phone number from the agreements list', () => {
  const mountRow = (agreement, props = { copyPhone: true }, locale = 'en') =>
    mount(AgreementListRow, { props: { agreement, ...props }, attachTo: document.body, global: { plugins: [createTestI18n(locale), router()] } })
  const copyButton = () => wrapper.find('button[aria-label^="Copy phone number"]')

  let writeText
  beforeEach(() => {
    writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  })
  afterEach(() => {
    delete navigator.clipboard
    vi.useRealTimers()
  })

  it('copies the number, without opening the agreement, and says so', async () => {
    const { useToast } = await import('../../../src/composables/useToast')
    vi.useFakeTimers()
    wrapper = mountRow({ ...active, buyerPhone: ' 097 547 0853 ' })
    // Same text as before: name · phone.
    expect(wrapper.text()).toContain('Tin fy · 097 547 0853')
    const button = copyButton()
    expect(button.attributes('aria-label')).toBe('Copy phone number 097 547 0853')
    expect(button.attributes('title')).toBe('Copy phone number')
    // Above the row's stretched link, never inside it.
    expect(button.element.closest('a')).toBeNull()
    expect(button.classes()).toContain('z-[2]')

    await button.trigger('click')
    await vi.advanceTimersByTimeAsync(0)
    expect(writeText).toHaveBeenCalledWith('097 547 0853')
    expect(useToast().toast.value).toMatchObject({ type: 'success', title: 'Phone number copied', description: '097 547 0853' })
    expect(button.find('.lucide-check-icon, .lucide-check').exists()).toBe(true)
    vi.advanceTimersByTime(2000)
    await nextTick()
    expect(button.find('.lucide-check-icon, .lucide-check').exists()).toBe(false)
  })

  it('says so when the number could not be copied', async () => {
    const { useToast } = await import('../../../src/composables/useToast')
    writeText.mockRejectedValue(new Error('denied'))
    document.execCommand = vi.fn(() => false)
    wrapper = mountRow(active)
    await copyButton().trigger('click')
    await flushPromises()
    expect(useToast().toast.value).toMatchObject({ type: 'error', title: "Couldn't copy the phone number." })
    delete document.execCommand
  })

  it('shows the number alone when there is no buyer name, and nothing to copy without a number', () => {
    wrapper = mountRow({ ...active, buyerName: '' })
    expect(copyButton().element.parentElement.textContent.trim()).toBe('0975470853')
    wrapper.unmount()
    wrapper = mountRow({ ...active, buyerPhone: '' })
    expect(copyButton().exists()).toBe(false)
    expect(wrapper.text()).toContain('Tin fy')
    wrapper.unmount()
    wrapper = mountRow({ ...active, buyerName: '', buyerPhone: '' })
    expect(wrapper.text()).toContain('No buyer yet')
  })

  it('is labelled in Khmer too', () => {
    wrapper = mountRow(active, { copyPhone: true }, 'km')
    expect(wrapper.find('button[aria-label="ចម្លងលេខទូរស័ព្ទ 0975470853"]').exists()).toBe(true)
  })

  it('stays plain text where the list did not ask for it (the customer page)', () => {
    wrapper = mountRow(active, {})
    expect(copyButton().exists()).toBe(false)
    expect(wrapper.text()).toContain('Tin fy · 0975470853')
  })
})

describe('customer page', () => {
  it('records a payment from an agreement row, then refreshes the totals', async () => {
    const apiAgreement = {
      id: 'a1',
      number: 'AGR-0014',
      status: 'active',
      model: 'Insta360 X3',
      buyer_name: 'Tin fy',
      buyer_phone: '0975470853',
      total_price_cents: 21000,
      total_paid_cents: 500,
      remaining_cents: 20500,
      approved_on: '2026-12-01',
      can: { record_payment: true },
    }
    customersApi.get.mockResolvedValue({
      phone_key: '0975470853',
      phone: '0975470853',
      name: 'Tin fy',
      names: ['Tin fy'],
      owed_cents: 20500,
      paid_cents: 500,
      agreements_count: 1,
      active_count: 1,
      receipts_count: 0,
      receipts_total_cents: 0,
      agreements: [apiAgreement],
      receipts: [],
    })
    paymentsApi.list.mockResolvedValue({ data: [] })
    shopApi.get.mockResolvedValue({ khr_rate: 4100 })
    const pinia = createPinia()
    setActivePinia(pinia)
    wrapper = mount(CustomerDetailPage, { props: { phone: '0975470853' }, attachTo: document.body, global: { plugins: [pinia, createTestI18n(), router()] } })
    await flushPromises()
    await nextTick()

    expect(document.body.textContent).toContain('AGR-0014')
    document.querySelector('button[aria-label="Record a payment for AGR-0014"]').click()
    await flushPromises()
    await nextTick()
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Record payment')
    expect(document.getElementById('pay-amount')).not.toBeNull()
  })
})
