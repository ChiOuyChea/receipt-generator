import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '../../src/App.vue'
import { createAppRouter } from '../../src/router'
import { initStorePersistence } from '../../src/stores/persistence'
import { createTestI18n } from '../helpers'

// Boots the app the way main.js does and checks the receipt page still renders as the home screen.
describe('App', () => {
  it('renders the receipt page at /', async () => {
    const pinia = createPinia()
    const router = createAppRouter(createMemoryHistory())
    const i18n = createTestI18n()

    const wrapper = mount(App, { global: { plugins: [pinia, i18n, router] }, attachTo: document.body })
    initStorePersistence(pinia)
    await router.push('/')
    await router.isReady()

    expect(wrapper.text()).toContain('Receipt PDF Creator')
    expect(wrapper.find('main').exists()).toBe(true)
    wrapper.unmount()
  })
})
