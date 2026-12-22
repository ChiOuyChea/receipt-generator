import { describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { mount } from '@vue/test-utils'
import { FileText } from 'lucide-vue-next'
import Tabs from '../../../src/components/ui/Tabs.vue'
import Progress from '../../../src/components/ui/Progress.vue'
import Badge from '../../../src/components/ui/Badge.vue'
import EmptyState from '../../../src/components/ui/EmptyState.vue'
import Skeleton from '../../../src/components/ui/Skeleton.vue'
import Toast from '../../../src/components/ui/Toast.vue'

describe('Tabs', () => {
  const tabs = [
    { value: 'payments', label: 'Payments', count: 3 },
    { value: 'document', label: 'Document' },
    { value: 'activity', label: 'Activity' },
  ]

  function mountTabs(modelValue = 'payments') {
    const wrapper = mount(Tabs, {
      props: { modelValue, tabs, label: 'Agreement sections', 'onUpdate:modelValue': (v) => wrapper.setProps({ modelValue: v }) },
      slots: { default: ({ active }) => h('p', { class: 'panel' }, `Panel ${active}`) },
      attachTo: document.body,
    })
    return wrapper
  }

  it('wires tabs and the active panel together', () => {
    const wrapper = mountTabs()
    const [first, second] = wrapper.findAll('[role="tab"]')
    const panel = wrapper.get('[role="tabpanel"]')

    expect(first.attributes('aria-selected')).toBe('true')
    expect(second.attributes('aria-selected')).toBe('false')
    expect(first.text()).toContain('3')
    expect(panel.attributes('aria-labelledby')).toBe(first.attributes('id'))
    expect(first.attributes('aria-controls')).toBe(panel.attributes('id'))
    expect(panel.text()).toBe('Panel payments')
    wrapper.unmount()
  })

  it('switches on click and with arrow, Home and End keys', async () => {
    const wrapper = mountTabs()
    await wrapper.findAll('[role="tab"]')[1].trigger('click')
    expect(wrapper.get('.panel').text()).toBe('Panel document')

    await wrapper.get('[role="tablist"]').trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.get('.panel').text()).toBe('Panel activity')
    expect(document.activeElement.textContent.trim()).toBe('Activity')

    await wrapper.get('[role="tablist"]').trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.get('.panel').text()).toBe('Panel payments')

    await wrapper.get('[role="tablist"]').trigger('keydown', { key: 'End' })
    expect(wrapper.get('.panel').text()).toBe('Panel activity')

    await wrapper.get('[role="tablist"]').trigger('keydown', { key: 'Home' })
    expect(wrapper.get('.panel').text()).toBe('Panel payments')
    wrapper.unmount()
  })
})

describe('Progress', () => {
  it.each([
    [350, 1000, '35%'],
    [1500, 1000, '100%'],
    [-5, 1000, '0%'],
    [10, 0, '0%'],
  ])('value %i of %i fills %s', (value, max, width) => {
    const wrapper = mount(Progress, { props: { value, max, label: 'Paid' } })
    expect(wrapper.get('[role="progressbar"] > div').attributes('style')).toContain(`width: ${width}`)
  })

  it('exposes progress to screen readers', () => {
    const wrapper = mount(Progress, { props: { value: 350, max: 1000, label: 'Paid', valueText: '$350 of $1,000' } })
    const bar = wrapper.get('[role="progressbar"]')
    expect(bar.attributes()).toMatchObject({
      'aria-label': 'Paid',
      'aria-valuenow': '350',
      'aria-valuemax': '1000',
      'aria-valuetext': '$350 of $1,000',
    })
  })
})

describe('Badge, EmptyState, Skeleton', () => {
  it('renders a toned badge with its text', () => {
    const wrapper = mount(Badge, { props: { tone: 'green' }, slots: { default: 'Paid in full' } })
    expect(wrapper.text()).toBe('Paid in full')
    expect(wrapper.classes()).toContain('bg-emerald-100')
  })

  it('renders an empty state with actions', () => {
    const wrapper = mount(EmptyState, {
      props: { icon: FileText, title: 'No agreements yet', description: 'Create one to start.' },
      slots: { default: () => h('button', 'Create first agreement') },
    })
    expect(wrapper.get('h3').text()).toBe('No agreements yet')
    expect(wrapper.get('button').text()).toBe('Create first agreement')
    expect(wrapper.find('svg').exists()).toBe(true)
  })

  it('hides skeletons from screen readers', () => {
    const wrapper = mount(Skeleton, { props: { class: 'h-4 w-32' } })
    expect(wrapper.attributes('aria-hidden')).toBe('true')
    expect(wrapper.classes()).toEqual(expect.arrayContaining(['h-4', 'w-32', 'animate-pulse']))
  })
})

describe('Toast', () => {
  it('looks the same as before when no action is given', () => {
    const wrapper = mount(Toast, { props: { toast: { title: 'Image copied', description: 'Done.', type: 'success' } } })
    expect(wrapper.text()).toContain('Image copied')
    expect(wrapper.find('button').exists()).toBe(false)
  })

  it('runs the Undo action and asks to be dismissed', async () => {
    const onClick = vi.fn()
    const wrapper = mount(Toast, { props: { toast: { title: 'Payment deleted', action: { label: 'Undo', onClick } } } })
    await wrapper.get('button').trigger('click')
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted('dismiss')).toHaveLength(1)
  })
})
