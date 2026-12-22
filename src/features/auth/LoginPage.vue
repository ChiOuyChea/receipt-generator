<script setup>
import { onMounted, reactive, shallowRef, useTemplateRef } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { AlertCircle, Loader2 } from 'lucide-vue-next'
import Button from '../../components/ui/Button.vue'
import Card from '../../components/ui/Card.vue'
import Input from '../../components/ui/Input.vue'
import AppLanguageSwitcher from '../../components/receipt/AppLanguageSwitcher.vue'
import PasswordInput from './PasswordInput.vue'
import { errorMessage, fieldErrors } from '../../api/errors'
import { safeRedirect } from '../../router/redirect'
import { useSessionStore } from '../../stores/sessionStore'
import appLogo from '@/assets/receipt-generator.png'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const session = useSessionStore()

const form = reactive({ username: '', password: '', remember: true })
const errors = reactive({ username: '', password: '' })
const generalError = shallowRef('')
const submitting = shallowRef(false)
const usernameInput = useTemplateRef('usernameInput')

// `autofocus` only works on page load; this screen is often reached by navigation.
onMounted(() => usernameInput.value?.focus())

function validate() {
  errors.username = form.username.trim() ? '' : t('auth.usernameRequired')
  errors.password = form.password ? '' : t('auth.passwordRequired')
  return !errors.username && !errors.password
}

async function submit() {
  generalError.value = ''
  if (!validate()) return

  submitting.value = true
  try {
    await session.login(form)
    await router.replace(safeRedirect(route.query.redirect))
  } catch (error) {
    const fields = fieldErrors(error)
    if (fields.username || fields.password) {
      errors.username = fields.username ?? ''
      errors.password = fields.password ?? ''
      form.password = ''
    } else {
      generalError.value = errorMessage(error, t)
    }
    usernameInput.value?.focus()
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main class="flex min-h-svh flex-col bg-[#f7f7f7] px-4 py-6 text-black dark:bg-[#1c1a17] dark:text-[#f7f7f7]">
    <div class="flex justify-end">
      <AppLanguageSwitcher />
    </div>

    <div class="flex flex-1 items-center justify-center py-8">
      <Card class="w-full max-w-sm">
        <form class="p-6 sm:p-8" novalidate @submit.prevent="submit">
          <img :src="appLogo" alt="" class="h-12 w-12 rounded-xl object-cover" />
          <h1 class="mt-5 text-2xl font-bold text-black dark:text-[#f7f7f7]">{{ t('auth.title') }}</h1>
          <p class="mt-1 text-sm text-[#6b5a50] dark:text-[#b09080]">{{ t('auth.subtitle') }}</p>

          <div
            v-if="generalError"
            class="mt-5 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-900/20 dark:text-rose-200"
            role="alert"
          >
            <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            {{ generalError }}
          </div>

          <div class="mt-6 space-y-4">
            <div>
              <label for="login-username" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('auth.username') }}</label>
              <Input
                id="login-username"
                ref="usernameInput"
                v-model="form.username"
                :invalid="Boolean(errors.username)"
                :aria-invalid="Boolean(errors.username) || undefined"
                :aria-describedby="errors.username ? 'login-username-error' : undefined"
                autocomplete="username"
                autocapitalize="off"
                spellcheck="false"
                autofocus
                class="h-11"
              />
              <p v-if="errors.username" id="login-username-error" class="mt-1 text-sm text-rose-600">{{ errors.username }}</p>
            </div>

            <div>
              <label for="login-password" class="mb-1 block text-sm font-medium text-[#854836]">{{ t('auth.password') }}</label>
              <PasswordInput
                id="login-password"
                v-model="form.password"
                :invalid="Boolean(errors.password)"
                :aria-describedby="errors.password ? 'login-password-error' : undefined"
                autocomplete="current-password"
                class="h-11"
              />
              <p v-if="errors.password" id="login-password-error" class="mt-1 text-sm text-rose-600">{{ errors.password }}</p>
            </div>

            <label class="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-[#6b5a50] dark:text-[#b09080]">
              <input v-model="form.remember" type="checkbox" class="h-4 w-4 accent-[#854836]" />
              {{ t('auth.remember') }}
            </label>
          </div>

          <Button type="submit" size="lg" class="mt-4 w-full" :disabled="submitting">
            <Loader2 v-if="submitting" class="h-4 w-4 animate-spin" aria-hidden="true" />
            {{ submitting ? t('auth.submitting') : t('auth.submit') }}
          </Button>

          <p class="mt-6 text-center text-xs text-[#6b5a50] dark:text-[#b09080]">{{ t('auth.noAccount') }}</p>
        </form>
      </Card>
    </div>
  </main>
</template>
