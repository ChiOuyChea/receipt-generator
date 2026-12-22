<script setup>
import { computed, inject, onMounted, useId, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { Link2, Lock, Minus, Plus, RotateCcw } from 'lucide-vue-next'
import Input from '../../components/ui/Input.vue'
import MoneyInput from '../../components/ui/MoneyInput.vue'
import Textarea from '../../components/ui/Textarea.vue'
import BuyerNameInput from '../customers/BuyerNameInput.vue'
import ModelInput from './ModelInput.vue'
import PaymentScheduleField from './PaymentScheduleField.vue'
import { AgreementEditorKey } from './editorContext'
import { scheduleFrom } from './schedule'

// The editor's fields (plan §5.3): product, buyer, seller, then the team-only part (payment
// schedule, internal note), which is never printed. Focusing a printed field highlights its blank
// in the live preview.

const editor = inject(AgreementEditorKey)
const { t } = useI18n()
const uid = useId()
const fieldId = (name) => `${uid}-${name}`
const DAY_PRESETS = [3, 7, 14]
// Left out of the model suggestions: its own half-typed model isn't a suggestion.
const agreementId = computed(() => editor.agreement.value?.id ?? null)
const modelInput = useTemplateRef('modelInput')
// Active agreements preview their next payment date; drafts explain the rule.
const scheduleStart = computed(() => scheduleFrom(editor.agreement.value))

// A new agreement starts at the model, which lists the models used before. Only with a mouse:
// on touch screens the list would pop up over the form unasked, so there a tap opens it.
onMounted(() => {
  if (!editor.agreement.value && !editor.form.model && window.matchMedia?.('(pointer: fine)')?.matches) modelInput.value?.focus()
})

function focus(field) {
  editor.focusedField.value = field
}

function blur() {
  editor.focusedField.value = ''
}

function setDays(value) {
  const days = Number.parseInt(value, 10)
  editor.form.deliveryDays = Number.isFinite(days) ? Math.min(365, Math.max(1, days)) : null
}

function stepDays(delta) {
  setDays((editor.form.deliveryDays ?? 0) + delta)
}

// A past buyer was picked: their phone comes with the name (unless the phone is locked).
function pickBuyer(row) {
  if (row.phone && !editor.isLocked('buyerPhone')) editor.form.buyerPhone = row.phone
}

const labelClass = 'mb-1 flex items-center gap-1.5 text-sm font-medium text-[#854836]'
const sectionTitleClass = 'text-xs font-semibold text-[#6b5a50] dark:text-[#b09080]'
</script>

<template>
  <div class="space-y-6">
    <!-- Product -->
    <fieldset class="space-y-4">
      <legend :class="sectionTitleClass">{{ t('agreements.form.product') }}</legend>

      <div>
        <label :for="fieldId('model')" :class="labelClass">
          {{ t('agreements.fields.model') }}
          <Lock v-if="editor.isLocked('model')" class="h-3.5 w-3.5" :aria-label="t('agreements.form.locked')" />
        </label>
        <!-- Picking a model used before also fills in its latest price (Phase 7b). -->
        <ModelInput
          ref="modelInput"
          :id="fieldId('model')"
          v-model="editor.form.model"
          v-model:price="editor.form.totalPriceCents"
          :disabled="editor.isLocked('model')"
          :invalid="Boolean(editor.fieldErrors.model)"
          :fill-price="!editor.isLocked('totalPrice')"
          :except="agreementId"
          data-autofocus
          @focus="focus('model')"
          @blur="blur"
        />
        <p v-if="editor.fieldErrors.model" class="mt-1 text-sm text-rose-600">{{ editor.fieldErrors.model }}</p>
      </div>

      <div>
        <div class="mb-1 flex items-center justify-between gap-2">
          <label :for="fieldId('title')" :class="labelClass" class="mb-0">{{ t('agreements.fields.title') }}</label>
          <span
            v-if="!editor.form.titleIsCustom"
            class="inline-flex items-center gap-1 rounded-full bg-[#fff1d8] px-2 py-0.5 text-xs font-medium text-[#7a4a00] dark:bg-[#3a2a10] dark:text-[#ffd48a]"
          >
            <Link2 class="h-3 w-3" aria-hidden="true" />
            {{ t('agreements.form.titleLinked') }}
          </span>
          <button
            v-else-if="!editor.isLocked('title')"
            type="button"
            class="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-[#854836] hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
            @click="editor.linkTitleToModel()"
          >
            <RotateCcw class="h-3 w-3" aria-hidden="true" />
            {{ t('agreements.form.titleRelink') }}
          </button>
        </div>
        <Input
          :id="fieldId('title')"
          :model-value="editor.form.titleIsCustom ? editor.form.title : editor.form.model"
          :disabled="editor.isLocked('title')"
          maxlength="120"
          autocomplete="off"
          @update:model-value="editor.setTitle"
          @focus="focus('title')"
          @blur="blur"
        />
      </div>

      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label :for="fieldId('price')" :class="labelClass">
            {{ t('agreements.fields.totalPrice') }}
            <Lock v-if="editor.isLocked('totalPrice')" class="h-3.5 w-3.5" :aria-label="t('agreements.form.locked')" />
          </label>
          <MoneyInput
            :id="fieldId('price')"
            v-model="editor.form.totalPriceCents"
            :disabled="editor.isLocked('totalPrice')"
            :invalid="Boolean(editor.fieldErrors.totalPrice)"
            :aria-describedby="fieldId('price-hint')"
            @focus="focus('totalPrice')"
            @blur="blur"
          />
          <p :id="fieldId('price-hint')" class="mt-1 text-xs" :class="editor.fieldErrors.totalPrice ? 'text-rose-600' : 'text-[#6b5a50] dark:text-[#b09080]'">
            {{ editor.fieldErrors.totalPrice || t('agreements.form.priceHint') }}
          </p>
        </div>

        <div>
          <label :for="fieldId('days')" :class="labelClass">
            {{ t('agreements.fields.deliveryDays') }}
            <Lock v-if="editor.isLocked('deliveryDays')" class="h-3.5 w-3.5" :aria-label="t('agreements.form.locked')" />
          </label>
          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-[#eadfce] text-[#854836] hover:bg-[#fff8ed] disabled:opacity-50 dark:border-[#3d2e28] dark:hover:bg-[#2d2420]"
              :aria-label="t('agreements.form.fewerDays')"
              :disabled="editor.isLocked('deliveryDays') || (editor.form.deliveryDays ?? 0) <= 1"
              @click="stepDays(-1)"
            >
              <Minus class="h-4 w-4" aria-hidden="true" />
            </button>
            <Input
              :id="fieldId('days')"
              :model-value="editor.form.deliveryDays ?? ''"
              type="number"
              inputmode="numeric"
              min="1"
              max="365"
              class="text-center tabular-nums"
              :disabled="editor.isLocked('deliveryDays')"
              @update:model-value="setDays"
              @focus="focus('deliveryDays')"
              @blur="blur"
            />
            <button
              type="button"
              class="grid h-10 w-10 shrink-0 place-items-center rounded-md border border-[#eadfce] text-[#854836] hover:bg-[#fff8ed] disabled:opacity-50 dark:border-[#3d2e28] dark:hover:bg-[#2d2420]"
              :aria-label="t('agreements.form.moreDays')"
              :disabled="editor.isLocked('deliveryDays') || (editor.form.deliveryDays ?? 0) >= 365"
              @click="stepDays(1)"
            >
              <Plus class="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div v-if="!editor.isLocked('deliveryDays')" class="mt-2 flex gap-1.5" role="group" :aria-label="t('agreements.form.dayPresets')">
            <button
              v-for="days in DAY_PRESETS"
              :key="days"
              type="button"
              class="h-8 whitespace-nowrap rounded-full border px-3 transition-colors"
              :class="
                editor.form.deliveryDays === days
                  ? 'border-[#FFB22C] bg-[#fff1d8] text-black dark:bg-[#3a2a10] dark:text-[#f7f7f7]'
                  : 'border-[#eadfce] text-[#6b5a50] hover:border-[#FFB22C] dark:border-[#3d2e28] dark:text-[#b09080]'
              "
              :aria-pressed="editor.form.deliveryDays === days"
              @click="setDays(days)"
            >
              <!-- Text size on a span: the app's global button rule resets fonts on <button>. -->
              <span class="text-xs font-medium">{{ t('agreements.form.daysPreset', { days }) }}</span>
            </button>
          </div>
        </div>
      </div>
    </fieldset>

    <!-- Buyer -->
    <fieldset class="space-y-4">
      <legend :class="sectionTitleClass">{{ t('agreements.form.buyer') }}</legend>
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label :for="fieldId('buyer-name')" :class="labelClass">
            {{ t('agreements.fields.buyerName') }}
            <Lock v-if="editor.isLocked('buyerName')" class="h-3.5 w-3.5" :aria-label="t('agreements.form.locked')" />
          </label>
          <BuyerNameInput
            :id="fieldId('buyer-name')"
            v-model="editor.form.buyerName"
            :disabled="editor.isLocked('buyerName')"
            @pick="pickBuyer"
            @focus="focus('buyerName')"
            @blur="blur"
          />
        </div>
        <div>
          <label :for="fieldId('buyer-phone')" :class="labelClass">{{ t('agreements.fields.buyerPhone') }}</label>
          <Input
            :id="fieldId('buyer-phone')"
            v-model="editor.form.buyerPhone"
            type="tel"
            inputmode="tel"
            maxlength="30"
            autocomplete="off"
            :disabled="editor.isLocked('buyerPhone')"
            :invalid="Boolean(editor.fieldErrors.buyerPhone)"
            @focus="focus('buyerPhone')"
            @blur="blur"
          />
          <p v-if="editor.fieldErrors.buyerPhone" class="mt-1 text-sm text-rose-600">{{ editor.fieldErrors.buyerPhone }}</p>
        </div>
      </div>
    </fieldset>

    <!-- Seller -->
    <fieldset class="space-y-4">
      <legend class="flex w-full items-center justify-between gap-2" :class="sectionTitleClass">
        <span>{{ t('agreements.form.seller') }}</span>
        <button
          v-if="!editor.isLocked('sellerName')"
          type="button"
          class="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-[#854836] hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]"
          @click="editor.resetSellerToShop()"
        >
          <RotateCcw class="h-3 w-3" aria-hidden="true" />
          {{ t('agreements.form.useShopInfo') }}
        </button>
      </legend>
      <div class="grid gap-4 sm:grid-cols-2">
        <div>
          <label :for="fieldId('seller-name')" :class="labelClass">
            {{ t('agreements.fields.sellerName') }}
            <Lock v-if="editor.isLocked('sellerName')" class="h-3.5 w-3.5" :aria-label="t('agreements.form.locked')" />
          </label>
          <Input
            :id="fieldId('seller-name')"
            v-model="editor.form.sellerName"
            :disabled="editor.isLocked('sellerName')"
            maxlength="120"
            autocomplete="off"
            @focus="focus('sellerName')"
            @blur="blur"
          />
        </div>
        <div>
          <label :for="fieldId('seller-phone')" :class="labelClass">{{ t('agreements.fields.sellerPhone') }}</label>
          <Input
            :id="fieldId('seller-phone')"
            v-model="editor.form.sellerPhone"
            type="tel"
            inputmode="tel"
            maxlength="30"
            autocomplete="off"
            :disabled="editor.isLocked('sellerPhone')"
            :invalid="Boolean(editor.fieldErrors.sellerPhone)"
            @focus="focus('sellerPhone')"
            @blur="blur"
          />
          <p v-if="editor.fieldErrors.sellerPhone" class="mt-1 text-sm text-rose-600">{{ editor.fieldErrors.sellerPhone }}</p>
        </div>
      </div>
    </fieldset>

    <!-- Team only: never printed, never shown to the buyer. -->
    <fieldset class="space-y-4 rounded-lg border border-dashed border-[#eadfce] p-4 dark:border-[#3d2e28]">
      <legend class="px-1" :class="sectionTitleClass">{{ t('schedule.teamOnly') }}</legend>

      <div>
        <p :id="fieldId('schedule-label')" :class="labelClass">
          {{ t('schedule.label') }}
          <Lock v-if="editor.isLocked('paymentSchedule')" class="h-3.5 w-3.5" :aria-label="t('agreements.form.locked')" />
        </p>
        <PaymentScheduleField
          :id="fieldId('schedule')"
          v-model:every="editor.form.paymentEvery"
          v-model:unit="editor.form.paymentUnit"
          :label="t('schedule.label')"
          :from="scheduleStart"
          :disabled="editor.isLocked('paymentSchedule')"
          :error="editor.fieldErrors.paymentSchedule"
        />
      </div>

      <div>
        <label :for="fieldId('note')" :class="labelClass">{{ t('agreements.fields.internalNote') }}</label>
        <Textarea :id="fieldId('note')" v-model="editor.form.internalNote" :rows="2" maxlength="2000" />
        <p class="mt-1 text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('agreements.form.noteHint') }}</p>
      </div>
    </fieldset>
  </div>
</template>
