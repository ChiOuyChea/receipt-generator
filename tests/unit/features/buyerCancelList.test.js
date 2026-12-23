import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'

// Buyer cancels from the lists (plan-for-review C4): "⋯" on rows that allow it (opt-in per list),
// a menu from `sm` up and a bottom sheet on phones, then the dialog and the letter; the list
// reloads so the agreement moves to Closed.

const agreementsApi = vi.hoisted(() => ({ list: vi.fn(), summary: vi.fn(), transition: vi.fn() }))
const templatesApi = vi.hoisted(() => ({ list: vi.fn() }))
const shopApi = vi.hoisted(() => ({ get: vi.fn() }))
const paymentsApi = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ agreementsApi, templatesApi, shopApi, paymentsApi }))

const { default: AgreementListRow } = await import('../../../src/features/agreements/AgreementListRow.vue')
const { default: AgreementListHeader } = await import('../../../src/features/agreements/AgreementListHeader.vue')
const { default: AgreementsPage } = await import('../../../src/features/agreements/AgreementsPage.vue')
const { listGridClass } = await import('../../../src/features/agreements/listColumns')
const { useSessionStore } = await import('../../../src/stores/sessionStore')

const row = {
  id: 'a1',
  number: 'AGR-0042',
  status: 'active',
  model: 'Insta360 X4',
  buyerName: 'Sokha Chan',
  buyerPhone: '012 345 678',
  totalPriceCents: 48000,
  totalPaidCents: 21000,
  remainingCents: 27000,
  paymentCount: 2,
  lastPaymentOn: '2026-11-30',
  approvedOn: '2026-10-05',
  updatedAt: '2026-12-11T09:00:00+07:00',
  attention: [],
  can: { record_payment: true, buyer_cancel: true },
}
const unpaid = { ...row, id: 'a2', number: 'AGR-0043', totalPaidCents: 0, remainingCents: 48000, paymentCount: 0, lastPaymentOn: null, can: { record_payment: true } }

// The same agreement as the API sends it (snake_case), for the page tests.
const apiRow = (overrides = {}) => ({
  id: 'a1',
  number: 'AGR-0042',
  status: 'active',
  model: 'Insta360 X4',
  buyer_name: 'Sokha Chan',
  buyer_phone: '012 345 678',
  total_price_cents: 48000,
  total_paid_cents: 21000,
  remaining_cents: 27000,
  payment_count: 2,
  last_payment_on: '2026-11-30',
  approved_on: '2026-10-05',
  updated_at: '2026-12-11T09:00:00+07:00',
  attention: [],
  can: { record_payment: true, buyer_cancel: true },
  ...overrides,
})
const letter = {
  version: 1,
  number: 'AGR-0042',
  buyer_name: 'Sokha Chan',
  buyer_phone: '012 345 678',
  model: 'Insta360 X4',
  total_price_cents: 48000,
  total_paid_cents: 21000,
  requested_on: '2026-12-22',
  recorded_by: 'Dara',
  recorded_at: '2026-12-22T14:05:00+07:00',
}

const routes = [
  { path: '/agreements', name: 'agreements', component: AgreementsPage },
  { path: '/agreements/new', name: 'agreement-new', component: { template: '<div />' } },
  { path: '/agreements/:id', name: 'agreement', component: { template: '<div />' } },
]
const newRouter = () => createRouter({ history: createMemoryHistory(), routes })

// Phones are below 640 px: the menu becomes a bottom sheet.
function screenIs(wide) {
  vi.stubGlobal('matchMedia', (query) => ({ matches: /min-width:\s*640px/.test(query) ? wide : false, media: query, addEventListener() {}, removeEventListener() {} }))
}

let wrapper
let pinia
beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  localStorage.clear()
  Object.values(agreementsApi).forEach((fn) => fn.mockReset())
  templatesApi.list.mockResolvedValue({ versions: [], latestVersion: 1 })
  shopApi.get.mockResolvedValue({})
  paymentsApi.list.mockResolvedValue([])
  useSessionStore().user = { name: 'Dara', role: 'staff', permissions: [] }
  screenIs(true)
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

const gridTracks = (el) => [...el.classList].filter((name) => /^(md|xl):grid-cols-/.test(name)).join(' ')
const mountRow = (agreement, props = {}) =>
  mount(AgreementListRow, { props: { agreement, actionColumn: true, ...props }, attachTo: document.body, global: { plugins: [pinia, createTestI18n(), newRouter()] } })

