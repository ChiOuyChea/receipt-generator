import { registerCaptureCss } from '../../composables/usePdfGenerator'

// One stylesheet for the agreement document, used both on screen and for PDF/image capture
// (capture removes every stylesheet and injects only this one; plan §4.2). A4 portrait at 96 dpi
// is 794 × 1122.97 px; the height is rounded *down* to 1122 so the page never spills a sliver
// onto a second PDF page. No letter-spacing or text-transform anywhere: they break Khmer
// subscripts in html2canvas (plan §3.5).

export const DOCUMENT_WIDTH_PX = 794
export const DOCUMENT_HEIGHT_PX = 1122

const FONT = '"Kantumruy Pro", "Khmer OS", "Khmer OS System", sans-serif'

export const AGREEMENT_DOCUMENT_CSS = `
.agr-doc {
  width: ${DOCUMENT_WIDTH_PX}px;
  height: ${DOCUMENT_HEIGHT_PX}px;
  box-sizing: border-box;
  padding: 48px 64px 40px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #ffffff;
  color: #1a1410;
  font-family: ${FONT};
  text-align: left;
}
.agr-doc * { box-sizing: border-box; }
.agr-doc--loading { align-items: center; justify-content: center; color: #6b5a50; }
.agr-doc__header {
  display: flex;
  align-items: center;
  gap: 16px;
  padding-bottom: 18px;
  border-bottom: 2px solid #ffb22c;
}
.agr-doc__logo {
  display: block;
  width: 56px;
  height: 56px;
  flex: none;
  border-radius: 10px;
  object-fit: cover;
}
.agr-doc__shop { flex: 1; min-width: 0; }
.agr-doc__shop-name { margin: 0; font-size: 20px; font-weight: 700; line-height: 1.3; color: #1a1410; }
.agr-doc__shop-meta { margin: 2px 0 0; font-size: 13px; line-height: 1.5; color: #64748b; }
.agr-doc__title {
  margin: 22px 0 0;
  font-size: 23px;
  font-weight: 700;
  line-height: 1.6;
  color: #854836;
}
.agr-doc__section { margin-top: 14px; font-size: 14.5px; line-height: 1.75; }
.agr-doc__clauses { margin-top: 12px; font-size: 14.5px; line-height: 1.75; display: flex; flex-direction: column; gap: 8px; }
.agr-doc__heading { margin: 0; font-size: 16px; font-weight: 700; }
.agr-doc__clause-heading { margin: 0; font-size: 15.5px; font-weight: 700; }
.agr-doc__line { margin: 2px 0 0; }
.agr-doc__line:first-of-type { margin-top: 4px; }
.agr-doc__text { margin: 0; }
.agr-doc__blank {
  display: inline-block;
  min-height: 1.2em;
  padding: 0 6px;
  font-weight: 600;
  vertical-align: baseline;
  border-bottom: 1.5px dotted #8c7b70;
  overflow-wrap: anywhere;
}
.agr-doc__blank--title { min-width: 220px; font-weight: 700; }
.agr-doc__blank--model { min-width: 260px; }
.agr-doc__blank--price { min-width: 110px; }
.agr-doc__blank--name { min-width: 150px; }
.agr-doc__blank--phone { min-width: 120px; }
.agr-doc__blank--days { min-width: 48px; text-align: center; }
.agr-doc__blank--highlight { background: #fff1d8; }
.agr-doc__footer {
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid #eadfce;
  display: flex;
  justify-content: space-between;
  gap: 16px;
  font-size: 12.5px;
  line-height: 1.6;
  color: #64748b;
}
`

// Capture: the page around the document is reset to plain white, like the receipt capture CSS,
// the Kantumruy Pro web font is kept, and text is drawn on its true baseline, so the PDF/image
// looks like the screen.
registerCaptureCss(
  'agreement',
  () => `
  html, body { margin: 0 !important; padding: 0 !important; background: #ffffff !important; }
  [data-pdf-capture-root] { display: block !important; width: ${DOCUMENT_WIDTH_PX}px !important; background: #ffffff !important; }
  ${AGREEMENT_DOCUMENT_CSS}
`,
  { keepWebFonts: true, fixTextBaseline: true },
)

// Screen: add the same stylesheet to the page once.
export function ensureDocumentStyles() {
  if (typeof document === 'undefined' || document.querySelector('style[data-agreement-document]')) return
  const style = document.createElement('style')
  style.dataset.agreementDocument = ''
  style.textContent = AGREEMENT_DOCUMENT_CSS
  document.head.appendChild(style)
}

// PDF/image settings for agreements: always A4, regardless of the receipt paper setting.
export const AGREEMENT_PAPER = { widthMm: 210, heightMm: 297, widthPx: DOCUMENT_WIDTH_PX }
