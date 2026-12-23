import { createRouter, createWebHashHistory } from 'vue-router'
import ReceiptPage from '../components/receipt/ReceiptPage.vue'
import { API_ENABLED } from '../config'
import { useSessionStore } from '../stores/sessionStore'
import { redirectQuery, safeRedirect } from './redirect'

// Hash history: deep links work on any static host without rewrite rules (plan §1, defaults).
// The receipt page is imported eagerly because it is the landing screen in browser-only mode;
// other screens are lazy-loaded.

const receiptsRoute = { path: '/', name: 'receipts', component: ReceiptPage }

// With the API on, everyone lands on Today (Phase 8, plan-phase8-today.md decision 8), and the
// receipt page moves to /receipts. Browser-only mode keeps the receipt page at /.
const todayRoute = { path: '/', name: 'today', component: () => import('../features/today/TodayPage.vue') }
const apiReceiptsRoute = { path: '/receipts', name: 'receipts', component: ReceiptPage }

// The shop's product list: in the top bar after Receipts, or browser-only mode's Receipt | Products
// switch.
const productsRoute = { path: '/products', name: 'products', component: () => import('../features/products/ProductsPage.vue') }

// Order Histories: every saved order, and an order's own page.
const orderRoutes = [
  { path: '/orders', name: 'orders', component: () => import('../features/orders/OrdersPage.vue') },
  { path: '/orders/:id', name: 'order', component: () => import('../features/orders/OrderDetailPage.vue'), props: true },
]

// Unknown paths (old bookmarks, typos) land on the home screen instead of a blank screen.
const fallbackRoute = { path: '/:pathMatch(.*)*', redirect: '/' }

// Screens that only exist when the API is on.
//   meta.public: reachable without signing in · meta.bare: no app top bar
//   meta.permission: owner-only ability required (plan §4.6)
const apiRoutes = [
  {
    path: '/login',
    name: 'login',
    component: () => import('../features/auth/LoginPage.vue'),
    meta: { public: true, bare: true },
  },
  {
    // The buyer's read-only page (Phase 6): no login, no app bar.
    path: '/s/:token',
    name: 'buyer-view',
    component: () => import('../features/buyer/BuyerViewPage.vue'),
    meta: { public: true, bare: true },
    props: true,
  },
  {
    path: '/settings/agreement-wording',
    name: 'agreement-wording',
    component: () => import('../features/settings/AgreementWordingPage.vue'),
    meta: { permission: 'shop.update' },
  },
  {
    path: '/settings/team',
    name: 'team',
    component: () => import('../features/team/TeamPage.vue'),
    meta: { permission: 'users.manage' },
  },
  {
    path: '/settings/shop',
    name: 'shop-settings',
    component: () => import('../features/settings/ShopSettingsPage.vue'),
  },
  {
    path: '/settings/trash',
    name: 'trash',
    component: () => import('../features/settings/TrashPage.vue'),
    meta: { permission: 'records.delete' },
  },
  {
    path: '/settings/data',
    name: 'data',
    component: () => import('../features/settings/DataPage.vue'),
    meta: { permission: 'data.export' },
  },
  {
    path: '/customers',
    name: 'customers',
    component: () => import('../features/customers/CustomersPage.vue'),
  },
  {
    path: '/customers/:phone',
    name: 'customer',
    component: () => import('../features/customers/CustomerDetailPage.vue'),
    props: true,
  },
  {
    path: '/agreements',
    name: 'agreements',
    component: () => import('../features/agreements/AgreementsPage.vue'),
  },
  {
    path: '/agreements/new',
    name: 'agreement-new',
    component: () => import('../features/agreements/AgreementEditorPage.vue'),
  },
  {
    path: '/agreements/:id/edit',
    name: 'agreement-edit',
    component: () => import('../features/agreements/AgreementEditorPage.vue'),
  },
  {
    path: '/agreements/:id',
    name: 'agreement',
    component: () => import('../features/agreements/AgreementDetailPage.vue'),
    props: true,
  },
]

export function buildRoutes(apiEnabled = API_ENABLED) {
  return apiEnabled
    ? [todayRoute, apiReceiptsRoute, ...orderRoutes, productsRoute, ...apiRoutes, fallbackRoute]
    : [receiptsRoute, ...orderRoutes, productsRoute, fallbackRoute]
}

// Kept for tests and existing imports: the routes of the current build.
export const routes = buildRoutes()

export function installAuthGuard(router) {
  router.beforeEach(async (to) => {
    const session = useSessionStore()
    if (session.status === 'unknown') await session.fetchMe()

    if (to.meta.public) {
      return session.isAuthenticated && to.name === 'login' ? safeRedirect(to.query.redirect) : true
    }

    if (!session.isAuthenticated) {
      return { name: 'login', query: redirectQuery(to.fullPath) }
    }

    if (to.meta.permission && !session.can(to.meta.permission)) {
      return { name: 'today' }
    }

    return true
  })
}

export function createAppRouter(history = createWebHashHistory(), { apiEnabled = API_ENABLED } = {}) {
  const router = createRouter({
    history,
    routes: buildRoutes(apiEnabled),
    scrollBehavior(to, from, savedPosition) {
      return savedPosition ?? { top: 0 }
    },
  })

  if (apiEnabled) installAuthGuard(router)

  return router
}
