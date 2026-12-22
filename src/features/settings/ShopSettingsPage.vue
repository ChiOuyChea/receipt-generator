<script setup>
import { computed, onMounted, reactive, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, Loader2, Lock, Trash2, Upload } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import Input from '../../components/ui/Input.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import Textarea from '../../components/ui/Textarea.vue'
import { errorMessage, fieldErrors as toFieldErrors } from '../../api/errors'
import { fromApi } from '../../api/adapters/businessInfoApi'
import { showToast } from '../../composables/useToast'
import { useBusinessInfoStore } from '../../stores/businessInfoStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useShopDefaults } from '../agreements/useShopDefaults'
import PaymentScheduleField from '../agreements/PaymentScheduleField.vue'
import { localIsoDate } from '../../lib/receiptNumber'
import { WARRANTY_TERMS_MAX } from '../../lib/warranty'

// Shop info and defaults (plan §5.7): name, address, phone, logo, receipt and agreement number
// prefixes, default delivery days. The owner edits; staff see it read-only.

const { t } = useI18n()
const session = useSessionStore()
const businessInfo = useBusinessInfoStore()
const shopDefaults = useShopDefaults()

const canEdit = computed(() => session.can('shop.update'))
const loadState = shallowRef('loading')
const saving = shallowRef(false)
const logoBusy = shallowRef(false)
const errors = reactive({})
const form = reactive({
  shop_name: '',
  shop_address: '',
  shop_phone: '',
  receipt_number_prefix: 'ChiOuy',
  agreement_number_prefix: 'AGR',
  default_delivery_days: 7,
  khr_rate: 4100,
  // New agreements start with this payment schedule (Phase 7): both null for none.
  default_payment_every: null,
  default_payment_unit: null,
  // Printed on receipts that include a warranty (plan-warranty.md W3).
  warranty_terms: '',
})

const termsLength = computed(() => Array.from(form.warranty_terms ?? '').length)

const receiptExample = computed(() => `${form.receipt_number_prefix || '…'}-${localIsoDate().replaceAll('-', '')}`)
const agreementExample = computed(() => `${form.agreement_number_prefix || '…'}-0001`)

function fillFrom(shop) {
  Object.assign(form, {
    shop_name: shop.shop_name,
    shop_address: shop.shop_address,
    shop_phone: shop.shop_phone,
    receipt_number_prefix: shop.receipt_number_prefix,
    agreement_number_prefix: shop.agreement_number_prefix,
    default_delivery_days: shop.default_delivery_days,
    khr_rate: shop.khr_rate ?? 4100,
    default_payment_every: shop.default_payment_every ?? null,
    default_payment_unit: shop.default_payment_unit ?? null,
    warranty_terms: shop.warranty_terms ?? '',
  })
}

function applyServer(shop) {
  shopDefaults.apply(shop)
  businessInfo.applyServer(fromApi(shop))
}

async function load() {
  loadState.value = 'loading'
  const shop = await shopDefaults.load({ force: true })
  if (shop) {
    fillFrom(shop)
    loadState.value = 'ready'
  } else {
    loadState.value = 'error'
  }
}

async function save() {
  if (!canEdit.value) return
  saving.value = true
  for (const key of Object.keys(errors)) delete errors[key]
  try {
    const { shopApi } = await import('../../api/endpoints')
    const shop = await shopApi.update({
      ...form,
      default_delivery_days: Number(form.default_delivery_days),
      khr_rate: Number(form.khr_rate),
      warranty_terms: form.warranty_terms.trim(),
    })
    applyServer(shop)
    fillFrom(shop)
    showToast({ type: 'success', title: t('settings.shop.savedTitle') })
  } catch (error) {
    const fields = toFieldErrors(error)
    if (Object.keys(fields).length) Object.assign(errors, fields)
    else showToast({ type: 'error', title: errorMessage(error, t) })
  } finally {
    saving.value = false
  }
}

async function onLogoChosen(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  logoBusy.value = true
  try {
    await businessInfo.uploadLogo(file)
    showToast({ type: 'success', title: t('settings.shop.logoSaved') })
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t) })
  } finally {
    logoBusy.value = false
  }
}

async function removeLogo() {
  logoBusy.value = true
  try {
    const { shopApi } = await import('../../api/endpoints')
    applyServer(await shopApi.deleteLogo())
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t) })
  } finally {
    logoBusy.value = false
  }
}

onMounted(load)

