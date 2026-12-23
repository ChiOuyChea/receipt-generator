import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'

// Phase 8d: the Today screen (plan-phase8-today.md §4).

const dayApi = vi.hoisted(() => ({ get: vi.fn(), events: vi.fn() }))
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
  toConfirm: vi.fn(),
  toConfirmSummary: vi.fn(),
}))
const agreementsApi = vi.hoisted(() => ({ list: vi.fn(), get: vi.fn(), summary: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ dayApi, paymentsApi, agreementsApi }))

const { buildTimeline, chunk, filterPayments, fromApiDay, isIsoDate, mergeEvents } = await import('../../../src/features/today/dayModel')
const { useDayStore } = await import('../../../src/stores/dayStore')
const { useToConfirmStore, BADGE_REFRESH_MS } = await import('../../../src/stores/toConfirmStore')
const { usePaymentsStore } = await import('../../../src/stores/paymentsStore')
const { useSessionStore } = await import('../../../src/stores/sessionStore')
const { default: TodayPage } = await import('../../../src/features/today/TodayPage.vue')
const { default: AppTopBar } = await import('../../../src/layouts/AppTopBar.vue')
const { useToast } = await import('../../../src/composables/useToast')

const OWNER = { id: 1, name: 'Chi', username: 'chi', role: 'owner', permissions: ['payments.confirm'] }
const STAFF = { id: 2, name: 'Dara', username: 'dara', role: 'staff', permissions: [] }

const RIGHTS = { update: true, delete: true, add_slip: true, remove_slip: true, confirm: false, unconfirm: false }

function apiPayment(id, extra = {}) {
  return {
    id,
    agreement_id: 'a1',
    number: 3,
    amount_cents: 15000,
    currency: 'USD',
    paid_on: '2026-12-11',
    method: 'aba',
    note: null,
    slips: [],
    paid_after_cents: 45000,
    remaining_after_cents: 55000,
    created_by: { name: 'Dara' },
    created_at: '2026-12-11T09:00:00+07:00',
    confirmed_at: null,
    confirmed_by: null,
    version: `v-${id}`,
    can: { ...RIGHTS, confirm: true },
    recorded_on: '2026-12-11',
    back_dated: false,
    agreement: { id: 'a1', number: 'AGR-0013', status: 'active', title: '', model: 'iPhone 17', buyer_name: 'Sokha', buyer_phone: '098 765 432', total_price_cents: 100000 },
    ...extra,
  }
}

const confirmedRights = { ...RIGHTS, confirm: false, unconfirm: true }

