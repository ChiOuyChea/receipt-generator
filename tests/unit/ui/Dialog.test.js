import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, shallowRef } from 'vue'
import { mount } from '@vue/test-utils'
import Dialog from '../../../src/components/ui/Dialog.vue'
import ConfirmDialog from '../../../src/components/ui/ConfirmDialog.vue'
import { createTestI18n } from '../../helpers'

const wrappers = []

afterEach(() => {
  while (wrappers.length) wrappers.pop().unmount()
})

function keydown(target, key, options = {}) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }))
}

function panel() {
  return document.querySelector('[role="dialog"]')
}

function overlay() {
  return panel()?.parentElement
}

// Opener button + Dialog bound with v-model:open, like a real page.
function mountWithOpener({ props = {}, body } = {}) {
  const open = shallowRef(false)
  const Harness = defineComponent({
    setup() {
      return () => [
        h('button', { id: 'opener', onClick: () => (open.value = true) }, 'Open'),
        h(
          Dialog,
          {
            open: open.value,
            'onUpdate:open': (value) => (open.value = value),
            title: 'Record payment',
            description: 'Amount and date are required.',
            ...props,
          },
          {
            default: body ?? (() => [h('input', { id: 'amount' }), h('input', { id: 'note', 'data-autofocus': '' })]),
            footer: () => [h('button', { id: 'cancel' }, 'Cancel'), h('button', { id: 'save' }, 'Save')],
          },
        ),
      ]
    },
  })
  const wrapper = mount(Harness, { attachTo: document.body, global: { plugins: [createTestI18n()] } })
  wrappers.push(wrapper)
  return { wrapper, open }
}

async function openFromOpener(open) {
  const opener = document.getElementById('opener')
  opener.focus()
  open.value = true
  await nextTick()
  await nextTick()
  return opener
}

describe('Dialog', () => {
  it('renders nothing while closed', () => {
    mountWithOpener()
    expect(panel()).toBeNull()
  })

  it('renders an accessible modal when open', async () => {
    const { open } = mountWithOpener()
    await openFromOpener(open)

    const dialog = panel()
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')).textContent).toBe('Record payment')
    expect(document.getElementById(dialog.getAttribute('aria-describedby')).textContent.trim()).toBe(
      'Amount and date are required.',
    )
    expect(dialog.querySelector('button[aria-label="Close"]')).not.toBeNull()
  })

  it('focuses [data-autofocus] first and returns focus to the opener on close', async () => {
    const { open } = mountWithOpener()
    const opener = await openFromOpener(open)
    expect(document.activeElement.id).toBe('note')

    keydown(document.activeElement, 'Escape')
    await nextTick()
    expect(open.value).toBe(false)
    expect(document.activeElement).toBe(opener)
  })

  it('falls back to the first field in the body', async () => {
    const { open } = mountWithOpener({ body: () => [h('input', { id: 'first' }), h('input', { id: 'second' })] })
    await openFromOpener(open)
    expect(document.activeElement.id).toBe('first')
  })

  it('closes on Esc without triggering page-level Esc shortcuts', async () => {
    const pageShortcut = vi.fn()
    window.addEventListener('keydown', pageShortcut)
    const { open } = mountWithOpener()
    await openFromOpener(open)

    keydown(document.activeElement, 'Escape')
    await nextTick()

    expect(open.value).toBe(false)
    expect(pageShortcut).not.toHaveBeenCalled()
    window.removeEventListener('keydown', pageShortcut)
  })

  it('ignores Esc, backdrop and hides the close button when not dismissible', async () => {
    const { open } = mountWithOpener({ props: { dismissible: false } })
    await openFromOpener(open)

    keydown(document.activeElement, 'Escape')
    overlay().dispatchEvent(new Event('pointerdown', { bubbles: true }))
    overlay().click()
    await nextTick()

    expect(open.value).toBe(true)
    expect(panel().querySelector('button[aria-label="Close"]')).toBeNull()
  })

  it('closes on a backdrop click, but not when a press starts inside the panel', async () => {
    const { open } = mountWithOpener()
    await openFromOpener(open)

    panel().dispatchEvent(new Event('pointerdown', { bubbles: true }))
    overlay().click()
    await nextTick()
    expect(open.value).toBe(true)

    overlay().dispatchEvent(new Event('pointerdown', { bubbles: true }))
    overlay().click()
    await nextTick()
    expect(open.value).toBe(false)
  })

  it('keeps Tab focus inside the dialog', async () => {
    const { open } = mountWithOpener()
    await openFromOpener(open)

    const closeButton = panel().querySelector('button[aria-label="Close"]')
    const save = document.getElementById('save')

    save.focus()
    keydown(save, 'Tab')
    expect(document.activeElement).toBe(closeButton)

    keydown(closeButton, 'Tab', { shiftKey: true })
    expect(document.activeElement).toBe(save)
  })

  it('still closes on Esc when focus fell back to the page (a focused button became disabled)', async () => {
    const { open } = mountWithOpener()
    await openFromOpener(open)

    document.activeElement.blur()
    keydown(document.body, 'Escape')
    await nextTick()

    expect(open.value).toBe(false)
  })

  it('pulls Tab focus back into the dialog from the page', async () => {
    const { open } = mountWithOpener()
    await openFromOpener(open)

    document.activeElement.blur()
    keydown(document.body, 'Tab')

    expect(panel().contains(document.activeElement)).toBe(true)
  })

  it('closes only the top dialog when two are open', async () => {
    const first = shallowRef(true)
    const second = shallowRef(true)
    const Harness = defineComponent({
      setup: () => () => [
        h(Dialog, { open: first.value, 'onUpdate:open': (v) => (first.value = v), title: 'First' }, { default: () => h('input') }),
        h(Dialog, { open: second.value, 'onUpdate:open': (v) => (second.value = v), title: 'Second' }, { default: () => h('input') }),
      ],
    })
    wrappers.push(mount(Harness, { attachTo: document.body, global: { plugins: [createTestI18n()] } }))
    await nextTick()

    keydown(document.body, 'Escape')
    await nextTick()
    expect([first.value, second.value]).toEqual([true, false])

    keydown(document.body, 'Escape')
    await nextTick()
    expect(first.value).toBe(false)
  })

  it('locks page scroll while open', async () => {
    const { open } = mountWithOpener()
    await openFromOpener(open)
    expect(document.body.style.overflow).toBe('hidden')

    open.value = false
    await nextTick()
    expect(document.body.style.overflow).toBe('')
  })

  it('can render as a bottom sheet on phones', async () => {
    const { open } = mountWithOpener({ props: { sheetOnMobile: true } })
    await openFromOpener(open)
    expect(overlay().hasAttribute('data-sheet')).toBe(true)
    expect(panel().className).toContain('rounded-t-2xl')
  })
})

