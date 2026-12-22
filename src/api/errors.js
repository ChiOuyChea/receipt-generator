// Helpers for failed API requests. No axios import here, so browser-only builds stay small.

export function isNetworkError(error) {
  return Boolean(error) && !error.response
}

// Laravel 422 → { field: 'first message' }, ready to show under each input.
export function fieldErrors(error) {
  const errors = error?.response?.data?.errors
  if (!errors) return {}
  return Object.fromEntries(Object.entries(errors).map(([field, messages]) => [field, messages[0]]))
}

// One readable sentence for a failed request.
export function errorMessage(error, t) {
  if (isNetworkError(error)) return t('errors.network')
  return error.response.data?.message || t('errors.unknown')
}