describe('row menu columns', () => {
  it('widens the action column for "⋯", the same for the header and every row', () => {
    expect(listGridClass(true, true)).not.toMatch(/auto/)
    expect(listGridClass(true, true)).not.toBe(listGridClass(true))
    // Lists that don't ask for it keep their layout.
    expect(listGridClass(true, false)).toBe(listGridClass(true))

    const header = mount(AgreementListHeader, { props: { actionColumn: true, menuColumn: true }, global: { plugins: [createTestI18n()] } })
    expect(gridTracks(header.element)).toBe(listGridClass(true, true))
    header.unmount()
    for (const agreement of [row, unpaid]) {
      wrapper = mountRow(agreement, { menuColumn: true })
      expect(gridTracks(wrapper.element)).toBe(listGridClass(true, true))
      wrapper.unmount()
    }
    wrapper = null
  })

  it('shows "⋯" only where the list asks for it and the agreement allows Buyer cancels', () => {
    wrapper = mountRow(row)
    expect(wrapper.find('[data-row-menu]').exists()).toBe(false)
    wrapper.unmount()
    wrapper = mountRow(unpaid, { menuColumn: true })
    expect(wrapper.find('[data-row-menu]').exists()).toBe(false)
    wrapper.unmount()

    wrapper = mountRow(row, { menuColumn: true })
    const more = wrapper.find('[data-row-menu]')
    expect(more.attributes('aria-label')).toBe('More for AGR-0042')
    expect(more.attributes('aria-haspopup')).toBe('menu')
    // Beside "+ Payment", above the row link, never inside it.
    expect(more.element.closest('a')).toBeNull()
    expect(more.element.parentElement.classList).toContain('z-[2]')
    expect(more.element.parentElement.querySelector('button[aria-label="Record a payment for AGR-0042"]')).not.toBeNull()
  })

  it('keeps an empty slot where other rows have "⋯", so "+ Payment" lines up (md and up)', () => {
    wrapper = mountRow(unpaid, { menuColumn: true })
    const spacer = wrapper.find('[data-row-menu-spacer]')
    expect(spacer.classes()).toEqual(expect.arrayContaining(['hidden', 'md:block', 'w-9']))
    expect(spacer.attributes('aria-hidden')).toBe('true')
    wrapper.unmount()
    // Lists without "⋯" are unchanged.
    wrapper = mountRow(unpaid)
    expect(wrapper.find('[data-row-menu-spacer]').exists()).toBe(false)
  })
})

describe('row menu', () => {
  it('opens a menu under "⋯" with the agreement and Buyer cancels, keyboard included', async () => {
    wrapper = mountRow(row, { menuColumn: true })
    await wrapper.find('[data-row-menu]').trigger('click')
    await nextTick()

    const panel = document.querySelector('[data-row-menu-panel]')
    expect(panel.parentElement).toBe(document.body)
    expect(panel.getAttribute('role')).toBe('menu')
    const items = [...panel.querySelectorAll('[role="menuitem"]')]
    expect(items).toHaveLength(2)
    expect(items[0].textContent.trim()).toBe('Open agreement')
    expect([...items[1].querySelectorAll('span span')].map((span) => span.textContent)).toEqual([
      'Buyer cancels…',
      "Close it at the buyer's request and send the cancellation letter",
    ])
    expect(items[0].getAttribute('href')).toBe('/agreements/a1')
    expect(document.activeElement).toBe(items[0])
    expect(wrapper.find('[data-row-menu]').attributes('aria-expanded')).toBe('true')

    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe(items[1])
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(document.querySelector('[data-row-menu-panel]')).toBeNull()
    expect(document.activeElement).toBe(wrapper.find('[data-row-menu]').element)

    await wrapper.find('[data-row-menu]').trigger('click')
    await nextTick()
    document.querySelectorAll('[data-row-menu-panel] [role="menuitem"]')[1].click()
    await flushPromises()
    expect(wrapper.emitted('buyer-cancel')[0][0]).toMatchObject({ id: 'a1' })
    expect(document.querySelector('[data-row-menu-panel]')).toBeNull()
  })

  it('closes when you click elsewhere', async () => {
    wrapper = mountRow(row, { menuColumn: true })
    await wrapper.find('[data-row-menu]').trigger('click')
    await nextTick()
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    await nextTick()
    expect(document.querySelector('[data-row-menu-panel]')).toBeNull()
  })

  it('is a bottom sheet on phones', async () => {
    screenIs(false)
    wrapper = mountRow(row, { menuColumn: true })
    await wrapper.find('[data-row-menu]').trigger('click')
    await flushPromises()

    expect(document.querySelector('[data-row-menu-panel]')).toBeNull()
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog.textContent).toContain('AGR-0042 · Sokha Chan')
    const sheet = document.querySelector('[data-row-menu-sheet]')
    expect(sheet.textContent).toContain('Open agreement')
    ;[...sheet.querySelectorAll('button')].find((button) => button.textContent.includes('Buyer cancels')).click()
    await flushPromises()
    expect(wrapper.emitted('buyer-cancel')[0][0]).toMatchObject({ id: 'a1' })
    expect(document.querySelector('[data-row-menu-sheet]')).toBeNull()
  })
})

