<script setup>
import { computed, onMounted, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, Ban, CheckCircle2, Languages, Loader2, PackageCheck, Phone } from 'lucide-vue-next'
import Card from '../../components/ui/Card.vue'
import Progress from '../../components/ui/Progress.vue'
import AgreementDocument from '../agreements/AgreementDocument.vue'
import CaptureShareActions from '../agreements/CaptureShareActions.vue'
import ScaledDocument from '../agreements/ScaledDocument.vue'
import { AGREEMENT_PAPER } from '../agreements/documentCss'
import { registerTemplate } from '../agreements/template'
import CancellationLetterCard from '../agreements/lifecycle/CancellationLetterCard.vue'
import { fromApiLetter } from '../agreements/lifecycle/cancellationLetter'
import FitWidth from '../payments/FitWidth.vue'
import PaymentStatement from '../payments/PaymentStatement.vue'
import { CANCELLATION_PAPER, CONFIRMATION_WIDTH_PX, STATEMENT_PAPER, STATEMENT_WIDTH_PX } from '../payments/paymentDocumentCss'
import { formatIsoDate, fromApiPayment } from '../payments/paymentModel'
import { LOCALE_STORAGE_KEY } from '../../i18n'
import { formatCents } from '../../lib/money'
import { formatRiel } from '../../lib/riel'

// The buyer's page (Phase 6): opened from the shop's private link, no login. Shows what the
// buyer agreed to, what they've paid and what's left, and lets them save both as PDF.
// Khmer first (unless this browser already chose a language), with a switch to English.
// Once the buyer has cancelled (plan-for-review C5), the cancellation letter takes the balance's
// place: nothing more is owed, so the balance, "left after" and the statement would mislead.

const props = defineProps({
  token: { type: String, required: true },
})

const { t, locale } = useI18n()
const state = shallowRef('loading')
const shop = shallowRef(null)
const agreement = shallowRef(null)
const payments = shallowRef([])
const letter = shallowRef(null)

function fromPublic(data) {
  return {
    number: data.number,
    status: data.status,
    templateVersion: data.template_version,
    title: data.title,
    model: data.model,
    totalPriceCents: data.total_price_cents,
    buyerName: data.buyer_name,
    buyerPhone: data.buyer_phone,
    sellerName: data.seller_name,
    sellerPhone: data.seller_phone,
    deliveryDays: data.delivery_days,
    approvedOn: data.approved_on,
    paidInFullOn: data.paid_in_full_on,
    deliveryDueOn: data.delivery_due_on,
    handedOverOn: data.handed_over_on,
    closedOn: data.closed_on,
    closeReason: data.close_reason ?? null,
    totalPaidCents: data.total_paid_cents,
    remainingCents: data.remaining_cents,
    progressPct: data.progress_pct,
  }
}

async function load() {
  state.value = 'loading'
  try {
    const { publicApi } = await import('../../api/endpoints')
    const data = await publicApi.agreement(props.token)
    if (data.template) registerTemplate(data.agreement.template_version, data.template)
    shop.value = { name: data.shop.name, address: data.shop.address, phone: data.shop.phone, logoUrl: data.shop.logo_url }
    agreement.value = fromPublic(data.agreement)
    payments.value = data.payments.map(fromApiPayment)
    letter.value = fromApiLetter(data.cancellation_letter)
    state.value = 'ready'
  } catch (error) {
    state.value = error.response?.status === 404 ? 'notfound' : 'error'
  }
}

const isPaid = computed(() => agreement.value?.status === 'paid')
const buyerCancelled = computed(() => agreement.value?.status === 'cancelled' && agreement.value?.closeReason === 'buyer_request')
const statusLine = computed(() => {
  const a = agreement.value
  if (!a) return ''
  if (buyerCancelled.value) return t('buyer.status.buyerCancelled', { date: formatIsoDate(a.closedOn) })
  if (a.status === 'paid' && a.handedOverOn) return t('buyer.status.handedOver', { date: formatIsoDate(a.handedOverOn) })
  if (a.status === 'paid') return t('buyer.status.paid', { date: formatIsoDate(a.paidInFullOn), due: formatIsoDate(a.deliveryDueOn) })
  if (a.status === 'active') return t('buyer.status.active', { percent: a.progressPct })
  return t('buyer.status.closed', { status: t(`agreements.status.${a.status}`), date: formatIsoDate(a.closedOn) })
})

