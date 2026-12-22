<script setup>
import { computed, onMounted, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { AlertCircle, UserPlus } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import ConfirmDialog from '../../components/ui/ConfirmDialog.vue'
import Skeleton from '../../components/ui/Skeleton.vue'
import TeamMemberRow from './TeamMemberRow.vue'
import UserFormDialog from './UserFormDialog.vue'
import ResetPasswordDialog from './ResetPasswordDialog.vue'
import { useTeam } from './useTeam'
import { errorMessage } from '../../api/errors'
import { showToast } from '../../composables/useToast'
import { useSessionStore } from '../../stores/sessionStore'

// Owner-only (route meta). Add staff, change roles, reset passwords, deactivate accounts.

const { t } = useI18n()
const session = useSessionStore()
const { users, status, load: loadTeam, create, update, resetPassword } = useTeam()

const formUser = shallowRef(null)
const isFormOpen = shallowRef(false)
const resetUser = shallowRef(null)
const isResetOpen = shallowRef(false)
const deactivateUser = shallowRef(null)
const isDeactivateOpen = shallowRef(false)
const isDeactivating = shallowRef(false)

const isSelf = (user) => user?.id === session.user?.id
const showSkeleton = computed(() => status.value === 'loading' && users.value.length === 0)

function load() {
  loadTeam().catch(() => {})
}

onMounted(load)

function openAdd() {
  formUser.value = null
  isFormOpen.value = true
}

function openEdit(user) {
  formUser.value = user
  isFormOpen.value = true
}

async function submitForm(payload) {
  if (formUser.value) {
    const user = await update(formUser.value.id, payload)
    if (isSelf(user)) session.setUser({ ...session.user, name: user.name })
    showToast({ type: 'success', title: t('team.updatedTitle') })
    return
  }

  const user = await create(payload)
  showToast(
    { type: 'success', title: t('team.createdTitle'), description: t('team.createdDescription', { name: user.name, username: user.username }) },
    { duration: 8000 },
  )
}

function openReset(user) {
  resetUser.value = user
  isResetOpen.value = true
}

async function submitReset(password) {
  const user = await resetPassword(resetUser.value.id, password)
  showToast({ type: 'success', title: t('team.resetDoneTitle'), description: t('team.resetDoneDescription', { name: user.name }) }, { duration: 8000 })
}

async function toggleActive(user) {
  if (user.is_active) {
    deactivateUser.value = user
    isDeactivateOpen.value = true
    return
  }

  try {
    await update(user.id, { is_active: true })
    showToast({ type: 'success', title: t('team.reactivatedTitle', { name: user.name }) })
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t) })
  }
}

async function confirmDeactivate() {
  isDeactivating.value = true
  try {
    const user = await update(deactivateUser.value.id, { is_active: false })
    isDeactivateOpen.value = false
    showToast({ type: 'success', title: t('team.deactivatedTitle', { name: user.name }) })
  } catch (error) {
    showToast({ type: 'error', title: errorMessage(error, t) })
  } finally {
    isDeactivating.value = false
  }
}
</script>

<template>
  <main class="min-h-[calc(100svh-3.5rem)] bg-[#f7f7f7] px-4 py-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7] sm:px-6 lg:px-8">
    <div class="mx-auto max-w-3xl">
      <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 class="text-2xl font-bold">{{ t('team.title') }}</h1>
          <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('team.description') }}</p>
        </div>
        <Button class="h-11 sm:h-10" @click="openAdd">
          <UserPlus class="h-4 w-4" aria-hidden="true" />
          {{ t('team.add') }}
        </Button>
      </div>

      <Card class="mt-6 overflow-hidden">
        <ul v-if="showSkeleton" class="divide-y divide-[#eadfce] dark:divide-[#3d2e28]" :aria-label="t('ui.loading')">
          <li v-for="n in 3" :key="n" class="flex items-center gap-3 px-4 py-4 sm:px-6">
            <Skeleton class="h-10 w-10 rounded-full" />
            <div class="flex-1 space-y-2">
              <Skeleton class="h-4 w-40" />
              <Skeleton class="h-3 w-56" />
            </div>
          </li>
        </ul>

        <div v-else-if="status === 'error'" class="flex flex-col items-center gap-3 px-6 py-12 text-center" role="alert">
          <AlertCircle class="h-6 w-6 text-rose-600" aria-hidden="true" />
          <p class="font-semibold">{{ t('team.loadFailed') }}</p>
          <Button variant="outline" @click="load">{{ t('team.retry') }}</Button>
        </div>

        <ul v-else class="divide-y divide-[#eadfce] dark:divide-[#3d2e28]">
          <TeamMemberRow
            v-for="user in users"
            :key="user.id"
            :user="user"
            :is-self="isSelf(user)"
            @edit="openEdit"
            @reset-password="openReset"
            @toggle-active="toggleActive"
          />
        </ul>
      </Card>
    </div>

    <UserFormDialog v-model:open="isFormOpen" :user="formUser" :is-self="isSelf(formUser)" :submit="submitForm" />
    <ResetPasswordDialog v-model:open="isResetOpen" :user="resetUser" :submit="submitReset" />
    <ConfirmDialog
      v-model:open="isDeactivateOpen"
      :title="t('team.deactivateTitle', { name: deactivateUser?.name ?? '' })"
      :description="t('team.deactivateDescription')"
      :confirm-label="t('team.deactivate')"
      destructive
      :loading="isDeactivating"
      @confirm="confirmDeactivate"
    />
  </main>
</template>
