import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const html2canvasMock = vi.hoisted(() => vi.fn())
const pdfInstances = vi.hoisted(() => [])

vi.mock('html2canvas', () => ({ default: html2canvasMock }))

vi.mock('jspdf', () => ({
  // Mirrors jsPDF: 'p' puts the shorter side first, 'l' the longer side.
  jsPDF: class FakePdf {
    constructor(orientation, unit, format) {
      const [a, b] = format
      const width = orientation === 'p' ? Math.min(a, b) : Math.max(a, b)
      const height = orientation === 'p' ? Math.max(a, b) : Math.min(a, b)
      this.args = [orientation, unit, format]
      this.internal = { pageSize: { getWidth: () => width, getHeight: () => height } }
      this.images = []
      this.pages = 1
      this.savedAs = null
      pdfInstances.push(this)
    }
    addImage(...args) {
      this.images.push(args)
    }
    addPage() {
      this.pages += 1
    }
    save(name) {
      this.savedAs = name
    }
  },
}))

const { usePdfGenerator, getCaptureCss, registerCaptureCss } = await import('../../../src/composables/usePdfGenerator')

const PNG = new Blob(['png'], { type: 'image/png' })
const A4 = { widthMm: 210, heightMm: 297, widthPx: 794 }

function fakeCanvas({ width = 1588, height = 2000, blob = PNG } = {}) {
  return { width, height, toDataURL: () => 'data:image/png;base64,AAA', toBlob: (callback) => callback(blob) }
}

class FakeClipboardItem {
  constructor(items) {
    this.items = items
  }
}

function setNavigator(props) {
  for (const [key, value] of Object.entries(props)) {
    Object.defineProperty(navigator, key, { value, configurable: true, writable: true })
  }
}

let element
let lastCapture
let downloads

beforeEach(() => {
  pdfInstances.length = 0
  element = document.createElement('div')
  document.body.appendChild(element)

  lastCapture = null
  html2canvasMock.mockReset()
  html2canvasMock.mockImplementation(async (el, options) => {
    lastCapture = { captureId: el.getAttribute('data-pdf-capture-root'), options }
    return fakeCanvas()
  })

  downloads = []
  URL.createObjectURL = vi.fn(() => 'blob:fake')
  URL.revokeObjectURL = vi.fn()
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    downloads.push(this.download)
  })
})

afterEach(() => {
  for (const key of ['clipboard', 'canShare', 'share']) delete navigator[key]
  delete document.fonts
})

describe('capture CSS registry', () => {
  it('keeps the standard and elderly CSS and falls back to standard', () => {
    expect(getCaptureCss('standard', 500)).toContain('.pdf-receipt')
    expect(getCaptureCss('standard', 500)).toContain('width: 500px')
    expect(getCaptureCss('elderly', 500)).toContain('.pde-receipt')
    expect(getCaptureCss('anything-else', 500)).toBe(getCaptureCss('standard', 500))
    expect(getCaptureCss('constructor', 500)).toBe(getCaptureCss('standard', 500))
  })

  // The capture drops the components' own styles, so every receipt class needs its CSS here too.
  it('styles the warranty line and conditions in both receipt templates', () => {
    for (const selector of ['.pdf-row-with-warranty td', '.pdf-warranty-row td', '.pdf-warranty {', '.pdf-warranty-icon', '.pdf-warranty-terms {', '.pdf-warranty-terms-title', '.pdf-warranty-terms-text']) {
      expect(getCaptureCss('standard', 794)).toContain(selector)
    }
    for (const selector of ['.pde-row-with-warranty td', '.pde-warranty-row td', '.pde-warranty {', '.pde-warranty-icon', '.pde-warranty-terms {', '.pde-warranty-terms-title', '.pde-warranty-terms-text']) {
      expect(getCaptureCss('elderly', 794)).toContain(selector)
    }
  })

  it('accepts new document types but protects the built-in ones', () => {
    registerCaptureCss('agreement-test', (width) => `.agreement { width: ${width}px }`)
    expect(getCaptureCss('agreement-test', 794)).toBe('.agreement { width: 794px }')
    expect(() => registerCaptureCss('standard', () => '')).toThrow()
  })
})

