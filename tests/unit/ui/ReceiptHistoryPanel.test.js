import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import ReceiptHistoryPanel from '../../../src/components/receipt/ReceiptHistoryPanel.vue'
import { createTestI18n } from '../../helpers'

const entry = (id, extra = {}) => ({
  id,
  receiptNumber: `ChiOuy-${id}`,
  customerInfo: { customerName: 'Sokha', phoneNumber: '012', deliveryAddress: 'PP', notes: '' },
  totals: { finalTotal: 27 },
  templateType: 'standard',
  createdAt: '2026-12-08T03:00:00Z',
  products: [],
  ...extra,
})

let wrapper
afterEach(() => {
  wrapper?.unmount()
  vi.useRealTimers()
})

function mountPanel(props) {
  wrapper = mount(ReceiptHistoryPanel, {
    props: { open: true, ...props },
    attachTo: document.body,
    global: { plugins: [createTestI18n()] },
  })
  return wrapper
}

const buttonsLabelled = (label) => [...document.querySelectorAll(`button[aria-label="${label}"]`)]

describe('history panel, browser-only mode', () => {
  it('looks as before: no search, no re-download, delete on every row', () => {
    mountPanel({ history: [entry('1'), entry('2')] })

    expect(document.querySelector('input[type="search"]')).toBeNull()
    expect(buttonsLabelled('Download PDF again')).toHaveLength(0)
    expect(buttonsLabelled('Delete')).toHaveLength(2)
    expect(document.body.textContent).not.toContain('by ')
  })
})

describe('history panel, API mode', () => {
  it('searches as you type (debounced)', async () => {
    vi.useFakeTimers()
    mountPanel({ history: [], remote: true })

    const input = document.querySelector('input[type="search"]')
    input.value = 'sok'
    input.dispatchEvent(new Event('input'))
    input.value = 'sokha'
    input.dispatchEvent(new Event('input'))
    await vi.advanceTimersByTimeAsync(300)

    expect(wrapper.emitted('search')).toEqual([['sokha']])
  })

  it('shows who made each receipt, sync status, and the extra actions', async () => {
    mountPanel({
      history: [entry('q', { syncStatus: 'pending' }), entry('f', { syncStatus: 'failed', syncError: 'Phone is required.' }), entry('s', { createdBy: 'Dara' })],
      remote: true,
      canDelete: false,
    })

    expect(document.body.textContent).toContain('Waiting to sync')
    expect(document.body.textContent).toContain("Couldn't sync")
    expect(document.body.textContent).toContain('Phone is required.')
    expect(document.body.textContent).toContain('by Dara')
    expect(buttonsLabelled('Download PDF again')).toHaveLength(3)
    expect(buttonsLabelled('Sync now')).toHaveLength(2)
    // Staff can discard receipts still on this device, but not delete saved ones.
    expect(buttonsLabelled('Delete')).toHaveLength(2)

    buttonsLabelled('Download PDF again')[2].click()
    buttonsLabelled('Copy image')[2].click()
    expect(wrapper.emitted('download-pdf')[0][0].id).toBe('s')
    expect(wrapper.emitted('copy-image')[0][0].id).toBe('s')
  })

  it('offers Load more and explains an empty search', async () => {
    mountPanel({ history: [entry('1')], remote: true, hasMore: true })
    ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Load more').click()
    expect(wrapper.emitted('load-more')).toHaveLength(1)

    await wrapper.setProps({ history: [], hasMore: false, search: 'zzz' })
    expect(document.body.textContent).toContain('No receipts match “zzz”.')
  })

  it('shows placeholders while loading and a retry on error', async () => {
    mountPanel({ history: [], remote: true, status: 'loading' })
    expect(document.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0)

    await wrapper.setProps({ status: 'error' })
    expect(document.querySelector('[role="alert"]').textContent).toContain("Couldn't load receipts.")
  })

  it('disables re-download while a PDF is being made', () => {
    mountPanel({ history: [entry('1')], remote: true, busy: true })
    expect(buttonsLabelled('Download PDF again')[0].disabled).toBe(true)
  })
})
