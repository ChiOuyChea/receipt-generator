import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive, shallowRef } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createTestI18n, flushPromises } from '../../helpers'

// Phase 7d: the payment schedule in the app (team only): picker, list, dialog, history, editor.

const agreementsApi = vi.hoisted(() => ({ update: vi.fn(), models: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ agreementsApi }))

const schedule = await import('../../../src/features/agreements/schedule')
const { fromApiAgreement, toApiContent, emptyForm } = await import('../../../src/features/agreements/agreementModel')
const { addDaysIso } = await import('../../../src/features/payments/paymentModel')
const { localIsoDate } = await import('../../../src/lib/receiptNumber')
const { default: PaymentScheduleField } = await import('../../../src/features/agreements/PaymentScheduleField.vue')
const { default: AgreementListRow } = await import('../../../src/features/agreements/AgreementListRow.vue')
const { default: ScheduleDialog } = await import('../../../src/features/agreements/ScheduleDialog.vue')
const { default: AgreementActivityList } = await import('../../../src/features/agreements/AgreementActivityList.vue')
const { default: AgreementForm } = await import('../../../src/features/agreements/AgreementForm.vue')
const { AgreementEditorKey } = await import('../../../src/features/agreements/editorContext')

const en = createTestI18n().global.t
const km = createTestI18n('km').global.t
const today = localIsoDate()
const shown = (iso) => iso.split('-').reverse().join('-')

let wrapper
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})
beforeEach(() => {
  setActivePinia(createPinia())
  agreementsApi.update.mockReset()
})

describe('schedule rules (the same as the server)', () => {
  it('works out the next date in days, weeks and calendar months', () => {
    const next = schedule.nextPaymentDate
    expect(next('2026-12-01', 7, 'day')).toBe('2026-12-08')
    expect(next('2026-12-01', 2, 'week')).toBe('2026-12-15')
    expect(next('2026-12-15', 1, 'month')).toBe('2027-01-15')
    // The last day of a shorter month, as for clause 4.
    expect(next('2027-01-31', 1, 'month')).toBe('2027-02-28')
    expect(next('2028-01-31', 1, 'month')).toBe('2028-02-29')
    expect(next('2026-10-31', 1, 'month')).toBe('2026-11-30')
    expect(next('2026-11-30', 3, 'month')).toBe('2027-02-28')
    expect(next('2026-12-01', null, null)).toBeNull()
  })

  it('names schedules and how the next payment stands, in both languages', () => {
    expect(schedule.scheduleLabel(en, 1, 'day')).toBe('Every day')
    expect(schedule.scheduleLabel(en, 7, 'day')).toBe('Every 7 days')
    expect(schedule.scheduleLabel(en, 2, 'week')).toBe('Every 2 weeks')
    expect(schedule.scheduleLabel(en, 1, 'month')).toBe('Every month')
    expect(schedule.scheduleLabel(km, 7, 'day')).toBe('រៀងរាល់ 7 ថ្ងៃម្ដង')
    expect(schedule.scheduleLabel(en, null, null)).toBe('')

    expect(schedule.dueStatus(en, -3)).toEqual({ tone: 'late', text: '3 days late' })
    expect(schedule.dueStatus(en, -1)).toEqual({ tone: 'late', text: '1 day late' })
    expect(schedule.dueStatus(en, 0)).toEqual({ tone: 'soon', text: 'Due today' })
    expect(schedule.dueStatus(en, 1)).toEqual({ tone: 'soon', text: 'Due tomorrow' })
    expect(schedule.dueStatus(en, 2)).toEqual({ tone: 'soon', text: 'Due in 2 days' })
    expect(schedule.dueStatus(en, 5)).toEqual({ tone: 'later', text: 'Due in 5 days' })
    expect(schedule.dueStatus(km, -3).text).toBe('យឺត 3 ថ្ងៃ')
  })

  it('counts from approval or the last payment, only while active', () => {
    const active = { status: 'active', approvedOn: '2026-12-01', lastPaymentOn: null }
    expect(schedule.scheduleFrom(active)).toEqual({ date: '2026-12-01', kind: 'approval' })
    expect(schedule.scheduleFrom({ ...active, lastPaymentOn: '2026-12-10' })).toEqual({ date: '2026-12-10', kind: 'payment' })
    expect(schedule.scheduleFrom({ ...active, status: 'draft', approvedOn: null })).toBeNull()
    expect(schedule.scheduleFrom({ ...active, status: 'paid' })).toBeNull()
  })

  it('reads the schedule from the API and never sends half of one', () => {
    const agreement = fromApiAgreement({
      payment_every: 7,
      payment_unit: 'day',
      next_payment_on: '2026-12-08',
      next_payment_days: -3,
      editable_fields: ['internal_note', 'payment_every', 'payment_unit'],
    })
    expect(agreement).toMatchObject({ paymentEvery: 7, paymentUnit: 'day', nextPaymentOn: '2026-12-08', nextPaymentDays: -3 })
    expect(agreement.editableFields).toContain('paymentSchedule')

    expect(toApiContent(emptyForm())).toMatchObject({ payment_every: null, payment_unit: null })
    expect(toApiContent({ ...emptyForm(), paymentEvery: 2, paymentUnit: 'week' })).toMatchObject({ payment_every: 2, payment_unit: 'week' })
    expect(toApiContent({ ...emptyForm(), paymentEvery: 7, paymentUnit: null })).toMatchObject({ payment_every: null, payment_unit: null })
    expect(emptyForm({ paymentEvery: 1, paymentUnit: 'month' })).toMatchObject({ paymentEvery: 1, paymentUnit: 'month' })
  })
})

