<script setup>
import { computed, shallowRef } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { ChevronDown, Download, FileText, KeyRound, LogOut, Store, Trash2, Upload, Users } from 'lucide-vue-next'
import DropdownMenu from '../components/ui/DropdownMenu.vue'
import ChangePasswordDialog from '../features/auth/ChangePasswordDialog.vue'
import { useLegacyImport } from '../features/import/useLegacyImport'
import { useSessionStore } from '../stores/sessionStore'

const { t } = useI18n()
const router = useRouter()
const session = useSessionStore()
const legacyImport = useLegacyImport()
const canImport = computed(() => legacyImport.hasLocalData(session.can('shop.update')))

function openImport(close) {
  close()
  legacyImport.reopen()
}
const isChangePasswordOpen = shallowRef(false)
const isSigningOut = shallowRef(false)

const initials = computed(() =>
  (session.user?.name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join(''),
)

const roleLabel = computed(() => (session.isOwner ? t('account.roleOwner') : t('account.roleStaff')))

async function signOut(close) {
  close()
  isSigningOut.value = true
  try {
    await session.logout()
  } finally {
    isSigningOut.value = false
    router.replace({ name: 'login' })
  }
}

function openChangePassword(close) {
  close()
  isChangePasswordOpen.value = true
}

function openShopSettings(close) {
  close()
  router.push({ name: 'shop-settings' })
}

function openTeam(close) {
  close()
  router.push({ name: 'team' })
}

function openPage(close, name) {
  close()
  router.push({ name })
}
</script>

<template>
  <DropdownMenu>
    <template #trigger="{ open }">
      <button
        type="button"
        class="flex h-10 items-center gap-2 rounded-lg px-2 text-sm transition-colors hover:bg-[#fff8ed] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB22C] dark:hover:bg-[#2d2420]"
        :aria-expanded="open"
        :aria-label="t('account.menu')"
      >
        <span
          class="grid h-8 w-8 place-items-center rounded-full bg-[#854836] text-xs font-bold text-white"
          aria-hidden="true"
        >
          {{ initials }}
        </span>
        <span class="hidden text-left leading-tight sm:block">
          <span class="block font-semibold text-black dark:text-[#f7f7f7]">{{ session.user?.name }}</span>
          <span class="block text-xs text-[#6b5a50] dark:text-[#b09080]">{{ roleLabel }}</span>
        </span>
        <ChevronDown
          class="h-4 w-4 text-[#854836] transition-transform duration-200"
          :class="{ 'rotate-180': open }"
          aria-hidden="true"
        />
      </button>
    </template>

    <template #default="{ close }">
      <div class="min-w-56 border-b border-[#eadfce] px-3 py-2 dark:border-[#3d2e28]">
        <p class="text-sm font-semibold text-black dark:text-[#f7f7f7]">{{ session.user?.name }}</p>
        <p class="text-xs text-[#6b5a50] dark:text-[#b09080]">@{{ session.user?.username }} · {{ roleLabel }}</p>
      </div>
      <button
        type="button"
        class="flex w-full items-center gap-2 px-3 py-2.5 text-sm text-black transition-colors hover:bg-[#fff8ed] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]"
        @click="openChangePassword(close)"
      >
        <KeyRound class="h-4 w-4 text-[#854836]" aria-hidden="true" />
        {{ t('account.changePassword') }}
      </button>
      <button
        v-if="session.can('users.manage')"
        type="button"
        class="flex w-full items-center gap-2 px-3 py-2.5 text-sm text-black transition-colors hover:bg-[#fff8ed] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]"
        @click="openTeam(close)"
      >
        <Users class="h-4 w-4 text-[#854836]" aria-hidden="true" />
        {{ t('nav.team') }}
      </button>
      <button
        type="button"
        class="flex w-full items-center gap-2 px-3 py-2.5 text-sm text-black transition-colors hover:bg-[#fff8ed] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]"
        @click="openShopSettings(close)"
      >
        <Store class="h-4 w-4 text-[#854836]" aria-hidden="true" />
        {{ t('nav.shopSettings') }}
      </button>
      <button
        v-if="session.can('shop.update')"
        type="button"
        class="flex w-full items-center gap-2 px-3 py-2.5 text-sm text-black transition-colors hover:bg-[#fff8ed] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]"
        @click="openPage(close, 'agreement-wording')"
      >
        <FileText class="h-4 w-4 text-[#854836]" aria-hidden="true" />
        {{ t('nav.agreementWording') }}
      </button>
      <button
        v-if="session.can('records.delete')"
        type="button"
        class="flex w-full items-center gap-2 px-3 py-2.5 text-sm text-black transition-colors hover:bg-[#fff8ed] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]"
        @click="openPage(close, 'trash')"
      >
        <Trash2 class="h-4 w-4 text-[#854836]" aria-hidden="true" />
        {{ t('nav.trash') }}
      </button>
      <button
        v-if="session.can('data.export')"
        type="button"
        class="flex w-full items-center gap-2 px-3 py-2.5 text-sm text-black transition-colors hover:bg-[#fff8ed] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]"
        @click="openPage(close, 'data')"
      >
        <Download class="h-4 w-4 text-[#854836]" aria-hidden="true" />
        {{ t('nav.exportData') }}
      </button>
      <button
        v-if="canImport"
        type="button"
        class="flex w-full items-center gap-2 px-3 py-2.5 text-sm text-black transition-colors hover:bg-[#fff8ed] dark:text-[#f7f7f7] dark:hover:bg-[#2d2420]"
        @click="openImport(close)"
      >
        <Upload class="h-4 w-4 text-[#854836]" aria-hidden="true" />
        {{ t('import.menu') }}
      </button>
      <button
        type="button"
        class="flex w-full items-center gap-2 border-t border-[#eadfce] px-3 py-2.5 text-sm text-rose-700 transition-colors hover:bg-rose-50 dark:border-[#3d2e28] dark:text-rose-300 dark:hover:bg-rose-900/20"
        :disabled="isSigningOut"
        @click="signOut(close)"
      >
        <LogOut class="h-4 w-4" aria-hidden="true" />
        {{ t('auth.signOut') }}
      </button>
    </template>
  </DropdownMenu>

  <ChangePasswordDialog v-model:open="isChangePasswordOpen" />
</template>
