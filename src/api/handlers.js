// App-wide reactions to "not signed in" (401) and "not allowed" (403), registered once at
// start-up (features/auth/setupAuth.js) and called by the HTTP client.
export const httpHandlers = {
  onUnauthorized: null,
  onForbidden: null,
}

export function setHttpHandlers(next) {
  Object.assign(httpHandlers, next)
}
