import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { AxiosError } from 'axios'
import { createPinia, setActivePinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'

// Order Histories with the API on: what is asked of the server, orders waiting to sync, and who
// may delete.

vi.mock('../../../src/config', () => ({ API_ENABLED: true }))
const receiptsApi = vi.hoisted(() => ({ orders: vi.fn(), get: vi.fn(), create: vi.fn(), setStatus: vi.fn(), remove: vi.fn(), restore: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ receiptsApi }))

const OUTBOX_KEY = 'receipt-pdf-creation-outbox-v1'
const row = (id, extra = {}) => ({
  id, receipt_number: `N-${id}`, issued_on: '2026-12-20', template_type: 'standard', customer_name: 'Sokha', phone: '012 345 678', delivery_address: 'PP',
  delivery_service: 'jalat', delivery_service_custom: '', notes: '', delivery_fee_cents: 0, discount_cents: 0, fixed_total_cents: null, subtotal_cents: 1000,
  total_quantity: 1, final_total_cents: 1000, origin: 'app', status: 'open', status_changed_at: null, status_changed_by: null, agreement_id: null,
  created_at: '2026-12-20T03:00:00Z', created_by: { id: 1, name: 'Chi' }, items: [{ name: 'Case', quantity: 1, unit_price_cents: 1000 }], ...extra,
})
const page = (items, extra = {}) => ({ items, page: 1, lastPage: 1, total: items.length, from: 1, to: items.length, orders: items.length, totalCents: 1000 * items.length, counts: { all: items.length, to_deliver: items.length, ready_for_pickup: 0, completed: 0, cancelled: 0 }, ...extra })
const waiting = (id) => ({
  payload: { id },
  entry: { id, receiptNumber: `N-${id}`, issuedOn: '2026-12-20', createdAt: '2026-12-20T04:00:00Z', templateType: 'standard', status: 'open', products: [{ id: 'l', name: 'Case', quantity: '1', unitPrice: '10' }], customerInfo: { customerName: 'Offline', phoneNumber: '', deliveryService: 'jalat' }, totals: { subtotal: 10, deliveryFee: 0, discount: 0, finalTotal: 10 } },
  queuedAt: '2026-12-20T04:00:00Z',
})

let wrapper
let router
beforeEach(() => {
  vi.resetModules()
  Object.values(receiptsApi).forEach((fn) => fn.mockReset())
  receiptsApi.orders.mockResolvedValue(page([row('a')]))
})
afterEach(() => wrapper?.unmount())

async function open(path, { permissions = [], outbox = [] } = {}) {
  localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox))
  const pinia = createPinia()
  setActivePinia(pinia)
  const { default: OrdersPage } = await import('../../../src/features/orders/OrdersPage.vue')
  const { default: OrderDetailPage } = await import('../../../src/features/orders/OrderDetailPage.vue')
  const { useSessionStore } = await import('../../../src/stores/sessionStore')
  const session = useSessionStore()
  session.can = (permission) => permissions.includes(permission)
  const empty = { template: '<div />' }
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/orders', name: 'orders', component: OrdersPage },
      { path: '/orders/:id', name: 'order', component: OrderDetailPage, props: true },
      { path: '/receipts', name: 'receipts', component: empty },
      { path: '/customers/:phone', name: 'customer', component: empty },
      { path: '/agreements/:id', name: 'agreement', component: empty },
    ],
  })
  await router.push(path)
  wrapper = mount({ template: '<RouterView />' }, { global: { plugins: [pinia, createTestI18n(), router] }, attachTo: document.body })
  await flushPromises()
  await flushPromises()
}

describe('Order Histories with the API on', () => {
  it('asks the server for the tab, filters and page', async () => {
    await open('/orders')
    expect(receiptsApi.orders).toHaveBeenLastCalledWith({ search: '', status: 'all', service: '', from: '', to: '', page: 1, perPage: 20 })
    await wrapper.findAll('[role="tab"]')[2].trigger('click')
    await wrapper.get('[data-order-service]').setValue('pickup')
    await flushPromises()
    expect(receiptsApi.orders).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'ready_for_pickup', service: 'pickup', page: 1 }))
  })

  it('keeps a slower, older answer from replacing a newer one', async () => {
    await open('/orders')
    let answerOld
    receiptsApi.orders.mockImplementationOnce(() => new Promise((resolve) => (answerOld = resolve)))
    receiptsApi.orders.mockResolvedValueOnce(page([row('new')]))
    await wrapper.findAll('[role="tab"]')[1].trigger('click')
    await wrapper.findAll('[role="tab"]')[3].trigger('click')
    await flushPromises()
    answerOld(page([row('old')]))
    await flushPromises()
    expect(wrapper.findAll('[data-order]').map((node) => node.attributes('data-order'))).toEqual(['new'])
  })

  it('says who made each order', async () => {
    await open('/orders')
    expect(wrapper.get('[data-order="a"]').text()).toContain('by Chi')
  })

  it('offers a retry when the list fails, still showing what waits on this device', async () => {
    receiptsApi.orders.mockRejectedValue(new AxiosError('Network Error'))
    await open('/orders', { outbox: [waiting('q')] })
    expect(wrapper.get('[data-pending-orders]').text()).toContain('1 order waiting to sync')
    expect(wrapper.find('[data-order="q"] [data-order-complete]').exists()).toBe(false)
    receiptsApi.orders.mockResolvedValue(page([row('a')]))
    await wrapper.get('[data-order-retry]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-order="a"]').exists()).toBe(true)
  })

  it('syncs what waits, then lists it', async () => {
    await open('/orders', { outbox: [waiting('q')] })
    receiptsApi.create.mockResolvedValue(row('q'))
    receiptsApi.orders.mockResolvedValue(page([row('q'), row('a')]))
    await wrapper.get('[data-sync-now]').trigger('click')
    await flushPromises()
    await flushPromises()
    expect(wrapper.find('[data-pending-orders]').exists()).toBe(false)
    expect(wrapper.find('[data-order="q"]').exists()).toBe(true)
  })
})

