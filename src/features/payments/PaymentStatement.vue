<script setup>
import { computed } from 'vue'
import { STATEMENT_TEXT as T } from './documentText'
import { ensurePaymentDocumentStyles } from './paymentDocumentCss'
import { addDaysIso, formatIsoDate, KHMER_METHODS } from './paymentModel'
import { toKhmerDigits } from '../../lib/khmer'
import { formatCents } from '../../lib/money'
import { formatRiel } from '../../lib/riel'
import { localIsoDate } from '../../lib/receiptNumber'

// Every payment with the running balance (plan §3.6), for when the buyer asks or for a dispute.
// A4 width; the PDF page is as tall as the list.

ensurePaymentDocumentStyles()

const props = defineProps({
  agreement: { type: Object, required: true },
  // Payments in ledger order, each with number, paidAfterCents and remainingAfterCents.
  payments: { type: Array, required: true },
  shop: { type: Object, required: true },
  madeOn: { type: String, default: () => localIsoDate() },
})

const total = computed(() => props.agreement.totalPriceCents ?? 0)
const paid = computed(() => props.payments.reduce((sum, payment) => sum + payment.amountCents, 0))
const remaining = computed(() => Math.max(0, total.value - paid.value))
const percent = computed(() => (total.value > 0 ? Math.min(100, Math.floor((paid.value * 100) / total.value)) : 0))
const complete = computed(() => total.value > 0 && remaining.value === 0)
const lastPaidOn = computed(() => props.payments.at(-1)?.paidOn ?? null)
const deliverBy = computed(() => {
  if (!complete.value || !props.agreement.deliveryDays) return ''
  const paidInFull = props.agreement.paidInFullOn ?? lastPaidOn.value
  return paidInFull ? formatIsoDate(addDaysIso(paidInFull, props.agreement.deliveryDays)) : ''
})

const buyer = computed(() => [props.agreement.buyerName, props.agreement.buyerPhone].filter(Boolean).join(' · '))
const shopMeta = computed(() => [props.shop.address, props.shop.phone].filter(Boolean).join(' · '))

function method(payment) {
  if (!payment.method) return '—'
  if (payment.method === 'other') return payment.methodOther || KHMER_METHODS.other
  return KHMER_METHODS[payment.method] ?? payment.method
}
</script>

<template>
  <article class="stm-doc" lang="km">
    <header class="doc-head">
      <div class="doc-head__shop">
        <img v-if="shop.logoUrl" :src="shop.logoUrl" alt="" class="doc-head__logo" />
        <div>
          <p class="doc-head__name">{{ shop.name }}</p>
          <p v-if="shopMeta" class="doc-head__meta">{{ shopMeta }}</p>
        </div>
      </div>
      <span class="doc-pill">{{ agreement.number }}</span>
    </header>

    <h1 class="stm-doc__title">{{ T.title }}</h1>

    <dl class="stm-doc__facts">
      <div><dt>{{ T.model }}</dt><dd>{{ agreement.model }}</dd></div>
      <div><dt>{{ T.total }}</dt><dd>{{ formatCents(total) }}</dd></div>
      <div><dt>{{ T.buyer }}</dt><dd>{{ buyer }}</dd></div>
      <div><dt>{{ T.approvedOn }}</dt><dd>{{ formatIsoDate(agreement.approvedOn) || '—' }}</dd></div>
    </dl>

    <table class="stm-doc__table">
      <thead>
        <tr>
          <th>{{ T.columns.number }}</th>
          <th>{{ T.columns.date }}</th>
          <th>{{ T.columns.method }}</th>
          <th class="num">{{ T.columns.amount }}</th>
          <th class="num">{{ T.columns.paidAfter }}</th>
          <th class="num">{{ T.columns.remaining }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="payment in payments" :key="payment.id">
          <td>{{ toKhmerDigits(payment.number) }}</td>
          <td>{{ formatIsoDate(payment.paidOn) }}</td>
          <td>{{ method(payment) }}</td>
          <td class="num amount">
            {{ formatCents(payment.amountCents) }}
            <span v-if="payment.currency === 'KHR' && payment.amountKhr" class="note">{{ formatRiel(payment.amountKhr) }}</span>
          </td>
          <td class="num">{{ formatCents(payment.paidAfterCents) }}</td>
          <td class="num">{{ formatCents(payment.remainingAfterCents) }}</td>
        </tr>
        <tr v-if="!payments.length">
          <td colspan="6" class="stm-doc__empty">{{ T.empty }}</td>
        </tr>
      </tbody>
    </table>

    <div class="stm-doc__summary">
      <div class="pay-doc__row">
        <span>{{ T.total }}</span><strong>{{ formatCents(total) }}</strong>
      </div>
      <div class="pay-doc__row">
        <span>{{ T.totalPaid }} ({{ toKhmerDigits(payments.length) }})</span><strong class="pay-doc__paid">{{ formatCents(paid) }}</strong>
      </div>
      <div class="doc-bar"><div class="doc-bar__fill" :class="{ 'doc-bar__fill--done': complete }" :style="{ width: `${percent}%` }" /></div>
      <div class="pay-doc__remaining">
        <span>{{ T.remaining }}</span><strong>{{ formatCents(remaining) }}</strong>
      </div>
      <p v-if="complete" class="pay-doc__complete">
        {{ T.complete }}<template v-if="deliverBy"> · {{ T.deliverBy }} <span class="doc-nowrap">{{ deliverBy }}</span></template>
      </p>
    </div>

    <footer class="stm-doc__foot">
      <span>{{ T.madeOn }} {{ formatIsoDate(madeOn) }} · {{ agreement.number }}</span>
      <span>{{ T.page }}</span>
    </footer>
  </article>
</template>
