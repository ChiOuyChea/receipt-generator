import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import WarrantyField from '../../../src/components/receipt/WarrantyField.vue'
import TicketLine from '../../../src/components/receipt/TicketLine.vue'
import ReceiptPreview from '../../../src/components/receipt/ReceiptPreview.vue'
import ReceiptPreviewElderly from '../../../src/components/receipt/ReceiptPreviewElderly.vue'
import App from '../../../src/App.vue'
import { createAppRouter } from '../../../src/router'
import { initStorePersistence } from '../../../src/stores/persistence'
import { createProduct, useReceiptStore } from '../../../src/stores/receiptStore'
import { LAST_WARRANTY_KEY } from '../../../src/lib/warranty'
import { createTestI18n } from '../../helpers'

afterEach(() => {
  vi.useRealTimers()
})

// A WarrantyField whose v-model is kept by the test, like a ticket line does.
function mountField(props = {}, locale = 'en') {
  const wrapper = mount(WarrantyField, {
    props: {
      id: 'p1',
      issuedOn: '2026-12-13',
      modelValue: null,
      ...props,
      'onUpdate:modelValue': (value) => wrapper.setProps({ modelValue: value }),
    },
    global: { plugins: [createTestI18n(locale)] },
    attachTo: document.body,
  })
  return wrapper
}

const checkbox = (wrapper) => wrapper.find('input[type="checkbox"]')
const countInput = (wrapper) => wrapper.find('#warranty-count-p1')
const preview = (wrapper) => wrapper.find('[data-warranty-preview]')
const chip = (wrapper, label) => wrapper.findAll('[role="radio"]').find((node) => node.text() === label)

