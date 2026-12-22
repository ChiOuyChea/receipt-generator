import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.js'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      include: ['tests/**/*.test.js'],
      setupFiles: ['tests/setup.js'],
      restoreMocks: true,
      unstubGlobals: true,
      // Tests describe the default build (browser-only), whatever a developer's .env.local says;
      // API-mode tests opt in themselves.
      env: { VITE_API_ENABLED: 'false' },
    },
  }),
)
