import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'
import { pageItems } from '../../../src/lib/pagination'
import Pagination from '../../../src/components/ui/Pagination.vue'

const customersApi = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ customersApi }))

describe('pageItems', () => {
  it('lists every page when there are few', () => {
    expect(pageItems(1, 1)).toEqual([1])
    expect(pageItems(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('keeps 7 slots, with gaps that stand for two or more pages', () => {
    expect(pageItems(1, 10)).toEqual([1, 2, 3, 4, 5, 'gap', 10])
    expect(pageItems(4, 10)).toEqual([1, 2, 3, 4, 5, 'gap', 10])
    expect(pageItems(5, 10)).toEqual([1, 'gap', 4, 5, 6, 'gap', 10])
    expect(pageItems(6, 10)).toEqual([1, 'gap', 5, 6, 7, 'gap', 10])
    expect(pageItems(7, 10)).toEqual([1, 'gap', 6, 7, 8, 9, 10])
    expect(pageItems(10, 10)).toEqual([1, 'gap', 6, 7, 8, 9, 10])
    expect(pageItems(5, 8)).toEqual([1, 'gap', 4, 5, 6, 7, 8])
    for (let last = 8; last <= 30; last++) {
      for (let page = 1; page <= last; page++) expect(pageItems(page, last)).toHaveLength(7)
    }
  })

  it('copes with a page out of range', () => {
    expect(pageItems(0, 3)).toEqual([1, 2, 3])
    expect(pageItems(9, 0)).toEqual([1])
  })
})

describe('Pagination', () => {
  const mountPager = (props) => mount(Pagination, { props: { page: 1, lastPage: 3, total: 45, from: 1, to: 20, ...props }, global: { plugins: [createTestI18n()] } })

  it('is hidden when everything fits on one page', () => {
    expect(mountPager({ lastPage: 1, total: 12, to: 12 }).find('nav').exists()).toBe(false)
  })

  it('shows the range and marks the current page', () => {
    const wrapper = mountPager({ page: 2, from: 21, to: 40 })
    expect(wrapper.find('nav').attributes('aria-label')).toBe('Pages')
    expect(wrapper.text()).toContain('Showing 21–40 of 45')
    expect(wrapper.text()).toContain('Page 2 of 3')
    expect(wrapper.find('[aria-current="page"]').text()).toBe('2')
  })

  it('asks for the page clicked, the previous or the next one', async () => {
    const wrapper = mountPager({ page: 2 })
    await wrapper.find('button[aria-label="Page 3"]').trigger('click')
    await wrapper.find('button[aria-label="Previous"]').trigger('click')
    await wrapper.find('button[aria-label="Next"]').trigger('click')
    await wrapper.find('button[aria-label="Page 2"]').trigger('click')
    expect(wrapper.emitted('change')).toEqual([[3], [1], [3]])
  })

  it('cannot go before the first page or past the last', () => {
    expect(mountPager({ page: 1 }).find('button[aria-label="Previous"]').attributes('disabled')).toBeDefined()
    expect(mountPager({ page: 3 }).find('button[aria-label="Next"]').attributes('disabled')).toBeDefined()
  })

  it('waits while a page loads', async () => {
    const wrapper = mountPager({ page: 2, busy: true })
    expect(wrapper.find('button[aria-label="Next"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('button[aria-label="Page 3"]').attributes('disabled')).toBeDefined()
    await wrapper.find('button[aria-label="Page 3"]').trigger('click')
    expect(wrapper.emitted('change')).toBeUndefined()
  })

  it('speaks Khmer', () => {
    const wrapper = mount(Pagination, { props: { page: 1, lastPage: 2, total: 30, from: 1, to: 20 }, global: { plugins: [createTestI18n('km')] } })
    expect(wrapper.text()).toContain('បង្ហាញ 1–20 នៃ 30')
  })
})

describe('customers list pages', () => {
  let wrapper
  const customer = (n) => ({ phone_key: `01200000${n}`, name: `Buyer ${n}`, phone: `012 000 00${n}`, agreements_count: 1, receipts_count: 0, owed_cents: 0, last_seen_at: '2026-12-10T10:00:00+07:00' })
  const result = (page, extra = {}) => ({ items: [customer(page)], nextCursor: null, page, lastPage: 3, total: 65, perPage: 30, from: (page - 1) * 30 + 1, to: Math.min(page * 30, 65), ...extra })

  async function openCustomers() {
    const { default: CustomersPage } = await import('../../../src/features/customers/CustomersPage.vue')
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/customers', name: 'customers', component: CustomersPage },
        { path: '/customers/:phone', name: 'customer', component: { template: '<div />' } },
      ],
    })
    await router.push('/customers')
    await router.isReady()
    wrapper = mount(CustomersPage, { global: { plugins: [router, createTestI18n()] } })
    await flushPromises()
  }

  beforeEach(() => {
    customersApi.list.mockReset()
  })
  afterEach(() => {
    wrapper?.unmount()
    wrapper = null
  })

  it('loads numbered pages, and opens again on the page it was left on', async () => {
    customersApi.list.mockImplementation(({ page }) => Promise.resolve(result(page)))
    await openCustomers()
    expect(customersApi.list).toHaveBeenLastCalledWith({ search: '', page: 1, perPage: 30 })
    expect(wrapper.text()).toContain('Showing 1–30 of 65')

    await wrapper.find('button[aria-label="Page 3"]').trigger('click')
    await flushPromises()
    expect(customersApi.list).toHaveBeenLastCalledWith({ search: '', page: 3, perPage: 30 })
    expect(wrapper.text()).toContain('Buyer 3')
    expect(wrapper.text()).toContain('Showing 61–65 of 65')

    wrapper.unmount()
    await openCustomers()
    expect(customersApi.list).toHaveBeenLastCalledWith({ search: '', page: 3, perPage: 30 })
  })

  it('starts a new search at page 1', async () => {
    customersApi.list.mockImplementation(({ page }) => Promise.resolve(result(page)))
    await openCustomers()
    vi.useFakeTimers()
    try {
      await wrapper.find('input[type="search"]').setValue('sok')
      await vi.advanceTimersByTimeAsync(300)
      expect(customersApi.list).toHaveBeenLastCalledWith({ search: 'sok', page: 1, perPage: 30 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the rows when a page fails, and retries that page', async () => {
    customersApi.list.mockImplementation(({ page }) => Promise.resolve(result(page)))
    await openCustomers()
    customersApi.list.mockRejectedValueOnce(new Error('offline'))
    await wrapper.find('button[aria-label="Page 2"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="alert"]').text()).toContain("Couldn't load this page.")
    expect(wrapper.text()).toContain('Buyer')
    await wrapper.find('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(customersApi.list).toHaveBeenLastCalledWith({ search: expect.any(String), page: 2, perPage: 30 })
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })
})