describe('generatePdf', () => {
  it('produces the same A4 PDF as before', async () => {
    const { generatePdf, isGenerating } = usePdfGenerator()
    await generatePdf(element, 'ChiOuy-20261208', 'standard', A4)

    const [pdf] = pdfInstances
    expect(pdf.args).toEqual(['p', 'mm', [210, 297]])
    expect(pdf.savedAs).toBe('ChiOuy-20261208.pdf')
    expect(pdf.images[0]).toEqual(['data:image/png;base64,AAA', 'PNG', 0, 0, 210, (2000 * 210) / 1588])
    expect(pdf.pages).toBe(1)
    expect(lastCapture.options).toMatchObject({ backgroundColor: '#ffffff', scale: 2, useCORS: true, logging: false })
    expect(element.hasAttribute('data-pdf-capture-root')).toBe(false)
    expect(isGenerating.value).toBe(false)
  })

  it('still splits tall receipts across pages', async () => {
    html2canvasMock.mockResolvedValue(fakeCanvas({ height: 6000 }))
    const { generatePdf } = usePdfGenerator()
    await generatePdf(element, 'R-1', 'standard', A4)
    expect(pdfInstances[0].pages).toBe(3)
  })

  it('fits the page to the content when asked', async () => {
    html2canvasMock.mockResolvedValue(fakeCanvas({ width: 1000, height: 3000 }))
    const { generatePdf } = usePdfGenerator()
    await generatePdf(element, 'C-1', 'standard', { widthMm: 80, heightMm: 297, widthPx: 500, fitContent: true })

    const [pdf] = pdfInstances
    expect(pdf.args).toEqual(['p', 'mm', [80, 240]])
    expect(pdf.images[0].slice(2)).toEqual([0, 0, 80, 240])
    expect(pdf.pages).toBe(1)
  })

  it('uses landscape for content shorter than it is wide', async () => {
    html2canvasMock.mockResolvedValue(fakeCanvas({ width: 1000, height: 500 }))
    const { generatePdf } = usePdfGenerator()
    await generatePdf(element, 'C-2', 'standard', { widthMm: 100, heightMm: 297, widthPx: 500, fitContent: true })
    expect(pdfInstances[0].args).toEqual(['l', 'mm', [100, 50]])
  })

  it('prepares the clone with only the capture CSS and the captured element visible', async () => {
    const { generatePdf } = usePdfGenerator()
    await generatePdf(element, 'R-1', 'elderly', A4)

    const clone = document.implementation.createHTMLDocument('clone')
    clone.head.innerHTML = '<style>.x{}</style><link rel="stylesheet" href="/a.css">'
    clone.body.innerHTML = `<div id="app"><div data-pdf-capture-root="${lastCapture.captureId}"></div></div><div id="toast"></div>`
    lastCapture.options.onclone(clone)

    const styles = clone.head.querySelectorAll('style')
    expect(styles).toHaveLength(1)
    expect(styles[0].textContent).toContain('.pde-receipt')
    expect(clone.head.querySelector('link')).toBeNull()
    expect(clone.getElementById('app').getAttribute('style')).toBeNull()
    expect(clone.getElementById('toast').getAttribute('style')).toContain('display: none')
  })

  it('waits for web fonts before capturing', async () => {
    let fontsLoaded
    document.fonts = { ready: new Promise((resolve) => (fontsLoaded = resolve)) }
    const { generatePdf } = usePdfGenerator()
    const pending = generatePdf(element, 'R-1', 'standard', A4)

    await Promise.resolve()
    expect(html2canvasMock).not.toHaveBeenCalled()
    fontsLoaded()
    await pending
    expect(html2canvasMock).toHaveBeenCalledTimes(1)
  })

  it('rejects without an element', async () => {
    const { generatePdf } = usePdfGenerator()
    await expect(generatePdf(null, 'R-1', 'standard', A4)).rejects.toThrow('Receipt preview is not available.')
  })
})

