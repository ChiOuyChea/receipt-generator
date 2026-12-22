<script setup>
import { computed, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Package } from 'lucide-vue-next'
import Input from '../../components/ui/Input.vue'
import ProductThumb from '../products/ProductThumb.vue'
import { useSuggestions } from '../../composables/useSuggestions'
import { formatIsoDate } from '../payments/paymentModel'
import { formatCents } from '../../lib/money'
import { useProductsStore } from '../../stores/productsStore'
import { modelSuggestions } from './modelSuggestions'

// Model with suggestions from earlier agreements (Phase 7b) and the product list (plan P5).
// Focusing the empty field lists the models used most recently, and typing filters them, with
// matching products first (modelSuggestions.js). Picking one fills in the model and (when
// `fillPrice`) the price: from the latest agreement with that model, else the product's list
// price. A note says where the price came from, with Undo when it replaced a different price.
// Typing a new model just works. Other attributes (placeholder, data-autofocus…) go to the input.

defineOptions({ inheritAttrs: false })

const model = defineModel({ type: String, default: '' })
const price = defineModel('price', { type: Number, default: null })

const props = defineProps({
  id: { type: String, required: true },
  disabled: { type: Boolean, default: false },
  invalid: { type: Boolean, default: false },
  // Whether picking a model may change the price.
  fillPrice: { type: Boolean, default: true },
  // The agreement being edited, left out of the suggestions.
  except: { type: String, default: null },
})

const emit = defineEmits(['pick', 'focus', 'blur'])

const { t } = useI18n()
const listId = useId()
const input = useTemplateRef('input')
const products = useProductsStore()

const { suggestions, shownFor, highlighted, visible, onFocus, onBlur, onInput, onKeydown, choose } = useSuggestions({
  query: model,
  minLength: 1,
  delay: 200,
  emptyOnFocus: true,
  disabled: () => props.disabled,
  fetch: async (search) => {
    const { agreementsApi } = await import('../../api/endpoints')
    // Offline there are no past models, but the products (kept in this browser) still show.
    const [models] = await Promise.all([agreementsApi.models({ search, except: props.except }).catch(() => []), products.load().catch(() => {})])
    return modelSuggestions(products.onSale, models, search, products.sales)
  },
})

const showingRecent = computed(() => shownFor.value === '' && suggestions.value.some((row) => row.agreement))
const hasProducts = computed(() => suggestions.value.some((row) => row.product))
const listLabel = computed(() => {
  if (showingRecent.value) return t('agreements.form.recentModels')
  if (!hasProducts.value) return t('agreements.form.modelSuggestions')
  return suggestions.value.some((row) => row.agreement) ? t('agreements.form.productsAndModels') : t('agreements.form.yourProducts')
})

// The price a row brings: the latest agreement's, else the product's list price.
const priceOf = (row) => (row.agreement ? row.agreement.total_price_cents : row.product?.priceCents) ?? 0

// { cents, previous, number, usedOn, fromProduct, model }: the price a pick filled in, while it stands.
const filled = shallowRef(null)

function pick(row) {
  choose(row.model)
  model.value = row.model
  emit('pick', { ...row.agreement, model: row.model, product: row.product })
  const cents = priceOf(row)
  if (!props.fillPrice || !(cents > 0)) {
    filled.value = null
    return
  }
  const previous = price.value
  filled.value = {
    cents,
    previous: previous > 0 && previous !== cents ? previous : null,
    number: row.agreement?.agreement_number ?? null,
    usedOn: row.agreement?.used_on ?? null,
    fromProduct: !row.agreement,
    model: row.model,
  }
  price.value = cents
}

function undo() {
  const previous = filled.value?.previous
  filled.value = null
  if (previous) price.value = previous
}

// The note goes once the price or the model is changed by hand.
watch(price, (value) => {
  if (filled.value && value !== filled.value.cents) filled.value = null
})
watch(model, (value) => {
  if (filled.value && value !== filled.value.model) filled.value = null
})

function handleFocus() {
  onFocus()
  emit('focus')
}

