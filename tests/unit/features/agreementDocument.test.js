import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import AgreementDocument from '../../../src/features/agreements/AgreementDocument.vue'
import { toKhmerDigits } from '../../../src/lib/khmer'
import { AGREEMENT_DOCUMENT_CSS, DOCUMENT_HEIGHT_PX, DOCUMENT_WIDTH_PX } from '../../../src/features/agreements/documentCss'

const shop = { name: 'ChiOuy', address: 'Phnom Penh', phone: '017 685 141', logoUrl: '/logo.png' }

const approved = {
  number: 'AGR-0013',
  status: 'active',
  approvedOn: '2026-11-08',
  templateVersion: 1,
  title: 'iPhone 17 Pro Max 256GB',
  model: 'iPhone 17 Pro Max 256GB',
  totalPriceCents: 100000,
  buyerName: 'Sokha Lim',
  buyerPhone: '098 765 432',
  sellerName: 'ChiOuy',
  sellerPhone: '017 685 141',
  deliveryDays: 7,
}

const blanks = (wrapper) => wrapper.findAll('.agr-doc__blank').map((blank) => blank.text())

describe('agreement document', () => {
  it('writes numbers in Khmer digits', () => {
    expect(toKhmerDigits(7)).toBe('៧')
    expect(toKhmerDigits(14)).toBe('១៤')
    expect(toKhmerDigits(365)).toBe('៣៦៥')
  })

  it('prints the exact v1 wording, including the delivery-fee exclusion', () => {
    const text = mount(AgreementDocument, { props: { agreement: approved, shop } }).text()

    expect(text).toContain('លក្ខខណ្ឌនៃការបង់រំលោះ')
    expect(text).toContain('(តម្លៃនេះមិនផ្លាស់ប្ដូរទេ ក្នុងអំឡុងពេលបង់ មិនរួមបញ្ចូលថ្លៃសេវាដឹក)')
    for (const heading of ['១. ការបង់ប្រាក់', '២. ការប្រគល់ទំនិញ', '៣. ការមិនបង្វិលប្រាក់', '៤. ការផ្អាកបង់លើស ៣ ខែ', '៥. ករណីអ្នកលក់មិនអាចប្រគល់ទំនិញ', '៦. ការយល់ព្រម']) {
      expect(text).toContain(heading)
    }
    expect(text).toContain('ការបង់ប្រាក់លើកដំបូង មានន័យថាបងបានអាន និងយល់ព្រមតាមលក្ខខណ្ឌខាងលើ។')
  })

  it('fills every blank of an approved agreement and shows the approval in the footer', () => {
    const wrapper = mount(AgreementDocument, { props: { agreement: approved, shop } })

    expect(blanks(wrapper)).toEqual([
      'iPhone 17 Pro Max 256GB',
      'iPhone 17 Pro Max 256GB',
      '1,000.00',
      'Sokha Lim',
      '098 765 432',
      'ChiOuy',
      '017 685 141',
      '៧',
    ])
    expect(wrapper.get('.agr-doc__footer').text()).toContain('AGR-0013 · បានយល់ព្រម 08-11-2026')
    expect(wrapper.get('.agr-doc__footer').text()).toContain('ទំព័រ ១/១')
    expect(wrapper.get('.agr-doc__shop-meta').text()).toBe('Phnom Penh · 017 685 141')
  })

  it('leaves missing fields blank on a draft and marks it as a draft', () => {
    const draft = { ...approved, number: 'AGR-0014', status: 'draft', approvedOn: null, buyerName: '', buyerPhone: '', totalPriceCents: null }
    const wrapper = mount(AgreementDocument, { props: { agreement: draft, shop } })

    expect(blanks(wrapper)).toEqual(['iPhone 17 Pro Max 256GB', 'iPhone 17 Pro Max 256GB', '', '', '', 'ChiOuy', '017 685 141', '៧'])
    expect(wrapper.get('.agr-doc__footer').text()).toContain('សេចក្តីព្រាង · AGR-0014')
  })

  it('renders the blank template with every field empty, or with seller and days when asked', () => {
    const blank = mount(AgreementDocument, { props: { agreement: null, shop } })
    expect(blanks(blank).every((value) => value === '')).toBe(true)
    expect(blank.get('.agr-doc__footer').text()).toContain('លេខ ____________ · កាលបរិច្ឆេទ ____________')

    const prefilled = mount(AgreementDocument, {
      props: { agreement: null, shop, blankPrefill: { sellerName: 'ChiOuy', sellerPhone: '017', deliveryDays: 14 } },
    })
    expect(blanks(prefilled)).toEqual(['', '', '', '', '', 'ChiOuy', '017', '១៤'])
  })

  it('highlights the blank being edited', () => {
    const wrapper = mount(AgreementDocument, { props: { agreement: approved, shop, highlight: 'buyerPhone' } })
    const highlighted = wrapper.findAll('.agr-doc__blank--highlight')
    expect(highlighted).toHaveLength(1)
    expect(highlighted[0].text()).toBe('098 765 432')
  })

  it('fits inside one A4 page, so the PDF never spills onto a second page', () => {
    // The PDF scales the page to 210 mm wide; its height must stay within 297 mm.
    expect((DOCUMENT_HEIGHT_PX * 210) / DOCUMENT_WIDTH_PX).toBeLessThanOrEqual(297)
    expect(DOCUMENT_WIDTH_PX).toBe(794)
  })

  it('never uses letter-spacing or text-transform, which break Khmer shaping in captures', () => {
    expect(AGREEMENT_DOCUMENT_CSS).not.toMatch(/letter-spacing|text-transform/)
  })

  it('adds its stylesheet to the page once', () => {
    mount(AgreementDocument, { props: { agreement: null, shop } })
    mount(AgreementDocument, { props: { agreement: null, shop } })
    expect(document.head.querySelectorAll('style[data-agreement-document]')).toHaveLength(1)
  })
})
