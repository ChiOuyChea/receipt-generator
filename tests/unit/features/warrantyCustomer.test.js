import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'

// The customer page's warranty card (plan-warranty.md §3.6, W4).

const customersApi = vi.hoisted(() => ({ get: vi.fn() }))
const shopApi = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ customersApi, shopApi, paymentsApi: {}, agreementsApi: {} }))

const { default: CustomerDetailPage } = await import('../../../src/features/customers/CustomerDetailPage.vue')

const router = () =>
  createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/a/:id', name: 'agreement', component: { template: '<div />' } },
      { path: '/o/:id', name: 'order', component: { template: '<div />' } },
      { path: '/c', name: 'customers', component: { template: '<div />' } },
      { path: '/n', name: 'agreement-new', component: { template: '<div />' } },
    ],
  })

const warranty = (name, number, endsOn, value = 6, unit = 'month', quantity = 1) => ({
  receipt_id: `r-${number}`,
  receipt_number: number,
  issued_on: '2026-01-01',
  name,
  quantity,
  warranty_value: value,
  warranty_unit: unit,
  warranty_ends_on: endsOn,
})

function customer(warranties) {
  return {
    phone_key: '012345678',
    phone: '012 345 678',
    name: 'Sokha',
    names: ['Sokha'],
    owed_cents: 0,
    paid_cents: 0,
    agreements_count: 0,
    active_count: 0,
    receipts_count: 3,
    receipts_total_cents: 70000,
    agreements: [],
    receipts: [],
    ...(warranties === undefined ? {} : { warranties }),
  }
}

let wrapper
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  vi.useRealTimers()
})

async function mountPage(data, locale = 'en') {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 11, 13, 10))
  customersApi.get.mockResolvedValue(data)
  shopApi.get.mockResolvedValue({ khr_rate: 4100 })
  const pinia = createPinia()
  setActivePinia(pinia)
  wrapper = mount(CustomerDetailPage, { props: { phone: '012345678' }, attachTo: document.body, global: { plugins: [pinia, createTestI18n(locale), router()] } })
  await flushPromises()
  await nextTick()
}

const card = () => document.querySelector('[data-customer-warranties]')
// Each row as "name | receipt · length | badge".
const rows = (list) =>
  [...list.querySelectorAll('li')].map((row) =>
    [...row.querySelectorAll('span.block, a.block'), row.querySelector(':scope > span:last-child')].map((node) => node.textContent.replace(/\s+/g, ' ').trim()).join(' | '),
  )

describe('customer receipts', () => {
  it('links each one, and each warranty, to its order, with its status', async () => {
    const receipt = (id, status, service = 'jalat') => ({ id, receipt_number: `N-${id}`, issued_on: '2026-12-01', customer_name: 'Sokha', final_total_cents: 1000, status, delivery_service: service })
    await mountPage({ ...customer([warranty('Case', 'R-1', '2027-01-01')]), receipts: [receipt('a', 'open'), receipt('b', 'open', 'pickup'), receipt('c', 'cancelled')] })
    const rows = [...document.querySelectorAll('[data-customer-receipt]')]
    expect(rows.map((row) => row.querySelector('a').getAttribute('href'))).toEqual(['/o/a', '/o/b', '/o/c'])
    expect(rows.map((row) => row.querySelector('[data-order-status]').textContent.trim())).toEqual(['To deliver', 'Ready for pickup', 'Cancelled'])
    expect(rows.map((row) => Boolean(row.querySelector('.line-through')))).toEqual([false, false, true])
    expect(card().querySelector('a').getAttribute('href')).toBe('/o/r-R-1')
  })
})

describe('customer warranties', () => {
  it('lists the running ones soonest to end first, with the ended ones folded away', async () => {
    await mountPage(customer([
      warranty('iPhone 13 128GB', 'R-004', '2027-06-13'),
      warranty('AirPods Pro', 'R-011', '2027-02-05', 1, 'year', 2),
      warranty('Charger', 'R-002', '2026-12-13', 7, 'day'),
      warranty('Old phone', 'R-001', '2026-03-01', 3),
      warranty('Old case', 'R-000', '2026-11-30', 1),
    ]))

    const [running, ended] = card().querySelectorAll('ul')
    expect(card().querySelector('h2').textContent).toBe('Warranties')
    expect(rows(running)).toEqual([
      'Charger | R-002 · 7 days | Until 13-12-2026 · Ends today',
      'AirPods Pro × 2 | R-011 · 1 year | Until 05-02-2027 · 54 days left',
      'iPhone 13 128GB | R-004 · 6 months | Until 13-06-2027 · 182 days left',
    ])

    const toggle = [...card().querySelectorAll('button')].find((node) => node.textContent.includes('Show ended'))
    expect(toggle.textContent.trim()).toBe('Show ended (2)')
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(ended.style.display).toBe('none')

    toggle.click()
    await nextTick()
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(toggle.textContent.trim()).toBe('Hide ended')
    expect(ended.style.display).toBe('')
    expect(rows(ended)).toEqual(['Old case | R-000 · 1 month | Ended · 30-11-2026', 'Old phone | R-001 · 3 months | Ended · 01-03-2026'])
  })

  // Review of W4: two lines of one receipt with the same name and length shared a list key, so a
  // quiet refresh (after a payment) could patch the wrong row.
  it('gives each row its own key, even for the same product twice on one receipt', async () => {
    await mountPage(customer([
      warranty('Phone case', 'R-004', '2027-01-13', 1, 'month', 1),
      warranty('Phone case', 'R-004', '2027-01-13', 1, 'month', 3),
      warranty('Phone case', 'R-001', '2026-03-01', 1, 'month', 1),
      warranty('Phone case', 'R-001', '2026-03-01', 1, 'month', 1),
    ]))

    expect(rows(card().querySelector('ul'))).toEqual([
      'Phone case | R-004 · 1 month | Until 13-01-2027 · 31 days left',
      'Phone case × 3 | R-004 · 1 month | Until 13-01-2027 · 31 days left',
    ])
    const { active, ended } = wrapper.vm.warranties
    const keys = [...active, ...ended].map((row) => row.key)
    expect(keys).toHaveLength(4)
    expect(new Set(keys).size).toBe(4)
  })

  it('says when none is running', async () => {
    await mountPage(customer([warranty('Old phone', 'R-001', '2026-03-01')]))
    expect(card().textContent).toContain('No warranty is running now.')
    expect(card().textContent).toContain('Show ended (1)')
  })

  it('has no card for a customer without warranties, or from a server without them', async () => {
    await mountPage(customer([]))
    expect(card()).toBeNull()
    wrapper.unmount()

    await mountPage(customer(undefined))
    expect(card()).toBeNull()
    expect(document.body.textContent).toContain('Sokha')
  })

  it('reads in Khmer', async () => {
    await mountPage(customer([warranty('iPhone 13', 'R-004', '2027-06-13')]), 'km')
    expect(card().querySelector('h2').textContent).toBe('ការធានា')
    expect(rows(card().querySelector('ul'))).toEqual(['iPhone 13 | R-004 · 6 ខែ | រហូតដល់ 13-06-2027 · នៅសល់ 182 ថ្ងៃ'])
  })
})
