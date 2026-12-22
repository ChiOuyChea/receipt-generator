import { shallowRef } from 'vue'
import html2canvas from 'html2canvas'
import { jsPDF } from 'jspdf'

function getPdfCaptureCss(widthPx) {
  return `
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
    color: #000000 !important;
    font-family: "Kantumruy Pro", "Khmer OS", Inter, Arial, Helvetica, sans-serif !important;
  }

  [data-pdf-capture-root] {
    display: block !important;
    width: ${widthPx}px !important;
    background: #ffffff !important;
  }

  .pdf-receipt {
    width: ${widthPx}px;
    padding: 48px;
    background: #ffffff;
    color: #0f172a;
    font-family: "Kantumruy Pro", "Khmer OS", Inter, Arial, Helvetica, sans-serif;
    text-align: left;
    box-sizing: border-box;
  }

  .pdf-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 32px;
    padding-bottom: 32px;
    border-bottom: 2px solid #ffb22c;
  }

  .pdf-brand {
    display: flex;
    align-items: flex-start;
    gap: 16px;
  }

  .pdf-logo {
    display: block;
    width: 56px;
    height: 56px;
    border-radius: 8px;
    object-fit: cover;
  }

  .pdf-shop-name {
    margin: 0;
    color: #000000;
    font-size: 20px;
    font-weight: 700;
    line-height: 1.3;
  }

  .pdf-address {
    margin-top: 4px;
  }

  .pdf-muted {
    margin: 0;
    color: #64748b;
    font-size: 14px;
    line-height: 1.45;
  }

  .pdf-meta {
    text-align: right;
  }

  .pdf-title {
    margin: 0;
    color: #854836;
    font-size: 30px;
    font-weight: 700;
    line-height: 1.2;
  }

  .pdf-receipt-number {
    margin-top: 12px;
  }

  .pdf-receipt-number span {
    color: #1e293b;
    font-weight: 600;
  }

  .pdf-customer-grid {
    display: grid;
    grid-template-columns: 1fr 2fr;
    gap: 32px;
  }

  .pdf-section-title {
    margin: 32px 0 0 0;
    color: #854836;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.06em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .pdf-customer-name {
    display: flex;
    gap: 8px;
    align-items: baseline;
    margin: 12px 0 0;
    color: #000000;
    font-size: 16px;
    font-weight: 600;
    line-height: 1.45;
    width: 100%;
  }

  .pdf-label {
    color: #475569;
    font-size: 14px;
    line-height: 1.45;
    min-width: 160px;
    display: inline-block;
  }

  .pdf-customer-info {
    display: block;
    margin-left: auto;
  }

  .pdf-copy {
    display: flex;
    gap: 8px;
    align-items: baseline;
    margin: 4px 0 0;
    color: #475569;
    font-size: 14px;
    line-height: 1.45;
    width: 100%;
  }

  .pdf-delivery-box {
    padding: 16px;
    border: 1px solid #eadfce;
    border-radius: 8px;
    background: #fff8ed;
  }

  .pdf-delivery-label {
    margin: 12px 0 0;
    color: #475569;
    font-size: 14px;
    line-height: 1.45;
  }

  .pdf-delivery-fee {
    margin: 0;
    color: #854836;
    font-size: 18px;
    font-weight: 700;
    line-height: 1.45;
  }

  .pdf-table-wrap {
    margin-top: 32px;
  }

  .pdf-table {
    width: 100%;
    border-collapse: collapse;
  }

  .pdf-table th {
    padding: 12px 16px;
    border-bottom: 2px solid #ffb22c;
    color: #854836;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.04em;
    line-height: 1.3;
    text-align: left;
    text-transform: uppercase;
  }

  .pdf-table th:first-child,
  .pdf-table td:first-child {
    padding-left: 0;
  }

  .pdf-table th:last-child,
  .pdf-table td:last-child {
    padding-right: 0;
  }

  .pdf-table td {
    padding: 16px;
    border-bottom: 1px solid #f1f5f9;
    font-size: 14px;
    line-height: 1.45;
  }

  .pdf-align-right {
    text-align: right !important;
  }

  .pdf-product-name {
    max-width: 290px;
    color: #000000;
    font-weight: 500;
    overflow-wrap: anywhere;
  }

  .pdf-table-copy {
    color: #334155;
  }

  .pdf-table .pdf-row-with-warranty td {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .pdf-table .pdf-warranty-row td {
    padding-top: 4px;
  }

  .pdf-warranty {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    color: #854836;
    font-size: 12px;
    font-weight: 500;
    line-height: 1.4;
  }

  /* On the first line, like the page (1.9px there). html2canvas draws receipt text lower than the
     browser lays it out (the receipt keeps that, unchanged), so here the icon sits lower to stay
     level with its text (measured in Edge). */
  .pdf-warranty-icon {
    display: block;
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    margin-top: 3.5px;
  }

  .pdf-line-total {
    color: #000000;
    font-weight: 600;
  }

  .pdf-summary {
    width: 288px;
    margin-top: 32px;
    margin-left: auto;
  }

  .pdf-summary-row {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    margin-top: 12px;
    color: #475569;
    font-size: 14px;
    line-height: 1.45;
  }

  .pdf-summary-total {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    margin-top: 16px;
    padding-top: 16px;
    border-top: 2px solid #ffb22c;
    color: #000000;
    font-size: 20px;
    font-weight: 700;
    line-height: 1.3;
  }

  .pdf-footer {
    margin-top: 40px;
    padding-top: 24px;
    border-top: 1px solid #eadfce;
  }

  .pdf-footer-grid {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 24px;
    color: #475569;
    font-size: 14px;
    line-height: 1.45;
  }

  .pdf-footer-title {
    margin: 0;
    color: #000000;
    font-weight: 600;
  }

  .pdf-footer-copy {
    margin: 8px 0 0;
  }

  .pdf-warranty-terms {
    margin: 16px 0 0;
    padding: 12px;
    border: 1px dashed #ffb22c;
    border-radius: 6px;
  }

  .pdf-warranty-terms-title {
    margin: 0;
    color: #854836;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.04em;
    line-height: 1.3;
    text-transform: uppercase;
  }

  .pdf-warranty-terms-text {
    margin: 6px 0 0;
    color: #475569;
    overflow-wrap: anywhere;
    white-space: pre-line;
  }

  .pdf-notes {
    margin: 16px 0 0;
    padding: 12px;
    border: 1px dashed #ffb22c;
    border-radius: 6px;
    color: #64748b;
  }

  .pdf-qr {
    display: flex;
    width: 112px;
    height: 112px;
    align-items: center;
    justify-content: center;
    border: 1px dashed #ffb22c;
    border-radius: 6px;
    color: #854836;
    font-size: 12px;
    font-weight: 500;
    letter-spacing: 0.04em;
    line-height: 1.2;
    text-align: center;
    text-transform: uppercase;
  }
`
}

