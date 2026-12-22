<script setup>
import { computed, watchEffect } from 'vue'
import { getTemplate, latestTemplateVersion, loadTemplates } from './template'
import { ensureDocumentStyles } from './documentCss'
import { toKhmerDigits } from '../../lib/khmer'
import { formatCentsForInput } from '../../lib/money'
import { formatDateElderly } from '../../lib/utils'
import { parseIsoDate } from '../../lib/receiptNumber'

// The agreement as printed (plan §3.5): shop header, the exact template text with dotted blanks
// for anything not filled in, and a footer. Three modes follow from the data:
//   blank    – no agreement (the template a buyer reads first)
//   draft    – filled fields shown, the rest left as blanks
//   approved – complete, with the approval date in the footer

ensureDocumentStyles()

const props = defineProps({
  // Agreement in the app's camelCase shape, or null for the blank template.
  agreement: { type: Object, default: null },
  // { name, address, phone, logoUrl }
  shop: { type: Object, required: true },
  // Field whose blank is highlighted while it is being edited (screen only).
  highlight: { type: String, default: '' },
  // Blank template only: prefill seller and delivery days (off by default, per the brief).
  blankPrefill: { type: Object, default: null },
  // Blank template only: which wording (default: the newest).
  templateVersion: { type: Number, default: null },
  // Wording being edited, shown instead of a stored version (wording editor preview).
  templateOverride: { type: Object, default: null },
})

const version = computed(() => props.agreement?.templateVersion ?? props.templateVersion ?? latestTemplateVersion.value)
const template = computed(() => props.templateOverride ?? getTemplate(version.value))

// A version made in the app is loaded on first use; until then nothing is shown rather than
// another version's terms.
watchEffect(() => {
  if (!template.value) loadTemplates()
})

const values = computed(() => {
  const agreement = props.agreement
  if (!agreement) {
    const prefill = props.blankPrefill
    return {
      title: '',
      model: '',
      price: '',
      buyerName: '',
      buyerPhone: '',
      sellerName: prefill?.sellerName ?? '',
      sellerPhone: prefill?.sellerPhone ?? '',
      days: prefill?.deliveryDays ? toKhmerDigits(prefill.deliveryDays) : '',
    }
  }
  return {
    title: agreement.title ?? '',
    model: agreement.model ?? '',
    price: agreement.totalPriceCents > 0 ? formatCentsForInput(agreement.totalPriceCents) : '',
    buyerName: agreement.buyerName ?? '',
    buyerPhone: agreement.buyerPhone ?? '',
    sellerName: agreement.sellerName ?? '',
    sellerPhone: agreement.sellerPhone ?? '',
    days: agreement.deliveryDays ? toKhmerDigits(agreement.deliveryDays) : '',
  }
})

const footerLeft = computed(() => {
  if (!template.value) return ''
  const agreement = props.agreement
  const words = template.value.footer
  if (!agreement) return `${words.blankNumber} ____________ · ${words.blankDate} ____________`
  if (agreement.status === 'draft' || !agreement.approvedOn) return `${words.draft} · ${agreement.number}`
  return `${agreement.number} · ${words.approved} ${formatDateElderly(parseIsoDate(agreement.approvedOn))}`
})

const shopMeta = computed(() => [props.shop.address, props.shop.phone].filter(Boolean).join(' · '))

function blankClass(field, size) {
  return ['agr-doc__blank', `agr-doc__blank--${size}`, { 'agr-doc__blank--highlight': props.highlight === field }]
}
</script>

<template>
  <article v-if="!template" class="agr-doc agr-doc--loading" lang="km" aria-busy="true">
    <p class="agr-doc__text">កំពុងផ្ទុកពាក្យពេចន៍នៃកិច្ចព្រមព្រៀង…</p>
  </article>
  <article v-else class="agr-doc" lang="km">
    <header class="agr-doc__header">
      <img v-if="shop.logoUrl" :src="shop.logoUrl" alt="" class="agr-doc__logo" />
      <div class="agr-doc__shop">
        <p class="agr-doc__shop-name">{{ shop.name }}</p>
        <p v-if="shopMeta" class="agr-doc__shop-meta">{{ shopMeta }}</p>
      </div>
    </header>

    <h1 class="agr-doc__title">
      {{ template.title }} <span :class="blankClass('title', 'title')">{{ values.title }}</span>
    </h1>

    <section class="agr-doc__section">
      <h2 class="agr-doc__heading">{{ template.productHeading }}</h2>
      <p class="agr-doc__line">
        {{ template.modelLabel }} <span :class="blankClass('model', 'model')">{{ values.model }}</span>
      </p>
      <p class="agr-doc__line">
        {{ template.priceLabel }}<span :class="blankClass('totalPrice', 'price')">{{ values.price }}</span>
        {{ template.priceNote }}
      </p>
      <p class="agr-doc__line">
        {{ template.buyerLabel }}
        <span :class="blankClass('buyerName', 'name')">{{ values.buyerName }}</span> —
        <span :class="blankClass('buyerPhone', 'phone')">{{ values.buyerPhone }}</span>
      </p>
      <p class="agr-doc__line">
        {{ template.sellerLabel }}
        <span :class="blankClass('sellerName', 'name')">{{ values.sellerName }}</span> —
        <span :class="blankClass('sellerPhone', 'phone')">{{ values.sellerPhone }}</span>
      </p>
    </section>

    <section class="agr-doc__clauses">
      <div v-for="clause in template.clauses" :key="clause.heading">
        <h2 class="agr-doc__clause-heading">{{ clause.heading }}</h2>
        <p v-if="clause.text" class="agr-doc__text">{{ clause.text }}</p>
        <p v-else class="agr-doc__text">
          {{ clause.before }} <span :class="blankClass('deliveryDays', 'days')">{{ values.days }}</span> {{ clause.after }}
        </p>
      </div>
    </section>

    <footer class="agr-doc__footer">
      <span>{{ footerLeft }}</span>
      <span>{{ template.footer.page }}</span>
    </footer>
  </article>
</template>
