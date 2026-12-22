import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createTestI18n, flushPromises } from '../../helpers'
import { localIsoDate } from '../../../src/lib/receiptNumber'

const agreementsApi = vi.hoisted(() => ({ transition: vi.fn() }))
const paymentsApi = vi.hoisted(() => ({ create: vi.fn(), list: vi.fn() }))
const customersApi = vi.hoisted(() => ({ suggestions: vi.fn() }))
const publicApi = vi.hoisted(() => ({ agreement: vi.fn() }))
const shopApi = vi.hoisted(() => ({ get: vi.fn() }))
const templatesApi = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ agreementsApi, paymentsApi, customersApi, publicApi, shopApi, templatesApi }))

const { rielToCents, centsToRiel, formatRiel, parseRiel } = await import('../../../src/lib/riel')
const { rielValueCents, toApiPayment, validatePaymentForm } = await import('../../../src/features/payments/paymentModel')
const { getTemplate, registerTemplate } = await import('../../../src/features/agreements/template')
const { default: AgreementDocument } = await import('../../../src/features/agreements/AgreementDocument.vue')
const { default: RecordPaymentDialog } = await import('../../../src/features/payments/RecordPaymentDialog.vue')
const { default: PaymentConfirmationCard } = await import('../../../src/features/payments/PaymentConfirmationCard.vue')
const { default: BuyerNameInput } = await import('../../../src/features/customers/BuyerNameInput.vue')
const { default: BuyerViewPage } = await import('../../../src/features/buyer/BuyerViewPage.vue')
const { default: BuyerLinkDialog } = await import('../../../src/features/agreements/BuyerLinkDialog.vue')
const { default: LifecycleDialogs } = await import('../../../src/features/agreements/lifecycle/LifecycleDialogs.vue')
const { default: LifecyclePanel } = await import('../../../src/features/agreements/lifecycle/LifecyclePanel.vue')
const { default: AgreementActivityList } = await import('../../../src/features/agreements/AgreementActivityList.vue')

const shop = { name: 'ChiOuy', phone: '017 685 141', address: '', logoUrl: '' }
const agreement = {
  id: 'a1',
  number: 'AGR-0007',
  status: 'active',
  model: 'iPhone 17 Pro Max',
  buyerName: 'Sokha',
  buyerPhone: '098 765 432',
  totalPriceCents: 100000,
  totalPaidCents: 35000,
  remainingCents: 65000,
  paymentCount: 1,
  approvedOn: '2026-11-01',
  deliveryDays: 7,
  attention: [],
  can: { record_payment: true },
}

