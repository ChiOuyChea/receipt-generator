import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createTestI18n } from '../../helpers'

vi.mock('../../../src/config', () => ({ API_ENABLED: true }))

const { default: PageHeader } = await import('../../../src/layouts/PageHeader.vue')

// With the API on, the top bar has the sections, so the page header doesn't repeat them.
describe('page header in API mode', () => {
  it('leaves the Receipt | Products switch to the top bar', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', name: 'receipts', component: { template: '<div />' } }] })
    await router.push('/')
    const wrapper = mount(PageHeader, {
      props: { title: 'Receipt PDF Creator', description: 'Make receipts.' },
      slots: { actions: '<button data-extra>Settings</button>' },
      global: { plugins: [createPinia(), createTestI18n(), router] },
    })

    expect(wrapper.find('h1').text()).toBe('Receipt PDF Creator')
    expect(wrapper.find('[data-extra]').exists()).toBe(true)
    expect(wrapper.find('[data-section-switch]').exists()).toBe(false)
    wrapper.unmount()
  })
})
