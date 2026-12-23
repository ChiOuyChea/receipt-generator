import { registerCaptureCss } from '../../composables/usePdfGenerator'

// Stylesheets for the payment confirmation card, the payment statement (plan §3.6) and the
// cancellation letter (Buyer cancels, `.cxl-doc`, built on the confirmation's look). As with
// the agreement, one string serves the screen and the capture, the Kantumruy Pro web font is
// kept in the capture, and nothing uses letter-spacing or text-transform (Khmer shaping).

export const CONFIRMATION_WIDTH_PX = 480
export const STATEMENT_WIDTH_PX = 794

const FONT = '"Kantumruy Pro", "Khmer OS", "Khmer OS System", sans-serif'

export const PAYMENT_DOCUMENT_CSS = `
.pay-doc, .stm-doc {
  box-sizing: border-box;
  background: #ffffff;
  color: #1a1410;
  font-family: ${FONT};
  text-align: left;
}
.pay-doc *, .stm-doc * { box-sizing: border-box; }
.pay-doc p, .stm-doc p, .pay-doc h1, .stm-doc h1, .pay-doc dl, .pay-doc dd, .stm-doc dl, .stm-doc dd { margin: 0; }

.pay-doc {
  width: ${CONFIRMATION_WIDTH_PX}px;
  padding: 28px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.doc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 16px;
  border-bottom: 2px solid #ffb22c;
}
.doc-head__shop { display: flex; align-items: center; gap: 12px; min-width: 0; }
.doc-head__logo { display: block; width: 48px; height: 48px; flex: none; border-radius: 10px; object-fit: cover; }
.doc-head__name { font-size: 18px; font-weight: 700; line-height: 1.4; }
.doc-head__meta { font-size: 13px; line-height: 1.5; color: #6b5a50; }
.doc-pill {
  flex: none;
  padding: 4px 12px;
  border-radius: 999px;
  background: #fff1d8;
  color: #7a4a00;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
}
.pay-doc__title { font-size: 22px; font-weight: 700; line-height: 1.6; color: #854836; }
.pay-doc__label { margin-top: 4px !important; font-size: 14px; color: #6b5a50; }
.pay-doc__amount { font-size: 44px; line-height: 1.2; font-weight: 700; color: #17663f; }
.pay-doc__riel { margin-top: 2px !important; font-size: 14px; line-height: 1.6; color: #6b5a50; }
.pay-doc__facts {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 8px 16px;
  font-size: 14px;
  line-height: 1.6;
}
.pay-doc__facts dt { color: #6b5a50; }
.pay-doc__facts dd { font-weight: 600; text-align: right; overflow-wrap: anywhere; }
.pay-doc__totals {
  padding: 16px 18px;
  border-radius: 12px;
  background: #fff8ed;
  border: 1px solid #eadfce;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.pay-doc__row { display: flex; justify-content: space-between; gap: 12px; font-size: 14px; line-height: 1.6; }
.pay-doc__row span:first-child { color: #6b5a50; }
.pay-doc__row strong { font-weight: 600; }
.pay-doc__paid { color: #17663f; font-weight: 700 !important; }
.doc-bar { height: 10px; border-radius: 999px; background: #f1e3cc; overflow: hidden; }
.doc-bar__fill { height: 10px; border-radius: 999px; background: #ffb22c; }
.doc-bar__fill--done { background: #22a06b; }
.pay-doc__remaining {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  padding-top: 8px;
  border-top: 1px solid #eadfce;
}
.pay-doc__remaining span { font-size: 15px; font-weight: 600; }
.pay-doc__remaining strong { font-size: 26px; font-weight: 700; color: #854836; line-height: 1.3; }
.pay-doc__complete {
  padding: 12px 16px;
  border-radius: 12px;
  background: #e8f6ee;
  border: 1px solid #b7e2c9;
  color: #17663f;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.6;
}
.doc-nowrap { white-space: nowrap; }
.doc-foot { padding-top: 14px; border-top: 1px dashed #eadfce; }
.doc-foot__thanks { font-size: 14px; font-weight: 600; line-height: 1.6; }
.doc-foot__meta { margin-top: 4px !important; font-size: 12px; line-height: 1.6; color: #6b5a50; }

.cxl-doc h2, .cxl-doc ol { margin: 0; }
.cxl-doc__title { font-size: 21px; font-weight: 700; line-height: 1.6; color: #854836; }
.cxl-doc__section { display: flex; flex-direction: column; gap: 10px; }
.cxl-doc__heading { font-size: 15px; font-weight: 700; line-height: 1.6; color: #854836; }
.cxl-doc__facts {
  padding: 14px 16px;
  border: 1px solid #eadfce;
  border-radius: 12px;
  background: #fff8ed;
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 14px;
  line-height: 1.6;
}
.cxl-doc__fact { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
.cxl-doc__fact dt { flex: none; color: #6b5a50; }
.cxl-doc__fact dd { min-width: 0; font-weight: 600; text-align: right; overflow-wrap: anywhere; }
.cxl-doc__fact--paid dd { font-weight: 700; }
.cxl-doc__fact--extra { padding-top: 8px; border-top: 1px solid #eadfce; }
.cxl-doc__text { font-size: 15px; line-height: 1.75; }
.cxl-doc__points { padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; font-size: 15px; line-height: 1.75; }
.cxl-doc__point { display: grid; grid-template-columns: 26px minmax(0, 1fr); }
.cxl-doc__point strong { font-weight: 700; }
.cxl-doc .doc-foot__thanks { font-size: 15px; }

.stm-doc {
  width: ${STATEMENT_WIDTH_PX}px;
  padding: 40px 56px 36px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.stm-doc .doc-head__logo { width: 56px; height: 56px; }
.stm-doc .doc-head__name { font-size: 20px; }
.stm-doc__title { font-size: 23px; font-weight: 700; line-height: 1.6; color: #854836; }
.stm-doc__facts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 32px;
  font-size: 14px;
  line-height: 1.6;
}
.stm-doc__facts div { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px dotted #eadfce; padding-bottom: 4px; }
.stm-doc__facts dt { color: #6b5a50; }
.stm-doc__facts dd { font-weight: 600; text-align: right; overflow-wrap: anywhere; }
.stm-doc__table { width: 100%; border-collapse: collapse; font-size: 14px; line-height: 1.6; }
.stm-doc__table th {
  padding: 8px 10px;
  background: #fff8ed;
  border-bottom: 2px solid #eadfce;
  color: #6b5a50;
  font-weight: 600;
  text-align: left;
}
.stm-doc__table td { padding: 8px 10px; border-bottom: 1px solid #f1e8dc; vertical-align: top; }
.stm-doc__table .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.stm-doc__table .amount { font-weight: 700; color: #17663f; }
.stm-doc__table .note { display: block; font-size: 12px; color: #6b5a50; }
.stm-doc__empty { padding: 20px 10px; text-align: center; color: #6b5a50; }
.stm-doc__summary {
  margin-left: auto;
  width: 380px;
  padding: 14px 18px;
  border-radius: 12px;
  background: #fff8ed;
  border: 1px solid #eadfce;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.stm-doc__foot {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  padding-top: 12px;
  border-top: 1px solid #eadfce;
  font-size: 12.5px;
  line-height: 1.6;
  color: #64748b;
}
`

