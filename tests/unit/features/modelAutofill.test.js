import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, nextTick, reactive, shallowRef } from 'vue'
import { mount } from '@vue/test-utils'
import { createTestI18n, flushPromises } from '../../helpers'

// Phase 7b: picking a model used before fills in the model and its latest price.

const agreementsApi = vi.hoisted(() => ({ models: vi.fn() }))
vi.mock('../../../src/api/endpoints', () => ({ agreementsApi }))

const { default: ModelInput } = await import('../../../src/features/agreements/ModelInput.vue')
const { default: AgreementForm } = await import('../../../src/features/agreements/AgreementForm.vue')
const { default: Dialog } = await import('../../../src/components/ui/Dialog.vue')
const { AgreementEditorKey } = await import('../../../src/features/agreements/editorContext')
const { emptyForm } = await import('../../../src/features/agreements/agreementModel')

const ROWS = [
  { model: 'Insta360 X3', total_price_cents: 21000, agreement_number: 'AGR-0022', used_on: '2026-12-09', uses: 14 },
  { model: 'Insta360 X4', total_price_cents: 28900, agreement_number: 'AGR-0019', used_on: '2026-12-02', uses: 1 },
]
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

let wrapper
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})
beforeEach(() => {
  agreementsApi.models.mockReset()
  agreementsApi.models.mockResolvedValue(ROWS)
})

function mountInput(props = {}) {
  wrapper = mount(ModelInput, {
    props: {
      id: 'model',
      modelValue: '',
      price: null,
      'onUpdate:modelValue': (value) => wrapper.setProps({ modelValue: value }),
      'onUpdate:price': (value) => wrapper.setProps({ price: value }),
      ...props,
    },
    attachTo: document.body,
    global: { plugins: [createTestI18n()] },
  })
  return wrapper
}

const options = () => wrapper.findAll('[role="option"]')
const note = () => wrapper.find('[role="status"]')

describe('model suggestions', () => {
  it('lists recent models on focus, and picking one fills the model and the price', async () => {
    mountInput()
    await wrapper.find('input').trigger('focus')
    await flushPromises()

    expect(agreementsApi.models).toHaveBeenCalledWith({ search: '', except: null })
    expect(wrapper.text()).toContain('Recent models')
    expect(wrapper.find('[role="listbox"]').attributes('aria-label')).toBe('Recent models')
    expect(wrapper.find('input').attributes('aria-expanded')).toBe('true')
    expect(options()).toHaveLength(2)
    expect(options()[0].text()).toContain('Insta360 X3')
    expect(options()[0].text()).toContain('AGR-0022 · 09-12-2026 · used 14 times')
    expect(options()[0].text()).toContain('$210.00')
    expect(options()[1].text()).toContain('used once')

    await options()[0].trigger('mousedown')
    expect(wrapper.props('modelValue')).toBe('Insta360 X3')
    expect(wrapper.props('price')).toBe(21000)
    expect(wrapper.emitted('pick')[0][0]).toMatchObject({ model: 'Insta360 X3' })
    expect(options()).toHaveLength(0)
    // Where the price came from; nothing to undo, the price was empty.
    expect(note().text()).toBe('Price $210.00 from AGR-0022 (09-12-2026)')
    expect(note().find('button').exists()).toBe(false)
  })

  it('offers Undo when it replaced a different price, and the note goes once the price is edited', async () => {
    mountInput({ price: 20000 })
    await wrapper.find('input').trigger('focus')
    await flushPromises()
    await options()[0].trigger('mousedown')

    expect(wrapper.props('price')).toBe(21000)
    const undo = note().find('button')
    expect(undo.text()).toBe('Undo, back to $200.00')
    await undo.trigger('click')
    expect(wrapper.props('price')).toBe(20000)
    expect(note().exists()).toBe(false)

    await wrapper.find('input').trigger('focus')
    await wrapper.setProps({ modelValue: '' })
    await flushPromises()
    await options()[1].trigger('mousedown')
    expect(note().exists()).toBe(true)
    await wrapper.setProps({ price: 30000 })
    expect(note().exists()).toBe(false)
  })

  it('searches as you type, and the keyboard picks', async () => {
    mountInput({ except: 'a9' })
    const input = wrapper.find('input')
    await input.trigger('focus')
    await flushPromises()
    agreementsApi.models.mockResolvedValue([ROWS[1]])

    await input.setValue('x4')
    await wait(250)
    await flushPromises()
    expect(agreementsApi.models).toHaveBeenLastCalledWith({ search: 'x4', except: 'a9' })
    expect(wrapper.text()).not.toContain('Recent models')
    expect(wrapper.find('[role="listbox"]').attributes('aria-label')).toBe('Models used before')

    await input.trigger('keydown', { key: 'ArrowDown' })
    expect(input.attributes('aria-activedescendant')).toBe(options()[0].attributes('id'))
    await input.trigger('keydown', { key: 'Enter' })
    expect(wrapper.props('modelValue')).toBe('Insta360 X4')
    expect(wrapper.props('price')).toBe(28900)
  })

  it("doesn't fill the price when it can't change, and suggests nothing when locked", async () => {
    mountInput({ fillPrice: false, price: 50000 })
    await wrapper.find('input').trigger('focus')
    await flushPromises()
    await options()[0].trigger('mousedown')
    expect(wrapper.props('modelValue')).toBe('Insta360 X3')
    expect(wrapper.props('price')).toBe(50000)
    expect(note().exists()).toBe(false)
    wrapper.unmount()

    agreementsApi.models.mockClear()
    mountInput({ disabled: true })
    await wrapper.find('input').trigger('focus')
    await flushPromises()
    expect(agreementsApi.models).not.toHaveBeenCalled()
  })

  it('in a dialog, Esc closes the suggestions first and the dialog only after', async () => {
    const onUpdate = vi.fn()
    wrapper = mount(
      { render: () => h(Dialog, { open: true, title: 'Swap', 'onUpdate:open': onUpdate }, () => h(ModelInput, { id: 'swap-model', modelValue: '' })) },
      { attachTo: document.body, global: { plugins: [createTestI18n()] } },
    )
    await nextTick()
    const input = document.getElementById('swap-model')
    input.dispatchEvent(new FocusEvent('focus'))
    await flushPromises()
    expect(input.getAttribute('aria-expanded')).toBe('true')

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(onUpdate).not.toHaveBeenCalled()

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(onUpdate).toHaveBeenCalledWith(false)
  })
})

