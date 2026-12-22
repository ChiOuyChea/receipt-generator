// Clause 4 reminder (plan §3.7), fixed Khmer like the other documents the buyer receives.
import { addDaysIso, formatIsoDate } from '../../payments/paymentModel'
import { formatCents } from '../../../lib/money'
import { localIsoDate } from '../../../lib/receiptNumber'

export const REPLY_DAYS = 7

// The deadline is 7 days after the reminder is sent (today when it hasn't been yet).
export function reminderMessage(agreement, { sentOn = null, today = localIsoDate() } = {}) {
  const deadline = formatIsoDate(addDaysIso(sentOn ?? today, REPLY_DAYS))
  return (
    `សួស្តីបង ${agreement.buyerName}។ យើងមិនទាន់ទទួលបានការបង់ប្រាក់សម្រាប់ ${agreement.model} រយៈពេល ៣ ខែហើយ ` +
    `(នៅសល់ ${formatCents(agreement.remainingCents)})។ សូមបង់ប្រាក់ ឬឆ្លើយតបមកវិញ មុនថ្ងៃ ${deadline}។ ` +
    'បើមិនដូច្នោះទេ កិច្ចព្រមព្រៀងនឹងត្រូវចាត់ទុកថាបានបញ្ចប់ តាមចំណុចទី៤។ សូមអរគុណ!'
  )
}

// Copies text, falling back to a hidden textarea where the async clipboard API isn't allowed.
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    let copied = false
    try {
      copied = document.execCommand('copy')
    } catch {
      copied = false
    }
    area.remove()
    return copied
  }
}
