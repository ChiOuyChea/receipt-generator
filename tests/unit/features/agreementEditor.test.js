import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { AxiosError } from 'axios'
import { createTestI18n } from '../../helpers'

const agreementsApi = vi.hoisted(() => ({ create: vi.fn(), update: vi.fn(), get: vi.fn() }))
const shopApi = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ agreementsApi, shopApi }))

const { useAgreementEditor } = await import('../../../src/features/agreements/useAgreementEditor')
const { useBusinessInfoStore } = await import('../../../src/stores/businessInfoStore')

function apiAgreement(overrides = {}) {
  return {
    id: 'a1',
    number: 'AGR-0001',
    status: 'draft',
    template_version: 1,
    title: '',
    title_is_custom: false,
    model: '',
    total_price_cents: null,
    buyer_name: '',
    buyer_phone: '',
    seller_name: 'ChiOuy',
    seller_phone: '017 685 141',
    delivery_days: 7,
    internal_note: '',
    approved_on: null,
    lock_version: 1,
    missing_fields: [],
    editable_fields: ['title', 'title_is_custom', 'model', 'total_price', 'buyer_name', 'buyer_phone', 'seller_name', 'seller_phone', 'delivery_days', 'internal_note'],
    can: {},
    updated_by: null,
    ...overrides,
  }
}

const httpError = (status, data) => new AxiosError(`HTTP ${status}`, 'ERR', {}, null, { status, data, headers: {}, config: {} })

let editor
let created
let wrapper

function mountEditor(options = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useBusinessInfoStore().applyServer({ shopName: 'ChiOuy', shopAddress: '', shopPhone: '017 685 141', logoDataUrl: null })
  created = vi.fn()
  wrapper = mount(
    defineComponent({
      setup() {
        editor = useAgreementEditor({ onCreated: created, ...options })
        return () => h('div')
      },
    }),
    { global: { plugins: [pinia, createTestI18n()] } },
  )
}

async function settle(ms = 900) {
  await vi.advanceTimersByTimeAsync(ms)
  await nextTick()
}

beforeEach(() => {
  vi.useFakeTimers()
  Object.values(agreementsApi).forEach((fn) => fn.mockReset())
  shopApi.get.mockResolvedValue({ default_delivery_days: 10 })
})

afterEach(() => {
  wrapper?.unmount()
  vi.useRealTimers()
})

describe('agreement editor', () => {
  it('starts from the shop seller and default delivery days, and saves nothing until something is typed', async () => {
    mountEditor()
    await settle()

    expect(editor.form).toMatchObject({ sellerName: 'ChiOuy', sellerPhone: '017 685 141', deliveryDays: 10 })
    expect(agreementsApi.create).not.toHaveBeenCalled()
  })

  it('creates the draft once, on the first meaningful input, with its own id', async () => {
    agreementsApi.create.mockImplementation(async (payload) => apiAgreement({ id: payload.id, model: payload.model, title: payload.model }))
    mountEditor()
    await settle()

    editor.form.model = 'Galaxy S26'
    await settle()

    expect(agreementsApi.create).toHaveBeenCalledTimes(1)
    const payload = agreementsApi.create.mock.calls[0][0]
    expect(payload).toMatchObject({ model: 'Galaxy S26', title: 'Galaxy S26', title_is_custom: false, delivery_days: 10, seller_name: 'ChiOuy' })
    expect(payload.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(created).toHaveBeenCalledWith(expect.objectContaining({ number: 'AGR-0001' }))
    expect(editor.saveState.value).toBe('saved')
  })

  it('keeps the title in step with the model until the title is edited', async () => {
    mountEditor()
    editor.form.model = 'A'
    await nextTick()
    expect(editor.form.title).toBe('A')

    editor.setTitle('Special')
    editor.form.model = 'B'
    await nextTick()
    expect(editor.form.title).toBe('Special')

    editor.linkTitleToModel()
    expect(editor.form.title).toBe('B')
  })

  it('updates with the lock version it loaded, then the new one', async () => {
    agreementsApi.get.mockResolvedValue(apiAgreement({ model: 'A', title: 'A' }))
    agreementsApi.update.mockImplementation(async (id, payload) => apiAgreement({ model: payload.model, title: payload.model, lock_version: payload.lock_version + 1 }))
    mountEditor({ id: 'a1' })
    await editor.load()

    editor.form.model = 'B'
    await settle()
    editor.form.model = 'C'
    await settle()

    expect(agreementsApi.update.mock.calls.map(([, payload]) => payload.lock_version)).toEqual([1, 2])
    expect(agreementsApi.update.mock.calls[1][1].model).toBe('C')
  })

  it('stops autosaving on a conflict and offers the server version', async () => {
    agreementsApi.get.mockResolvedValue(apiAgreement({ model: 'A' }))
    agreementsApi.update.mockRejectedValue(
      httpError(409, { message: 'Changed', data: apiAgreement({ model: 'Theirs', lock_version: 5, updated_by: { id: 2, name: 'Dara' } }) }),
    )
    mountEditor({ id: 'a1' })
    await editor.load()

    editor.form.model = 'Mine'
    await settle()

    expect(editor.saveState.value).toBe('conflict')
    expect(editor.conflict.value).toMatchObject({ model: 'Theirs', updatedBy: 'Dara' })

    editor.form.buyerName = 'more typing'
    await settle()
    expect(agreementsApi.update).toHaveBeenCalledTimes(1)

    editor.reloadFromServer()
    expect(editor.form.model).toBe('Theirs')
    expect(editor.conflict.value).toBeNull()
    expect(editor.agreement.value.lockVersion).toBe(5)
  })

  it('shows field errors from the server', async () => {
    agreementsApi.get.mockResolvedValue(apiAgreement({ model: 'A' }))
    agreementsApi.update.mockRejectedValue(httpError(422, { message: 'Invalid', errors: { total_price: ['Too high.'] } }))
    mountEditor({ id: 'a1' })
    await editor.load()

    editor.form.totalPriceCents = 999999999
    await settle()

    expect(editor.saveState.value).toBe('error')
    expect(editor.fieldErrors.totalPrice).toBe('Too high.')
  })

  it('flush saves right away and reports whether everything is saved', async () => {
    agreementsApi.get.mockResolvedValue(apiAgreement({ model: 'A' }))
    agreementsApi.update.mockImplementation(async (id, payload) => apiAgreement({ model: payload.model, lock_version: 2 }))
    mountEditor({ id: 'a1' })
    await editor.load()

    editor.form.model = 'B'
    expect(await editor.flush()).toBe(true)
    expect(agreementsApi.update).toHaveBeenCalledTimes(1)
  })

  it('reports a missing agreement', async () => {
    agreementsApi.get.mockRejectedValue(httpError(404, {}))
    mountEditor({ id: 'gone' })
    await editor.load()
    expect(editor.loadState.value).toBe('notfound')
  })
})