describe('agreement form', () => {
  function mountForm(locked = [], agreement = { id: 'a9' }) {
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

  it('fills the model and price of a new agreement, leaving its own draft out of the list', async () => {
    const editor = mountForm()
    await wrapper.find('input[role="combobox"]').trigger('focus')
    await flushPromises()
    expect(agreementsApi.models).toHaveBeenCalledWith({ search: '', except: 'a9' })

    await wrapper.find('[role="option"]').trigger('mousedown')
    expect(editor.form.model).toBe('Insta360 X3')
    expect(editor.form.totalPriceCents).toBe(21000)
    expect(editor.focusedField.value).toBe('model')
  })

  it('starts a new agreement at the model, with the list open, when there is a mouse', async () => {
    const matchMedia = vi.fn((query) => ({ matches: query === '(pointer: fine)' }))
    vi.stubGlobal('matchMedia', matchMedia)
    try {
      mountForm([], null)
      await flushPromises()
      expect(document.activeElement).toBe(wrapper.find('input[role="combobox"]').element)
      expect(agreementsApi.models).toHaveBeenCalledWith({ search: '', except: null })
      expect(wrapper.findAll('[role="option"]')).toHaveLength(2)
      wrapper.unmount()

      // Touch screens and existing drafts: nothing pops up unasked.
      agreementsApi.models.mockClear()
      matchMedia.mockImplementation(() => ({ matches: false }))
      mountForm([], null)
      await flushPromises()
      wrapper.unmount()
      matchMedia.mockImplementation((query) => ({ matches: query === '(pointer: fine)' }))
      mountForm()
      await flushPromises()
      expect(agreementsApi.models).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps the price when only the price is locked', async () => {
    const editor = mountForm(['totalPrice'])
    editor.form.totalPriceCents = 9900
    await wrapper.find('input[role="combobox"]').trigger('focus')
    await flushPromises()
    await wrapper.find('[role="option"]').trigger('mousedown')
    expect(editor.form.model).toBe('Insta360 X3')
    expect(editor.form.totalPriceCents).toBe(9900)
  })
})