describe('copyAsImage', () => {
  it('copies to the clipboard, starting the write inside the click', async () => {
    vi.stubGlobal('ClipboardItem', FakeClipboardItem)
    const write = vi.fn(async ([item]) => {
      await item.items['image/png']
    })
    setNavigator({ clipboard: { write } })

    let finishRender
    html2canvasMock.mockImplementation(() => new Promise((resolve) => (finishRender = () => resolve(fakeCanvas()))))

    const { copyAsImage, isCopying } = usePdfGenerator()
    const pending = copyAsImage(element, 'standard', A4, { filename: 'R-1' })

    // Called synchronously, with a promise, before rendering has finished.
    expect(write).toHaveBeenCalledTimes(1)
    expect(typeof write.mock.calls[0][0][0].items['image/png'].then).toBe('function')
    expect(isCopying.value).toBe(true)

    await Promise.resolve()
    finishRender()
    await expect(pending).resolves.toBe('copied')
    expect(isCopying.value).toBe(false)
    expect(downloads).toEqual([])
  })

  it('retries with the finished image when the browser rejects a promise item', async () => {
    vi.stubGlobal('ClipboardItem', FakeClipboardItem)
    const write = vi.fn(async ([item]) => {
      if (typeof item.items['image/png'].then === 'function') throw new TypeError('promise not supported')
    })
    setNavigator({ clipboard: { write } })

    const { copyAsImage } = usePdfGenerator()
    await expect(copyAsImage(element, 'standard', A4)).resolves.toBe('copied')
    expect(write).toHaveBeenCalledTimes(2)
    expect(write.mock.calls[1][0][0].items['image/png']).toBe(PNG)
  })

  it('opens the share sheet when copying is not allowed', async () => {
    vi.stubGlobal('ClipboardItem', FakeClipboardItem)
    const share = vi.fn(async () => {})
    setNavigator({
      clipboard: { write: vi.fn(async () => Promise.reject(new DOMException('denied', 'NotAllowedError'))) },
      canShare: () => true,
      share,
    })

    const { copyAsImage } = usePdfGenerator()
    await expect(copyAsImage(element, 'standard', A4, { filename: 'R-1' })).resolves.toBe('shared')
    const [{ files }] = share.mock.calls[0]
    expect(files[0].name).toBe('R-1.png')
    expect(files[0].type).toBe('image/png')
    expect(downloads).toEqual([])
  })

  it('does nothing more when the user closes the share sheet', async () => {
    setNavigator({ canShare: () => true, share: vi.fn(async () => Promise.reject(new DOMException('x', 'AbortError'))) })
    const { copyAsImage } = usePdfGenerator()
    await expect(copyAsImage(element, 'standard', A4)).resolves.toBe('cancelled')
    expect(downloads).toEqual([])
  })

  it('downloads when sharing is refused', async () => {
    setNavigator({ canShare: () => true, share: vi.fn(async () => Promise.reject(new DOMException('x', 'NotAllowedError'))) })
    const { copyAsImage } = usePdfGenerator()
    await expect(copyAsImage(element, 'standard', A4, { filename: 'R-1' })).resolves.toBe('downloaded')
    expect(downloads).toEqual(['R-1.png'])
  })

  it('downloads in browsers with neither image clipboard nor sharing', async () => {
    const { copyAsImage } = usePdfGenerator()
    await expect(copyAsImage(element, 'standard', A4)).resolves.toBe('downloaded')
    expect(downloads).toEqual(['image.png'])
    expect(URL.createObjectURL).toHaveBeenCalledWith(PNG)
  })

  it('rejects when the image cannot be rendered, even with a clipboard', async () => {
    vi.stubGlobal('ClipboardItem', FakeClipboardItem)
    setNavigator({ clipboard: { write: vi.fn(async ([item]) => item.items['image/png']) } })
    html2canvasMock.mockRejectedValue(new Error('render failed'))

    const { copyAsImage, isCopying } = usePdfGenerator()
    await expect(copyAsImage(element, 'standard', A4)).rejects.toThrow('render failed')
    expect(isCopying.value).toBe(false)
    expect(element.hasAttribute('data-pdf-capture-root')).toBe(false)
    expect(downloads).toEqual([])
  })

  it('rejects when the canvas cannot be turned into an image', async () => {
    html2canvasMock.mockResolvedValue(fakeCanvas({ blob: null }))
    const { copyAsImage } = usePdfGenerator()
    await expect(copyAsImage(element, 'standard', A4)).rejects.toThrow('Could not create the image.')
  })
})