function apiDay(extra = {}) {
  return {
    date: '2026-12-11',
    today: '2026-12-11',
    is_today: true,
    totals: {
      payment_count: 3,
      recorded_cents: 45000,
      khr_amount: 0,
      khr_cents: 0,
      to_confirm_count: 2,
      to_confirm_cents: 30000,
      confirmed_count: 1,
      confirmed_cents: 15000,
      receipt_count: 1,
      receipts_total_cents: 2500,
      by_method: [
        { method: 'cash', count: 1, total_cents: 15000, usd_count: 1, usd_cents: 15000, khr_count: 0, khr_amount: 0, khr_cents: 0, to_confirm_count: 1, to_confirm_cents: 15000 },
        { method: 'aba', count: 2, total_cents: 30000, usd_count: 2, usd_cents: 30000, khr_count: 0, khr_amount: 0, khr_cents: 0, to_confirm_count: 1, to_confirm_cents: 15000 },
      ],
    },
    payments: [
      apiPayment('p3', { number: 3, created_at: '2026-12-11T11:00:00+07:00' }),
      apiPayment('p2', { number: 2, method: 'cash', created_at: '2026-12-11T10:00:00+07:00', agreement_id: 'a2', agreement: { id: 'a2', number: 'AGR-0014', status: 'active', model: 'Galaxy', buyer_name: 'Dara' } }),
      apiPayment('p1', { number: 1, created_at: '2026-12-11T08:00:00+07:00', confirmed_at: '2026-12-11T08:30:00+07:00', confirmed_by: { name: 'Chi' }, can: confirmedRights }),
    ],
    payments_limit: 500,
    receipts: [
      {
        id: 'r1',
        receipt_number: 'R-2026-0042',
        issued_on: '2026-12-11',
        items: [{ name: 'Case', quantity: 1, unit_price_cents: 2500 }],
        customer_name: 'Vanna',
        subtotal_cents: 2500,
        total_quantity: 1,
        delivery_fee_cents: 0,
        discount_cents: 0,
        fixed_total_cents: null,
        final_total_cents: 2500,
        template_type: 'standard',
        created_at: '2026-12-11T09:30:00+07:00',
        created_by: { name: 'Dara' },
      },
    ],
    follow_up: {
      late: [{ id: 'a9', number: 'AGR-0009', status: 'active', model: 'Pixel', buyer_name: 'Kosal', total_price_cents: 50000, remaining_cents: 20000, next_payment_on: '2026-12-08', next_payment_days: -3, can: { record_payment: true } }],
      late_count: 1,
      due_soon: [],
      due_soon_count: 0,
      other_attention: { total: 2, reminder_due: 2, awaiting_reply: 0, termination_eligible: 0, delivery_due_soon: 0, delivery_overdue: 0 },
    },
    events: [
      { id: 12, event: 'payment_recorded', properties: { number: 3, amount_cents: 15000, paid_on: '2026-12-11' }, causer: { id: 2, name: 'Dara' }, created_at: '2026-12-11T11:00:00+07:00', batch_uuid: null, agreement: { id: 'a1', number: 'AGR-0013', buyer_name: 'Sokha', deleted: false } },
    ],
    events_next_cursor: null,
    other_days_to_confirm: { count: 4, total_cents: 80000, oldest_recorded_at: '2026-12-05T10:00:00+07:00' },
    ...extra,
  }
}

// The server's reply to a confirm: the payment and its agreement's list.
function confirmReply(id) {
  const payment = apiPayment(id, { confirmed_at: '2026-12-11T12:00:00+07:00', confirmed_by: { name: 'Chi' }, can: confirmedRights, version: `v-${id}-2` })
  delete payment.agreement
  return { data: payment, payments: [payment], agreement: null }
}