describe('WarrantyField', () => {
  it('shows only the tick box while there is no warranty', () => {
    const wrapper = mountField()
    expect(checkbox(wrapper).element.checked).toBe(false)
    expect(wrapper.text()).toBe('Warranty')
    expect(countInput(wrapper).exists()).toBe(false)
    expect(wrapper.find('[role="radiogroup"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('names the product for screen readers', () => {
    const wrapper = mountField({ productName: 'iPhone 13' })
    expect(checkbox(wrapper).attributes('aria-label')).toBe('Warranty for iPhone 13')
    wrapper.unmount()
  })

  it('starts with 6 months the first time, shows the end date and focuses the count', async () => {
    const wrapper = mountField()
    await checkbox(wrapper).setValue(true)
    await nextTick()

    expect(wrapper.props('modelValue')).toEqual({ value: '6', unit: 'month' })
    expect(countInput(wrapper).element.value).toBe('6')
    expect(document.activeElement).toBe(countInput(wrapper).element)
    expect(preview(wrapper).text()).toBe('until Jun 13, 2027')
    expect(chip(wrapper, '6 months').attributes('aria-checked')).toBe('true')
    wrapper.unmount()
  })

  it('starts with the last length used on this device', async () => {
    localStorage.setItem(LAST_WARRANTY_KEY, JSON.stringify({ value: '1', unit: 'year' }))
    const wrapper = mountField()
    await checkbox(wrapper).setValue(true)

    expect(wrapper.props('modelValue')).toEqual({ value: '1', unit: 'year' })
    expect(preview(wrapper).text()).toBe('until Dec 13, 2027')
    wrapper.unmount()
  })

  it('sets the length from a chip and remembers it', async () => {
    const wrapper = mountField({ modelValue: { value: '6', unit: 'month' } })
    await chip(wrapper, '7 days').trigger('click')

    expect(wrapper.props('modelValue')).toEqual({ value: '7', unit: 'day' })
    expect(preview(wrapper).text()).toBe('until Dec 20, 2026')
    expect(JSON.parse(localStorage.getItem(LAST_WARRANTY_KEY))).toEqual({ value: '7', unit: 'day' })
    wrapper.unmount()
  })

  it('can carry its own label and leave the remembered length alone (a product\'s default)', async () => {
    const wrapper = mountField({ modelValue: { value: '6', unit: 'month' }, label: 'Default warranty', remember: false })
    expect(wrapper.text()).toContain('Default warranty')
    expect(checkbox(wrapper).attributes('aria-label')).toBe('Default warranty')

    await chip(wrapper, '7 days').trigger('click')

    expect(wrapper.props('modelValue')).toEqual({ value: '7', unit: 'day' })
    expect(localStorage.getItem(LAST_WARRANTY_KEY)).toBeNull()
    wrapper.unmount()
  })

  it('keeps only digits in the count and highlights no chip for a custom length', async () => {
    const wrapper = mountField({ modelValue: { value: '6', unit: 'month' } })
    await countInput(wrapper).setValue('1a8')

    expect(wrapper.props('modelValue')).toEqual({ value: '18', unit: 'month' })
    expect(countInput(wrapper).element.value).toBe('18')
    expect(wrapper.findAll('[role="radio"][aria-checked="true"]')).toHaveLength(0)
    expect(preview(wrapper).text()).toBe('until Jun 13, 2028')
    wrapper.unmount()
  })

  it('shows the allowed range while the count is unusable, and brings it into range on blur', async () => {
    const wrapper = mountField({ modelValue: { value: '6', unit: 'month' } })
    await countInput(wrapper).setValue('99')
    expect(preview(wrapper).text()).toBe('Enter 1–60 months')

    await countInput(wrapper).trigger('blur')
    expect(wrapper.props('modelValue')).toEqual({ value: '60', unit: 'month' })

    await countInput(wrapper).setValue('')
    await countInput(wrapper).trigger('blur')
    expect(wrapper.props('modelValue')).toEqual({ value: '', unit: 'month' })
    wrapper.unmount()
  })

  it('changes the unit, keeping the count within the new unit', async () => {
    const wrapper = mountField({ modelValue: { value: '30', unit: 'day' } })
    await wrapper.find('#warranty-unit-p1').setValue('year')
    expect(wrapper.props('modelValue')).toEqual({ value: '10', unit: 'year' })

    await wrapper.find('#warranty-unit-p1').setValue('month')
    expect(wrapper.props('modelValue')).toEqual({ value: '10', unit: 'month' })
    wrapper.unmount()
  })

  it('keeps the typed count when the unit is picked after it ("90" then Days is 90 days)', async () => {
    const wrapper = mountField({ modelValue: { value: '6', unit: 'month' } })
    await countInput(wrapper).setValue('90')
    // Leaving the box for the unit list brings it into range for months first.
    await countInput(wrapper).trigger('blur')
    expect(wrapper.props('modelValue')).toEqual({ value: '60', unit: 'month' })

    await wrapper.find('#warranty-unit-p1').setValue('day')
    expect(wrapper.props('modelValue')).toEqual({ value: '90', unit: 'day' })
    wrapper.unmount()
  })

  it('forgets the typed count once something else changes it', async () => {
    const wrapper = mountField({ modelValue: { value: '6', unit: 'month' } })
    await countInput(wrapper).setValue('90')
    await countInput(wrapper).trigger('blur')
    // Leaving it at 60 months, then picking a chip and going back to days: nothing typed is used.
    await chip(wrapper, '3 months').trigger('click')
    await wrapper.find('#warranty-unit-p1').setValue('day')
    expect(wrapper.props('modelValue')).toEqual({ value: '3', unit: 'day' })

    // 400 days is brought to 365; switching to months then stays within months (60).
    await countInput(wrapper).setValue('400')
    await countInput(wrapper).trigger('blur')
    expect(wrapper.props('modelValue')).toEqual({ value: '365', unit: 'day' })
    await wrapper.find('#warranty-unit-p1').setValue('month')
    expect(wrapper.props('modelValue')).toEqual({ value: '60', unit: 'month' })
    wrapper.unmount()
  })

  // Pressing the box moves focus out of the name field, which can fill in the warranty from the last
  // sale before the click lands (review of W4). The click must not undo it.
  describe('when auto-fill changes it between the press and the click', () => {
    const label = (wrapper) => wrapper.find('label')
    // The browser flips the box on click, then fires change.
    async function click(wrapper) {
      checkbox(wrapper).element.checked = !checkbox(wrapper).element.checked
      await checkbox(wrapper).trigger('change')
      await nextTick()
    }

    it('keeps the filled-in warranty ticked, and focuses the count', async () => {
      const wrapper = mountField()
      await label(wrapper).trigger('pointerdown')
      await wrapper.setProps({ modelValue: { value: '1', unit: 'year' } })
      await click(wrapper)
      expect(wrapper.props('modelValue')).toEqual({ value: '1', unit: 'year' })
      expect(checkbox(wrapper).element.checked).toBe(true)
      expect(document.activeElement).toBe(countInput(wrapper).element)
      wrapper.unmount()
    })

    it('keeps it unticked when auto-fill took it off first', async () => {
      const wrapper = mountField({ modelValue: { value: '1', unit: 'year' } })
      await checkbox(wrapper).trigger('pointerdown')
      await wrapper.setProps({ modelValue: null })
      await click(wrapper)
      expect(wrapper.props('modelValue')).toBeNull()
      expect(checkbox(wrapper).element.checked).toBe(false)
      wrapper.unmount()
    })

    it('still flips it when nothing changed in between', async () => {
      const wrapper = mountField()
      await label(wrapper).trigger('pointerdown')
      await click(wrapper)
      expect(wrapper.props('modelValue')).toEqual({ value: '6', unit: 'month' })

      await label(wrapper).trigger('pointerdown')
      await click(wrapper)
      expect(wrapper.props('modelValue')).toBeNull()
      wrapper.unmount()
    })

    it('forgets a press that never became a click once a key is pressed', async () => {
      const wrapper = mountField()
      // Pressed while off, then dragged away: no click.
      await label(wrapper).trigger('pointerdown')
      await wrapper.setProps({ modelValue: { value: '1', unit: 'year' } })
      // Later, Space unticks it.
      await checkbox(wrapper).trigger('keydown', { key: ' ' })
      await click(wrapper)
      expect(wrapper.props('modelValue')).toBeNull()
      wrapper.unmount()
    })
  })

  it('clears the warranty when unticked', async () => {
    const wrapper = mountField({ modelValue: { value: '6', unit: 'month' } })
    await checkbox(wrapper).setValue(false)
    expect(wrapper.props('modelValue')).toBeNull()
    wrapper.unmount()
  })

  it('shows the error until the length is fixed', async () => {
    const wrapper = mountField({ modelValue: { value: '', unit: 'month' }, error: 'Enter a warranty of 1–60 months.' })
    expect(wrapper.find('#warranty-error-p1').text()).toBe('Enter a warranty of 1–60 months.')
    expect(countInput(wrapper).attributes('aria-describedby')).toContain('warranty-error-p1')

    await countInput(wrapper).setValue('3')
    expect(wrapper.find('#warranty-error-p1').exists()).toBe(false)
    wrapper.unmount()
  })

  it('offers Apply to all only with other products and a usable length', async () => {
    const wrapper = mountField({ modelValue: { value: '6', unit: 'month' } })
    expect(wrapper.text()).not.toContain('Apply to all products')

    await wrapper.setProps({ canApplyToAll: true })
    const button = wrapper.findAll('button').find((node) => node.text() === 'Apply to all products')
    await button.trigger('click')
    expect(wrapper.emitted('apply-all')).toEqual([[{ value: '6', unit: 'month' }]])

    await wrapper.setProps({ modelValue: { value: '', unit: 'month' } })
    expect(wrapper.text()).not.toContain('Apply to all products')
    wrapper.unmount()
  })

  it('works in Khmer', async () => {
    const wrapper = mountField({ modelValue: { value: '6', unit: 'month' } }, 'km')
    expect(wrapper.text()).toContain('ការធានា')
    expect(preview(wrapper).text()).toBe('រហូតដល់ Jun 13, 2027')
    expect(chip(wrapper, '1 ឆ្នាំ').exists()).toBe(true)
    wrapper.unmount()
  })
})

describe('ticket line warranty', () => {
  it('sends the warranty with the rest of the line', async () => {
    const product = createProduct({ id: 'p1', name: 'Phone', unitPrice: '100' })
    const wrapper = mount(TicketLine, {
      props: { line: product, issuedOn: '2026-12-13' },
      global: { plugins: [createTestI18n()] },
    })
    await wrapper.find('#warranty-p1').setValue(true)

    expect(wrapper.emitted('update')[0][0]).toEqual({ ...product, warranty: { value: '6', unit: 'month' } })
    wrapper.unmount()
  })

  it('reads a line saved before warranties existed as having none', () => {
    const wrapper = mount(TicketLine, {
      props: { line: { id: 'p1', name: 'Old', quantity: '1', unitPrice: '5' } },
      global: { plugins: [createTestI18n()] },
    })
    expect(wrapper.find('#warranty-p1').element.checked).toBe(false)
    wrapper.unmount()
  })
})

describe('receipt templates', () => {
  const products = [
    { id: 'a', name: 'iPhone 13', quantity: '1', unitPrice: '450', warranty: { value: '6', unit: 'month' } },
    { id: 'b', name: 'Phone case', quantity: '2', unitPrice: '5', warranty: null },
  ]
  const base = {
    customerInfo: { customerName: 'Dara', phoneNumber: '012', deliveryAddress: 'PP', notes: '' },
    totals: { subtotal: 460, deliveryFee: 0, discount: 0, finalTotal: 460 },
    receiptNumber: 'R-1',
    receiptDate: 'Dec 13, 2026',
    issuedOn: '2026-12-13',
  }

  function mountTemplate(component, props, locale = 'en') {
    return mount(component, { props: { ...base, ...props }, global: { plugins: [createPinia(), createTestI18n(locale)] } })
  }

  it('Standard prints the warranty under the product it covers', () => {
    const wrapper = mountTemplate(ReceiptPreview, { products, warrantyTerms: 'Factory defects only.' })
    const rows = wrapper.findAll('tbody tr')

    // The warranty line is its own row across the table, right under its product.
    expect(rows).toHaveLength(3)
    expect(rows[0].classes()).toContain('pdf-row-with-warranty')
    expect(rows[0].text()).toContain('iPhone 13')
    expect(rows[0].find('.pdf-warranty').exists()).toBe(false)
    expect(rows[1].classes()).toContain('pdf-warranty-row')
    expect(rows[1].find('td').attributes('colspan')).toBe('4')
    expect(rows[1].find('.pdf-warranty').text()).toBe('Warranty 6 months · until Jun 13, 2027')
    expect(rows[1].find('img.pdf-warranty-icon').attributes('src')).toMatch(/^data:image\/svg\+xml/)
    expect(rows[2].text()).toContain('Phone case')
    expect(rows[2].classes()).toEqual([])
    expect(wrapper.find('.pdf-warranty-terms').text()).toBe('Warranty conditionsFactory defects only.')
  })

  it('Elderly prints its own date style and larger line', () => {
    const wrapper = mountTemplate(ReceiptPreviewElderly, { products, receiptDate: '13-12-2026', warrantyTerms: 'Factory defects only.' })
    expect(wrapper.find('.pde-warranty').text()).toBe('Warranty 6 months · until 13-06-2027')
    expect(wrapper.findAll('.pde-warranty')).toHaveLength(1)
    const rows = wrapper.findAll('tbody tr')
    expect(rows.map((row) => row.classes().join(' '))).toEqual(['pde-row-with-warranty', 'pde-warranty-row', ''])
    // Under the name (not the # column), across the rest of the table.
    expect(rows[1].findAll('td').map((cell) => cell.attributes('colspan') ?? '1')).toEqual(['1', '4'])
    expect(wrapper.find('.pde-warranty-terms').text()).toContain('Factory defects only.')
  })

  it('prints no warranty line or conditions on a receipt without a warranty', () => {
    const plain = products.map((p) => ({ ...p, warranty: null }))
    for (const component of [ReceiptPreview, ReceiptPreviewElderly]) {
      const wrapper = mountTemplate(component, { products: plain, warrantyTerms: 'Factory defects only.' })
      expect(wrapper.find('.pdf-warranty, .pde-warranty').exists()).toBe(false)
      expect(wrapper.find('.pdf-warranty-terms, .pde-warranty-terms').exists()).toBe(false)
      expect(wrapper.text()).not.toContain('Warranty')
    }
  })

  it('prints the Khmer wording', () => {
    const wrapper = mountTemplate(ReceiptPreview, { products }, 'km')
    expect(wrapper.find('.pdf-warranty').text()).toBe('ធានា 6 ខែ · រហូតដល់ Jun 13, 2027')
  })
})

describe('receipt page', () => {
  async function mountPage() {
    const pinia = createPinia()
    const router = createAppRouter(createMemoryHistory())
    const wrapper = mount(App, { global: { plugins: [pinia, createTestI18n(), router] }, attachTo: document.body })
    initStorePersistence(pinia)
    await router.push('/')
    await router.isReady()
    return { wrapper, store: useReceiptStore(pinia) }
  }

  it('applies a warranty to every product, with Undo', async () => {
    const { wrapper, store } = await mountPage()
    store.products = [
      createProduct({ id: 'p1', name: 'Phone', unitPrice: '100', warranty: { value: '1', unit: 'year' } }),
      createProduct({ id: 'p2', name: 'Case', unitPrice: '5' }),
    ]
    await nextTick()

    const apply = wrapper.findAll('button').find((node) => node.text() === 'Apply to all products')
    await apply.trigger('click')
    expect(store.products.map((p) => p.warranty)).toEqual([
      { value: '1', unit: 'year' },
      { value: '1', unit: 'year' },
    ])
    expect(wrapper.text()).toContain('Warranty set on 2 products')
    expect(wrapper.text()).toContain('Warranty2 of 2 products')

    const undo = wrapper.findAll('button').find((node) => node.text() === 'Undo')
    await undo.trigger('click')
    expect(store.products.map((p) => p.warranty)).toEqual([{ value: '1', unit: 'year' }, null])
    expect(wrapper.text()).not.toContain('Warranty set on 2 products')
    wrapper.unmount()
  })

  it('refreshes the receipt date before showing the preview', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 13, 23, 50))
    const { wrapper, store } = await mountPage()
    store.products = [createProduct({ id: 'p1', name: 'Phone', unitPrice: '100', warranty: { value: '6', unit: 'month' } })]

    vi.setSystemTime(new Date(2026, 11, 14, 0, 5))
    const previewButton = wrapper.findAll('button').find((node) => node.text() === 'Preview receipt')
    await previewButton.trigger('click')

    expect(store.issuedOn).toBe('2026-12-14')
    const dialog = document.querySelector('[aria-labelledby="receipt-preview-title"]')
    expect(dialog.textContent).toContain('Dec 14, 2026')
    expect(dialog.querySelector('.pdf-warranty').textContent).toBe('Warranty 6 months · until Jun 14, 2027')
    wrapper.unmount()
  })
})
