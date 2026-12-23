import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory } from 'vue-router'
import App from '../../src/App.vue'
import { createAppRouter } from '../../src/router'
import { initStorePersistence } from '../../src/stores/persistence'
import { createTestI18n, flushPromises } from '../helpers'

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

  it('switches between the receipt and the product list from the header', async () => {
    const pinia = createPinia()
    const router = createAppRouter(createMemoryHistory())
    const wrapper = mount(App, { global: { plugins: [pinia, createTestI18n(), router] }, attachTo: document.body })
    initStorePersistence(pinia)
    await router.push('/')
    await router.isReady()

    const links = () => wrapper.findAll('[data-section-switch] a')
    expect(links().map((link) => link.text())).toEqual(['Receipt', 'Order Histories', 'Products'])
    expect(links()[0].attributes('aria-current')).toBe('page')

    await links()[2].trigger('click')
    await flushPromises()
    await vi.dynamicImportSettled()

    expect(router.currentRoute.value.name).toBe('products')
    expect(wrapper.find('h1').text()).toBe('Products')
    expect(wrapper.find('[data-section-switch] [aria-current="page"]').text()).toBe('Products')
    wrapper.unmount()
  })
})
