<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { KeyRound, Pencil, UserCheck, UserX } from 'lucide-vue-next'
import Badge from '../../components/ui/Badge.vue'
import Button from '../../components/ui/Button.vue'
import { formatRelativeTime } from '../../lib/time'

const props = defineProps({
  user: { type: Object, required: true },
  isSelf: { type: Boolean, default: false },
})

const emit = defineEmits(['edit', 'reset-password', 'toggle-active'])

const { t, locale } = useI18n()

const initials = computed(() =>
  props.user.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join(''),
)

const lastSignIn = computed(() =>
  props.user.last_login_at
    ? t('team.lastSignIn', { time: formatRelativeTime(props.user.last_login_at, locale.value) })
    : t('team.neverSignedIn'),
)

const actionButtonClass = 'h-11 sm:h-9'
</script>

<template>
  <li class="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-6" :class="{ 'opacity-70': !user.is_active }">
    <div class="flex min-w-0 flex-1 items-center gap-3">
      <span
        class="grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-bold"
        :class="user.is_active ? 'bg-[#854836] text-white' : 'bg-[#efe6da] text-[#6b5a50] dark:bg-[#2d2723] dark:text-[#b09080]'"
        aria-hidden="true"
      >
        {{ initials }}
      </span>
      <div class="min-w-0">
        <p class="flex flex-wrap items-center gap-2 font-semibold text-black dark:text-[#f7f7f7]">
          <span class="truncate">{{ user.name }}</span>
          <Badge v-if="isSelf" tone="neutral">{{ t('team.you') }}</Badge>
          <Badge :tone="user.role === 'owner' ? 'amber' : 'neutral'">
            {{ user.role === 'owner' ? t('account.roleOwner') : t('account.roleStaff') }}
          </Badge>
          <Badge :tone="user.is_active ? 'green' : 'slate'">{{ user.is_active ? t('team.active') : t('team.inactive') }}</Badge>
        </p>
        <p class="truncate text-sm text-[#6b5a50] dark:text-[#b09080]">@{{ user.username }} · {{ lastSignIn }}</p>
      </div>
    </div>

    <div class="flex flex-wrap gap-2 sm:justify-end" role="group" :aria-label="t('team.actionsFor', { name: user.name })">
      <Button variant="outline" size="sm" :class="actionButtonClass" @click="emit('edit', user)">
        <Pencil class="h-4 w-4" aria-hidden="true" />
        {{ t('team.edit') }}
      </Button>
      <template v-if="!isSelf">
        <Button variant="outline" size="sm" :class="actionButtonClass" @click="emit('reset-password', user)">
          <KeyRound class="h-4 w-4" aria-hidden="true" />
          {{ t('team.resetPassword') }}
        </Button>
        <Button variant="ghost" size="sm" :class="actionButtonClass" @click="emit('toggle-active', user)">
          <UserX v-if="user.is_active" class="h-4 w-4" aria-hidden="true" />
          <UserCheck v-else class="h-4 w-4" aria-hidden="true" />
          {{ user.is_active ? t('team.deactivate') : t('team.reactivate') }}
        </Button>
      </template>
    </div>
  </li>
</template>