describe('agreement captures', () => {
  it('keeps the web-font stylesheet for document types that ask, and only for them', async () => {
    registerCaptureCss('font-test', () => '.doc {}', { keepWebFonts: true })
    const { generatePdf } = usePdfGenerator()

    const runClone = async (template) => {
      await generatePdf(element, 'X', template, A4)
      const clone = document.implementation.createHTMLDocument('clone')
      clone.head.innerHTML = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Kantumruy+Pro"><link rel="stylesheet" href="/app.css"><style>.x{}</style>'
      clone.body.innerHTML = `<div data-pdf-capture-root="${lastCapture.captureId}"></div>`
      lastCapture.options.onclone(clone)
      return [...clone.head.querySelectorAll('link')].map((link) => link.getAttribute('href'))
    }

    expect(await runClone('font-test')).toEqual(['https://fonts.googleapis.com/css2?family=Kantumruy+Pro'])
    expect(await runClone('standard')).toEqual([])
  })

  it("keeps html2canvas's baseline probe inline while a document that asks is captured, and only then", async () => {
    registerCaptureCss('baseline-test', () => '.doc {}', { fixTextBaseline: true })
    const seen = []
    html2canvasMock.mockImplementation(async () => {
      seen.push(document.body.hasAttribute('data-capture-baseline-fix'))
      return fakeCanvas()
    })
    const { generatePdf, copyAsImage } = usePdfGenerator()

    await generatePdf(element, 'X', 'baseline-test', A4)
    await generatePdf(element, 'X', 'standard', A4)
    expect(seen).toEqual([true, false])
    expect(document.body.hasAttribute('data-capture-baseline-fix')).toBe(false)
    expect(document.head.querySelector('style[data-capture-baseline-fix]').textContent).toContain('display: inline')

    // Overlapping captures: the probe stays inline until the last one ends, even when one fails.
    let finish
    html2canvasMock.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve(fakeCanvas()))))
    html2canvasMock.mockImplementationOnce(async () => {
      throw new Error('render failed')
    })
    const slow = generatePdf(element, 'X', 'baseline-test', A4)
    await expect(copyAsImage(element, 'baseline-test', A4)).rejects.toThrow('render failed')
    expect(document.body.hasAttribute('data-capture-baseline-fix')).toBe(true)
    finish()
    await slow
    expect(document.body.hasAttribute('data-capture-baseline-fix')).toBe(false)
  })

  it('shares the image where the browser can, otherwise downloads it', async () => {
    const share = vi.fn(async () => {})
    setNavigator({ canShare: () => true, share })
    const { shareAsImage } = usePdfGenerator()

    await expect(shareAsImage(element, 'standard', A4, { filename: 'AGR-0007', title: 'AGR-0007' })).resolves.toBe('shared')
    expect(share.mock.calls[0][0]).toMatchObject({ title: 'AGR-0007' })
    expect(share.mock.calls[0][0].files[0].name).toBe('AGR-0007.png')

    setNavigator({ canShare: undefined, share: undefined })
    await expect(shareAsImage(element, 'standard', A4, { filename: 'AGR-0007' })).resolves.toBe('downloaded')
    expect(downloads).toEqual(['AGR-0007.png'])
  })
})