beforeEach(() => {
  ;[dayApi, paymentsApi, agreementsApi].forEach((api) => Object.values(api).forEach((fn) => fn.mockReset()))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-11T14:00:00+07:00'))
  paymentsApi.toConfirmSummary.mockResolvedValue({ count: 0, total_cents: 0, oldest_recorded_at: null })
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

// ── The model ──────────────────────────────────────────────────────────────────
describe('the day model', () => {
  it('maps the day, its totals, payments with their agreement, receipts and follow-up', () => {
    const remembered = []
    const day = fromApiDay(apiDay(), { rememberAgreement: (agreement) => (remembered.push(agreement.id), { id: agreement.id }) })
    expect(day).toMatchObject({ date: '2026-12-11', isToday: true, paymentsLimit: 500 })
    expect(day.totals).toMatchObject({ paymentCount: 3, toConfirmCount: 2, toConfirmCents: 30000, receiptCount: 1 })
    expect(day.totals.byMethod[1]).toMatchObject({ method: 'aba', usdCents: 30000, toConfirmCount: 1 })
    expect(day.payments[0]).toMatchObject({ id: 'p3', recordedOn: '2026-12-11', backDated: false, agreement: { number: 'AGR-0013', buyerName: 'Sokha' } })
    expect(day.receipts[0]).toMatchObject({ receiptNumber: 'R-2026-0042', createdBy: 'Dara' })
    expect(day.followUp).toMatchObject({ lateCount: 1, dueSoonCount: 0, otherAttention: { total: 2, reminder_due: 2 } })
    expect(remembered).toEqual(['a9'])
    expect(day.otherDaysToConfirm).toEqual({ count: 4, totalCents: 80000, oldestRecordedAt: '2026-12-05T10:00:00+07:00' })
  })

  it('has no follow-up or other days when the server leaves them out (past days, staff)', () => {
    const day = fromApiDay(apiDay({ follow_up: null, other_days_to_confirm: null, is_today: false }))
    expect(day.followUp).toBeNull()
    expect(day.otherDaysToConfirm).toBeNull()
  })

  it('puts one "Confirm all" on one line, newest first, with receipts in between', () => {
    const entry = (id, at, event = 'payment_confirmed', batch = 'b1') => ({ id, event, properties: { amount_cents: 1000 * id }, causer: { name: 'Chi' }, created_at: at, batch_uuid: batch, agreement: { id: 'a1' } })
    const receipts = [{ id: 'r1', createdAt: '2026-12-11T10:30:00+07:00', createdBy: 'Dara' }]
    const timeline = buildTimeline(
      [entry(5, '2026-12-11T12:00:00+07:00'), entry(4, '2026-12-11T12:00:00+07:00'), entry(3, '2026-12-11T11:00:00+07:00', 'payment_confirmed', 'b2'), entry(1, '2026-12-11T09:00:00+07:00', 'approved', null)],
      receipts,
    )
    expect(timeline.map((item) => item.kind)).toEqual(['batch', 'event', 'receipt', 'event'])
    expect(timeline[0]).toMatchObject({ entries: [{ id: 5 }, { id: 4 }], totalCents: 9000, section: 'payments', person: 'Chi' })
    // A batch of one is an ordinary entry.
    expect(timeline[1]).toMatchObject({ key: 'event-3', entry: { id: 3 } })
    expect(timeline[3]).toMatchObject({ section: 'agreements' })
  })

  it('filters payments, splits them for Confirm all, and keeps older timeline pages', () => {
    const payments = [
      { id: 1, method: 'aba', confirmedAt: null },
      { id: 2, method: 'cash', confirmedAt: 'x' },
      { id: 3, method: null, confirmedAt: null },
    ]
    expect(filterPayments(payments, { status: 'open' }).map((p) => p.id)).toEqual([1, 3])
    expect(filterPayments(payments, { status: 'received' }).map((p) => p.id)).toEqual([2])
    expect(filterPayments(payments, { method: 'none' }).map((p) => p.id)).toEqual([3])
    expect(filterPayments(payments, { method: 'aba', status: 'open' }).map((p) => p.id)).toEqual([1])
    expect(chunk(Array.from({ length: 205 }, (_, i) => i)).map((part) => part.length)).toEqual([100, 100, 5])
    expect(mergeEvents([{ id: 9 }, { id: 8 }], [{ id: 8 }, { id: 5 }, { id: 4 }]).map((e) => e.id)).toEqual([9, 8, 5, 4])
    expect(isIsoDate('2026-12-10')).toBe(true)
    expect(isIsoDate('2026-13-45')).toBe(false)
    expect(isIsoDate('yesterday')).toBe(false)
  })
})

describe('day and clock labels', () => {
  it('writes the day in English and in Khmer whatever the browser knows, with a 24-hour clock', async () => {
    const { formatClock, formatDayAndClock, formatDayLabel } = await import('../../../src/lib/time')
    expect(formatDayLabel('2026-12-11', 'en')).toBe('Friday, 11 December 2026')
    expect(formatDayLabel('2026-12-11', 'en', { long: false })).toBe('Fri 11 Dec')
    expect(formatDayLabel('2026-12-11', 'km')).toBe('ថ្ងៃសុក្រ ទី 11 ខែធ្នូ 2026')
    expect(formatDayLabel('2026-12-11', 'km', { long: false })).toBe('សុក្រ 11 ធ្នូ')
    expect(formatDayLabel('nonsense', 'en')).toBe('')
    const at = new Date(2026, 11, 11, 16, 5).toISOString()
    expect(formatClock(at)).toBe('16:05')
    expect(formatDayAndClock(at, 'en')).toBe('11 Dec, 16:05')
    expect(formatDayAndClock(at, 'km')).toBe('11 ធ្នូ 16:05')
  })
})

// ── The store ──────────────────────────────────────────────────────────────────
describe('the day store', () => {
  it('shows a skeleton for a new day, and keeps the day on screen while refreshing', async () => {
    const store = useDayStore()
    let resolve
    dayApi.get.mockReturnValueOnce(new Promise((r) => (resolve = r)))
    const loading = store.load(null)
    expect(store.status).toBe('loading')
    resolve(apiDay())
    await loading
    expect(store.status).toBe('ready')
    expect(store.day.payments).toHaveLength(3)

    dayApi.get.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
    await store.refresh()
    expect(store.status).toBe('ready')
    expect(store.day.payments).toHaveLength(3)
    expect(store.offline).toBe(true)
  })

  it('ignores an older answer that arrives after a newer one', async () => {
    const store = useDayStore()
    let resolveOld
    dayApi.get.mockReturnValueOnce(new Promise((r) => (resolveOld = r))).mockResolvedValueOnce(apiDay({ date: '2026-12-10', is_today: false }))
    const old = store.load(null)
    await store.load('2026-12-10')
    resolveOld(apiDay())
    await old
    expect(store.day.date).toBe('2026-12-10')
  })

  it('shows a confirm made anywhere at once, and undoes it if the server refuses', async () => {
    const store = useDayStore()
    dayApi.get.mockResolvedValue(apiDay())
    await store.load(null)
    const stop = store.connect()
    const payments = usePaymentsStore()

    let reject
    paymentsApi.confirm.mockReturnValueOnce(new Promise((_, r) => (reject = r)))
    const pending = payments.confirm(store.day.payments[0], { by: 'Chi' }).catch(() => null)
    expect(store.day.payments[0]).toMatchObject({ confirmedBy: 'Chi', can: { confirm: false, unconfirm: true } })
    expect(store.day.totals).toMatchObject({ toConfirmCount: 1, toConfirmCents: 15000, confirmedCount: 2 })
    expect(store.day.totals.byMethod[1].toConfirmCount).toBe(0)
    reject(Object.assign(new Error('Conflict'), { response: { status: 409 } }))
    await pending
    expect(store.day.payments[0].confirmedAt).toBeNull()
    expect(store.day.totals).toMatchObject({ toConfirmCount: 2, toConfirmCents: 30000, confirmedCount: 1 })

    paymentsApi.confirm.mockResolvedValueOnce(confirmReply('p3'))
    await payments.confirm(store.day.payments[0], { by: 'Chi' })
    // The server's copy, with the agreement kept.
    expect(store.day.payments[0]).toMatchObject({ version: 'v-p3-2', agreement: { number: 'AGR-0013' }, recordedOn: '2026-12-11' })
    stop()
  })

  it('hides a deleted payment and brings it back if the delete fails', async () => {
    const store = useDayStore()
    dayApi.get.mockResolvedValue(apiDay())
    await store.load(null)
    const stop = store.connect()
    let reject
    paymentsApi.remove.mockReturnValueOnce(new Promise((_, r) => (reject = r)))
    const pending = usePaymentsStore().remove(store.day.payments[1]).catch(() => null)
    expect(store.day.payments.map((p) => p.id)).toEqual(['p3', 'p1'])
    reject(new Error('nope'))
    await pending
    expect(store.day.payments.map((p) => p.id)).toEqual(['p3', 'p2', 'p1'])
    stop()
  })

  it('loads older timeline entries and keeps them through a refresh', async () => {
    const store = useDayStore()
    const first = apiDay({ events_next_cursor: 'c1' })
    dayApi.get.mockResolvedValue(first)
    await store.load(null)
    dayApi.events.mockResolvedValueOnce({ data: [{ id: 3, event: 'approved', created_at: '2026-12-11T07:00:00+07:00', properties: {} }], meta: { next_cursor: null } })
    await store.loadMoreEvents()
    expect(store.day.events.map((e) => e.id)).toEqual([12, 3])
    expect(store.day.eventsNextCursor).toBeNull()
    await store.refresh()
    expect(store.day.events.map((e) => e.id)).toEqual([12, 3])
  })
})

describe('the to-confirm badge store', () => {
  it('counts what is still to confirm, refreshes on a timer and after confirms, and stops', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-11T14:00:00+07:00'))
    paymentsApi.toConfirmSummary.mockResolvedValue({ count: 7, total_cents: 90000, oldest_recorded_at: '2026-12-01T09:00:00+07:00' })
    const store = useToConfirmStore()
    const stop = store.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(store).toMatchObject({ count: 7, totalCents: 90000, loaded: true })

    paymentsApi.toConfirmSummary.mockResolvedValue({ count: 6, total_cents: 80000 })
    await vi.advanceTimersByTimeAsync(BADGE_REFRESH_MS)
    expect(store.count).toBe(6)

    paymentsApi.confirm.mockResolvedValueOnce(confirmReply('p3'))
    paymentsApi.toConfirmSummary.mockResolvedValue({ count: 5, total_cents: 65000 })
    await usePaymentsStore().confirm({ id: 'p3', agreementId: 'a1', version: 'v' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(store.count).toBe(5)

    stop()
    const calls = paymentsApi.toConfirmSummary.mock.calls.length
    await vi.advanceTimersByTimeAsync(BADGE_REFRESH_MS * 2)
    expect(paymentsApi.toConfirmSummary.mock.calls.length).toBe(calls)
  })
})

// ── The screens ────────────────────────────────────────────────────────────────
async function mountWith(component, { user = OWNER, path = '/' } = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  useSessionStore().setUser(user)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', name: 'today', component: { template: '<div />' } },
      { path: '/receipts', name: 'receipts', component: { template: '<div />' } },
      { path: '/orders', name: 'orders', component: { template: '<div />' } },
      { path: '/orders/:id', name: 'order', component: { template: '<div />' } },
      { path: '/products', name: 'products', component: { template: '<div />' } },
      { path: '/agreements', name: 'agreements', component: { template: '<div />' } },
      { path: '/agreements/new', name: 'agreement-new', component: { template: '<div />' } },
      { path: '/agreements/:id', name: 'agreement', component: { template: '<div />' } },
      { path: '/customers', name: 'customers', component: { template: '<div />' } },
      { path: '/settings/team', name: 'team', component: { template: '<div />' } },
    ],
  })
  await router.push(path)
  const wrapper = mount(component, { attachTo: document.body, global: { plugins: [pinia, createTestI18n(), router] } })
  await flushPromises()
  return { wrapper, router }
}

