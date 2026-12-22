import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'

// Phase 8 (plan §5.6): the agreements list opens filtered from `?status=` and `?attention=`
// (links from Today, bookmarks), and behaves as before without them.

const agreementsApi = vi.hoisted(() => ({ list: vi.fn(), summary: vi.fn() }))
const templatesApi = vi.hoisted(() => ({ list: vi.fn() }))
const shopApi = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ agreementsApi, templatesApi, shopApi, paymentsApi: {} }))

const { default: AgreementsPage } = await import('../../../src/features/agreements/AgreementsPage.vue')
const { useAgreementsStore } = await import('../../../src/stores/agreementsStore')

let wrapper
let router
beforeEach(() => {
  setActivePinia(createPinia())
  agreementsApi.list.mockResolvedValue({ items: [], nextCursor: null })
  agreementsApi.summary.mockResolvedValue({ counts: { all: 3 }, attention: { total: 0 } })
  templatesApi.list.mockResolvedValue({ versions: [], latestVersion: 1 })
  shopApi.get.mockResolvedValue({})
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  agreementsApi.list.mockReset()
  agreementsApi.summary.mockReset()
})

async function open(path, pinia = createPinia()) {
  setActivePinia(pinia)
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/agreements', name: 'agreements', component: AgreementsPage },
      { path: '/agreements/new', name: 'agreement-new', component: { template: '<div />' } },
      { path: '/agreements/:id', name: 'agreement', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  await router.isReady()
  wrapper = mount(AgreementsPage, {
    global: {
      plugins: [pinia, router, createTestI18n()],
      stubs: { AgreementsDashboard: true, BlankTemplateDialog: true, ScheduleDialog: true, PaymentDialogs: true },
    },
  })
  await flushPromises()
}

describe('agreements list: filters from the link', () => {
  it('opens on the attention filter from ?attention=, sorted by next payment for payment flags', async () => {
    await open('/agreements?attention=payment_late')
    expect(agreementsApi.list).toHaveBeenCalledTimes(1)
    expect(agreementsApi.list).toHaveBeenCalledWith(expect.objectContaining({ status: 'all', attention: 'payment_late', sort: 'next_payment' }))
  })

  it('opens on the tab from ?status=', async () => {
    await open('/agreements?status=paid')
    expect(agreementsApi.list).toHaveBeenCalledWith(expect.objectContaining({ status: 'paid', attention: '' }))
  })

  it('ignores values it does not know, and keeps the last filters without a query', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    Object.assign(useAgreementsStore().list, { tab: 'active', attention: '', sort: 'remaining' })
    await open('/agreements?status=nope&attention=<x>', pinia)
    expect(agreementsApi.list).toHaveBeenCalledWith(expect.objectContaining({ status: 'active', attention: '', sort: 'remaining' }))
  })

  it('opens on the page it was left on, but a link starts at page 1', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    Object.assign(useAgreementsStore().list, { tab: 'active', page: 3 })
    await open('/agreements', pinia)
    expect(agreementsApi.list).toHaveBeenCalledWith(expect.objectContaining({ status: 'active', page: 3 }))

    wrapper.unmount()
    agreementsApi.list.mockClear()
    const linked = createPinia()
    setActivePinia(linked)
    Object.assign(useAgreementsStore().list, { tab: 'active', page: 3 })
    await open('/agreements?status=paid', linked)
    expect(agreementsApi.list).toHaveBeenCalledWith(expect.objectContaining({ status: 'paid', page: 1 }))
  })

  it('pages with the pager, and a new tab or sort starts again at page 1', async () => {
    agreementsApi.list.mockResolvedValue({
      items: [{ id: 'a1', number: 'AGR-0001', status: 'active', lock_version: 1, missing_fields: [], editable_fields: [], can: {} }],
      nextCursor: null,
      page: 1,
      lastPage: 3,
      total: 45,
      perPage: 20,
      from: 1,
      to: 20,
    })
    await open('/agreements')
    expect(wrapper.text()).toContain('Showing 1–20 of 45')

    await wrapper.find('button[aria-label="Page 2"]').trigger('click')
    await flushPromises()
    expect(agreementsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }))

    await wrapper.find('select').setValue('paid')
    await flushPromises()
    expect(agreementsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'paid', page: 1 }))

    const tab = wrapper.findAll('[role="tab"]').find((button) => button.text().startsWith('Active'))
    await tab.trigger('click')
    await flushPromises()
    expect(agreementsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'active', page: 1 }))
  })

  it('drops the query once the filters change on the page', async () => {
    await open('/agreements?attention=payment_late')
    const tab = wrapper.findAll('[role="tab"]').find((button) => button.text().startsWith('Draft'))
    await tab.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({})
    expect(agreementsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'draft' }))
  })
})