function getPdfCaptureCssElderly(widthPx) {
  return `
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: #ffffff !important;
    color: #000000 !important;
    font-family: "Kantumruy Pro", "Khmer OS", Inter, Arial, Helvetica, sans-serif !important;
  }

  [data-pdf-capture-root] {
    display: block !important;
    width: ${widthPx}px !important;
    background: #ffffff !important;
  }

  .pde-receipt {
    width: ${widthPx}px;
    padding: 48px;
    background: #ffffff;
    color: #000000;
    font-family: "Kantumruy Pro", "Khmer OS", Inter, Arial, Helvetica, sans-serif;
    font-size: 16px;
    line-height: 1.6;
    text-align: left;
    box-sizing: border-box;
  }

  .pde-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 32px;
    padding-bottom: 24px;
    border-bottom: 3px solid #ffb22c;
    margin-bottom: 8px;
  }

  .pde-brand {
    display: flex;
    align-items: flex-start;
    gap: 16px;
  }

  .pde-logo {
    display: block;
    width: 64px;
    height: 64px;
    border-radius: 8px;
    object-fit: cover;
  }

  .pde-shop-name {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
    color: #000000;
    line-height: 1.3;
  }

  .pde-muted {
    margin: 3px 0 0;
    font-size: 14px;
    color: #555555;
    line-height: 1.45;
  }

  .pde-meta {
    text-align: right;
  }

  .pde-title {
    margin: 0;
    font-size: 32px;
    font-weight: 700;
    color: #854836;
    line-height: 1.2;
  }

  .pde-meta-row {
    margin: 6px 0 0;
    font-size: 15px;
    color: #333333;
  }

  .pde-meta-label {
    font-weight: 600;
  }

  .pde-section {
    margin-top: 20px;
    padding: 18px 20px;
    border: 1px solid #eadfce;
    border-radius: 8px;
  }

  .pde-section-title {
    margin: 0 0 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid #eadfce;
    font-size: 13px;
    font-weight: 700;
    color: #854836;
    text-transform: uppercase;
    letter-spacing: 0.07em;
  }

  .pde-label {
    font-weight: 700;
    color: #333333;
    min-width: 160px;
    display: inline-block;
  }

  .pde-info-row {
    margin: 10px 0 0;
    font-size: 16px;
    display: flex;
    gap: 8px;
    align-items: baseline;
  }

  .pde-delivery-amount {
    font-size: 22px;
    font-weight: 700;
    color: #854836;
  }

  .pde-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 15px;
  }

  .pde-table th {
    padding: 10px 12px;
    background: #fff8ed;
    border-top: 1px solid #eadfce;
    border-bottom: 2px solid #ffb22c;
    font-size: 12px;
    font-weight: 700;
    text-align: left;
    color: #854836;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .pde-table td {
    padding: 13px 12px;
    border-bottom: 1px solid #f0e8de;
    color: #000000;
    vertical-align: top;
  }

  .pde-right { text-align: right !important; }

  .pde-index {
    color: #854836;
    font-weight: 700;
    width: 28px;
  }

  .pde-product-name {
    font-weight: 500;
    max-width: 260px;
    overflow-wrap: anywhere;
  }

  .pde-line-total { font-weight: 700; }

  .pde-table .pde-row-with-warranty td {
    padding-bottom: 0;
    border-bottom: 0;
  }

  .pde-table .pde-warranty-row td {
    padding-top: 6px;
  }

  .pde-warranty {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    color: #854836;
    font-size: 15px;
    font-weight: 600;
    line-height: 1.4;
  }

  /* 2.5px on the page; lower here for the same reason as .pdf-warranty-icon. */
  .pde-warranty-icon {
    display: block;
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    margin-top: 8px;
  }

  .pde-summary {
    margin-top: 20px;
    padding: 18px 20px;
    border: 1px solid #eadfce;
    border-radius: 8px;
  }

  .pde-summary-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 0;
    font-size: 16px;
    border-bottom: 1px solid #f5ede4;
    color: #333333;
  }

  .pde-total-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-top: 16px;
    padding: 16px 0 0;
    border-top: 3px solid #ffb22c;
    font-size: 26px;
    font-weight: 700;
    color: #000000;
  }

  .pde-footer {
    margin-top: 24px;
    padding-top: 20px;
    border-top: 1px solid #eadfce;
    font-size: 15px;
    color: #555555;
  }

  .pde-thanks {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    color: #000000;
  }

  .pde-contact { margin: 8px 0 0; }

  .pde-warranty-terms {
    margin: 12px 0 0;
    padding: 12px 16px;
    border: 1px dashed #ffb22c;
    border-radius: 6px;
  }

  .pde-warranty-terms-title {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: #854836;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .pde-warranty-terms-text {
    margin: 6px 0 0;
    font-size: 15px;
    color: #333333;
    overflow-wrap: anywhere;
    white-space: pre-line;
  }

  .pde-notes {
    margin: 12px 0 0;
    padding: 12px 16px;
    border: 1px dashed #ffb22c;
    border-radius: 6px;
    font-size: 14px;
    color: #555555;
  }
`
}

