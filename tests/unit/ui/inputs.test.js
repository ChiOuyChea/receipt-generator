import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import MoneyInput from '../../../src/components/ui/MoneyInput.vue'
import ChipGroup from '../../../src/components/ui/ChipGroup.vue'
import FileDrop from '../../../src/components/ui/FileDrop.vue'
import Textarea from '../../../src/components/ui/Textarea.vue'
import { createTestI18n } from '../../helpers'

function withModel(component, props) {
  const wrapper = mount(component, {
    props: { ...props, 'onUpdate:modelValue': (value) => wrapper.setProps({ modelValue: value }) },
    global: { plugins: [createTestI18n()] },
  })
  return wrapper
}

describe('MoneyInput', () => {
  it('emits integer cents while typing and tidies the text on blur', async () => {
    const wrapper = withModel(MoneyInput, { modelValue: null })
    const input = wrapper.get('input')

    await input.setValue('1,250.5')
    expect(wrapper.emitted('update:modelValue').at(-1)).toEqual([125050])

    await input.trigger('blur')
    expect(input.element.value).toBe('1,250.50')
  })

  it('emits null for invalid text but keeps what was typed', async () => {
    const wrapper = withModel(MoneyInput, { modelValue: 500 })
    const input = wrapper.get('input')
    expect(input.element.value).toBe('5.00')

    await input.setValue('12abc')
    expect(wrapper.emitted('update:modelValue').at(-1)).toEqual([null])
    expect(input.element.value).toBe('12abc')
  })

  it('shows amounts set from outside, e.g. a "Remaining" chip', async () => {
    const wrapper = withModel(MoneyInput, { modelValue: null })
    await wrapper.setProps({ modelValue: 65000 })
    expect(wrapper.get('input').element.value).toBe('650.00')
  })

  it('puts attributes on the input and opens the numeric keypad', () => {
    const wrapper = mount(MoneyInput, { attrs: { id: 'amount', 'aria-describedby': 'amount-help' } })
    const input = wrapper.get('input')
    expect(input.attributes('id')).toBe('amount')
    expect(input.attributes('aria-describedby')).toBe('amount-help')
    expect(input.attributes('inputmode')).toBe('decimal')
  })

  it('marks invalid state for assistive tech', () => {
    const wrapper = mount(MoneyInput, { props: { invalid: true } })
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true')
  })
})

describe('ChipGroup', () => {
  const options = [
    { value: 'cash', label: 'Cash' },
    { value: 'aba', label: 'ABA' },
    { value: 'wing', label: 'Wing' },
  ]

  it('selects on click and exposes radio semantics', async () => {
    const wrapper = withModel(ChipGroup, { modelValue: null, options, label: 'Method' })
    const chips = wrapper.findAll('[role="radio"]')
    expect(wrapper.get('[role="radiogroup"]').attributes('aria-label')).toBe('Method')
    expect(chips.map((chip) => chip.attributes('tabindex'))).toEqual(['0', '-1', '-1'])

    await chips[1].trigger('click')
    expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['aba'])
    expect(chips[1].attributes('aria-checked')).toBe('true')
    expect(chips.map((chip) => chip.attributes('tabindex'))).toEqual(['-1', '0', '-1'])
  })

  it('clears an optional choice on a second click only when clearable', async () => {
    const clearable = withModel(ChipGroup, { modelValue: 'aba', options, label: 'Method', clearable: true })
    await clearable.findAll('[role="radio"]')[1].trigger('click')
    expect(clearable.emitted('update:modelValue').at(-1)).toEqual([null])

    const required = withModel(ChipGroup, { modelValue: 'aba', options, label: 'Method' })
    await required.findAll('[role="radio"]')[1].trigger('click')
    expect(required.emitted('update:modelValue')).toBeUndefined()
    expect(required.findAll('[role="radio"]')[1].attributes('aria-checked')).toBe('true')
  })

  it('moves the selection with arrow keys, wrapping around', async () => {
    const wrapper = withModel(ChipGroup, { modelValue: 'wing', options, label: 'Method' })
    await wrapper.get('[role="radiogroup"]').trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['cash'])
    await wrapper.get('[role="radiogroup"]').trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['wing'])
  })
})

describe('FileDrop', () => {
  function pick(wrapper, ...files) {
    const input = wrapper.get('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: files, configurable: true })
    return input.trigger('change')
  }

  function mountFileDrop(props = {}) {
    return mount(FileDrop, { props, global: { plugins: [createTestI18n()] } })
  }

  it('emits an accepted image', async () => {
    const wrapper = mountFileDrop()
    const file = new File(['x'], 'slip.jpg', { type: 'image/jpeg' })
    await pick(wrapper, file)
    expect(wrapper.emitted('select')).toEqual([[file]])
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('rejects the wrong type and files over the size limit', async () => {
    const wrapper = mountFileDrop({ maxSizeMb: 1 })

    await pick(wrapper, new File(['x'], 'notes.pdf', { type: 'application/pdf' }))
    expect(wrapper.get('[role="alert"]').text()).toBe("This file type isn't supported.")

    await pick(wrapper, new File([new Uint8Array(1024 * 1024 + 1)], 'big.png', { type: 'image/png' }))
    expect(wrapper.get('[role="alert"]').text()).toBe('This file is larger than 1 MB.')

    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('accepts files dropped onto it', async () => {
    const wrapper = mountFileDrop()
    const file = new File(['x'], 'slip.png', { type: 'image/png' })
    await wrapper.get('label').trigger('drop', { dataTransfer: { files: [file] } })
    expect(wrapper.emitted('select')).toEqual([[file]])
  })

  it('takes several files at once when asked, leaving out those it cannot use', async () => {
    const single = mountFileDrop()
    expect(single.get('input[type="file"]').attributes('multiple')).toBeUndefined()

    const wrapper = mountFileDrop({ multiple: true, maxSizeMb: 1 })
    expect(wrapper.get('input[type="file"]').attributes('multiple')).toBeDefined()
    const one = new File(['x'], 'one.jpg', { type: 'image/jpeg' })
    const two = new File(['x'], 'two.png', { type: 'image/png' })
    await pick(wrapper, one, new File(['x'], 'notes.pdf', { type: 'application/pdf' }), two)
    expect(wrapper.emitted('select')).toEqual([[[one, two]]])
    expect(wrapper.get('[role="alert"]').text()).toBe("This file type isn't supported.")

    await wrapper.get('label').trigger('drop', { dataTransfer: { files: [two, one] } })
    expect(wrapper.emitted('select')[1]).toEqual([[two, one]])
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  })

  it('does not force the camera, so gallery screenshots can be chosen', () => {
    expect(mountFileDrop().get('input[type="file"]').attributes('capture')).toBeUndefined()
  })

  it('shows the preview with a Remove button', async () => {
    const wrapper = mountFileDrop({ previewUrl: 'blob:slip' })
    expect(wrapper.get('img').attributes('src')).toBe('blob:slip')
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('clear')).toHaveLength(1)
  })
})

describe('Textarea', () => {
  it('supports v-model', async () => {
    const wrapper = withModel(Textarea, { modelValue: '' })
    await wrapper.get('textarea').setValue('Paid at the shop')
    expect(wrapper.emitted('update:modelValue').at(-1)).toEqual(['Paid at the shop'])
  })
})