describe('the top bar', () => {
  it('opens with Today and shows the owner how many payments are to confirm', async () => {
    paymentsApi.toConfirmSummary.mockResolvedValue({ count: 120, total_cents: 1 })
    const { wrapper } = await mountWith(AppTopBar)
    const links = wrapper.findAll('nav a')
    expect(links[0].text()).toContain('Today')
    expect(wrapper.get('[data-today-badge]').text()).toBe('99+')
    expect(links[0].attributes('aria-label')).toBe('Today, 120 payments to confirm')
    expect(links[0].attributes('aria-current')).toBe('page')
    expect(links.map((link) => link.text().replace(/\d+\+?$/, '').trim())).toEqual(['Today', 'Receipts', 'Order Histories', 'Products', 'Agreements', 'Customers'])
    wrapper.unmount()
  })

  it('shows staff no badge and asks the server nothing', async () => {
    const { wrapper } = await mountWith(AppTopBar, { user: STAFF })
    expect(wrapper.find('[data-today-badge]').exists()).toBe(false)
    expect(paymentsApi.toConfirmSummary).not.toHaveBeenCalled()
    wrapper.unmount()
  })
})

describe('the Today page', () => {
  it("shows the day's figures, payments, receipts, follow-up and activity", async () => {
    dayApi.get.mockResolvedValue(apiDay())
    const { wrapper } = await mountWith(TodayPage)
    expect(dayApi.get).toHaveBeenCalledWith(null)
    expect(wrapper.get('[data-total="recorded"]').text()).toContain('$450.00')
    expect(wrapper.get('[data-total="to-confirm"]').text()).toContain('2 · $300.00')
    expect(wrapper.findAll('[data-day-payment]')).toHaveLength(3)
    expect(wrapper.get('[data-day-payment="p3"]').text()).toContain('AGR-0013 · Sokha · iPhone 17')
    expect(wrapper.find('[data-day-receipt="r1"]').exists()).toBe(true)
    expect(wrapper.get('[data-follow-up]').text()).toContain('AGR-0009 · Kosal')
    expect(wrapper.get('[data-other-days]').text()).toContain('4 payments from other days ($800.00)')
    expect(wrapper.get('[data-timeline]').text()).toContain('R-2026-0042')
    wrapper.unmount()
  })

  it('links each receipt to its order, and lists a cancelled one without counting it', async () => {
    const day = apiDay()
    const [receipt] = day.receipts
    day.receipts = [{ ...receipt, status: 'open', delivery_service: 'jalat' }, { ...receipt, id: 'r2', receipt_number: 'R-2026-0043', status: 'cancelled' }]
    dayApi.get.mockResolvedValue(day)
    const { wrapper } = await mountWith(TodayPage)
    const row = (id) => wrapper.get(`[data-day-receipt="${id}"]`)
    expect(row('r1').get('a').attributes('href')).toBe('/orders/r1')
    expect(row('r1').get('[data-order-status]').text()).toBe('To deliver')
    expect(row('r2').get('[data-order-status]').text()).toBe('Cancelled')
    expect(row('r2').find('.line-through').exists()).toBe(true)
    expect(row('r1').element.closest('section').querySelector('h2').textContent.replace(/\s+/g, ' ').trim()).toBe('Receipts 1')
    const link = wrapper.get('[data-timeline-item="receipt-r2"] a')
    expect(link.attributes('href')).toBe('/orders/r2')
    expect(link.text()).toContain('Cancelled')
    wrapper.unmount()
  })

  it('confirms a payment in one tap, and the figures follow', async () => {
    dayApi.get.mockResolvedValue(apiDay())
    paymentsApi.confirm.mockResolvedValueOnce(confirmReply('p3'))
    const { wrapper } = await mountWith(TodayPage)
    await wrapper.get('[data-day-payment="p3"] [data-confirm-payment]').trigger('click')
    // At once, before the server answers.
    expect(wrapper.get('[data-total="to-confirm"]').text()).toContain('1 · $150.00')
    expect(wrapper.find('[data-day-payment="p3"] [data-confirm-payment]').exists()).toBe(false)
    await flushPromises()
    expect(paymentsApi.confirm).toHaveBeenCalledWith('p3', 'v-p3')
    expect(useToast().toast.value.title).toBe('Payment #3 confirmed · $150.00')
    wrapper.unmount()
  })

  it('confirms all of a method after asking, and reports what was skipped', async () => {
    const day = apiDay()
    day.payments.push(apiPayment('p4', { number: 4, created_at: '2026-12-11T12:00:00+07:00' }))
    dayApi.get.mockResolvedValue(day)
    paymentsApi.confirmMany.mockResolvedValueOnce({ confirmed: [{ id: 'p3' }], skipped: [{ id: 'p4', reason: 'changed' }] })
    const { wrapper } = await mountWith(TodayPage)
    await wrapper.get('[data-method-chip="aba"]').trigger('click')
    const button = wrapper.get('[data-confirm-all]')
    expect(button.text()).toContain('Confirm all 2 ABA · $300.00')
    await button.trigger('click')
    // The dialog lists what it will confirm.
    const listed = document.querySelector('[data-confirm-all-list]').textContent.replace(/\s+/g, ' ')
    expect(listed).toContain('AGR-0013 · Sokha · ABA')
    expect(document.querySelectorAll('[data-confirm-all-list] li')).toHaveLength(2)
    const confirmButton = [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent.includes('Confirm all 2'))
    confirmButton.click()
    await flushPromises()
    expect(paymentsApi.confirmMany).toHaveBeenCalledWith([
      { id: 'p3', version: 'v-p3' },
      { id: 'p4', version: 'v-p4' },
    ])
    const { toast } = useToast()
    expect(toast.value.title).toBe('1 payment confirmed')
    expect(toast.value.description).toBe('1 changed since you looked: check it again')
    wrapper.unmount()
  })

  it('gives staff the list without Confirm, Review or the other-days banner', async () => {
    const day = apiDay({ other_days_to_confirm: null })
    day.payments = day.payments.map((payment) => ({ ...payment, can: { ...payment.can, confirm: false, unconfirm: false } }))
    dayApi.get.mockResolvedValue(day)
    const { wrapper } = await mountWith(TodayPage, { user: STAFF })
    expect(wrapper.findAll('[data-day-payment]')).toHaveLength(3)
    expect(wrapper.find('[data-confirm-payment]').exists()).toBe(false)
    expect(wrapper.find('[data-review-day]').exists()).toBe(false)
    expect(wrapper.find('[data-confirm-all]').exists()).toBe(false)
    expect(wrapper.find('[data-other-days]').exists()).toBe(false)
    expect(wrapper.get('[data-total="to-confirm"]').text()).toContain('The owner checks these.')
    wrapper.unmount()
  })

  it('drops a refresh still waiting when the screen is left', async () => {
    dayApi.get.mockResolvedValue(apiDay())
    const { wrapper } = await mountWith(TodayPage)
    useDayStore().refreshSoon(20)
    wrapper.unmount()
    const calls = dayApi.get.mock.calls.length
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(dayApi.get.mock.calls.length).toBe(calls)
  })

  it('opens the day in the link, and steps back and forward', async () => {
    dayApi.get.mockImplementation((date) => Promise.resolve(apiDay({ date: date ?? '2026-12-11', is_today: !date, follow_up: date ? null : apiDay().follow_up })))
    const { wrapper, router } = await mountWith(TodayPage, { path: '/?date=2026-12-10' })
    expect(dayApi.get).toHaveBeenLastCalledWith('2026-12-10')
    expect(wrapper.find('[data-follow-up]').exists()).toBe(false)
    await wrapper.get('[data-day-previous]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.date).toBe('2026-12-09')
    expect(dayApi.get).toHaveBeenLastCalledWith('2026-12-09')
    await wrapper.get('[data-day-next]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.query.date).toBe('2026-12-10')
    await wrapper.get('[data-day-next]').trigger('click')
    await flushPromises()
    // Today has no date in the link.
    expect(router.currentRoute.value.query.date).toBeUndefined()
    expect(dayApi.get).toHaveBeenLastCalledWith(null)
    expect(wrapper.get('[data-day-next]').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('shows today for a future or broken date in the link', async () => {
    dayApi.get.mockResolvedValue(apiDay())
    const { router } = await mountWith(TodayPage, { path: '/?date=2027-01-01' })
    expect(dayApi.get).toHaveBeenCalledWith(null)
    expect(router.currentRoute.value.query.date).toBeUndefined()
  })

  it('says when a day is empty, and when it cannot load', async () => {
    dayApi.get.mockResolvedValueOnce(
      apiDay({
        payments: [],
        receipts: [],
        events: [],
        follow_up: null,
        is_today: false,
        date: '2026-12-01',
        totals: { ...apiDay().totals, payment_count: 0, to_confirm_count: 0, by_method: [] },
        other_days_to_confirm: null,
      }),
    )
    const { wrapper } = await mountWith(TodayPage, { path: '/?date=2026-12-01' })
    expect(wrapper.text()).toContain('Nothing happened on')
    wrapper.unmount()

    dayApi.get.mockRejectedValueOnce(Object.assign(new Error('Network Error'), { code: 'ERR_NETWORK' }))
    const failed = await mountWith(TodayPage, { path: '/?date=2026-11-30' })
    expect(failed.wrapper.text()).toContain("You're offline, so this day can't load.")
    failed.wrapper.unmount()
  })

  it('reviews payments from every day from the other-days banner', async () => {
    dayApi.get.mockResolvedValue(apiDay())
    paymentsApi.toConfirm.mockResolvedValueOnce({ data: [apiPayment('old1', { created_at: '2026-12-05T10:00:00+07:00' })], meta: { next_cursor: null } })
    const { wrapper } = await mountWith(TodayPage)
    await wrapper.get('[data-review-all]').trigger('click')
    await flushPromises()
    expect(paymentsApi.toConfirm).toHaveBeenCalledWith({ cursor: null, perPage: 100 })
    expect(document.querySelector('[data-review-payment]')?.getAttribute('data-review-payment')).toBe('old1')
    wrapper.unmount()
  })
})