// Capture CSS per document type. html2canvas captures a clone of the page with every
// stylesheet removed, so each document type brings its own self-contained CSS.
// Unknown keys fall back to `standard`, exactly as the old `template === 'elderly'` check did.
const BUILT_IN_CAPTURE_CSS = new Map([
  ['standard', getPdfCaptureCss],
  ['elderly', getPdfCaptureCssElderly],
])
const captureCssRegistry = new Map(BUILT_IN_CAPTURE_CSS)
// Document types that keep the page's web-font stylesheet (Kantumruy Pro) in the capture.
// The receipt templates don't, so their output stays exactly as it was.
const keepsWebFonts = new Set()
// Document types whose text is drawn on its true baseline (see holdBaselineProbeFix). The receipt
// templates aren't, so their output stays exactly as it was.
const fixesTextBaseline = new Set()

export function registerCaptureCss(key, buildCss, { keepWebFonts = false, fixTextBaseline = false } = {}) {
  if (BUILT_IN_CAPTURE_CSS.has(key)) {
    throw new Error(`Capture CSS "${key}" is built in and cannot be replaced.`)
  }
  captureCssRegistry.set(key, buildCss)
  if (keepWebFonts) keepsWebFonts.add(key)
  else keepsWebFonts.delete(key)
  if (fixTextBaseline) fixesTextBaseline.add(key)
  else fixesTextBaseline.delete(key)
}

