import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const paymentsApi = vi.hoisted(() => ({
  list: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  restore: vi.fn(),
  addSlips: vi.fn(),
  removeSlip: vi.fn(),
}))
const agreementsApi = vi.hoisted(() => ({ approve: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ paymentsApi, agreementsApi }))

const { usePaymentsStore } = await import('../../../src/stores/paymentsStore')
const { useAgreementsStore } = await import('../../../src/stores/agreementsStore')

const apiAgreement = (extra = {}) => ({
  id: 'a1',
  number: 'AGR-0001',
  status: 'active',
  total_price_cents: 100000,
  total_paid_cents: 0,
  remaining_cents: 100000,
  payment_count: 0,
  can: { record_payment: true },
  ...extra,
})
const apiPayment = (id, amount, paidOn, number, paidAfter) => ({
  id,
  agreement_id: 'a1',
  number,
  amount_cents: amount,
  paid_on: paidOn,
  paid_after_cents: paidAfter,
  remaining_after_cents: 100000 - paidAfter,
  created_at: `${paidOn}T10:00:00+07:00`,
  can: { update: true, delete: true },
})
const form = { amountCents: 60000, paidOn: '2026-12-08', method: 'aba', methodOther: '', note: '' }

beforeEach(() => {
  setActivePinia(createPinia())
  Object.values(paymentsApi).forEach((fn) => fn.mockReset())
  agreementsApi.approve.mockReset()
})

describe('payments store', () => {
  it('records a payment and stores the list and the agreement totals from one reply', async () => {
    const payments = usePaymentsStore()
    const agreements = useAgreementsStore()
    agreements.remember(apiAgreement())
    const p1 = apiPayment('p1', 60000, '2026-12-08', 1, 60000)
    paymentsApi.create.mockResolvedValue({ data: p1, agreement: apiAgreement({ total_paid_cents: 60000, remaining_cents: 40000, payment_count: 1 }), payments: [p1] })

    const saved = await payments.record('a1', { id: 'p1', form })

    expect(paymentsApi.create).toHaveBeenCalledWith('a1', { id: 'p1', amount: '600.00', paid_on: '2026-12-08', method: 'aba', method_other: null, note: null }, [])
    expect(saved).toMatchObject({ id: 'p1', number: 1, amountCents: 60000 })
    expect(payments.itemsFor('a1').map((p) => p.id)).toEqual(['p1'])
    expect(agreements.byId.a1).toMatchObject({ totalPaidCents: 60000, remainingCents: 40000, paymentCount: 1 })
  })

  it('removes a payment at once and puts it back if the server refuses', async () => {
    const payments = usePaymentsStore()
    const agreements = useAgreementsStore()
    agreements.remember(apiAgreement({ status: 'paid', total_paid_cents: 100000, remaining_cents: 0, payment_count: 2 }))
    paymentsApi.list.mockResolvedValue([apiPayment('p1', 60000, '2026-12-01', 1, 60000), apiPayment('p2', 40000, '2026-12-05', 2, 100000)])
    await payments.fetch('a1')

    let reject
    paymentsApi.remove.mockImplementation(() => new Promise((_, fail) => (reject = fail)))
    const pending = payments.remove(payments.itemsFor('a1')[0])

    // Instantly: one row left, renumbered, and the agreement back to Active with $600 to go.
    expect(payments.itemsFor('a1').map((p) => [p.id, p.number, p.remainingAfterCents])).toEqual([['p2', 1, 60000]])
    expect(agreements.byId.a1).toMatchObject({ status: 'active', totalPaidCents: 40000, remainingCents: 60000, paymentCount: 1 })

    await vi.waitFor(() => expect(paymentsApi.remove).toHaveBeenCalled())
    reject({ response: { status: 422, data: { errors: { agreement: ['Locked'] } } } })
    await expect(pending).rejects.toBeTruthy()
    expect(payments.itemsFor('a1').map((p) => p.id)).toEqual(['p1', 'p2'])
    expect(agreements.byId.a1).toMatchObject({ status: 'paid', totalPaidCents: 100000 })
  })

  it('keeps the server list after a delete is confirmed', async () => {
    const payments = usePaymentsStore()
    useAgreementsStore().remember(apiAgreement({ total_paid_cents: 60000, remaining_cents: 40000, payment_count: 1 }))
    paymentsApi.list.mockResolvedValue([apiPayment('p1', 60000, '2026-12-01', 1, 60000)])
    await payments.fetch('a1')
    paymentsApi.remove.mockResolvedValue({ data: null, agreement: apiAgreement(), payments: [] })

    await expect(payments.remove(payments.itemsFor('a1')[0])).resolves.toBeNull()
    expect(payments.itemsFor('a1')).toEqual([])
    expect(useAgreementsStore().byId.a1.totalPaidCents).toBe(0)
  })

  it('marks the list as failed only when there is nothing to show', async () => {
    const payments = usePaymentsStore()
    paymentsApi.list.mockRejectedValueOnce(new Error('offline'))
    await expect(payments.fetch('a1')).rejects.toThrow('offline')
    expect(payments.statusFor('a1')).toBe('error')

    paymentsApi.list.mockResolvedValueOnce([apiPayment('p1', 100, '2026-12-01', 1, 100)])
    await payments.fetch('a1')
    paymentsApi.list.mockRejectedValueOnce(new Error('offline'))
    await expect(payments.fetch('a1')).rejects.toThrow('offline')
    expect(payments.statusFor('a1')).toBe('ready')
  })

  it('sends the first payment with the approval (clause 6)', async () => {
    agreementsApi.approve.mockResolvedValue(apiAgreement({ total_paid_cents: 10000 }))
    await useAgreementsStore().approve('a1', { approvedOn: '2026-12-08', firstPayment: { id: 'p9', form: { ...form, amountCents: 10000, method: null } } })

    expect(agreementsApi.approve).toHaveBeenCalledWith('a1', {
      approved_on: '2026-12-08',
      consent: true,
      first_payment: { id: 'p9', amount: '100.00', paid_on: '2026-12-08', method: null, method_other: null, note: null },
    })
  })
})