describe('agreements list: buyer cancels', () => {
  async function openList() {
    const router = newRouter()
    await router.push('/agreements')
    await router.isReady()
    wrapper = mount(AgreementsPage, {
      attachTo: document.body,
      global: { plugins: [pinia, router, createTestI18n()], stubs: { AgreementsDashboard: true, BlankTemplateDialog: true, ScheduleDialog: true, PaymentDialogs: true } },
    })
    await flushPromises()
  }

  it('offers "⋯" on rows with payments, cancels, shows the letter and reloads the list', async () => {
    agreementsApi.list.mockResolvedValueOnce({ items: [apiRow(), apiRow({ id: 'a2', number: 'AGR-0043', payment_count: 0, can: { record_payment: true } })], page: 1, lastPage: 1, total: 2 })
    agreementsApi.list.mockResolvedValue({ items: [apiRow({ id: 'a2', number: 'AGR-0043', payment_count: 0, can: { record_payment: true } })], page: 1, lastPage: 1, total: 1 })
    agreementsApi.summary.mockResolvedValue({ counts: { all: 2, active: 2 }, attention: { total: 0 } })
    agreementsApi.transition.mockResolvedValue(apiRow({ status: 'cancelled', close_reason: 'buyer_request', closed_on: '2026-12-22', can: {}, buyer_cancellation: letter }))
    await openList()

    const menus = wrapper.findAll('[data-row-menu]')
    expect(menus).toHaveLength(1)
    // Every row keeps the wider column, so they line up.
    wrapper.findAll('li').forEach((li) => expect(gridTracks(li.element)).toBe(listGridClass(true, true)))

    await menus[0].trigger('click')
    await nextTick()
    document.querySelectorAll('[data-row-menu-panel] [role="menuitem"]')[1].click()
    await flushPromises()
    expect(document.body.textContent).toContain('Buyer cancels AGR-0042?')
    expect(document.querySelector('[data-letter-preview]').textContent).toContain('Sokha Chan')

    document.querySelector('#lifecycle-form input[type="checkbox"]').click()
    await nextTick()
    document.getElementById('lifecycle-form').dispatchEvent(new Event('submit'))
    await flushPromises()

    expect(agreementsApi.transition).toHaveBeenCalledWith('a1', 'buyer-cancel', expect.objectContaining({ confirm: true, note: null }))
    expect(document.querySelector('[data-cancellation-letter-dialog]').textContent).toContain('ថ្ងៃស្នើសុំលុបចោល')
    expect(document.body.textContent).toContain("AGR-0042 is now Cancelled (buyer's request). $210.00 kept · payments locked.")
    // The list reloads: the agreement has moved to Closed.
    expect(agreementsApi.list).toHaveBeenCalledTimes(2)
    expect(wrapper.findAll('li').map((li) => li.text())).toEqual([expect.stringContaining('AGR-0043')])
    expect(wrapper.find('[data-row-menu]').exists()).toBe(false)
  })

  it('keeps the old layout when no row can be cancelled by the buyer', async () => {
    agreementsApi.list.mockResolvedValue({ items: [apiRow({ payment_count: 0, can: { record_payment: true } })], page: 1, lastPage: 1, total: 1 })
    agreementsApi.summary.mockResolvedValue({ counts: { all: 1, active: 1 }, attention: { total: 0 } })
    await openList()
    expect(wrapper.find('[data-row-menu]').exists()).toBe(false)
    expect(gridTracks(wrapper.find('li').element)).toBe(listGridClass(true))
  })
})
