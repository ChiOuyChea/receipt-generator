import { describe, expect, it } from 'vitest'
import {
  addDaysIso,
  availableCents,
  centsToDecimal,
  daysUntil,
  deliveryDueOn,
  fromApiPayment,
  numberForDate,
  paymentWarnings,
  projectBalance,
  toApiPayment,
  validatePaymentForm,
  withLedger,
} from '../../../src/features/payments/paymentModel'
import { fromApiAgreement } from '../../../src/features/agreements/agreementModel'

const agreement = { totalPriceCents: 100000, totalPaidCents: 35000, remainingCents: 65000, approvedOn: '2026-11-01', deliveryDays: 7 }
const pay = (id, paidOn, amountCents, createdAt = `${paidOn}T10:00:00+07:00`) => ({ id, paidOn, amountCents, createdAt })

describe('payment model', () => {
  it('maps the API payment to the app shape', () => {
    const payment = fromApiPayment({
      id: 'p1',
      agreement_id: 'a1',
      number: 2,
      amount_cents: 5000,
      paid_on: '2026-12-08',
      method: 'other',
      method_other: 'Pi Pay',
      note: null,
      has_slip: true,
      slip_url: '/api/v1/payments/p1/slip?v=1',
      paid_after_cents: 40000,
      remaining_after_cents: 60000,
      created_by: { id: 1, name: 'Dara' },
      can: { update: true, delete: true },
    })
    expect(payment).toMatchObject({ id: 'p1', agreementId: 'a1', number: 2, amountCents: 5000, methodOther: 'Pi Pay', note: '', hasSlip: true, createdBy: 'Dara', remainingAfterCents: 60000 })
    // A server from before several slips sends just the one.
    expect(payment.slips).toEqual([{ id: 'slip', url: '/api/v1/payments/p1/slip?v=1' }])
  })

  it('reads every slip photo of a payment, in order', () => {
    const slips = [
      { id: 's1', url: '/api/v1/payments/p1/slips/s1' },
      { id: 's2', url: '/api/v1/payments/p1/slips/s2' },
    ]
    expect(fromApiPayment({ id: 'p1', has_slip: true, slip_url: slips[0].url, slips })).toMatchObject({ hasSlip: true, slips })
    expect(fromApiPayment({ id: 'p1', has_slip: false, slip_url: null, slips: [] })).toMatchObject({ hasSlip: false, slips: [] })
  })

  it('reads the derived balance on agreements, with safe defaults', () => {
    expect(fromApiAgreement({ id: 'a', total_price_cents: 1000, total_paid_cents: 400, remaining_cents: 600, payment_count: 2, delivery_due_on: '2026-12-15' })).toMatchObject({
      totalPaidCents: 400,
      remainingCents: 600,
      paymentCount: 2,
      deliveryDueOn: '2026-12-15',
    })
    expect(fromApiAgreement({ id: 'b', total_price_cents: 1000 })).toMatchObject({ totalPaidCents: 0, remainingCents: 1000, paymentCount: 0 })
  })

  it('sends exact decimal strings, never floats', () => {
    expect(centsToDecimal(35050)).toBe('350.50')
    expect(centsToDecimal(5)).toBe('0.05')
    expect(centsToDecimal(100000000)).toBe('1000000.00')
    expect(toApiPayment({ amountCents: 1001, paidOn: '2026-12-08', method: 'cash', methodOther: 'ignored', note: '  ' })).toEqual({
      amount: '10.01',
      paid_on: '2026-12-08',
      method: 'cash',
      method_other: null,
      note: null,
    })
    expect(toApiPayment({ amountCents: 1, paidOn: '2026-12-08', method: 'other', methodOther: ' Pi Pay ', note: 'sister' })).toMatchObject({ method_other: 'Pi Pay', note: 'sister' })
  })

  it('allows up to what remains, plus the old amount when editing', () => {
    expect(availableCents(agreement)).toBe(65000)
    expect(availableCents(agreement, { amountCents: 5000 })).toBe(70000)
  })

  it('validates amount and date', () => {
    const check = (form) => validatePaymentForm({ amountCents: 1000, paidOn: '2026-12-08', ...form }, { available: 65000, today: '2026-12-08' })
    expect(check({})).toEqual({})
    expect(check({ amountCents: null })).toEqual({ amount: 'required' })
    expect(check({ amountCents: 0 })).toEqual({ amount: 'positive' })
    expect(check({ amountCents: 65001 })).toEqual({ amount: 'overRemaining' })
    expect(check({ amountCents: 65000 })).toEqual({})
    expect(check({ paidOn: '' })).toEqual({ paidOn: 'required' })
    expect(check({ paidOn: '2026-12-09' })).toEqual({ paidOn: 'future' })
    expect(check({ paidOn: '1999-12-31' })).toEqual({ paidOn: 'tooOld' })
  })

  it('warns, without blocking, about dates before approval and likely double entries', () => {
    const payments = [pay('p1', '2026-12-08', 5000)]
    expect(paymentWarnings({ amountCents: 5000, paidOn: '2026-12-08' }, { approvedOn: '2026-11-01', payments })).toMatchObject({ beforeApproval: false, duplicate: { id: 'p1' } })
    expect(paymentWarnings({ amountCents: 5000, paidOn: '2026-12-08' }, { payments, editingId: 'p1' }).duplicate).toBeNull()
    expect(paymentWarnings({ amountCents: 5000, paidOn: '2026-10-31' }, { approvedOn: '2026-11-01', payments }).beforeApproval).toBe(true)
  })

  it('projects the balance after this payment, and spots the one that completes it', () => {
    expect(projectBalance(agreement, 5000)).toEqual({ paidCents: 40000, remainingCents: 60000, percent: 40, completes: false })
    expect(projectBalance(agreement, 65000)).toMatchObject({ remainingCents: 0, percent: 100, completes: true })
    // Editing a $50 payment to $100: the old amount is replaced, not added.
    expect(projectBalance(agreement, 10000, { amountCents: 5000 })).toMatchObject({ paidCents: 40000 })
    expect(projectBalance({ ...agreement, totalPriceCents: 300 }, 1, null).percent).toBe(100)
  })

  it('numbers payments by date like the server, so back-dated ones renumber the rest', () => {
    const ledger = withLedger([pay('b', '2026-12-07', 20000), pay('a', '2026-12-05', 10000), pay('c', '2026-12-01', 5000)], 100000)
    expect(ledger.map((p) => [p.id, p.number, p.paidAfterCents, p.remainingAfterCents])).toEqual([
      ['c', 1, 5000, 95000],
      ['a', 2, 15000, 85000],
      ['b', 3, 35000, 65000],
    ])
    // Same day: the one recorded first comes first.
    const sameDay = withLedger([pay('x', '2026-12-08', 1, '2026-12-08T11:00:00Z'), pay('y', '2026-12-08', 1, '2026-12-08T09:00:00Z')], 10)
    expect(sameDay.map((p) => p.id)).toEqual(['y', 'x'])
  })

  it('gives a new payment the number its date earns', () => {
    const payments = [pay('a', '2026-12-01', 1), pay('b', '2026-12-05', 1)]
    expect(numberForDate(payments, '2026-12-08')).toBe(3)
    expect(numberForDate(payments, '2026-12-03')).toBe(2)
    expect(numberForDate(payments, '2026-12-03', 'a')).toBe(1)
  })

  it('works out the delivery deadline across months, and days left', () => {
    expect(addDaysIso('2026-12-28', 7)).toBe('2027-01-04')
    expect(deliveryDueOn('2026-12-05', 7)).toBe('2026-12-12')
    expect(deliveryDueOn(null, 7)).toBeNull()
    expect(daysUntil('2026-12-12', '2026-12-08')).toBe(4)
    expect(daysUntil('2026-12-05', '2026-12-08')).toBe(-3)
  })
})
