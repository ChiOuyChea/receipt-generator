<script setup>
import { computed } from 'vue'
import { productInitials } from '../../lib/products'

// A product's photo, or its initials on a warm tile when it has none (an imported product that
// still needs a photo). Size it with classes; the photo fills the box.

const props = defineProps({
  product: { type: Object, required: true },
  class: { type: String, default: 'h-11 w-11 rounded-lg text-sm' },
})

const initials = computed(() => productInitials(props.product.name))
</script>

<template>
  <img
    v-if="product.photoUrl"
    :src="product.photoUrl"
    alt=""
    :class="['shrink-0 bg-[#faf9f7] object-cover dark:bg-[#1e1b18]', props.class]"
    loading="lazy"
    decoding="async"
  />
  <span
    v-else
    :class="['grid shrink-0 place-items-center overflow-hidden whitespace-nowrap bg-[#f3e7d6] font-bold leading-none text-[#854836] dark:bg-[#3a2a10] dark:text-[#FFB22C]', props.class]"
    aria-hidden="true"
  >
    {{ initials }}
  </span>
</template>
