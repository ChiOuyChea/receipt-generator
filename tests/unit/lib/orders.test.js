import { describe, expect, it } from 'vitest'
import { dateRange, deliveryServiceName, initialStatus, isPickup, orderStatus, orderStatusBadge, savedCustomerInfo } from '../../../src/lib/orders'

const t = (key) => key
const info = (extra = {}) => ({ customerName: 'Sokha', phoneNumber: '012', deliveryAddress: 'PP', deliveryFee: '2', deliveryService: 'jalat', deliveryServiceCustom: '', ...extra })

describe('date filters', () => {
  it('starts a week on Monday and a month on the 1st', () => {
    // A Wednesday, a Monday and a Sunday.
    expect(dateRange('week', {}, '2026-12-23')).toEqual({ from: '2026-12-21', to: '2026-12-23' })
    expect(dateRange('week', {}, '2026-12-21')).toEqual({ from: '2026-12-21', to: '2026-12-21' })
    expect(dateRange('week', {}, '2026-12-27')).toEqual({ from: '2026-12-21', to: '2026-12-27' })
    expect(dateRange('month', {}, '2026-12-23')).toEqual({ from: '2026-12-01', to: '2026-12-23' })
    expect(dateRange('yesterday', {}, '2027-01-01')).toEqual({ from: '2026-12-31', to: '2026-12-31' })
    expect(dateRange('range', { from: '2026-12-05', to: '' }, '2026-12-23')).toEqual({ from: '2026-12-05', to: '' })
    expect(dateRange('all')).toEqual({ from: '', to: '' })
  })
})

describe('orders', () => {
  it('names the delivery service', () => {
    expect(deliveryServiceName(t, info())).toBe('pdf.services.jalat')
    expect(deliveryServiceName(t, info({ deliveryService: 'pickup' }))).toBe('pdf.services.pickup')
    expect(deliveryServiceName(t, info({ deliveryService: 'other', deliveryServiceCustom: 'Grab' }))).toBe('Grab')
    expect(deliveryServiceName(t, info({ deliveryService: 'unknown' }))).toBe('')
    expect(deliveryServiceName(t, undefined)).toBe('')
  })

  it('saves a pickup without the address and fee typed before it was chosen', () => {
    const typed = info({ deliveryService: 'pickup' })
    expect(savedCustomerInfo(typed)).toMatchObject({ deliveryAddress: '', deliveryFee: '0', phoneNumber: '012', customerName: 'Sokha' })
    expect(typed.deliveryAddress).toBe('PP')
    expect(savedCustomerInfo(info())).toEqual(info())
  })

  it('starts a delivery open, and a pickup or hand-over completed', () => {
    expect(initialStatus(info())).toBe('open')
    expect(initialStatus(info({ deliveryService: 'pickup' }))).toBe('completed')
    expect(initialStatus(info(), { handedOver: true })).toBe('completed')
  })

  it('labels each status, reading older receipts as completed', () => {
    expect(orderStatus({})).toBe('completed')
    expect(orderStatusBadge({ customerInfo: info() })).toEqual({ key: 'completed', tone: 'green' })
    expect(orderStatusBadge({ status: 'open', customerInfo: info() }).key).toBe('toDeliver')
    expect(orderStatusBadge({ status: 'open', customerInfo: info({ deliveryService: 'pickup' }) }).key).toBe('readyForPickup')
    expect(orderStatusBadge({ status: 'cancelled', customerInfo: info() })).toEqual({ key: 'cancelled', tone: 'rose' })
    expect(isPickup(null)).toBe(false)
  })
})
