<script setup>
import { computed, reactive, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Loader2 } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import ChipGroup from '../../components/ui/ChipGroup.vue'
import Dialog from '../../components/ui/Dialog.vue'
import Input from '../../components/ui/Input.vue'
import TemporaryPasswordField from './TemporaryPasswordField.vue'
import { errorMessage, fieldErrors } from '../../api/errors'
import { generateTemporaryPassword } from '../../lib/password'

// Add a team member (name, username, temporary password, role) or edit one (name, role).

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  // null = add a new account
  user: { type: Object, default: null },
  isSelf: { type: Boolean, default: false },
  // (payload) => Promise; rejects with the API error
  submit: { type: Function, required: true },
})

const { t } = useI18n()

const isEdit = computed(() => Boolean(props.user))
const form = reactive({ name: '', username: '', password: '', role: 'staff' })
const errors = reactive({ name: '', username: '', password: '', role: '' })
const generalError = shallowRef('')
const saving = shallowRef(false)

const roleOptions = computed(() => [
  { value: 'staff', label: t('account.roleStaff') },
  { value: 'owner', label: t('account.roleOwner') },
])
const roleHint = computed(() => (form.role === 'owner' ? t('team.roleOwnerHint') : t('team.roleStaffHint')))

watch(open, (isOpen) => {
  if (!isOpen) return
  Object.assign(form, {
    name: props.user?.name ?? '',
    username: props.user?.username ?? '',
    password: props.user ? '' : generateTemporaryPassword(),
    role: props.user?.role ?? 'staff',
  })
  Object.assign(errors, { name: '', username: '', password: '', role: '' })
  generalError.value = ''
})

function validate() {
  errors.name = form.name.trim() ? '' : t('team.nameRequired')
  if (!isEdit.value) {
    errors.username = /^[a-z0-9._-]{3,40}$/i.test(form.username.trim()) ? '' : t('team.usernameHint')
    errors.password = form.password.length >= 8 ? '' : t('account.passwordHint')
  }
  return !errors.name && !errors.username && !errors.password
}

async function onSubmit() {
  generalError.value = ''
  if (!validate()) return

  const payload = isEdit.value
    ? { name: form.name.trim(), ...(props.isSelf ? {} : { role: form.role }) }
    : { name: form.name.trim(), username: form.username.trim(), password: form.password, role: form.role }

  saving.value = true
  try {
    await props.submit(payload)
    open.value = false
  } catch (error) {
    const fields = fieldErrors(error)
    if (Object.keys(fields).length) Object.assign(errors, fields)
    else generalError.value = errorMessage(error, t)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Dialog
    v-model:open="open"
    :title="isEdit ? t('team.editTitle', { name: user.name }) : t('team.addTitle')"
    :description="isEdit ? '' : t('team.addDescription')"
    sheet-on-mobile
    :dismissible="!saving"
  >
    <form id="user-form" class="space-y-4" novalidate @submit.prevent="onSubmit">
      <p v-if="generalError" role="alert" class="text-sm text-rose-600">{{ generalError }}</p>

      <div>
        <label for="user-name" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('team.name') }}</label>
        <Input id="user-name" v-model="form.name" :invalid="Boolean(errors.name)" autocomplete="off" data-autofocus />
        <p v-if="errors.name" class="mt-1 text-sm text-rose-600">{{ errors.name }}</p>
      </div>

      <template v-if="!isEdit">
        <div>
          <label for="user-username" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('team.username') }}</label>
          <Input
            id="user-username"
            v-model="form.username"
            :invalid="Boolean(errors.username)"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
          />
          <p class="mt-1 text-sm" :class="errors.username ? 'text-rose-600' : 'text-[#6b5a50] dark:text-[#b09080]'">
            {{ errors.username || t('team.usernameHint') }}
          </p>
        </div>

        <div>
          <label for="user-password" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('team.temporaryPassword') }}</label>
          <TemporaryPasswordField id="user-password" v-model="form.password" :invalid="Boolean(errors.password)" />
          <p v-if="errors.password" class="mt-1 text-sm text-rose-600">{{ errors.password }}</p>
        </div>
      </template>

      <div v-if="!isSelf">
        <p id="user-role-label" class="mb-2 text-sm font-medium text-[#854836]">{{ t('team.role') }}</p>
        <ChipGroup v-model="form.role" :options="roleOptions" :label="t('team.role')" />
        <p class="mt-2 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ roleHint }}</p>
        <p v-if="errors.role" class="mt-1 text-sm text-rose-600">{{ errors.role }}</p>
      </div>
    </form>

    <template #footer>
      <Button variant="outline" :disabled="saving" @click="open = false">{{ t('ui.cancel') }}</Button>
      <Button type="submit" form="user-form" :disabled="saving">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ isEdit ? t('team.saveChanges') : t('team.create') }}
      </Button>
    </template>
  </Dialog>
</template>
