import { reactive, shallowRef } from 'vue'
import v1 from './v1'

// Agreement wording versions (plan §3.5, Phase 6). Version 1 is built in; later versions are
// published in the app and loaded from the server. An agreement always shows the version it was
// made with: an unknown version gives null ("Loading wording…"), never another version's text.

const TEMPLATES = reactive({ 1: v1 })

export const BUILT_IN_VERSION = 1
// Kept for existing imports: the built-in version.
export const LATEST_TEMPLATE_VERSION = BUILT_IN_VERSION

// The newest published version (updated once the server's list is loaded).
export const latestTemplateVersion = shallowRef(BUILT_IN_VERSION)

export function getTemplate(version) {
  return TEMPLATES[version ?? BUILT_IN_VERSION] ?? null
}

export function registerTemplate(version, content) {
  if (!version || version === BUILT_IN_VERSION || !content) return
  TEMPLATES[version] = { ...content, version }
}

let request = null

// Loads the published versions once (API mode). Resolves to the list, or [] when unavailable.
export function loadTemplates({ force = false } = {}) {
  if (force) request = null
  request ??= import('../../../api/endpoints')
    .then(({ templatesApi }) => templatesApi.list())
    .then(({ versions, latestVersion }) => {
      versions.forEach((item) => registerTemplate(item.version, item.content))
      latestTemplateVersion.value = Math.max(BUILT_IN_VERSION, latestVersion ?? BUILT_IN_VERSION)
      return versions
    })
    .catch(() => {
      request = null
      return []
    })
  return request
}