let wrapper
beforeEach(() => {
  setActivePinia(createPinia())
  localStorage.clear()
  ;[agreementsApi, paymentsApi, customersApi, publicApi, shopApi, templatesApi].forEach((api) => Object.values(api).forEach((fn) => fn.mockReset()))
  shopApi.get.mockResolvedValue({ khr_rate: 4100 })
  templatesApi.list.mockResolvedValue({ versions: [], latestVersion: 1 })
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

describe('riel', () => {
  it('converts riel and dollars in whole numbers, always rounding down, like the server', () => {
    expect(rielToCents(410000, 4100)).toBe(10000)
    expect(rielToCents(40000, 4100)).toBe(975) // $9.756… → $9.75, never $9.76
    expect(rielToCents(41040, 4100)).toBe(1000)
    expect(rielToCents(41041, 4100)).toBe(1001)
    expect(centsToRiel(65000, 4100)).toBe(2665000)
    expect(centsToRiel(1001, 4123)).toBe(41271) // 41,271.23 → 41,271
    expect(centsToRiel(0, 4100)).toBe(0)
    expect(formatRiel(410000)).toBe('410,000៛')
    expect(parseRiel('410,000 ៛')).toBe(410000)
    expect(parseRiel('41.5')).toBeNull()
  })

  it('counts paying what remains in riel (rounded down) as exactly the remaining', () => {
    expect(rielValueCents(41271, 4123, 1001)).toBe(1001) // 1000.99 rounded down, but it is all that remains
    expect(rielValueCents(41270, 4123, 1001)).toBe(1000)
    expect(rielValueCents(41272, 4123, 1001)).toBe(1001)
    expect(rielValueCents(41400, 4123, 1001)).toBe(1004)
    expect(rielValueCents(40000, 4100, 19500)).toBe(975)
  })

  it('sends riel payments with the riel amount and the rate', () => {
    expect(toApiPayment({ currency: 'KHR', amountKhr: 410000, khrRate: 4100, amountCents: 10000, paidOn: '2026-12-08', method: 'cash', note: '' })).toEqual({
      currency: 'KHR',
      amount_khr: 410000,
      khr_rate: 4100,
      paid_on: '2026-12-08',
      method: 'cash',
      method_other: null,
      note: null,
    })
  })

  it('validates riel amounts and the rate', () => {
    const check = (form) => validatePaymentForm({ currency: 'KHR', amountKhr: 41000, khrRate: 4100, paidOn: '2026-12-08', ...form }, { available: 65000, today: '2026-12-08' })
    expect(check({})).toEqual({})
    expect(check({ khrRate: 50 })).toEqual({ khrRate: 'rate' })
    expect(check({ amountKhr: null })).toEqual({ amount: 'required' })
    expect(check({ amountKhr: 10 })).toEqual({ amount: 'rielTooSmall' })
    expect(check({ amountKhr: 2665000 })).toEqual({})
    expect(check({ amountKhr: 2670000 })).toEqual({ amount: 'overRemaining' })
  })

  it('records a riel payment from the dialog, showing what it counts for', async () => {
    paymentsApi.create.mockResolvedValue({ data: { id: 'p', agreement_id: 'a1', number: 2, amount_cents: 10000, currency: 'KHR', amount_khr: 410000, khr_rate: 4100, paid_on: localIsoDate() }, agreement: null, payments: [] })
    const pinia = createPinia()
    setActivePinia(pinia)
    wrapper = mount(RecordPaymentDialog, {
      props: { open: true, agreement, payments: [], 'onUpdate:open': (value) => wrapper.setProps({ open: value }) },
      attachTo: document.body,
      global: { plugins: [pinia, createTestI18n()] },
    })
    await flushPromises()

    ;[...document.querySelectorAll('[role="radio"]')].find((radio) => radio.textContent.includes('Riel')).click()
    await nextTick()
    const riel = document.getElementById('pay-amount')
    riel.value = '40,000'
    riel.dispatchEvent(new Event('input'))
    await nextTick()
    await nextTick()
    // $9.756… is rounded down, never up.
    expect(document.body.textContent).toContain('Counts as $9.75 at 4,100៛ = $1')

    riel.value = '410,000'
    riel.dispatchEvent(new Event('input'))
    await nextTick()
    await nextTick()

    expect(document.getElementById('pay-rate').value).toBe('4100')
    expect(document.body.textContent).toContain('Counts as $100.00 at 4,100៛ = $1')
    expect(document.body.textContent).toContain('Remaining 2,665,000៛')
    expect(document.body.textContent).toContain('Paid $450.00 · Remaining $550.00')

    document.getElementById('payment-form').dispatchEvent(new Event('submit'))
    await flushPromises()
    expect(paymentsApi.create.mock.calls[0][1]).toMatchObject({ currency: 'KHR', amount_khr: 410000, khr_rate: 4100 })
    expect(paymentsApi.create.mock.calls[0][1]).not.toHaveProperty('amount')
  })

  it('prints the riel amount and rate on the confirmation', () => {
    wrapper = mount(PaymentConfirmationCard, {
      props: { agreement, shop, payment: { id: 'p', number: 2, amountCents: 10000, currency: 'KHR', amountKhr: 410000, khrRate: 4100, paidOn: '2026-12-08', paidAfterCents: 45000, remainingAfterCents: 55000 } },
    })
    expect(wrapper.text()).toContain('បង់ជាប្រាក់រៀល 410,000៛ · អត្រា 4,100៛ = $1')
  })
})

describe('wording versions', () => {
  it('never falls back to another version, and shows the right one once registered', async () => {
    expect(getTemplate(1).title).toBe('លក្ខខណ្ឌនៃការបង់រំលោះ')
    expect(getTemplate(9)).toBeNull()

    wrapper = mount(AgreementDocument, { props: { agreement: { ...agreement, templateVersion: 9 }, shop } })
    expect(wrapper.text()).toContain('កំពុងផ្ទុកពាក្យពេចន៍')
    await flushPromises()
    expect(templatesApi.list).toHaveBeenCalled()

    registerTemplate(9, { ...getTemplate(1), title: 'លក្ខខណ្ឌថ្មី' })
    await nextTick()
    expect(wrapper.text()).toContain('លក្ខខណ្ឌថ្មី')
  })

  it('shows wording being edited in place of a stored version', () => {
    wrapper = mount(AgreementDocument, { props: { agreement: null, shop, templateOverride: { ...getTemplate(1), title: 'កំពុងកែ' } } })
    expect(wrapper.text()).toContain('កំពុងកែ')
  })
})

describe('buyer suggestions', () => {
  it('suggests past buyers and fills the phone when one is picked', async () => {
    vi.useFakeTimers()
    customersApi.suggestions.mockResolvedValue([{ phone_key: '098765432', name: 'Sokha Lim', phone: '098 765 432' }])
    wrapper = mount(BuyerNameInput, { props: { id: 'buyer', modelValue: '', 'onUpdate:modelValue': (value) => wrapper.setProps({ modelValue: value }) }, attachTo: document.body, global: { plugins: [createTestI18n()] } })

    const input = wrapper.find('input')
    await input.trigger('focus')
    await input.setValue('sok')
    await vi.advanceTimersByTimeAsync(300)
    await flushPromisesFake()

    expect(customersApi.suggestions).toHaveBeenCalledWith('sok')
    const option = wrapper.find('[role="option"]')
    expect(option.text()).toContain('Sokha Lim')
    expect(option.text()).toContain('098 765 432')
    await option.trigger('mousedown')
    expect(wrapper.emitted('pick')[0][0]).toMatchObject({ name: 'Sokha Lim', phone: '098 765 432' })
    expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['Sokha Lim'])
    vi.useRealTimers()
  })
})

async function flushPromisesFake() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve()
  await nextTick()
}

