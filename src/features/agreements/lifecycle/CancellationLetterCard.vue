<script setup>
import { computed } from 'vue'
import { CANCELLATION_TEXT as T } from '../../payments/documentText'
import { ensurePaymentDocumentStyles } from '../../payments/paymentDocumentCss'
import { letterFacts, pointParts, recordedLine } from './cancellationLetter'

// The letter the buyer gets when they cancel (Buyer cancels, plan-for-review C2): the owner's
// wording word for word, the frozen details, the shop header and who recorded it. ~480 px wide,
// sized for a phone chat, like the payment confirmation. Team notes are never printed.

ensurePaymentDocumentStyles()

const props = defineProps({
  // { number, buyerName, buyerPhone, model, totalPriceCents, totalPaidCents, requestedOn, recordedBy, recordedAt }
  letter: { type: Object, required: true },
  // { name, address, phone, logoUrl }
  shop: { type: Object, required: true },
})

const facts = computed(() => letterFacts(props.letter))
const points = T.points.map((point) => ({ number: point.number, parts: pointParts(point) }))
const recorded = computed(() => recordedLine(props.letter))
const shopMeta = computed(() => props.shop.phone || props.shop.address || '')
</script>

<template>
  <article class="pay-doc cxl-doc" lang="km">
    <header class="doc-head">
      <div class="doc-head__shop">
        <img v-if="shop.logoUrl" :src="shop.logoUrl" alt="" class="doc-head__logo" />
        <div>
          <p class="doc-head__name">{{ shop.name }}</p>
          <p v-if="shopMeta" class="doc-head__meta">{{ shopMeta }}</p>
        </div>
      </div>
    </header>

    <h1 class="cxl-doc__title">{{ T.title }}</h1>

    <section class="cxl-doc__section">
      <h2 class="cxl-doc__heading">{{ T.detailsHeading }}</h2>
      <dl class="cxl-doc__facts">
        <div
          v-for="fact in facts"
          :key="fact.key"
          class="cxl-doc__fact"
          :class="{ 'cxl-doc__fact--extra': fact.key === 'number', 'cxl-doc__fact--paid': fact.key === 'totalPaid' }"
          :data-fact="fact.key"
        >
          <dt>{{ fact.label }}</dt>
          <dd>{{ fact.value }}</dd>
        </div>
      </dl>
    </section>

    <section class="cxl-doc__section">
      <h2 class="cxl-doc__heading">{{ T.contentHeading }}</h2>
      <p class="cxl-doc__text">{{ T.greeting }}</p>
      <ol class="cxl-doc__points">
        <!-- One line each: the parts carry their own spaces, which line breaks here would add to. -->
        <li v-for="point in points" :key="point.number" class="cxl-doc__point"><span>{{ point.number }}</span><span data-point-text><template v-for="(part, index) in point.parts" :key="index"><strong v-if="part.bold">{{ part.text }}</strong><template v-else>{{ part.text }}</template></template></span></li>
      </ol>
    </section>

    <footer class="doc-foot">
      <p class="doc-foot__thanks">{{ T.thanks }}</p>
      <p v-if="recorded" class="doc-foot__meta">{{ recorded }}</p>
    </footer>
  </article>
</template>
