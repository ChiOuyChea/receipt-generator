<script setup>
// Shown when a list has nothing in it yet. Put the next step (buttons) in the default slot.
defineProps({
  icon: { type: [Object, Function], default: null },
  title: { type: String, required: true },
  description: { type: String, default: '' },
})
</script>

<template>
  <div class="flex flex-col items-center px-6 py-12 text-center">
    <div
      v-if="icon"
      class="grid h-12 w-12 place-items-center rounded-full bg-[#fff1d8] text-[#854836] dark:bg-[#3a2a10] dark:text-[#FFB22C]"
    >
      <component :is="icon" class="h-6 w-6" aria-hidden="true" />
    </div>
    <h3 class="mt-4 text-base font-semibold text-black dark:text-[#f7f7f7]">{{ title }}</h3>
    <p v-if="description" class="mt-1 max-w-sm text-sm text-[#6b5a50] dark:text-[#b09080]">{{ description }}</p>
    <div v-if="$slots.default" class="mt-6 flex flex-wrap justify-center gap-3">
      <slot />
    </div>
  </div>
</template>
