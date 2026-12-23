import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import CancellationLetterCard from '../../../src/features/agreements/lifecycle/CancellationLetterCard.vue'
import { cancellationLetterText, draftLetter, fromApiLetter, letterModel, pointParts, recordedLine } from '../../../src/features/agreements/lifecycle/cancellationLetter'
import { fromApiAgreement } from '../../../src/features/agreements/agreementModel'
import { CANCELLATION_TEXT } from '../../../src/features/payments/documentText'
import { getCaptureCss } from '../../../src/composables/usePdfGenerator'
import '../../../src/features/payments/paymentDocumentCss'

// Buyer cancels (plan-for-review C2). The owner's wording, exactly as they sent it, blanks and all.
// The letter must match it character for character once the blanks are filled in.
const OWNER_WORDING = `លិខិតបញ្ជាក់ការលុបចោលការបង់រំលោះ Insta360

ព័ត៌មានលម្អិត

ឈ្មោះអ្នកទិញ៖ ________
លេខទូរស័ព្ទ៖ ________
ម៉ូដែល៖ Insta360 ________
តម្លៃសរុប៖ $________
ចំនួនដែលបានបង់សរុប៖ $________
ថ្ងៃស្នើសុំលុបចោល៖ ________

ខ្លឹមសារ

សួស្តីបង 🙏 ខ្ញុំបានទទួលសំណើសុំលុបចោលការបង់រំលោះរបស់បងហើយ។ សូមបងអានចំណុចខាងក្រោម មុនបញ្ជាក់៖

១. ការបង់រំលោះ Insta360 នេះត្រូវបានលុបចោលតាមសំណើរបស់បង។

២. ប្រាក់ដែលបានបង់រួចទាំងអស់ មិនអាចបង្វិលត្រឡប់វិញបានទេ ដូចលក្ខខណ្ឌដែលបងបានយល់ព្រមតាំងពីដំបូង។

៣. ខ្ញុំនឹង មិនប្រគល់ទំនិញ ជូនបងទេ ព្រោះការទូទាត់មិនគ្រប់ចំនួន។

៤. បងមិនចាំបាច់បង់ប្រាក់ដែលនៅសល់ទៀតទេ។

៥. ការលុបចោលនេះ មិនអាចដកវិញបានទេ ប្រសិនបើបងចង់ទិញម្ដងទៀត នឹងត្រូវធ្វើកិច្ចព្រមព្រៀងថ្មី តាមតម្លៃ និងលក្ខខណ្ឌនៅពេលនោះ។

សូមអរគុណបងដែលបានទុកចិត្តខ្ញុំ 🥰🙏`

// The owner's wording with its blanks filled in order, plus the agreement number line they chose.
function filled(values, number) {
  let index = 0
  const text = OWNER_WORDING.replace(/________/g, () => values[index++])
  return text.replace(/(ថ្ងៃស្នើសុំលុបចោល៖ [^\n]*)/, `$1\nលេខកិច្ចព្រមព្រៀង៖ ${number}`)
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
  recordedAt: '2026-12-22T14:05:00.123456+07:00',
}
const shop = { name: 'ChiOuy', phone: '017 685 141', address: '', logoUrl: '' }

let wrapper
afterEach(() => {
  wrapper?.unmount()
  wrapper = null
})

describe('cancellation letter text', () => {
  it('is the owner wording character for character, blanks filled', () => {
    expect(cancellationLetterText(letter)).toBe(filled(['Sokha Chan', '012 345 678', 'X4', '480.00', '210.00', '20-12-2026'], 'AGR-0042'))
  })

  it('formats bigger amounts with thousands, and leaves no trailing space for an empty value', () => {
    const text = cancellationLetterText({ ...letter, buyerPhone: '', totalPriceCents: 125050, totalPaidCents: 100000 })
    expect(text).toContain('\nលេខទូរស័ព្ទ៖\n')
    expect(text).toContain('តម្លៃសរុប៖ $1,250.50')
    expect(text).toContain('ចំនួនដែលបានបង់សរុប៖ $1,000.00')
  })

  it('keeps the wording in one place, unchanged', () => {
    const T = CANCELLATION_TEXT
    const lines = OWNER_WORDING.split('\n')
    expect(lines[0]).toBe(T.title)
    expect(lines).toContain(T.detailsHeading)
    expect(lines).toContain(T.contentHeading)
    expect(lines).toContain(T.greeting)
    expect(lines.at(-1)).toBe(T.thanks)
    T.points.forEach((point) => expect(lines).toContain(`${point.number} ${point.text}`))
    for (const label of [T.buyerName, T.phone, T.model, T.total, T.totalPaid, T.requestedOn]) {
      expect(lines.some((line) => line.startsWith(`${label} `))).toBe(true)
    }
  })
})

describe('model line', () => {
  it('prints a model that starts with the brand as it is, and adds the brand otherwise', () => {
    expect(letterModel('Insta360 X4')).toBe('Insta360 X4')
    expect(letterModel('insta360 x3')).toBe('insta360 x3')
    expect(letterModel('Insta 360 Ace Pro')).toBe('Insta 360 Ace Pro')
    expect(letterModel('  X5 ')).toBe('Insta360 X5')
    expect(letterModel('Inst')).toBe('Insta360 Inst')
    expect(letterModel('')).toBe('Insta360')
    expect(letterModel(null)).toBe('Insta360')
  })
})

