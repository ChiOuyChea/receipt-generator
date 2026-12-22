import { setHttpHandlers } from '../../api/handlers'
import { i18n } from '../../i18n'
import { redirectQuery } from '../../router/redirect'
import { showToast } from '../../composables/useToast'
import { useSessionStore } from '../../stores/sessionStore'

// API mode only: what happens app-wide when the server says "not signed in" or "not allowed".
export function setupAuth({ router, pinia }) {
  const { t } = i18n.global
  const session = useSessionStore(pinia)

  setHttpHandlers({
    onUnauthorized(error) {
      const wasSignedIn = session.isAuthenticated
      session.markSignedOut()

      const current = router.currentRoute.value
      if (current.name !== 'login') {
        router.push({ name: 'login', query: redirectQuery(current.fullPath) })
      }

      if (wasSignedIn) {
        // e.g. "This account has been deactivated…", or the generic session-ended message.
        const serverMessage = error.response?.data?.message
        showToast({
          type: 'info',
          title: t('auth.signedOutTitle'),
          description: serverMessage && serverMessage !== 'Unauthenticated.' ? serverMessage : t('auth.signedOutDescription'),
        })
      }
    },

    onForbidden() {
      showToast({ type: 'error', title: t('errors.forbiddenTitle'), description: t('errors.forbiddenDescription') })
    },
  })
}
