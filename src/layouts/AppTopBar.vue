<script setup>
import { computed, onBeforeUnmount, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import { CloudOff } from 'lucide-vue-next'
import UserMenu from './UserMenu.vue'
import { useSessionStore } from '../stores/sessionStore'
import { useToConfirmStore } from '../stores/toConfirmStore'

// Slim bar above every signed-in screen: sections on the left, the account menu on the right.
// Today · Receipts · Order Histories · Products · Agreements · Customers · Team (owner), plan §5.1 and Phase 8 §4.6.

const { t } = useI18n()
const session = useSessionStore()
const toConfirm = useToConfirmStore()

// The owner's badge on Today: payments still to confirm, from every day.
const canConfirm = computed(() => session.can('payments.confirm'))
let stopBadge = null
watch(
  canConfirm,
  (allowed) => {
    stopBadge?.()
    stopBadge = allowed ? toConfirm.start() : null
  },
  { immediate: true },
)
onBeforeUnmount(() => stopBadge?.())
const badge = computed(() => (canConfirm.value && toConfirm.count > 0 ? (toConfirm.count > 99 ? '99+' : String(toConfirm.count)) : ''))

const links = computed(() => [
  {
    to: { name: 'today' },
    label: t('nav.today'),
    section: ['today'],
    badge: badge.value,
    ariaLabel: badge.value ? t('nav.todayBadge', { count: toConfirm.count }, toConfirm.count) : undefined,
  },
  { to: { name: 'receipts' }, label: t('nav.receipts'), section: ['receipts'] },
  { to: { name: 'agreements' }, label: t('nav.agreements'), section: ['agreements', 'agreement', 'agreement-new', 'agreement-edit'] },
  { to: { name: 'orders' }, label: t('nav.orders'), section: ['orders', 'order'] },
  { to: { name: 'products' }, label: t('nav.products'), section: ['products'] },
  { to: { name: 'customers' }, label: t('nav.customers'), section: ['customers', 'customer'] },
  ...(session.can('users.manage') ? [{ to: { name: 'team' }, label: t('nav.team'), section: ['team'] }] : []),
])

const route = useRoute()
const isCurrent = (link) => link.section.includes(route.name)
</script>

<template>
  <header class="border-b border-[#eadfce] bg-white dark:border-[#3d2e28] dark:bg-[#252320]">
    <div class="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:px-6 lg:px-8">
      <nav class="flex min-w-0 items-center gap-1 overflow-x-auto" :aria-label="t('nav.main')">
        <RouterLink
          v-for="link in links"
          :key="link.label"
          v-slot="{ href, navigate }"
          :to="link.to"
          custom
        >
          <a
            :href="href"
            :aria-current="isCurrent(link) ? 'page' : undefined"
            :aria-label="link.ariaLabel"
            class="inline-flex h-10 shrink-0 items-center rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C]"
            :class="
              isCurrent(link)
                ? 'bg-[#fff1d8] text-black dark:bg-[#3a2a10] dark:text-[#f7f7f7]'
                : 'text-[#6b5a50] hover:bg-[#fff8ed] hover:text-black dark:text-[#b09080] dark:hover:bg-[#2d2420] dark:hover:text-[#f7f7f7]'
            "
            @click="navigate"
          >
            {{ link.label }}
            <span
              v-if="link.badge"
              class="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[11px] font-bold leading-none tabular-nums text-black"
              aria-hidden="true"
              data-today-badge
              >{{ link.badge }}</span
            >
          </a>
        </RouterLink>
      </nav>

      <div class="ml-auto flex items-center gap-2">
        <span
          v-if="session.isOffline"
          class="inline-flex items-center gap-1.5 rounded-full bg-orange-100 px-2.5 py-1 text-xs font-semibold text-orange-800 dark:bg-orange-900/40 dark:text-orange-200"
          role="status"
        >
          <CloudOff class="h-3.5 w-3.5" aria-hidden="true" />
          {{ t('nav.offline') }}
        </span>
        <UserMenu />
      </div>
    </div>
  </header>
</template>