describe('cancellation letter card', () => {
  it('shows the wording, the details in order and the agreement number last', () => {
    wrapper = mount(CancellationLetterCard, { props: { letter, shop } })
    const T = CANCELLATION_TEXT
    expect(wrapper.find('h1').text()).toBe(T.title)
    expect(wrapper.findAll('h2').map((h) => h.text())).toEqual([T.detailsHeading, T.contentHeading])
    const labels = wrapper.findAll('dt').map((dt) => dt.text())
    const values = wrapper.findAll('dd').map((dd) => dd.text())
    expect(labels).toEqual([T.buyerName, T.phone, T.model, T.total, T.totalPaid, T.requestedOn, 'លេខកិច្ចព្រមព្រៀង៖'])
    expect(values).toEqual(['Sokha Chan', '012 345 678', 'Insta360 X4', '$480.00', '$210.00', '20-12-2026', 'AGR-0042'])
    expect(wrapper.find('.cxl-doc__text').text()).toBe(T.greeting)
    expect(wrapper.find('.doc-foot__thanks').text()).toBe(T.thanks)
    expect(wrapper.find('.doc-head__name').text()).toBe('ChiOuy')
    expect(wrapper.find('.doc-head__meta').text()).toBe('017 685 141')
  })

  it('prints each point exactly, with the two spaced phrases in bold', () => {
    wrapper = mount(CancellationLetterCard, { props: { letter, shop } })
    const points = wrapper.findAll('.cxl-doc__point')
    expect(points).toHaveLength(5)
    points.forEach((point, index) => {
      const expected = CANCELLATION_TEXT.points[index]
      expect(point.find('span').text()).toBe(expected.number)
      // textContent, not text(): text() trims, and the spaces around a bold phrase must stay.
      expect(point.find('[data-point-text]').element.textContent).toBe(expected.text)
    })
    expect(wrapper.findAll('strong').map((strong) => strong.text())).toEqual(['មិនប្រគល់ទំនិញ', 'មិនអាចដកវិញបានទេ'])
  })

  it('says who recorded it and when, and leaves out what it does not know', () => {
    wrapper = mount(CancellationLetterCard, { props: { letter, shop } })
    expect(wrapper.find('.doc-foot__meta').text()).toMatch(/^កត់ត្រាដោយ Dara · \d\d-\d\d-2026 \d\d:\d\d$/)

    expect(recordedLine({ ...letter, recordedBy: '' })).toMatch(/^\d\d-\d\d-2026 \d\d:\d\d$/)
    expect(recordedLine({ ...letter, recordedBy: '', recordedAt: null })).toBe('')
    wrapper.unmount()
    wrapper = mount(CancellationLetterCard, { props: { letter: { ...letter, recordedBy: '', recordedAt: null }, shop: { ...shop, phone: '' } } })
    expect(wrapper.find('.doc-foot__meta').exists()).toBe(false)
    expect(wrapper.find('.doc-head__meta').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/NaN|Invalid|undefined/)
  })

  it('captures with its own stylesheet and keeps Khmer shaping safe', () => {
    const css = getCaptureCss('cancellation-letter', 480)
    expect(css).toContain('.cxl-doc__facts')
    expect(css).toContain('width: 480px')
    expect(css).not.toMatch(/letter-spacing|text-transform/)
  })
})

describe('letter data', () => {
  it('maps the API letter, and the agreement carries it (or null)', () => {
    const api = {
      version: 1, number: 'AGR-0042', buyer_name: 'Sokha Chan', buyer_phone: '012 345 678', model: 'Insta360 X4',
      total_price_cents: 48000, total_paid_cents: 21000, requested_on: '2026-12-20', recorded_by: 'Dara', recorded_at: '2026-12-22T14:05:00+07:00',
    }
    expect(fromApiLetter(api)).toEqual({ ...letter, recordedAt: '2026-12-22T14:05:00+07:00' })
    expect(fromApiLetter({ ...api, recorded_by: null })).toMatchObject({ recordedBy: '' })
    expect(fromApiLetter(null)).toBeNull()
    expect(fromApiAgreement({ id: 'a1', buyer_cancellation: api }).buyerCancellation).toMatchObject({ number: 'AGR-0042', totalPaidCents: 21000 })
    expect(fromApiAgreement({ id: 'a1' }).buyerCancellation).toBeNull()
  })

  it('builds the preview from the agreement as it is now', () => {
    const agreement = { number: 'AGR-0042', buyerName: 'Sokha Chan', buyerPhone: '012 345 678', model: 'X4', totalPriceCents: 48000, totalPaidCents: 21000 }
    const draft = draftLetter(agreement, '2026-12-22', { recordedBy: 'Dara' })
    expect(draft).toMatchObject({ number: 'AGR-0042', totalPaidCents: 21000, requestedOn: '2026-12-22', recordedBy: 'Dara', recordedAt: null })
    expect(cancellationLetterText(draft)).toContain('ម៉ូដែល៖ Insta360 X4')
    expect(draftLetter(agreement, '').requestedOn).toBeNull()
  })

  it('splits a point around its bold phrase', () => {
    expect(pointParts({ text: 'a b c', bold: 'b' })).toEqual([
      { text: 'a ', bold: false },
      { text: 'b', bold: true },
      { text: ' c', bold: false },
    ])
    expect(pointParts({ text: 'a b c' })).toEqual([{ text: 'a b c', bold: false }])
    expect(pointParts({ text: 'a b c', bold: 'zz' })).toEqual([{ text: 'a b c', bold: false }])
  })
})
