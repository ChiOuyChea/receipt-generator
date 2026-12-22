// The receipt made at hand-over is linked to its agreement (plan §5.5). When the receipt draft is
// filled in from an agreement, the link is remembered here; it's sent with the receipt only if the
// draft still carries the agreement number in its notes, so a receipt for something else made
// later never gets linked by mistake.

const STORAGE_KEY = 'receipt-pdf-creation-agreement-link'

export function rememberAgreementLink(agreementId, number) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ agreementId, number }))
  } catch {
    // Storage blocked: the receipt is simply not linked.
  }
}

function readLink() {
  try {
    const link = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    return link?.agreementId && link?.number ? link : null
  } catch {
    return null
  }
}

// The agreement id to send with a receipt whose notes are `notes`, or null.
export function agreementIdForReceipt(notes) {
  const link = readLink()
  return link && String(notes ?? '').includes(link.number) ? link.agreementId : null
}

export function clearAgreementLink() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing to clear.
  }
}
