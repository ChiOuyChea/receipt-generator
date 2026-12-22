<script setup>
import { defineAsyncComponent } from 'vue'
import { API_ENABLED } from '../config'

// Layout around every route. In browser-only mode it renders just the page, exactly as before.
// With the API on, ApiChrome adds the top bar, the app-wide toast and shop-info syncing; it is
// loaded separately so browser-only builds don't download it.
const ApiChrome = API_ENABLED ? defineAsyncComponent(() => import('./ApiChrome.vue')) : null
</script>

<template>
  <ApiChrome v-if="ApiChrome">
    <RouterView />
  </ApiChrome>
  <RouterView v-else />
</template>
