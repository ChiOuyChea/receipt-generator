// Only follow redirects to paths inside this app ("/settings/team"), never to other sites.
export function safeRedirect(value, fallback = '/') {
  const path = Array.isArray(value) ? value[0] : value
  return typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') ? path : fallback
}

// The login route's query for coming back to `fullPath` afterwards ("/" needs none).
export function redirectQuery(fullPath) {
  return fullPath && fullPath !== '/' ? { redirect: fullPath } : {}
}
