import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createTestI18n, flushPromises } from '../../helpers'
import { localIsoDate } from '../../../src/lib/receiptNumber'

// Buyer cancels on the agreement page (plan-for-review C3): the dialog with its live letter, the
// "Cancellation recorded" sheet, the closed panel, the balance, Terminate's pointer and Reopen.

const agreementsApi = vi.hoisted(() => ({ transition: vi.fn() }))
const paymentsApi = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ agreementsApi, paymentsApi }))

const { default: LifecycleDialogs } = await import('../../../src/features/agreements/lifecycle/LifecycleDialogs.vue')
const { default: LifecyclePanel } = await import('../../../src/features/agreements/lifecycle/LifecyclePanel.vue')
const { default: CancellationLetterDialog } = await import('../../../src/features/agreements/lifecycle/CancellationLetterDialog.vue')
const { default: AgreementBalanceCard } = await import('../../../src/features/payments/AgreementBalanceCard.vue')
const { default: AgreementActivityList } = await import('../../../src/features/agreements/AgreementActivityList.vue')
const { isBuyerCancelled } = await import('../../../src/features/agreements/agreementModel')
const { usePaymentsStore } = await import('../../../src/stores/paymentsStore')
const { useSessionStore } = await import('../../../src/stores/sessionStore')
const { CANCELLATION_TEXT } = await import('../../../src/features/payments/documentText')
const { useToast, dismissToast } = await import('../../../src/composables/useToast')

const today = localIsoDate()
const base = {
  id: 'a1',
  number: 'AGR-0042',
  status: 'active',
  model: 'Insta360 X4',
  buyerName: 'Sokha Chan',
  buyerPhone: '012 345 678',
  totalPriceCents: 48000,
  totalPaidCents: 21000,
  remainingCents: 27000,
  progressPct: 44,
  paymentCount: 4,
  lastPaymentOn: '2026-11-30',
  deliveryDays: 7,
  approvedOn: '2026-10-05',
  attention: [],
  can: { buyer_cancel: true, terminate: true },
  updatedAt: new Date().toISOString(),
}
const letter = {
  version: 1,
  number: 'AGR-0042',
  buyerName: 'Sokha Chan',
  buyerPhone: '012 345 678',
  model: 'Insta360 X4',
  totalPriceCents: 48000,
  totalPaidCents: 21000,
  requestedOn: '2026-12-20',
  recordedBy: 'Dara',
  recordedAt: '2026-12-22T14:05:00+07:00',
}
const cancelled = {
  ...base,
  status: 'cancelled',
  closeReason: 'buyer_request',
  closedOn: '2026-12-20',
  closeNote: 'Moving to Siem Reap',
  buyerCancellation: letter,
  can: { reopen: true },
}

