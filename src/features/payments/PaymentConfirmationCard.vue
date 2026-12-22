<script setup>
import { computed } from 'vue'
import { CONFIRMATION_TEXT as T } from './documentText'
import { ensurePaymentDocumentStyles } from './paymentDocumentCss'
import { addDaysIso, formatIsoDate, KHMER_METHODS } from './paymentModel'
import { toKhmerDigits } from '../../lib/khmer'
import { formatCents } from '../../lib/money'
import { formatRiel } from '../../lib/riel'
import { formatDateElderly } from '../../lib/utils'

// The confirmation clause 1 promises after every payment (plan §3.6): this payment, the total
// paid and what remains, as of this payment. ~480 px wide, sized for a phone chat.

ensurePaymentDocumentStyles()

const props = defineProps({
  agreement: { type: Object, required: true },
  // A payment with its ledger position (number, paidAfterCents, remainingAfterCents).
  payment: { type: Object, required: true },
  // { name, address, phone, logoUrl }
  shop: { type: Object, required: true },
})

const total = computed(() => props.agreement.totalPriceCents ?? 0)
const paidAfter = computed(() => props.payment.paidAfterCents ?? 0)
const remainingAfter = computed(() => props.payment.remainingAfterCents ?? Math.max(0, total.value - paidAfter.value))
const percent = computed(() => (total.value > 0 ? Math.min(100, Math.floor((paidAfter.value * 100) / total.value)) : 0))
const complete = computed(() => total.value > 0 && remainingAfter.value === 0)

const buyer = computed(() => [props.agreement.buyerName, props.agreement.buyerPhone].filter(Boolean).join(' · '))
const method = computed(() => {
  if (!props.payment.method) return ''
  if (props.payment.method === 'other') return props.payment.methodOther || KHMER_METHODS.other
  return KHMER_METHODS[props.payment.method] ?? props.payment.method
})
const deliverBy = computed(() => {
  if (!complete.value || !props.agreement.deliveryDays) return ''
  return formatIsoDate(addDaysIso(props.payment.paidOn, props.agreement.deliveryDays))
})
const recorded = computed(() => {
  // The API sends microseconds; trimmed to milliseconds, which every browser (Safari too) parses.
  const at = props.payment.createdAt ? new Date(props.payment.createdAt.replace(/(\.\d{3})\d+/, '$1')) : null
  const time = at ? `${formatDateElderly(at)} ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : ''
  return [props.payment.createdBy ? `${T.recordedBy} ${props.payment.createdBy}` : '', time, T.clause].filter(Boolean).join(' · ')
})
const shopMeta = computed(() => props.shop.phone || props.shop.address || '')
</script>

<template>
  <article class="pay-doc" lang="km">
    <header class="doc-head">
      <div class="doc-head__shop">
        <img v-if="shop.logoUrl" :src="shop.logoUrl" alt="" class="doc-head__logo" />
        <div>
          <p class="doc-head__name">{{ shop.name }}</p>
          <p v-if="shopMeta" class="doc-head__meta">{{ shopMeta }}</p>
        </div>
      </div>
      <span v-if="payment.number" class="doc-pill">{{ T.instalment }} {{ toKhmerDigits(payment.number) }}</span>
    </header>

    <div>
      <h1 class="pay-doc__title">{{ T.title }}</h1>
      <p class="pay-doc__label">{{ T.amountLabel }}</p>
      <p class="pay-doc__amount">{{ formatCents(payment.amountCents) }}</p>
      <p v-if="payment.currency === 'KHR' && payment.amountKhr" class="pay-doc__riel">
        {{ T.rielPaid }} {{ formatRiel(payment.amountKhr) }} · {{ T.rate }} {{ formatRiel(payment.khrRate) }} = $1
      </p>
    </div>

    <dl class="pay-doc__facts">
      <dt>{{ T.number }}</dt>
      <dd>{{ agreement.number }}</dd>
      <dt>{{ T.model }}</dt>
      <dd>{{ agreement.model }}</dd>
      <dt>{{ T.buyer }}</dt>
      <dd>{{ buyer }}</dd>
      <dt>{{ T.paidOn }}</dt>
      <dd>{{ formatIsoDate(payment.paidOn) }}</dd>
      <template v-if="method">
        <dt>{{ T.method }}</dt>
        <dd>{{ method }}</dd>
      </template>
    </dl>

    <div class="pay-doc__totals">
      <div class="pay-doc__row">
        <span>{{ T.total }}</span><strong>{{ formatCents(total) }}</strong>
      </div>
      <div class="pay-doc__row">
        <span>{{ T.totalPaid }}</span><strong class="pay-doc__paid">{{ formatCents(paidAfter) }}</strong>
      </div>
      <div class="doc-bar"><div class="doc-bar__fill" :class="{ 'doc-bar__fill--done': complete }" :style="{ width: `${percent}%` }" /></div>
      <div class="pay-doc__remaining">
        <span>{{ T.remaining }}</span><strong>{{ formatCents(remainingAfter) }}</strong>
      </div>
    </div>

    <p v-if="complete" class="pay-doc__complete">
      {{ T.complete }}<template v-if="deliverBy"> · {{ T.deliverBy }} <span class="doc-nowrap">{{ deliverBy }}</span></template>
    </p>

    <footer class="doc-foot">
      <p class="doc-foot__thanks">{{ T.thanks }}</p>
      <p class="doc-foot__meta">{{ recorded }}</p>
    </footer>
  </article>
</template>
