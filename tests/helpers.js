import { createI18n } from 'vue-i18n'
import en from '../src/locales/en.json'
import km from '../src/locales/km.json'

export function createTestI18n(locale = 'en') {
  return createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: { en, km } })
}

export function flushPromises() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}