export function getCaptureCss(template, widthPx) {
  const buildCss = captureCssRegistry.get(template) ?? captureCssRegistry.get('standard')
  return buildCss(widthPx)
}

function preparePdfClone(documentClone, captureId, template, widthPx) {
  const removable = keepsWebFonts.has(template)
    ? 'style, link[rel="stylesheet"]:not([href*="fonts.googleapis.com"])'
    : 'style, link[rel="stylesheet"]'
  documentClone.querySelectorAll(removable).forEach((node) => node.remove())

  const style = documentClone.createElement('style')
  style.textContent = getCaptureCss(template, widthPx)
  documentClone.head.appendChild(style)

  documentClone.documentElement.style.background = '#ffffff'
  documentClone.body.style.background = '#ffffff'
  documentClone.body.style.color = '#0f172a'

  documentClone.querySelectorAll('body > *').forEach((node) => {
    if (!node.querySelector?.(`[data-pdf-capture-root="${captureId}"]`)) {
      node.setAttribute('style', 'display: none !important;')
    }
  })
}

// html2canvas finds each font's baseline by measuring in *this* page (not its clone): it appends
// `<div style="visibility: hidden"><span>Hidden Text</span><img width="1" height="1"></div>` to
// <body> and reads where the 1×1 image sits. Tailwind's preflight makes every <img> a block, so the
// image drops below the line and every line of text is drawn too low: 7 px at 13 px, more for
// bigger text. It shows wherever text sits in a snug box, like the "លើកទី ១" pill. While such a
// capture runs, that probe image stays inline. Counted, so overlapping captures share it.
const BASELINE_FIX_ATTRIBUTE = 'data-capture-baseline-fix'
const BASELINE_FIX_CSS = `body[${BASELINE_FIX_ATTRIBUTE}] > div[style*="visibility: hidden"] > img { display: inline !important; }`
let baselineFixHolders = 0

function holdBaselineProbeFix() {
  if (typeof document === 'undefined' || !document.body) return () => {}
  if (!document.head.querySelector(`style[${BASELINE_FIX_ATTRIBUTE}]`)) {
    const style = document.createElement('style')
    style.setAttribute(BASELINE_FIX_ATTRIBUTE, '')
    style.textContent = BASELINE_FIX_CSS
    document.head.appendChild(style)
  }
  baselineFixHolders += 1
  document.body.setAttribute(BASELINE_FIX_ATTRIBUTE, '')

  let released = false
  return () => {
    if (released) return
    released = true
    baselineFixHolders -= 1
    if (baselineFixHolders === 0) document.body.removeAttribute(BASELINE_FIX_ATTRIBUTE)
  }
}

const FONT_WAIT_TIMEOUT_MS = 3000

// The first export after page load could otherwise render Khmer text with a fallback font.
// Capped so a stuck font request never blocks the export.
async function waitForFonts() {
  const fontsReady = document.fonts?.ready
  if (!fontsReady) return

  let timer
  await Promise.race([
    fontsReady,
    new Promise((resolve) => {
      timer = setTimeout(resolve, FONT_WAIT_TIMEOUT_MS)
    }),
  ])
  clearTimeout(timer)
}

async function captureCanvas(element, template, widthPx) {
  const captureId = crypto.randomUUID()
  element.setAttribute('data-pdf-capture-root', captureId)
  const releaseBaselineFix = fixesTextBaseline.has(template) ? holdBaselineProbeFix() : () => {}

  try {
    await waitForFonts()
    return await html2canvas(element, {
      backgroundColor: '#ffffff',
      scale: 2,
      useCORS: true,
      logging: false,
      onclone: (documentClone) => preparePdfClone(documentClone, captureId, template, widthPx),
    })
  } finally {
    releaseBaselineFix()
    element.removeAttribute('data-pdf-capture-root')
  }
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not create the image.'))), 'image/png')
  })
}

function canWriteImageToClipboard() {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false
  return typeof ClipboardItem.supports === 'function' ? ClipboardItem.supports('image/png') : true
}