describe('buyer page', () => {
  const payload = {
    shop: { name: 'ChiOuy', address: '', phone: '017 685 141', logo_url: null },
    agreement: {
      number: 'AGR-0007', status: 'active', template_version: 1, title: 'iPhone 17 Pro Max', model: 'iPhone 17 Pro Max', total_price_cents: 100000,
      buyer_name: 'Sokha', buyer_phone: '098 ••• 432', seller_name: 'ChiOuy', seller_phone: '017 685 141', delivery_days: 7,
      approved_on: '2026-11-01', total_paid_cents: 35000, remaining_cents: 65000, progress_pct: 35, payment_count: 1,
    },
    payments: [{ id: 'p1', number: 1, paid_on: '2026-11-10', amount_cents: 35000, currency: 'KHR', amount_khr: 1435000, khr_rate: 4100, method: 'cash', paid_after_cents: 35000, remaining_after_cents: 65000 }],
    template: null,
  }

  it('shows the balance and payments, in Khmer first', async () => {
    publicApi.agreement.mockResolvedValue(payload)
    const i18n = createTestI18n()
    wrapper = mount(BuyerViewPage, { props: { token: 'x'.repeat(43) }, global: { plugins: [i18n] } })
    await flushPromises()

    expect(publicApi.agreement).toHaveBeenCalledWith('x'.repeat(43))
    expect(i18n.global.locale.value).toBe('km')
    const text = wrapper.text()
    expect(text).toContain('$650.00')
    expect(text).toContain('1,435,000៛')
    expect(text).toContain('កំពុងបង់ · បានបង់ 35%')
    expect(text).toContain('English')
  })

  it('says when a link no longer works', async () => {
    publicApi.agreement.mockRejectedValue({ response: { status: 404 } })
    wrapper = mount(BuyerViewPage, { props: { token: 'y'.repeat(43) }, global: { plugins: [createTestI18n('en')] } })
    localStorage.setItem('receipt-pdf-creation-locale', 'en')
    await flushPromises()
    expect(wrapper.text()).toMatch(/no longer active|លែងដំណើរការ/)
  })
})

describe('buyer link dialog', () => {
  async function mountDialog(extra = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)
    wrapper = mount(BuyerLinkDialog, { props: { open: true, agreement: { ...agreement, shareToken: null, ...extra } }, attachTo: document.body, global: { plugins: [pinia, createTestI18n()] } })
    await nextTick()
  }

  it('turns the link on', async () => {
    agreementsApi.transition.mockResolvedValue({ id: 'a1', number: 'AGR-0007', share_token: 't'.repeat(43) })
    await mountDialog()
    ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Turn on link').click()
    await flushPromises()
    expect(agreementsApi.transition).toHaveBeenCalledWith('a1', 'share', {})
  })

  it('shows the link and turns it off', async () => {
    agreementsApi.transition.mockResolvedValue({ id: 'a1', number: 'AGR-0007', share_token: null })
    await mountDialog({ shareToken: 'abc'.padEnd(43, 'z') })
    expect(document.getElementById('buyer-link').value).toMatch(/#\/s\/abcz+$/)
    ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Turn off link').click()
    await flushPromises()
    expect(agreementsApi.transition).toHaveBeenCalledWith('a1', 'unshare', {})
  })
})

