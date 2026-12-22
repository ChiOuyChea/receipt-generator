// The shield printed before a product's warranty line (lucide "shield-check", in the receipt brown).
// It is an image rather than inline SVG: html2canvas draws receipt text lower than the browser lays
// it out, so the capture CSS moves the icon down to match, and an inline SVG moved that way gets
// its bottom clipped in the PDF. An image moves cleanly.
const SHIELD_CHECK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#854836" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/>' +
  '<path d="m9 12 2 2 4-4"/></svg>'

export const WARRANTY_ICON_URL = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(SHIELD_CHECK_SVG)}`