function toggleLanguage() {
  locale.value = locale.value === 'km' ? 'en' : 'km'
}

onMounted(() => {
  let saved = null
  try {
    saved = localStorage.getItem(LOCALE_STORAGE_KEY)
  } catch {
    saved = null
  }
  if (!saved) locale.value = 'km'
  load()
})
</script>

<template>
  <main class="min-h-svh bg-[#f7f7f7] px-4 pb-12 pt-4 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6">
    <div class="mx-auto max-w-3xl">
      <div class="flex justify-end">
        <button
          type="button"
          class="inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
          @click="toggleLanguage"
        >
          <Languages class="h-4 w-4" aria-hidden="true" />
          {{ locale === 'km' ? 'English' : 'ខ្មែរ' }}
        </button>
      </div>

      <div v-if="state === 'loading'" class="mt-16 flex justify-center" :aria-label="t('ui.loading')">
        <Loader2 class="h-6 w-6 animate-spin text-[#854836]" aria-hidden="true" />
      </div>

      <div v-else-if="state !== 'ready'" class="mt-16 flex flex-col items-center gap-3 text-center" role="alert">
        <AlertCircle class="h-7 w-7 text-rose-600" aria-hidden="true" />
        <p class="text-lg font-semibold">{{ state === 'notfound' ? t('buyer.notFoundTitle') : t('buyer.errorTitle') }}</p>
        <p class="max-w-sm text-sm text-[#6b5a50] dark:text-[#b09080]">{{ state === 'notfound' ? t('buyer.notFoundText') : t('buyer.errorText') }}</p>
      </div>

      <template v-else>
        <header class="mt-2 flex items-center gap-3">
          <img v-if="shop.logoUrl" :src="shop.logoUrl" alt="" class="h-12 w-12 rounded-xl object-cover" />
          <div class="min-w-0">
            <p class="truncate text-lg font-bold">{{ shop.name }}</p>
            <a v-if="shop.phone" :href="`tel:${shop.phone.replace(/[^0-9+]/g, '')}`" class="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-[#854836] hover:underline dark:text-[#FFB22C]">
              <Phone class="h-3.5 w-3.5" aria-hidden="true" />
              {{ shop.phone }}
            </a>
          </div>
        </header>

        <section class="mt-6">
          <p class="text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('buyer.agreementFor', { name: agreement.buyerName }) }} · {{ agreement.number }}</p>
          <h1 class="mt-1 text-2xl font-bold">{{ agreement.title || agreement.model }}</h1>
          <p class="mt-2 flex items-start gap-2 text-sm font-medium" :class="isPaid ? 'text-emerald-700 dark:text-emerald-300' : 'text-black dark:text-[#f7f7f7]'">
            <PackageCheck v-if="isPaid" class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <Ban v-else-if="buyerCancelled" class="mt-0.5 h-4 w-4 shrink-0 text-[#6b5a50] dark:text-[#b09080]" aria-hidden="true" />
            {{ statusLine }}
          </p>
        </section>

        <Card v-if="letter" class="mt-4 space-y-4 p-5" role="region" :aria-label="t('buyer.letterTitle')" data-buyer-letter>
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 class="text-sm font-semibold text-[#6b5a50] dark:text-[#b09080]">{{ t('buyer.letterTitle') }}</h2>
            <CaptureShareActions template="cancellation-letter" :paper="CANCELLATION_PAPER" :filename="`${agreement.number}-${t('lifecycle.letter.filePart')}`" size="sm">
              <CancellationLetterCard :letter="letter" :shop="shop" />
            </CaptureShareActions>
          </div>
          <FitWidth :width="CONFIRMATION_WIDTH_PX">
            <CancellationLetterCard :letter="letter" :shop="shop" />
          </FitWidth>
        </Card>

        <Card v-if="!buyerCancelled" class="mt-4 p-5" role="region" :aria-label="t('payments.balance.label')">
          <div class="grid grid-cols-3 gap-3">
            <div>
              <p class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.balance.total') }}</p>
              <p class="mt-0.5 font-semibold tabular-nums">{{ formatCents(agreement.totalPriceCents) }}</p>
            </div>
            <div>
              <p class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.balance.paid') }}</p>
              <p class="mt-0.5 font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">{{ formatCents(agreement.totalPaidCents) }}</p>
            </div>
            <div class="text-right">
              <p class="text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t('payments.balance.remaining') }}</p>
              <p class="mt-0.5 text-xl font-bold tabular-nums text-[#854836] dark:text-[#FFB22C]">{{ formatCents(agreement.remainingCents) }}</p>
            </div>
          </div>
          <Progress class="mt-3" :value="agreement.totalPaidCents" :max="agreement.totalPriceCents || 1" :tone="isPaid ? 'green' : 'amber'" :label="t('payments.balance.progressLabel')" />
          <p class="mt-2 text-xs text-[#6b5a50] dark:text-[#b09080]">{{ agreement.progressPct }}%</p>
        </Card>

        <Card class="mt-4 overflow-hidden">
          <h2 class="px-5 pt-4 text-sm font-semibold text-[#6b5a50] dark:text-[#b09080]">{{ t('buyer.paymentsTitle', { count: payments.length }) }}</h2>
          <p v-if="!payments.length" class="px-5 py-5 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('payments.balance.noPayments') }}</p>
          <ol v-else class="mt-2 divide-y divide-[#eadfce] border-t border-[#eadfce] dark:divide-[#3d2e28] dark:border-[#3d2e28]">
            <li v-for="payment in payments" :key="payment.id" class="flex items-center gap-3 px-5 py-3 text-sm">
              <CheckCircle2 class="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              <span class="min-w-0 flex-1">
                <span class="block font-semibold tabular-nums">
                  {{ formatCents(payment.amountCents) }}
                  <span v-if="payment.currency === 'KHR'" class="font-normal text-[#6b5a50] dark:text-[#b09080]">· {{ formatRiel(payment.amountKhr) }}</span>
                </span>
                <span class="block text-xs text-[#6b5a50] dark:text-[#b09080]">#{{ payment.number }} · {{ formatIsoDate(payment.paidOn) }}</span>
              </span>
              <span v-if="!buyerCancelled" class="shrink-0 text-right text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('buyer.leftAfter', { amount: formatCents(payment.remainingAfterCents) }) }}</span>
            </li>
          </ol>
        </Card>

        <Card class="mt-4 space-y-4 p-5">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 class="text-sm font-semibold text-[#6b5a50] dark:text-[#b09080]">{{ t('buyer.agreementTitle') }}</h2>
            <CaptureShareActions template="agreement" :paper="AGREEMENT_PAPER" :filename="agreement.number" size="sm">
              <AgreementDocument :agreement="agreement" :shop="shop" />
            </CaptureShareActions>
          </div>
          <ScaledDocument>
            <AgreementDocument :agreement="agreement" :shop="shop" />
          </ScaledDocument>
        </Card>

        <Card v-if="payments.length && !buyerCancelled" class="mt-4 space-y-4 p-5">
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 class="text-sm font-semibold text-[#6b5a50] dark:text-[#b09080]">{{ t('payments.statement.title') }}</h2>
            <CaptureShareActions template="statement" :paper="STATEMENT_PAPER" :filename="`${agreement.number}-${t('payments.statement.filePart')}`" size="sm">
              <PaymentStatement :agreement="agreement" :payments="payments" :shop="shop" />
            </CaptureShareActions>
          </div>
          <FitWidth :width="STATEMENT_WIDTH_PX">
            <PaymentStatement :agreement="agreement" :payments="payments" :shop="shop" />
          </FitWidth>
        </Card>

        <p class="mt-6 text-center text-xs text-[#a0856e] dark:text-[#7a6050]">{{ t(buyerCancelled ? 'buyer.footerCancelled' : 'buyer.footer', { shop: shop.name }) }}</p>
      </template>
    </div>
  </main>
</template>