function captureCss(widthPx) {
  return `
  html, body { margin: 0 !important; padding: 0 !important; background: #ffffff !important; }
  [data-pdf-capture-root] { display: block !important; width: ${widthPx}px !important; background: #ffffff !important; }
  ${PAYMENT_DOCUMENT_CSS}
`
}

registerCaptureCss('payment-confirmation', () => captureCss(CONFIRMATION_WIDTH_PX), { keepWebFonts: true, fixTextBaseline: true })
registerCaptureCss('statement', () => captureCss(STATEMENT_WIDTH_PX), { keepWebFonts: true, fixTextBaseline: true })
// Buyer cancels: the cancellation letter, the same width and look as a payment confirmation.
registerCaptureCss('cancellation-letter', () => captureCss(CONFIRMATION_WIDTH_PX), { keepWebFonts: true, fixTextBaseline: true })

export function ensurePaymentDocumentStyles() {
  if (typeof document === 'undefined' || document.querySelector('style[data-payment-documents]')) return
  const style = document.createElement('style')
  style.dataset.paymentDocuments = ''
  style.textContent = PAYMENT_DOCUMENT_CSS
  document.head.appendChild(style)
}

// One page exactly as tall as the content (usePdfGenerator `fitContent`).
// 480 px at 96 dpi = 127 mm; 794 px = 210 mm (A4 width).
export const CONFIRMATION_PAPER = { widthMm: 127, heightMm: 200, widthPx: CONFIRMATION_WIDTH_PX, fitContent: true }
export const STATEMENT_PAPER = { widthMm: 210, heightMm: 297, widthPx: STATEMENT_WIDTH_PX, fitContent: true }
export const CANCELLATION_PAPER = CONFIRMATION_PAPER