describe('schedule picker', () => {
  function mountField(props = {}) {
    wrapper = mount(PaymentScheduleField, {
      props: {
        id: 'schedule',
        label: 'Payment schedule',
        every: null,
        unit: null,
        'onUpdate:every': (value) => wrapper.setProps({ every: value }),
        'onUpdate:unit': (value) => wrapper.setProps({ unit: value }),
        ...props,
      },
      attachTo: document.body,
      global: { plugins: [createTestI18n()] },
    })
  }
  const chip = (label) => wrapper.findAll('[role="radio"]').find((radio) => radio.text() === label)
  const checked = () => wrapper.find('[role="radio"][aria-checked="true"]').text()
  const hint = () => wrapper.find('#schedule-hint').text().replace(/\s+/g, ' ')

  it('offers None, the common schedules and Custom, and explains the rule', async () => {
    mountField()
    expect(wrapper.findAll('[role="radio"]').map((radio) => radio.text())).toEqual(['None', 'Every day', 'Every 7 days', 'Every 2 weeks', 'Every month', 'Custom…'])
    expect(checked()).toBe('None')
    expect(hint()).toContain('No due dates')

    await chip('Every 7 days').trigger('click')
    expect(wrapper.props()).toMatchObject({ every: 7, unit: 'day' })
    expect(checked()).toBe('Every 7 days')
    expect(hint()).toBe('First payment expected 7 days after approval, then 7 days after each payment.')

    await chip('None').trigger('click')
    expect(wrapper.props()).toMatchObject({ every: null, unit: null })
  })

  it('takes any count of days, weeks or months, never leaving half a schedule', async () => {
    mountField()
    await chip('Custom…').trigger('click')
    expect(wrapper.props()).toMatchObject({ every: 10, unit: 'day' })
    const count = wrapper.find('#schedule-count')
    await count.setValue('30')
    expect(wrapper.props('every')).toBe(30)
    // An empty box keeps the last valid count until something valid is typed.
    await count.setValue('')
    expect(wrapper.props('every')).toBe(30)
    await count.trigger('blur')
    expect(count.element.value).toBe('30')
    // Months go up to 12.
    await wrapper.find('#schedule-unit').setValue('month')
    expect(wrapper.props()).toMatchObject({ every: 12, unit: 'month' })
    // Custom stays open even when the count matches a common schedule.
    await count.setValue('1')
    expect(wrapper.props()).toMatchObject({ every: 1, unit: 'month' })
    expect(checked()).toBe('Custom…')
  })

  it('previews the next payment date when it counts from a known day', () => {
    const approved = addDaysIso(today, -10)
    mountField({ every: 7, unit: 'day', from: { date: approved, kind: 'approval' } })
    expect(hint()).toBe(`Next payment: ${shown(addDaysIso(today, -3))} · 3 days late 7 days after approval (${shown(approved)}), then 7 days after each payment.`)
    expect(wrapper.find('#schedule-hint span').classes()).toContain('text-rose-700')
  })

  it('shows a locked schedule as text', () => {
    mountField({ every: 2, unit: 'week', disabled: true })
    expect(wrapper.find('[role="radiogroup"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Every 2 weeks')
  })
})

describe('agreements list row', () => {
  const router = () =>
    createRouter({ history: createMemoryHistory(), routes: [{ path: '/a/:id', name: 'agreement', component: { template: '<div />' } }] })
  const base = {
    id: 'a1',
    number: 'AGR-0006',
    status: 'active',
    model: 'Insta360 X3',
    buyerName: 'Chantha',
    buyerPhone: '017925546',
    totalPriceCents: 21000,
    totalPaidCents: 6341,
    remainingCents: 14659,
    lastPaymentOn: '2026-11-08',
    approvedOn: '2026-10-01',
    attention: [],
    can: { update: true, record_payment: true },
    editableFields: ['buyerPhone', 'sellerPhone', 'internalNote', 'paymentSchedule'],
  }
  const mountRow = (agreement) => {
    wrapper = mount(AgreementListRow, { props: { agreement: { ...base, ...agreement }, actionColumn: true }, global: { plugins: [createTestI18n(), router()] } })
  }
  const text = () => wrapper.text().replace(/\s+/g, ' ')

  it('shows the schedule, the next payment and how late it is', () => {
    mountRow({ paymentEvery: 1, paymentUnit: 'month', nextPaymentOn: '2026-12-08', nextPaymentDays: -3, attention: ['payment_late'] })
    expect(text()).toContain('Payment 3 days late')
    expect(text()).toContain('Every month')
    expect(text()).toContain('08-12-2026')
    expect(text()).toContain('Next payment 08-12-2026 · 3 days late · Every month')
    expect(wrapper.find('button[aria-label^="Set a payment schedule"]').exists()).toBe(false)
  })

  it('ranks clause 4 above the schedule, and names due-soon days', () => {
    mountRow({ paymentEvery: 1, paymentUnit: 'month', nextPaymentOn: '2026-08-01', nextPaymentDays: -92, attention: ['reminder_due', 'payment_late'] })
    expect(text()).toContain('Reminder due')
    expect(text()).not.toContain('Payment 92 days late')
    expect(text()).toContain('92 days late')
    wrapper.unmount()

    mountRow({ paymentEvery: 7, paymentUnit: 'day', nextPaymentOn: '2026-12-11', nextPaymentDays: 0, attention: ['payment_due_soon'] })
    expect(text()).toContain('Payment due today')
  })

  it('offers "Set" on active agreements without a schedule, above the row link', async () => {
    mountRow({})
    const buttons = wrapper.findAll('button[aria-label="Set a payment schedule for AGR-0006"]')
    // One for each layout (wide column, under the date, phone line); CSS shows one at a time.
    expect(buttons.length).toBeGreaterThan(0)
    for (const button of buttons) {
      expect(button.element.closest('a')).toBeNull()
      expect(button.classes()).toContain('z-[2]')
    }
    await buttons[0].trigger('click')
    expect(wrapper.emitted('set-schedule')[0][0]).toMatchObject({ id: 'a1' })
    wrapper.unmount()

    mountRow({ status: 'paid', can: {}, editableFields: ['internalNote'] })
    expect(wrapper.find('button[aria-label^="Set a payment schedule"]').exists()).toBe(false)
  })

  it('says a draft schedule starts at approval', () => {
    mountRow({ status: 'draft', paymentEvery: 7, paymentUnit: 'day', can: {} })
    expect(text()).toContain('Starts at approval')
    expect(text()).toContain('Every 7 days')
  })
})

describe('schedule dialog', () => {
  const apiAgreement = (extra = {}) => ({
    id: 'a1',
    number: 'AGR-0013',
    status: 'active',
    approved_on: addDaysIso(today, -3),
    last_payment_on: null,
    lock_version: 3,
    payment_every: null,
    payment_unit: null,
    editable_fields: ['payment_every', 'payment_unit'],
    can: { update: true },
    ...extra,
  })

  function mountDialog(agreement) {
    wrapper = mount(ScheduleDialog, {
      props: { open: false, agreement, 'onUpdate:open': (value) => wrapper.setProps({ open: value }) },
      attachTo: document.body,
      global: { plugins: [createTestI18n()] },
    })
    return wrapper.setProps({ open: true })
  }
  const radio = (label) => [...document.querySelectorAll('[role="radio"]')].find((el) => el.textContent.trim() === label)
  const saveButton = () => [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === 'Save schedule')

  it('saves only the schedule, with the version it was opened on', async () => {
    const agreement = fromApiAgreement(apiAgreement())
    await mountDialog(agreement)
    expect(document.body.textContent).toContain('Payment schedule · AGR-0013')
    expect(saveButton().disabled).toBe(true)

    radio('Every 7 days').click()
    await nextTick()
    expect(document.body.textContent).toContain(`Next payment: ${shown(addDaysIso(today, 4))} · Due in 4 days`)
    agreementsApi.update.mockResolvedValue(apiAgreement({ lock_version: 4, payment_every: 7, payment_unit: 'day' }))
    saveButton().click()
    await flushPromises()

    expect(agreementsApi.update).toHaveBeenCalledWith('a1', { lock_version: 3, payment_every: 7, payment_unit: 'day' })
    expect(wrapper.emitted('saved')[0][0]).toMatchObject({ paymentEvery: 7, lockVersion: 4 })
    expect(wrapper.props('open')).toBe(false)
  })

  it("shows someone else's change instead of overwriting it", async () => {
    await mountDialog(fromApiAgreement(apiAgreement()))
    radio('Every month').click()
    await nextTick()
    agreementsApi.update.mockRejectedValueOnce({ response: { status: 409, data: { data: apiAgreement({ lock_version: 5, payment_every: 2, payment_unit: 'week' }) } } })
    saveButton().click()
    await flushPromises()

    expect(document.querySelector('[role="alert"]').textContent).toContain('Someone else changed AGR-0013 just now')
    expect(document.querySelector('[role="radio"][aria-checked="true"]').textContent.trim()).toBe('Every 2 weeks')
    expect(wrapper.props('open')).toBe(true)

    radio('Every month').click()
    await nextTick()
    agreementsApi.update.mockResolvedValue(apiAgreement({ lock_version: 6, payment_every: 1, payment_unit: 'month' }))
    saveButton().click()
    await flushPromises()
    expect(agreementsApi.update).toHaveBeenLastCalledWith('a1', { lock_version: 5, payment_every: 1, payment_unit: 'month' })
  })

  it('saves on the new version when something other than the schedule changed', async () => {
    await mountDialog(fromApiAgreement(apiAgreement()))
    radio('Every month').click()
    await nextTick()
    // A payment was recorded meanwhile: a new version, the same (empty) schedule.
    agreementsApi.update
      .mockRejectedValueOnce({ response: { status: 409, data: { data: apiAgreement({ lock_version: 4, last_payment_on: today }) } } })
      .mockResolvedValueOnce(apiAgreement({ lock_version: 5, payment_every: 1, payment_unit: 'month' }))
    saveButton().click()
    await flushPromises()

    expect(agreementsApi.update).toHaveBeenCalledTimes(2)
    expect(agreementsApi.update).toHaveBeenLastCalledWith('a1', { lock_version: 4, payment_every: 1, payment_unit: 'month' })
    expect(document.querySelector('[role="alert"]')).toBeNull()
    expect(wrapper.props('open')).toBe(false)
  })
})

describe('history and editor', () => {
  it('shows a schedule change in the agreement history', () => {
    wrapper = mount(AgreementActivityList, {
      props: {
        entries: [
          { id: 1, event: 'corrected', causer: { name: 'Dara' }, properties: { changes: { payment_schedule: { old: null, new: { every: 1, unit: 'month' } } } }, created_at: '2026-12-11T09:00:00+07:00' },
        ],
      },
      global: { plugins: [createTestI18n()] },
    })
    const text = wrapper.text()
    expect(text).toContain('Payment schedule')
    expect(text).toContain('None')
    expect(text).toContain('Every month')
    expect(text).not.toContain('payment_schedule')
  })

  function mountForm({ locked = [], agreement = null } = {}) {
    const editor = {
      form: reactive(emptyForm({ sellerName: 'ChiOuy', sellerPhone: '017 685 141' })),
      fieldErrors: reactive({}),
      focusedField: shallowRef(''),
      agreement: shallowRef(agreement),
      isLocked: (field) => locked.includes(field),
      setTitle: vi.fn(),
      linkTitleToModel: vi.fn(),
      resetSellerToShop: vi.fn(),
    }
    wrapper = mount(AgreementForm, { attachTo: document.body, global: { plugins: [createTestI18n()], provide: { [AgreementEditorKey]: editor } } })
    return editor
  }

  it('sets the schedule in the team-only part of the editor, not printed', async () => {
    const editor = mountForm()
    expect(wrapper.text()).toContain('Team only · not printed')
    await wrapper.findAll('[role="radio"]').find((radio) => radio.text() === 'Every 2 weeks').trigger('click')
    expect(editor.form).toMatchObject({ paymentEvery: 2, paymentUnit: 'week' })
    // Choosing a schedule highlights nothing in the document preview.
    expect(editor.focusedField.value).toBe('')
  })

  it('shows the schedule as text once it is locked (paid or closed)', () => {
    const editor = mountForm({ locked: ['paymentSchedule'], agreement: { id: 'a1', status: 'paid' } })
    editor.form.paymentEvery = 7
    editor.form.paymentUnit = 'day'
    return nextTick().then(() => {
      expect(wrapper.findAll('[role="radiogroup"]').filter((group) => group.attributes('aria-label') === 'Payment schedule')).toHaveLength(0)
      expect(wrapper.text()).toContain('Every 7 days')
    })
  })
})
