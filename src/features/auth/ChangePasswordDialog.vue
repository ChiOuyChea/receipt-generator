<script setup>
import { reactive, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Loader2 } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Dialog from '../../components/ui/Dialog.vue'
import PasswordInput from './PasswordInput.vue'
import { authApi } from '../../api/endpoints'
import { errorMessage, fieldErrors } from '../../api/errors'
import { showToast } from '../../composables/useToast'
import { useSessionStore } from '../../stores/sessionStore'

const open = defineModel('open', { type: Boolean, default: false })

const { t } = useI18n()
const session = useSessionStore()

const form = reactive({ current_password: '', password: '', password_confirmation: '' })
const errors = reactive({ current_password: '', password: '', password_confirmation: '' })
const generalError = shallowRef('')
const saving = shallowRef(false)

function reset() {
  Object.assign(form, { current_password: '', password: '', password_confirmation: '' })
  Object.assign(errors, { current_password: '', password: '', password_confirmation: '' })
  generalError.value = ''
}

watch(open, (isOpen) => {
  if (isOpen) reset()
})

function validate() {
  errors.current_password = form.current_password ? '' : t('auth.passwordRequired')
  errors.password = form.password.length >= 8 ? '' : t('account.passwordHint')
  errors.password_confirmation = form.password === form.password_confirmation ? '' : t('account.passwordMismatch')
  return !errors.current_password && !errors.password && !errors.password_confirmation
}

async function submit() {
  generalError.value = ''
  if (!validate()) return

  saving.value = true
  try {
    session.setUser(await authApi.changePassword({ ...form }))
    open.value = false
    showToast({ type: 'success', title: t('account.passwordChangedTitle'), description: t('account.passwordChangedDescription') })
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
    :title="t('account.changePassword')"
    :description="t('account.changePasswordDescription')"
    size="sm"
    sheet-on-mobile
    :dismissible="!saving"
  >
    <form id="change-password-form" class="space-y-4" novalidate @submit.prevent="submit">
      <p v-if="generalError" role="alert" class="text-sm text-rose-600">{{ generalError }}</p>

      <div>
        <label for="current-password" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('account.currentPassword') }}</label>
        <PasswordInput
          id="current-password"
          v-model="form.current_password"
          :invalid="Boolean(errors.current_password)"
          autocomplete="current-password"
          data-autofocus
        />
        <p v-if="errors.current_password" class="mt-1 text-sm text-rose-600">{{ errors.current_password }}</p>
      </div>

      <div>
        <label for="new-password" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('account.newPassword') }}</label>
        <PasswordInput id="new-password" v-model="form.password" :invalid="Boolean(errors.password)" autocomplete="new-password" />
        <p class="mt-1 text-sm" :class="errors.password ? 'text-rose-600' : 'text-[#6b5a50] dark:text-[#b09080]'">
          {{ errors.password || t('account.passwordHint') }}
        </p>
      </div>

      <div>
        <label for="confirm-password" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('account.confirmPassword') }}</label>
        <PasswordInput
          id="confirm-password"
          v-model="form.password_confirmation"
          :invalid="Boolean(errors.password_confirmation)"
          autocomplete="new-password"
        />
        <p v-if="errors.password_confirmation" class="mt-1 text-sm text-rose-600">{{ errors.password_confirmation }}</p>
      </div>
    </form>

    <template #footer>
      <Button variant="outline" :disabled="saving" @click="open = false">{{ t('ui.cancel') }}</Button>
      <Button type="submit" form="change-password-form" :disabled="saving">
        <Loader2 v-if="saving" class="h-4 w-4 animate-spin" aria-hidden="true" />
        {{ t('account.save') }}
      </Button>
    </template>
  </Dialog>
</template>