function handleBlur() {
  onBlur()
  emit('blur')
}

defineExpose({ focus: () => input.value?.focus() })
</script>

<template>
  <div class="relative">
    <Input
      ref="input"
      v-bind="$attrs"
      :id="id"
      v-model="model"
      :disabled="disabled"
      :invalid="invalid"
      maxlength="120"
      autocomplete="off"
      role="combobox"
      aria-autocomplete="list"
      :aria-expanded="visible"
      :aria-controls="listId"
      :aria-activedescendant="highlighted >= 0 ? `${listId}-${highlighted}` : undefined"
      @input="onInput"
      @keydown="onKeydown($event, pick)"
      @focus="handleFocus"
      @blur="handleBlur"
    />
    <div
      v-show="visible"
      class="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-[#eadfce] bg-white shadow-lg dark:border-[#3d2e28] dark:bg-[#252320]"
    >
      <p v-if="showingRecent || (shownFor === '' && hasProducts)" class="px-3 pt-2 text-xs font-medium text-[#a0856e] dark:text-[#7a6050]" aria-hidden="true">
        {{ listLabel }}
      </p>
      <ul :id="listId" role="listbox" :aria-label="listLabel" class="max-h-72 overflow-auto py-1">
        <li
          v-for="(row, index) in suggestions"
          :id="`${listId}-${index}`"
          :key="row.key"
          role="option"
          :aria-selected="index === highlighted"
          class="flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-2"
          :class="index === highlighted ? 'bg-[#fff1d8] dark:bg-[#3a2a10]' : 'hover:bg-[#fff8ed] dark:hover:bg-[#2d2420]'"
          @mousedown.prevent="pick(row)"
        >
          <ProductThumb v-if="row.product" :product="row.product" class="h-8 w-8 rounded-md text-[0.625rem]" />
          <!-- The icon sits in a box as wide as a photo, so names line up. -->
          <span v-else class="grid h-8 w-8 shrink-0 place-items-center" aria-hidden="true">
            <Package class="h-4 w-4 text-[#854836] dark:text-[#FFB22C]" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-medium text-black dark:text-[#f7f7f7]">{{ row.model }}</span>
            <!-- Wraps between its parts on narrow screens, never inside one. -->
            <span v-if="row.agreement" class="block text-xs text-[#6b5a50] dark:text-[#b09080]">
              <span class="whitespace-nowrap">{{ row.agreement.agreement_number }} ·</span> <span class="whitespace-nowrap">{{ formatIsoDate(row.agreement.used_on) }} ·</span> <span class="whitespace-nowrap">{{ t('agreements.form.modelUses', { count: row.agreement.uses }, row.agreement.uses) }}</span>
            </span>
            <span v-else class="block truncate text-xs text-[#6b5a50] dark:text-[#b09080]">
              {{ row.product.category ? t('agreements.form.inProductsCategory', { category: row.product.category }) : t('agreements.form.inProducts') }}
            </span>
          </span>
          <span v-if="priceOf(row)" class="shrink-0 text-sm font-semibold tabular-nums text-black dark:text-[#f7f7f7]">
            {{ formatCents(priceOf(row)) }}
          </span>
        </li>
      </ul>
    </div>
    <p v-if="filled" class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6b5a50] dark:text-[#b09080]" role="status">
      <span v-if="filled.fromProduct">{{ t('agreements.form.priceFromProduct', { amount: formatCents(filled.cents) }) }}</span>
      <span v-else>{{ t('agreements.form.priceFilled', { amount: formatCents(filled.cents), number: filled.number, date: formatIsoDate(filled.usedOn) }) }}</span>
      <button
        v-if="filled.previous"
        type="button"
        class="inline-flex min-h-8 items-center rounded text-[#854836] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C]"
        @click="undo"
      >
        <!-- The weight sits on a span: the app's global button rule resets fonts on <button>. -->
        <span class="font-semibold">{{ t('agreements.form.undoPrice', { amount: formatCents(filled.previous) }) }}</span>
      </button>
    </p>
  </div>
</template>
