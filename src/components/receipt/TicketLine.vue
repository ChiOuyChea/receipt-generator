<script setup>
import { computed, nextTick, shallowRef, useTemplateRef } from 'vue'
import { GripVertical, Minus, PenLine, Pencil, Plus, Trash2 } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import Input from '../ui/Input.vue'
import AutocompleteInput from '../ui/AutocompleteInput.vue'
import WarrantyField from './WarrantyField.vue'
import ProductThumb from '../../features/products/ProductThumb.vue'
import { formatCurrency, toNumber } from '../../lib/utils'
import { parseMoneyToCents } from '../../lib/money'

// One line of the ticket (plan: tap-to-add receipt screen). A line tapped from the product list
// shows the product's photo and name, and its price as a button: changing it applies to this sale
// only, with the list price crossed out beside it. A custom item is typed: name (with past names
// as suggestions) and price, plus "Save to products". Both have the quantity (− and +), remove,
// and the warranty below.

const props = defineProps({
  line: { type: Object, required: true },
  // The product the line was tapped from (null for a custom item, or one no longer in the list).
  product: { type: Object, default: null },
  // Custom item: a product on sale with the same name, offered instead.
  sameNameProduct: { type: Object, default: null },
  errors: { type: Object, default: () => ({}) },
  nameSuggestions: { type: Array, default: () => [] },
  // The receipt date (ISO), for the warranty's end date.
  issuedOn: { type: String, default: '' },
  canApplyWarranty: { type: Boolean, default: false },
  warrantyAutoFilled: { type: Boolean, default: false },
  // Drag to reorder (the desktop ticket; not in the phone sheet).
  draggable: { type: Boolean, default: false },
})

const emit = defineEmits(['update', 'step', 'remove', 'apply-warranty', 'name-picked', 'name-blur', 'save-to-products', 'use-product', 'reorder'])
const { t } = useI18n()

const priceInput = useTemplateRef('priceInput')
const priceButton = useTemplateRef('priceButton')

const isCustom = computed(() => !props.line.productId)
const displayName = computed(() => props.line.name.trim() || t('products.fallbackName'))
const quantity = computed(() => toNumber(props.line.quantity))
const lineTotal = computed(() => formatCurrency(quantity.value * toNumber(props.line.unitPrice)))
const priceText = computed(() => formatCurrency(toNumber(props.line.unitPrice)))

// The list price, when this sale's price differs from it.
const listPrice = computed(() => {
  if (!props.product) return null
  const cents = parseMoneyToCents(props.line.unitPrice)
  return cents === props.product.priceCents ? null : formatCurrency(props.product.priceCents / 100)
})

// A product line's price opens for typing on request, or when it needs fixing.
const editingPrice = shallowRef(false)
const priceOpen = computed(() => isCustom.value || editingPrice.value || Boolean(props.errors.unitPrice))

// What the photo box shows: the product, or the line's name as initials when it's gone from the list.
const thumbProduct = computed(() => props.product ?? { name: props.line.name, photoUrl: '' })

function update(field, value) {
  emit('update', { ...props.line, [field]: value })
}

// Digits and one dot, as the old product rows allowed.
function onNumber(field, event) {
  const value = event.target.value.replace(/[^\d.]/g, '')
  const parts = value.split('.')
  const normalized = parts.length > 2 ? `${parts.shift()}.${parts.join('')}` : value
  if (normalized !== event.target.value) event.target.value = normalized
  update(field, normalized)
}

async function openPrice() {
  editingPrice.value = true
  await nextTick()
  priceInput.value?.focus()
  priceInput.value?.$el?.select?.()
}

async function closePrice() {
  if (isCustom.value || props.errors.unitPrice) return
  editingPrice.value = false
  await nextTick()
  priceButton.value?.focus()
}

function useListPrice() {
  update('unitPrice', (props.product.priceCents / 100).toFixed(2))
  editingPrice.value = false
}

function focusPrice() {
  priceInput.value?.focus()
}

// ── Drag to reorder (only from the handle, so text in the fields can still be selected) ────────
const dragArmed = shallowRef(false)
const dragOver = shallowRef(false)

function onDragStart(event) {
  event.dataTransfer.setData('text/plain', props.line.id)
  event.dataTransfer.effectAllowed = 'move'
}

function onDrop(event) {
  dragOver.value = false
  const fromId = event.dataTransfer.getData('text/plain')
  if (fromId && fromId !== props.line.id) emit('reorder', { fromId, toId: props.line.id })
}
</script>