describe('ConfirmDialog', () => {
  function mountConfirm(props = {}) {
    const wrapper = mount(ConfirmDialog, {
      props: { open: true, title: 'Delete forever?', destructive: true, confirmLabel: 'Delete', ...props },
      attachTo: document.body,
      global: { plugins: [createTestI18n()] },
    })
    wrappers.push(wrapper)
    return wrapper
  }

  function buttonByText(text) {
    return [...document.querySelectorAll('button')].find((button) => button.textContent.trim() === text)
  }

  it('focuses Cancel by default, never the destructive button', async () => {
    mountConfirm()
    await nextTick()
    await nextTick()
    expect(document.activeElement).toBe(buttonByText('Cancel'))
  })

  it('emits confirm', async () => {
    const wrapper = mountConfirm()
    await nextTick()
    buttonByText('Delete').click()
    expect(wrapper.emitted('confirm')).toHaveLength(1)
  })

  it('requires the typed text before confirming', async () => {
    const wrapper = mountConfirm({ confirmText: 'AGR-0007' })
    await nextTick()
    await nextTick()

    const input = document.activeElement
    expect(input.tagName).toBe('INPUT')
    expect(buttonByText('Delete').disabled).toBe(true)

    input.value = 'AGR-0007'
    input.dispatchEvent(new Event('input'))
    await nextTick()

    expect(buttonByText('Delete').disabled).toBe(false)
    buttonByText('Delete').click()
    expect(wrapper.emitted('confirm')).toHaveLength(1)
  })

  it('cannot be dismissed or confirmed again while loading', async () => {
    mountConfirm({ loading: true })
    await nextTick()
    expect(buttonByText('Delete').disabled).toBe(true)
    expect(buttonByText('Cancel').disabled).toBe(true)
    expect(document.querySelector('button[aria-label="Close"]')).toBeNull()
  })
})
