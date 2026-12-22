import { createApp } from 'vue'
import { createPinia } from 'pinia'
import './style.css'
import App from './App.vue'
import { i18n } from './i18n'
import { API_ENABLED } from './config'
import { createAppRouter } from './router'
import { initStorePersistence } from './stores/persistence'
import { setupAuth } from './features/auth/setupAuth'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia).use(i18n)
initStorePersistence(pinia)

const router = createAppRouter()
if (API_ENABLED) setupAuth({ router, pinia })
app.use(router)

app.mount('#app')
