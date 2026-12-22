<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-vue-next'
import { pageItems } from '../../lib/pagination'

// Pager under a list: "Showing 21–40 of 57", Previous / page numbers / Next. Phones get
// "Page 2 of 3" instead of the numbers. Hidden when everything fits on one page.
// Emits `change` with the page to load; the parent owns the page number.

const props = defineProps({
  page: { type: Number, required: true },
  lastPage: { type: Number, required: true },
  total: { type: Number, default: 0 },
  from: { type: Number, default: null },
  to: { type: Number, default: null },
  // A page is loading: buttons wait, and the spinner shows.
  busy: { type: Boolean, default: false },
})

const emit = defineEmits(['change'])
const { t } = useI18n()

const items = computed(() => pageItems(props.page, props.lastPage))
const canGoBack = computed(() => props.page > 1)
const canGoOn = computed(() => props.page < props.lastPage)

function go(page) {
  if (props.busy || page === props.page || page < 1 || page > props.lastPage) return
  emit('change', page)
}

const arrowClass =
  'inline-flex h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2.5 text-[#6b5a50] transition-colors hover:bg-[#fff1d8] hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] disabled:pointer-events-none disabled:opacity-40 dark:text-[#b09080] dark:hover:bg-[#2d2420] dark:hover:text-[#f7f7f7] sm:h-9 sm:min-w-9'
const pageClass =
  'inline-flex h-9 min-w-9 items-center justify-center rounded-lg px-2 tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] focus-visible:ring-offset-1 dark:focus-visible:ring-offset-[#252320]'
</script>

<template>
  <nav
    v-if="lastPage > 1"
    :aria-label="t('ui.pagination.label')"
    class="flex flex-col items-center gap-2 border-t border-[#eadfce] px-4 py-3 text-sm dark:border-[#3d2e28] sm:flex-row sm:justify-between sm:px-6"
  >
    <p class="flex items-center gap-2 tabular-nums text-[#6b5a50] dark:text-[#b09080]" aria-live="polite">
      <Loader2 v-if="busy" class="h-4 w-4 animate-spin text-[#a0856e]" aria-hidden="true" />
      <span v-if="from && to">{{ t('ui.pagination.showing', { from, to, total }) }}</span>
    </p>

    <div class="flex items-center gap-1">
      <button type="button" :class="arrowClass" :disabled="busy || !canGoBack" :aria-label="t('ui.pagination.previous')" @click="go(page - 1)">
        <ChevronLeft class="h-4 w-4" aria-hidden="true" />
        <span class="hidden pr-1 sm:inline" aria-hidden="true">{{ t('ui.pagination.previous') }}</span>
      </button>

      <ul class="hidden items-center gap-1 sm:flex">
        <li v-for="(item, index) in items" :key="item === 'gap' ? `gap-${index}` : item">
          <span v-if="item === 'gap'" class="inline-flex h-9 w-6 items-center justify-center text-[#a0856e]" aria-hidden="true">…</span>
          <button
            v-else
            type="button"
            :class="[
              pageClass,
              item === page
                ? 'bg-[#FFB22C] font-semibold! text-black'
                : 'text-[#6b5a50] hover:bg-[#fff1d8] hover:text-black dark:text-[#b09080] dark:hover:bg-[#2d2420] dark:hover:text-[#f7f7f7]',
            ]"
            :disabled="busy && item !== page"
            :aria-current="item === page ? 'page' : undefined"
            :aria-label="t('ui.pagination.page', { page: item })"
            @click="go(item)"
          >
            {{ item }}
          </button>
        </li>
      </ul>

      <span class="px-2 tabular-nums text-[#6b5a50] dark:text-[#b09080] sm:hidden">{{ t('ui.pagination.pageOf', { page, lastPage }) }}</span>

      <button type="button" :class="arrowClass" :disabled="busy || !canGoOn" :aria-label="t('ui.pagination.next')" @click="go(page + 1)">
        <span class="hidden pl-1 sm:inline" aria-hidden="true">{{ t('ui.pagination.next') }}</span>
        <ChevronRight class="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  </nav>
</template>