let wrapper
let pinia
beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  localStorage.clear()
  agreementsApi.transition.mockReset()
  paymentsApi.list.mockReset().mockResolvedValue([])
  useSessionStore().user = { name: 'Dara', role: 'staff', permissions: [] }
})
afterEach(() => {
  dismissToast()
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

const text = () => document.body.textContent
const submitButton = () => document.querySelector('button[form="lifecycle-form"]')
const tick = () => document.querySelector('#lifecycle-form input[type="checkbox"]')

async function openDialogs(step, agreement = base) {
  wrapper = mount(LifecycleDialogs, { props: { agreement }, attachTo: document.body, global: { plugins: [pinia, createTestI18n()] } })
  wrapper.vm.openStep(step)
  await flushPromises()
  await nextTick()
}

async function setDate(value) {
  const input = document.getElementById('lifecycle-date')
  input.value = value
  input.dispatchEvent(new Event('input'))
  await nextTick()
}

describe('buyer cancels dialog', () => {
  it('shows the money, the goods and the letter, and needs the tick', async () => {
    await openDialogs('buyerCancel')

    expect(text()).toContain('Buyer cancels AGR-0042?')
    const summary = document.querySelector('[data-buyer-cancel-summary]').textContent
    expect(summary).toContain('Paid so far')
    expect(summary).toContain('$210.00')
    expect(summary).toContain('$270.00')
    expect(summary).toContain('Insta360 X4')
    // The letter, as the buyer will get it.
    const preview = document.querySelector('[data-letter-preview]')
    expect(preview.textContent).toContain(CANCELLATION_TEXT.title)
    expect(preview.textContent).toContain('Sokha Chan')
    expect(preview.textContent).toContain('កត់ត្រាដោយ Dara')
    expect(document.querySelector('[role="dialog"]').className).toContain('max-w-4xl')

    const date = document.getElementById('lifecycle-date')
    expect(date.value).toBe(today)
    expect(date.min).toBe('2026-11-30')
    expect(text()).toContain("It can't be before 30-11-2026, the last payment.")
    expect(text()).toContain('Team note (never on the letter)')
    expect(text()).toContain('Keep agreement')

    expect(submitButton().disabled).toBe(true)
    tick().click()
    await nextTick()
    expect(submitButton().disabled).toBe(false)
    expect(submitButton().textContent).toContain("Cancel at buyer's request")
  })

  it('follows the date in the letter and refuses one before the last payment', async () => {
    await openDialogs('buyerCancel')
    tick().click()
    await setDate('2026-12-01')
    expect(document.querySelector('[data-letter-preview]').textContent).toContain('01-12-2026')
    expect(submitButton().disabled).toBe(false)

    await setDate('2026-11-29')
    expect(submitButton().disabled).toBe(true)
    await setDate('2026-11-30')
    expect(submitButton().disabled).toBe(false)
  })

  it('saves the date, the team note and the tick', async () => {
    agreementsApi.transition.mockResolvedValue({ id: 'a1', number: 'AGR-0042', status: 'cancelled', close_reason: 'buyer_request' })
    await openDialogs('buyerCancel')
    await setDate('2026-12-20')
    const note = document.getElementById('lifecycle-note')
    note.value = '  Moving to Siem Reap  '
    note.dispatchEvent(new Event('input'))
    tick().click()
    await nextTick()

    document.getElementById('lifecycle-form').dispatchEvent(new Event('submit'))
    await flushPromises()
    expect(agreementsApi.transition).toHaveBeenCalledWith('a1', 'buyer-cancel', { requested_on: '2026-12-20', note: 'Moving to Siem Reap', confirm: true })
    expect(wrapper.emitted('done')[0][0]).toMatchObject({ step: 'buyerCancel', agreement: { status: 'cancelled' } })
  })

  it('shows the server message when the date is refused', async () => {
    agreementsApi.transition.mockRejectedValue({ response: { status: 422, data: { errors: { requested_on: ['The buyer paid on 30-11-2026, after this date.'] } } } })
    await openDialogs('buyerCancel')
    tick().click()
    await nextTick()
    document.getElementById('lifecycle-form').dispatchEvent(new Event('submit'))
    await flushPromises()
    expect(document.querySelector('#lifecycle-form [role="alert"]').textContent).toContain('The buyer paid on 30-11-2026')
    expect(wrapper.emitted('done')).toBeUndefined()
  })

  it('warns about payments not confirmed yet', async () => {
    usePaymentsStore().byAgreement.a1 = {
      status: 'ready',
      items: [
        { id: 'p1', amountCents: 16000, confirmedAt: '2026-11-15T10:00:00Z', createdAt: '2026-11-14' },
        { id: 'p2', amountCents: 5000, confirmedAt: null, createdAt: '2026-11-30' },
      ],
    }
    await openDialogs('buyerCancel')
    const warning = document.querySelector('[data-unconfirmed-warning]').textContent
    expect(warning).toContain("1 payment ($50.00) hasn't been confirmed yet. The letter counts it as paid.")
    expect(warning).toContain('Ask the owner to confirm.')
  })

  it('is pointed to from Terminate when the buyer withdrew', async () => {
    await openDialogs('terminate')
    expect(document.querySelector('[data-use-buyer-cancel]')).toBeNull()
    ;[...document.querySelectorAll('[role="radio"]')].find((b) => b.textContent.includes('Buyer withdrew')).click()
    await nextTick()
    const pointer = document.querySelector('[data-use-buyer-cancel]')
    expect(pointer.textContent).toContain('Buyer asked to cancel? Use Buyer cancels to send them the letter.')
    pointer.querySelector('button').click()
    await flushPromises()
    expect(text()).toContain('Buyer cancels AGR-0042?')
    expect(tick().checked).toBe(false)
  })

  it('leaves Terminate as it was when Buyer cancels is not allowed', async () => {
    await openDialogs('terminate', { ...base, can: { terminate: true } })
    ;[...document.querySelectorAll('[role="radio"]')].find((b) => b.textContent.includes('Buyer withdrew')).click()
    await nextTick()
    expect(document.querySelector('[data-use-buyer-cancel]')).toBeNull()
  })
})

describe('reopen after the buyer cancelled', () => {
  it('warns that the buyer was told it is final', async () => {
    await openDialogs('reopen', cancelled)
    expect(document.querySelector('[data-reopen-letter-warning]').textContent).toContain("The buyer got a letter saying this cancellation can't be undone.")
    expect(document.getElementById('lifecycle-reason').placeholder).toBe('e.g. Cancelled the wrong agreement')
  })

  it('says nothing extra for other closed agreements', async () => {
    await openDialogs('reopen', { ...base, status: 'terminated', closeReason: 'buyer_withdrew' })
    expect(document.querySelector('[data-reopen-letter-warning]')).toBeNull()
  })
})

describe('closed panel', () => {
  const mountPanel = (agreement) => {
    wrapper = mount(LifecyclePanel, { props: { agreement }, global: { plugins: [createTestI18n()] } })
    return wrapper.findAll('button').map((b) => b.text())
  }

  it('says it was the buyer’s request, keeps the money, and offers the letter and Reopen', async () => {
    expect(mountPanel(cancelled)).toEqual(['Share letter', 'Reopen…'])
    expect(wrapper.text()).toContain("Cancelled on 20-12-2026 · Buyer's request")
    expect(wrapper.text()).toContain('$210.00 paid is kept, not refunded · goods not delivered · Moving to Siem Reap')
    await wrapper.findAll('button')[0].trigger('click')
    expect(wrapper.emitted('action')[0]).toEqual(['share-letter'])
  })

  it('offers only the letter to staff', () => {
    expect(mountPanel({ ...cancelled, can: { reopen: false } })).toEqual(['Share letter'])
  })

  it('keeps the plain Cancelled panel for unpaid cancellations', () => {
    expect(mountPanel({ ...base, status: 'cancelled', closeReason: 'cancelled', closedOn: '2026-12-20', can: { reopen: true } })).toEqual(['Reopen…'])
    expect(wrapper.text()).not.toContain('kept')
  })
})

describe('cancellation letter sheet', () => {
  it('says it is recorded and copies the letter as text', async () => {
    const writeText = vi.fn().mockResolvedValue()
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    wrapper = mount(CancellationLetterDialog, { props: { open: true, agreement: cancelled, fresh: true }, attachTo: document.body, global: { plugins: [pinia, createTestI18n()] } })
    await flushPromises()

    expect(text()).toContain('Cancellation recorded')
    expect(text()).toContain('Send this letter to Sokha Chan.')
    expect(text()).toContain("AGR-0042 is now Cancelled (buyer's request). $210.00 kept · payments locked.")
    expect(document.querySelector('[data-cancellation-letter-dialog]').textContent).toContain(CANCELLATION_TEXT.thanks)
    expect([...document.querySelectorAll('button')].map((b) => b.textContent.trim())).toEqual(expect.arrayContaining(['Copy text', 'Copy image', 'PDF']))

    document.querySelector('[data-copy-letter-text]').click()
    await flushPromises()
    const copied = writeText.mock.calls[0][0]
    expect(copied.startsWith(`${CANCELLATION_TEXT.title}\n\n`)).toBe(true)
    expect(copied).toContain('ថ្ងៃស្នើសុំលុបចោល៖ 20-12-2026\nលេខកិច្ចព្រមព្រៀង៖ AGR-0042')
    expect(useToast().toast.value).toMatchObject({ type: 'success', title: 'Letter text copied' })
  })

  it('shows the same letter again later, without the recorded line', async () => {
    wrapper = mount(CancellationLetterDialog, { props: { open: true, agreement: cancelled }, attachTo: document.body, global: { plugins: [pinia, createTestI18n()] } })
    await flushPromises()
    expect(text()).toContain('Cancellation letter · AGR-0042')
    expect(text()).not.toContain('is now Cancelled')
  })
})

describe('balance and activity', () => {
  it('shows that nothing more is owed', () => {
    usePaymentsStore().byAgreement.a1 = { status: 'ready', items: [] }
    wrapper = mount(AgreementBalanceCard, { props: { agreement: cancelled }, global: { plugins: [pinia, createTestI18n()] } })
    expect(wrapper.find('[data-not-owed]').text()).toBe('Not owed')
    expect(wrapper.text()).not.toContain('$270.00')
    wrapper.unmount()

    wrapper = mount(AgreementBalanceCard, { props: { agreement: base }, global: { plugins: [pinia, createTestI18n()] } })
    expect(wrapper.find('[data-not-owed]').exists()).toBe(false)
    expect(wrapper.text()).toContain('$270.00')
  })

  it('tells who cancelled it, when the buyer asked and what was kept', () => {
    wrapper = mount(AgreementActivityList, {
      props: {
        entries: [
          {
            id: 1,
            event: 'buyer_cancelled',
            causer: { name: 'Dara' },
            properties: { requested_on: '2026-12-20', note: 'Moving to Siem Reap', total_paid_cents: 21000, from: 'active', letter: {} },
            created_at: new Date().toISOString(),
          },
        ],
      },
      global: { plugins: [createTestI18n()] },
    })
    expect(wrapper.text()).toContain("Dara cancelled it at the buyer's request (asked 20-12-2026) · $210.00 kept")
    expect(wrapper.text()).toContain('“Moving to Siem Reap”')
  })

  it('knows a buyer-cancelled agreement', () => {
    expect(isBuyerCancelled(cancelled)).toBe(true)
    expect(isBuyerCancelled({ status: 'cancelled', closeReason: 'cancelled' })).toBe(false)
    expect(isBuyerCancelled({ status: 'terminated', closeReason: 'buyer_withdrew' })).toBe(false)
    expect(isBuyerCancelled(null)).toBe(false)
  })
})