describe("an order's page with the API on", () => {
  it('links to the customer and agreement, and says who changed the status', async () => {
    receiptsApi.get.mockResolvedValue(row('a', { agreement_id: 'ag1', status: 'completed', status_changed_at: '2026-12-21T03:00:00Z', status_changed_by: { id: 2, name: 'Dara' } }))
    await open('/orders/a')
    expect(wrapper.get('[data-order-customer]').attributes('href')).toBe('/customers/012345678')
    expect(wrapper.get('[data-order-agreement]').attributes('href')).toBe('/agreements/ag1')
    expect(wrapper.get('[data-status-change]').text()).toContain('Changed by Dara')
  })

  it('lets staff change the status but not delete', async () => {
    receiptsApi.get.mockResolvedValue(row('a'))
    await open('/orders/a')
    expect(wrapper.find('[data-order-delete]').exists()).toBe(false)
    receiptsApi.setStatus.mockResolvedValue(row('a', { status: 'completed' }))
    await wrapper.get('[data-order-complete]').trigger('click')
    await flushPromises()
    expect(receiptsApi.setStatus).toHaveBeenCalledWith('a', 'completed')
    expect(wrapper.get('[data-order-status]').text()).toBe('Completed')
  })

  it('keeps the status when the server refuses', async () => {
    receiptsApi.get.mockResolvedValue(row('a'))
    receiptsApi.setStatus.mockRejectedValue(new AxiosError('Network Error'))
    await open('/orders/a')
    await wrapper.get('[data-order-complete]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-order-status]').text()).toBe('To deliver')
    expect(wrapper.get('[data-order-complete]').attributes('disabled')).toBeUndefined()
  })

  it('deletes as the owner', async () => {
    receiptsApi.get.mockResolvedValue(row('a'))
    receiptsApi.remove.mockResolvedValue({})
    await open('/orders/a', { permissions: ['records.delete'] })
    await wrapper.get('[data-order-delete]').trigger('click')
    await flushPromises()
    expect(receiptsApi.remove).toHaveBeenCalledWith('a')
    expect(router.currentRoute.value.name).toBe('orders')

    // Undo puts it back, and the list reads itself again.
    const { useToast } = await import('../../../src/composables/useToast')
    const calls = receiptsApi.orders.mock.calls.length
    receiptsApi.restore.mockResolvedValue(row('a'))
    useToast().toast.value.action.onClick()
    await flushPromises()
    expect(receiptsApi.restore).toHaveBeenCalledWith('a')
    expect(receiptsApi.orders.mock.calls.length).toBe(calls + 1)
  })

  it('stays when the server refuses to delete it', async () => {
    receiptsApi.get.mockResolvedValue(row('a'))
    receiptsApi.remove.mockRejectedValue(new AxiosError('Network Error'))
    await open('/orders/a', { permissions: ['records.delete'] })
    await wrapper.get('[data-order-delete]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('order')
  })

  it('shows an order waiting to sync without asking the server, and asks before dropping it', async () => {
    await open('/orders/q', { outbox: [waiting('q')] })
    expect(receiptsApi.get).not.toHaveBeenCalled()
    expect(wrapper.find('[data-order-complete]').exists()).toBe(false)
    await wrapper.get('[data-order-delete]').trigger('click')
    expect(JSON.parse(localStorage.getItem(OUTBOX_KEY))).toHaveLength(1)
    document.querySelector('[role="dialog"] .bg-rose-600').click()
    await flushPromises()
    expect(JSON.parse(localStorage.getItem(OUTBOX_KEY)) ?? []).toHaveLength(0)
    expect(receiptsApi.remove).not.toHaveBeenCalled()
    expect(router.currentRoute.value.name).toBe('orders')
  })
})