const labelClass = 'mb-1 block text-sm font-medium text-[#854836]'
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 pb-10 pt-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8">
    <div class="mx-auto max-w-3xl">
      <h1 class="text-2xl font-bold">{{ t('settings.shop.title') }}</h1>
      <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('settings.shop.description') }}</p>

      <p
        v-if="!canEdit"
        class="mt-4 flex items-center gap-2 rounded-lg border border-[#eadfce] bg-[#fff8ed] px-3 py-2 text-sm text-[#6b5a50] dark:border-[#3d2e28] dark:bg-[#2d2420] dark:text-[#b09080]"
      >
        <Lock class="h-4 w-4 shrink-0" aria-hidden="true" />
        {{ t('businessInfo.readOnly') }}
      </p>

      <div v-if="loadState === 'loading'" class="mt-6 space-y-4">
        <Skeleton class="h-48 w-full" />
        <Skeleton class="h-40 w-full" />
      </div>

      <div v-else-if="loadState === 'error'" class="mt-10 flex flex-col items-center gap-3 text-center" role="alert">
        <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
        <p class="font-semibold">{{ t('settings.shop.loadFailed') }}</p>
        <Button variant="outline" @click="load">{{ t('team.retry') }}</Button>
      </div>

      <form v-else class="mt-6 space-y-6" novalidate @submit.prevent="save">
        <Card class="p-5 sm:p-6">
          <h2 class="font-semibold">{{ t('settings.shop.identity') }}</h2>
          <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('settings.shop.identityHint') }}</p>

          <div class="mt-5 flex flex-wrap items-center gap-4">
            <img :src="businessInfo.effectiveLogoUrl" alt="" class="h-16 w-16 rounded-lg border border-[#eadfce] object-cover dark:border-[#3d2e28]" />
            <template v-if="canEdit">
              <label
                class="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-[#eadfce] px-3 text-sm font-medium text-[#6b5a50] transition hover:border-[#FFB22C] focus-within:ring-2 focus-within:ring-[#FFB22C] dark:border-[#3d2e28] dark:text-[#b09080]"
              >
                <Loader2 v-if="logoBusy" class="h-4 w-4 animate-spin" aria-hidden="true" />
                <Upload v-else class="h-4 w-4" aria-hidden="true" />
                {{ t('businessInfo.uploadLogo') }}
                <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" :disabled="logoBusy" @change="onLogoChosen" />
              </label>
              <Button v-if="businessInfo.logoDataUrl" variant="ghost" size="sm" :disabled="logoBusy" @click="removeLogo">
                <Trash2 class="h-4 w-4" aria-hidden="true" />
                {{ t('settings.shop.removeLogo') }}
              </Button>
            </template>
          </div>

          <div class="mt-5 grid gap-4 sm:grid-cols-2">
            <div class="sm:col-span-2">
              <label for="shop-name" :class="labelClass">{{ t('businessInfo.shopName') }}</label>
              <Input id="shop-name" v-model="form.shop_name" :disabled="!canEdit" :invalid="Boolean(errors.shop_name)" maxlength="120" />
              <p v-if="errors.shop_name" class="mt-1 text-sm text-rose-600">{{ errors.shop_name }}</p>
            </div>
            <div class="sm:col-span-2">
              <label for="shop-address" :class="labelClass">{{ t('businessInfo.shopAddress') }}</label>
              <Input id="shop-address" v-model="form.shop_address" :disabled="!canEdit" maxlength="255" />
            </div>
            <div>
              <label for="shop-phone" :class="labelClass">{{ t('businessInfo.shopPhone') }}</label>
              <Input id="shop-phone" v-model="form.shop_phone" type="tel" inputmode="tel" :disabled="!canEdit" maxlength="60" />
            </div>
          </div>
        </Card>

        <Card class="p-5 sm:p-6">
          <div class="flex items-baseline justify-between gap-3">
            <h2 class="font-semibold"><label for="shop-warranty-terms">{{ t('businessInfo.warrantyTerms') }}</label></h2>
            <span v-if="canEdit" class="text-xs tabular-nums text-[#6b5a50] dark:text-[#b09080]" aria-hidden="true">
              {{ t('businessInfo.characterCount', { count: termsLength, max: WARRANTY_TERMS_MAX }) }}
            </span>
          </div>
          <p id="shop-warranty-terms-hint" class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('businessInfo.warrantyTermsHint') }}</p>
          <Textarea
            id="shop-warranty-terms"
            v-model="form.warranty_terms"
            class="mt-4"
            :rows="4"
            :maxlength="WARRANTY_TERMS_MAX"
            :placeholder="t('businessInfo.warrantyTermsPlaceholder')"
            :disabled="!canEdit"
            :invalid="Boolean(errors.warranty_terms)"
            aria-describedby="shop-warranty-terms-hint"
          />
          <p v-if="errors.warranty_terms" class="mt-1 text-sm text-rose-600">{{ errors.warranty_terms }}</p>
        </Card>

        <Card class="p-5 sm:p-6">
          <h2 class="font-semibold">{{ t('settings.shop.numbering') }}</h2>
          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label for="receipt-prefix" :class="labelClass">{{ t('settings.shop.receiptPrefix') }}</label>
              <Input id="receipt-prefix" v-model="form.receipt_number_prefix" :disabled="!canEdit" :invalid="Boolean(errors.receipt_number_prefix)" maxlength="20" />
              <p class="mt-1 text-xs" :class="errors.receipt_number_prefix ? 'text-rose-600' : 'text-[#6b5a50] dark:text-[#b09080]'">
                {{ errors.receipt_number_prefix || t('settings.shop.example', { example: receiptExample }) }}
              </p>
            </div>
            <div>
              <label for="agreement-prefix" :class="labelClass">{{ t('settings.shop.agreementPrefix') }}</label>
              <Input id="agreement-prefix" v-model="form.agreement_number_prefix" :disabled="!canEdit" :invalid="Boolean(errors.agreement_number_prefix)" maxlength="20" />
              <p class="mt-1 text-xs" :class="errors.agreement_number_prefix ? 'text-rose-600' : 'text-[#6b5a50] dark:text-[#b09080]'">
                {{ errors.agreement_number_prefix || t('settings.shop.example', { example: agreementExample }) }}
              </p>
            </div>
          </div>
        </Card>

        <Card class="p-5 sm:p-6">
          <h2 class="font-semibold">{{ t('settings.shop.agreementDefaults') }}</h2>
          <div class="mt-4 max-w-xs">
            <label for="default-days" :class="labelClass">{{ t('settings.shop.defaultDeliveryDays') }}</label>
            <Input
              id="default-days"
              v-model="form.default_delivery_days"
              type="number"
              inputmode="numeric"
              min="1"
              max="365"
              :disabled="!canEdit"
              :invalid="Boolean(errors.default_delivery_days)"
            />
            <p class="mt-1 text-xs" :class="errors.default_delivery_days ? 'text-rose-600' : 'text-[#6b5a50] dark:text-[#b09080]'">
              {{ errors.default_delivery_days || t('settings.shop.defaultDeliveryDaysHint') }}
            </p>
          </div>
          <!-- Payment schedule (Phase 7, team only): what new agreements start with. -->
          <div class="mt-4">
            <p id="default-schedule-label" :class="labelClass">{{ t('schedule.defaultLabel') }}</p>
            <PaymentScheduleField
              id="default-schedule"
              v-model:every="form.default_payment_every"
              v-model:unit="form.default_payment_unit"
              :label="t('schedule.defaultLabel')"
              :disabled="!canEdit"
              :error="errors.default_payment_every || errors.default_payment_unit || ''"
            />
            <p class="mt-1 text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('schedule.defaultHint') }}</p>
          </div>
          <!-- Riel payments (Phase 6): the rate filled in on each riel payment. -->
          <div class="mt-4 max-w-xs">
            <label for="khr-rate" :class="labelClass">{{ t('settings.shop.khrRate') }}</label>
            <Input
              id="khr-rate"
              v-model="form.khr_rate"
              type="number"
              inputmode="numeric"
              min="1000"
              max="10000"
              :disabled="!canEdit"
              :invalid="Boolean(errors.khr_rate)"
            />
            <p class="mt-1 text-xs" :class="errors.khr_rate ? 'text-rose-600' : 'text-[#6b5a50] dark:text-[#b09080]'">
              {{ errors.khr_rate || t('settings.shop.khrRateHint') }}
            </p>
          </div>
        </Card>

        <div v-if="canEdit" class="flex justify-end">
          <Button type="submit" class="h-11 sm:h-10" :disabled="saving">
            <Loader2 v-if="saving" class="h-4 w-4 animate-spin" aria-hidden="true" />
            {{ t('settings.shop.save') }}
          </Button>
        </div>
      </form>
    </div>
  </main>
</template>
