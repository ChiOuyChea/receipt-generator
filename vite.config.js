import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// In production the app and the API share one origin (plan §4.3). In development the Vite
// server forwards API calls to `php artisan serve`, so cookies and CSRF work the same way.
const apiTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:8006'
const apiProxy = {
  '/api': { target: apiTarget },
  '/sanctum': { target: apiTarget },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
})
