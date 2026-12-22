import { useI18n } from 'vue-i18n'
import { formatCents } from '../../lib/money'
import { centsToRiel, formatRiel } from '../../lib/riel'

// Readable messages for the payment form: client-side checks (codes from validatePaymentForm)
// and the server's 422 errors, mapped onto the form's field names.

const SERVER_FIELDS = {
  amount: 'amount',
  amount_khr: 'amount',
  khr_rate: 'khrRate',
  currency: 'amount',
  paid_on: 'paidOn',
  method: 'method',
  method_other: 'methodOther',
  note: 'note',
  slip: 'slip',
  slips: 'slip',
  agreement: 'agreement',
  id: 'agreement',
  'first_payment.amount': 'amount',
  'first_payment.amount_khr': 'amount',
  'first_payment.khr_rate': 'khrRate',
  'first_payment.paid_on': 'paidOn',
  'first_payment.method': 'method',
  'first_payment.method_other': 'methodOther',
  'first_payment.note': 'note',
}

export function useFieldMessages() {
  const { t } = useI18n()

  // `form` tells riel apart: "more than the remaining" then also says how much that is in riel.
  function clientMessages(codes, available, form = null) {
    const messages = {}
    if (codes.amount === 'overRemaining' && form?.currency === 'KHR') {
      messages.amount = t('payments.errors.overRemainingRiel', { remaining: formatCents(available), riel: formatRiel(centsToRiel(available, form.khrRate)) })
    } else if (codes.amount) messages.amount = t(`payments.errors.${codes.amount}`, { remaining: formatCents(available) })
    if (codes.paidOn) messages.paidOn = t(`payments.errors.date_${codes.paidOn}`)
    if (codes.khrRate) messages.khrRate = t('payments.errors.rate')
    return messages
  }

  // Server errors for payment fields; anything else (e.g. the approval date) under its own name.
  function serverMessages(error) {
    const errors = error?.response?.data?.errors ?? {}
    const messages = {}
    for (const [field, list] of Object.entries(errors)) {
      // "slips.2" (the third photo) belongs to the slip field too.
      const key = SERVER_FIELDS[field] ?? (field.startsWith('slips.') ? 'slip' : field)
      messages[key] ??= list[0]
    }
    return messages
  }

  return { clientMessages, serverMessages }
}