async function writeImageToClipboard(blobPromise) {
  try {
    // Passing the promise lets Safari keep the click gesture while the image renders.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobPromise })])
    return true
  } catch {
    // A rendering error must reach the caller, not turn into a fallback.
    const blob = await blobPromise
    try {
      // Browsers that don't accept a promise in ClipboardItem still accept the finished blob.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      return true
    } catch {
      return false
    }
  }
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function usePdfGenerator() {
  const isGenerating = shallowRef(false)
  const isCopying = shallowRef(false)

  // paperConfig: { widthMm, heightMm, widthPx, fitContent? }
  // fitContent (optional, off by default) makes a single page exactly as tall as the content,
  // for short documents such as payment confirmations. Receipts keep the fixed paper size.
  async function generatePdf(element, receiptNumber, template = 'standard', paperConfig) {
    if (!element) {
      throw new Error('Receipt preview is not available.')
    }

    const { widthMm, heightMm, widthPx, fitContent = false } = paperConfig

    isGenerating.value = true

    try {
      const canvas = await captureCanvas(element, template, widthPx)
      const imageData = canvas.toDataURL('image/png')

      if (fitContent) {
        const contentHeightMm = (canvas.height * widthMm) / canvas.width
        const orientation = contentHeightMm >= widthMm ? 'p' : 'l'
        const pdf = new jsPDF(orientation, 'mm', [widthMm, contentHeightMm])
        pdf.addImage(imageData, 'PNG', 0, 0, widthMm, contentHeightMm)
        pdf.save(`${receiptNumber}.pdf`)
        return
      }

      const pdf = new jsPDF('p', 'mm', [widthMm, heightMm])
      const pageWidth = pdf.internal.pageSize.getWidth()
      const pageHeight = pdf.internal.pageSize.getHeight()
      const imageWidth = pageWidth
      const imageHeight = (canvas.height * imageWidth) / canvas.width
      let heightLeft = imageHeight
      let position = 0

      pdf.addImage(imageData, 'PNG', 0, position, imageWidth, imageHeight)
      heightLeft -= pageHeight

      while (heightLeft > 0) {
        position -= pageHeight
        pdf.addPage()
        pdf.addImage(imageData, 'PNG', 0, position, imageWidth, imageHeight)
        heightLeft -= pageHeight
      }

      pdf.save(`${receiptNumber}.pdf`)
    } finally {
      isGenerating.value = false
    }
  }

  // Resolves to how the image reached the user:
  //   'copied'     – on the clipboard (desktop and recent mobile browsers)
  //   'shared'     – through the system share sheet (mobile browsers that can't copy images)
  //   'downloaded' – saved as a PNG file (last resort, e.g. older Firefox)
  //   'cancelled'  – the user closed the share sheet
  // Rejects only when the image itself could not be rendered.
  async function copyAsImage(element, template = 'standard', paperConfig = {}, options = {}) {
    if (!element) {
      throw new Error('Receipt preview is not available.')
    }

    const { widthPx = 794 } = paperConfig
    const filename = `${options.filename || 'image'}.png`

    isCopying.value = true

    // Rendering starts synchronously, before any await, so the clipboard call below still
    // runs inside the user's click.
    const blobPromise = captureCanvas(element, template, widthPx).then(canvasToPngBlob)

    try {
      if (canWriteImageToClipboard() && (await writeImageToClipboard(blobPromise))) {
        return 'copied'
      }

      const blob = await blobPromise
      const file = new File([blob], filename, { type: 'image/png' })

      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file] })
          return 'shared'
        } catch (error) {
          if (error?.name === 'AbortError') return 'cancelled'
          // Sharing isn't allowed here (e.g. the click gesture expired), so download instead.
        }
      }

      downloadBlob(blob, filename)
      return 'downloaded'
    } finally {
      isCopying.value = false
    }
  }

  // Sends the image through the system share sheet (e.g. to Telegram on a phone).
  // Resolves to 'shared', 'cancelled', or 'downloaded' where sharing files isn't supported.
  async function shareAsImage(element, template = 'standard', paperConfig = {}, options = {}) {
    if (!element) {
      throw new Error('Preview is not available.')
    }

    const { widthPx = 794 } = paperConfig
    const filename = `${options.filename || 'image'}.png`

    isCopying.value = true
    try {
      const blob = await captureCanvas(element, template, widthPx).then(canvasToPngBlob)
      const file = new File([blob], filename, { type: 'image/png' })

      if (navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: options.title || undefined })
          return 'shared'
        } catch (error) {
          if (error?.name === 'AbortError') return 'cancelled'
        }
      }

      downloadBlob(blob, filename)
      return 'downloaded'
    } finally {
      isCopying.value = false
    }
  }

  return {
    isGenerating,
    isCopying,
    generatePdf,
    copyAsImage,
    shareAsImage,
  }
}

// Whether this browser can share files at all (shows the Share button only where it works).
export function canShareFiles() {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] })
  } catch {
    return false
  }
}
