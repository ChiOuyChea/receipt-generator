import { describe, expect, it } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter } from '../../src/router'

describe('router', () => {
  it('shows the receipt page at /', async () => {
    const router = createAppRouter(createMemoryHistory())
    await router.push('/')
    expect(router.currentRoute.value.name).toBe('receipts')
  })

  it('shows the product list at /products', async () => {
    const router = createAppRouter(createMemoryHistory())
    await router.push('/products')
    expect(router.currentRoute.value.name).toBe('products')
  })

  it('sends unknown paths to the receipt page', async () => {
    const router = createAppRouter(createMemoryHistory())
    await router.push('/does/not/exist')
    expect(router.currentRoute.value.name).toBe('receipts')
    expect(router.currentRoute.value.fullPath).toBe('/')
  })
})
