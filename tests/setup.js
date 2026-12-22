import { beforeEach } from 'vitest'

// jsdom has no layout; the router's scrollBehavior calls this on navigation.
window.scrollTo = () => {}

beforeEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
  document.body.removeAttribute('style')
  document.documentElement.className = ''
})