describe('model swap', () => {
  async function mountSwap(extra = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)
    wrapper = mount(LifecycleDialogs, { props: { agreement: { ...agreement, ...extra } }, attachTo: document.body, global: { plugins: [pinia, createTestI18n()] } })
    wrapper.vm.openStep('swap')
    await nextTick()
    await nextTick()
  }
  const submitButton = () => document.querySelector('button[form="lifecycle-form"]')

  it('needs the new model and the buyer agreeing, and carries the money over', async () => {
    agreementsApi.transition.mockResolvedValue({ id: 'a2', number: 'AGR-0008', status: 'active' })
    await mountSwap()
    expect(document.body.textContent).toContain('$350.00 already paid carries over')
    expect(submitButton().disabled).toBe(true)

    const model = document.getElementById('swap-model')
    model.value = 'Galaxy S26 Ultra'
    model.dispatchEvent(new Event('input'))
    document.querySelector('[role="dialog"] input[type="checkbox"]').click()
    await nextTick()
    expect(submitButton().disabled).toBe(false)

    document.getElementById('lifecycle-form').dispatchEvent(new Event('submit'))
    await flushPromises()
    expect(agreementsApi.transition).toHaveBeenCalledWith('a1', 'swap', expect.objectContaining({ model: 'Galaxy S26 Ultra', total_price: '1000.00', delivery_days: 7, consent: true, refund_method: null }))
    expect(wrapper.emitted('done')[0][0]).toMatchObject({ step: 'swap', agreement: { number: 'AGR-0008' } })
  })

  it('asks how the difference goes back when the new model costs less than what was paid', async () => {
    await mountSwap()
    const price = document.getElementById('swap-price')
    price.value = '300'
    price.dispatchEvent(new Event('input'))
    await nextTick()
    expect(document.body.textContent).toContain('$50.00 goes back to the buyer')
    expect(document.body.textContent).toContain('Paid back by')
  })

  it('shows a swapped agreement with a link to the new one', async () => {
    wrapper = mount(LifecyclePanel, {
      props: { agreement: { ...agreement, status: 'swapped', closedOn: '2026-12-09', swappedTo: { id: 'a2', number: 'AGR-0008' }, refundAmountCents: null, can: {} } },
      global: { plugins: [createTestI18n()] },
    })
    expect(wrapper.text()).toContain('Swapped to AGR-0008 on 09-12-2026')
    await wrapper.find('button').trigger('click')
    expect(wrapper.emitted('action')[0]).toEqual(['open-swapped'])
  })
})

describe('activity for Phase 6 events', () => {
  it('describes swaps, the buyer link and wording changes', () => {
    const at = new Date().toISOString()
    wrapper = mount(AgreementActivityList, {
      props: {
        entries: [
          { id: 1, event: 'swapped_to', causer: { name: 'Chi' }, properties: { to: 'AGR-0008', model: 'Galaxy S26' }, created_at: at },
          { id: 2, event: 'share_enabled', causer: { name: 'Dara' }, properties: {}, created_at: at },
          { id: 3, event: 'wording_upgraded', causer: { name: 'Dara' }, properties: { from: 1, to: 2 }, created_at: at },
          { id: 4, event: 'payment_recorded', causer: { name: 'Dara' }, properties: { amount_cents: 10000, currency: 'KHR', amount_khr: 410000, paid_on: '2026-12-08' }, created_at: at },
        ],
      },
      global: { plugins: [createTestI18n()] },
    })
    const text = wrapper.text()
    expect(text).toContain('Chi swapped it to AGR-0008 (Galaxy S26)')
    expect(text).toContain('Dara turned on the buyer link')
    expect(text).toContain('Dara switched the wording from version 1 to 2')
    expect(text).toContain('Dara recorded a payment of $100.00 (410,000៛) (08-12-2026)')
  })
})