<template>
  <li
    class="relative px-4 py-3 transition-colors sm:px-5"
    :class="dragOver ? 'bg-[#fff8ed] dark:bg-[#2a1f15]' : ''"
    :draggable="draggable && dragArmed"
    :data-ticket-line="line.id"
    :data-custom-line="isCustom ? '' : undefined"
    @dragstart="onDragStart"
    @dragend="dragArmed = false"
    @dragover.prevent="dragOver = draggable"
    @dragleave="dragOver = false"
    @drop.prevent="onDrop"
  >
    <div class="flex items-start gap-3">
      <span
        v-if="draggable"
        class="absolute left-0 top-3 hidden h-10 w-4 cursor-grab items-center justify-center text-[#a0856e] active:cursor-grabbing sm:left-0.5 lg:flex"
        :title="t('products.dragHandle')"
        @pointerdown="dragArmed = true"
        @pointerup="dragArmed = false"
      >
        <GripVertical class="h-4 w-4" aria-hidden="true" />
      </span>

      <ProductThumb v-if="!isCustom" :product="thumbProduct" class="h-10 w-10 rounded-lg text-xs" />
      <span v-else class="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-dashed border-[#d9c3a5] bg-[#fffcf6] text-[#854836] dark:border-[#5a4436] dark:bg-[#2a1f15] dark:text-[#FFB22C]" aria-hidden="true">
        <PenLine class="h-4 w-4" />
      </span>

      <div class="min-w-0 flex-1">
        <!-- A tapped product: its name as the list spells it. -->
        <p v-if="!isCustom" class="break-words font-semibold leading-snug text-black dark:text-[#f7f7f7]">{{ line.name }}</p>
        <!-- A custom item: typed. -->
        <template v-else>
          <label class="sr-only" :for="`name-${line.id}`">{{ t('ticket.customName') }}</label>
          <AutocompleteInput
            :id="`name-${line.id}`"
            :model-value="line.name"
            :invalid="Boolean(errors.name)"
            :placeholder="t('ticket.customName')"
            :suggestions="nameSuggestions"
            @update:model-value="update('name', $event)"
            @select="emit('name-picked', line.id)"
            @blur="emit('name-blur', line.id)"
            @keydown.enter.prevent="focusPrice"
          />
          <p v-if="errors.name" class="mt-1 text-xs text-rose-600">{{ errors.name }}</p>
        </template>

        <!-- Price for this sale -->
        <div class="mt-1.5">
          <template v-if="priceOpen">
            <label class="mb-1 block text-xs font-medium text-[#854836] dark:text-[#f0c27a]" :for="`price-${line.id}`">
              {{ isCustom ? t('ticket.customPrice') : t('ticket.priceLabel') }}
            </label>
            <div class="flex items-center gap-2">
              <div class="relative w-32">
                <span class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[#6b5a50] dark:text-[#b09080]" aria-hidden="true">$</span>
                <Input
                  :id="`price-${line.id}`"
                  ref="priceInput"
                  :model-value="line.unitPrice"
                  inputmode="decimal"
                  autocomplete="off"
                  placeholder="0.00"
                  class="h-9 pl-6 tabular-nums"
                  :invalid="Boolean(errors.unitPrice)"
                  @input="onNumber('unitPrice', $event)"
                  @keydown.enter.prevent="closePrice"
                  @keydown.esc.stop.prevent="closePrice"
                />
              </div>
              <!-- The weight sits on the wrapper: style.css resets a button's font. -->
              <span v-if="!isCustom && !errors.unitPrice" class="text-sm font-semibold">
                <button type="button" class="h-9 rounded-md px-2 text-[#854836] hover:bg-[#fff1d8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#FFB22C] dark:hover:bg-[#2d2420]" @click="closePrice">
                  {{ t('ticket.priceDone') }}
                </button>
              </span>
            </div>
            <p v-if="errors.unitPrice" class="mt-1 text-xs text-rose-600">{{ errors.unitPrice }}</p>
          </template>
          <button
            v-else
            ref="priceButton"
            type="button"
            class="-mx-1 inline-flex min-h-8 items-center gap-1.5 rounded-md px-1 text-sm text-[#5c4a40] hover:bg-[#fff1d8] hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#d9c9bd] dark:hover:bg-[#2d2420] dark:hover:text-white"
            :aria-label="t('ticket.priceChange', { price: priceText })"
            data-line-price
            @click="openPrice"
          >
            {{ t('ticket.each', { price: priceText }) }}
            <Pencil class="h-3.5 w-3.5 text-[#a0856e]" aria-hidden="true" />
          </button>
          <p v-if="listPrice" class="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-[#6b5a50] dark:text-[#b09080]" data-list-price>
            <span>{{ t('ticket.listPrice') }} <s>{{ listPrice }}</s></span>
            <span class="font-semibold">
              <button type="button" class="rounded text-[#854836] underline decoration-[#ffb22c] decoration-2 underline-offset-2 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#f0c27a] dark:hover:text-white" @click="useListPrice">
                {{ t('ticket.useListPrice') }}
              </button>
            </span>
          </p>
        </div>
      </div>

      <p class="shrink-0 pt-0.5 text-right font-bold tabular-nums text-black dark:text-[#f7f7f7]" data-line-total>{{ lineTotal }}</p>
    </div>

    <!-- Quantity and remove -->
    <div class="mt-2 flex items-center justify-between gap-3 pl-[3.25rem]">
      <div class="flex items-center gap-1" role="group" :aria-label="t('products.quantity')">
        <button
          type="button"
          class="grid h-9 w-9 place-items-center rounded-lg border border-[#eadfce] bg-white text-[#854836] transition-colors hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#FFB22C]"
          :aria-label="t('ticket.oneLess', { name: displayName })"
          :disabled="quantity <= 1"
          @click="emit('step', line.id, -1)"
        >
          <Minus class="h-4 w-4" aria-hidden="true" />
        </button>
        <label class="sr-only" :for="`quantity-${line.id}`">{{ t('products.quantity') }}</label>
        <Input
          :id="`quantity-${line.id}`"
          :model-value="line.quantity"
          inputmode="decimal"
          autocomplete="off"
          class="h-9 w-14 px-1 text-center font-semibold tabular-nums"
          :invalid="Boolean(errors.quantity)"
          @input="onNumber('quantity', $event)"
        />
        <button
          type="button"
          class="grid h-9 w-9 place-items-center rounded-lg border border-[#eadfce] bg-white text-[#854836] transition-colors hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:border-[#3d2e28] dark:bg-[#252320] dark:text-[#FFB22C]"
          :aria-label="t('ticket.oneMore', { name: displayName })"
          @click="emit('step', line.id, 1)"
        >
          <Plus class="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        class="grid h-9 w-9 place-items-center rounded-lg text-[#854836] transition-colors hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#b09080] dark:hover:bg-rose-900/20 dark:hover:text-rose-400"
        :aria-label="t('products.remove', { name: displayName })"
        @click="emit('remove', line.id)"
      >
        <Trash2 class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
    <p v-if="errors.quantity" class="mt-1 text-xs text-rose-600 pl-[3.25rem]">{{ errors.quantity }}</p>

    <WarrantyField
      :id="line.id"
      class="mt-1 pl-[3.25rem]"
      :model-value="line.warranty ?? null"
      :product-name="line.name"
      :issued-on="issuedOn"
      :error="errors.warranty ?? ''"
      :can-apply-to-all="canApplyWarranty"
      :auto-filled="warrantyAutoFilled"
      :collapsible="!isCustom"
      @update:model-value="update('warranty', $event)"
      @apply-all="emit('apply-warranty', $event)"
    />

    <!-- A custom item: use the product of the same name, or save it as a new one. -->
    <p v-if="isCustom && sameNameProduct" class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6b5a50] dark:text-[#b09080] pl-[3.25rem]" data-same-name>
      {{ t('ticket.sameAsProduct', { name: sameNameProduct.name }) }}
      <span class="font-semibold">
        <button type="button" class="rounded text-[#854836] underline decoration-[#ffb22c] decoration-2 underline-offset-2 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#f0c27a] dark:hover:text-white" @click="emit('use-product', line.id, sameNameProduct)">
          {{ t('ticket.useProduct') }}
        </button>
      </span>
    </p>
    <p v-else-if="isCustom" class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6b5a50] dark:text-[#b09080] pl-[3.25rem]">
      {{ t('ticket.notInProducts') }}
      <span class="font-semibold">
        <button type="button" class="rounded text-[#854836] underline decoration-[#ffb22c] decoration-2 underline-offset-2 hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:text-[#f0c27a] dark:hover:text-white" data-save-to-products @click="emit('save-to-products', line)">
          {{ t('ticket.saveToProducts') }}
        </button>
      </span>
    </p>
  </li>
</template>
