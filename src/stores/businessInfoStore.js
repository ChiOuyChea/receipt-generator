import { defineStore } from 'pinia'
import defaultLogo from '@/assets/r1.jpg'
import { API_ENABLED } from '../config'
import { businessInfoLocal } from '../api/adapters/businessInfoLocal'
import { businessInfoApi } from '../api/adapters/businessInfoApi'
import { dataUrlToFile } from '../lib/files'

// Browser-only mode keeps shop info in this browser, as before. API mode saves it on the server
// (owner only) and keeps a local copy for instant first paint and offline use.
const repository = API_ENABLED ? businessInfoApi : businessInfoLocal

const LOGO_MAX_SIZE = 200

// Shrinks the chosen image to at most 200×200 and returns a JPEG data URL.
async function resizeLogo(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })

  const img = new Image()
  img.src = dataUrl
  await new Promise((resolve) => { img.onload = resolve })

  const canvas = document.createElement('canvas')
  let { width, height } = img
  if (width > LOGO_MAX_SIZE || height > LOGO_MAX_SIZE) {
    const ratio = Math.min(LOGO_MAX_SIZE / width, LOGO_MAX_SIZE / height)
    width = Math.round(width * ratio)
    height = Math.round(height * ratio)
  }
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0, width, height)
  return canvas.toDataURL('image/jpeg', 0.85)
}

export const useBusinessInfoStore = defineStore('businessInfo', {
  state: () => {
    const saved = repository.load()
    return {
      shopName: saved?.shopName ?? '',
      shopAddress: saved?.shopAddress ?? '',
      shopPhone: saved?.shopPhone ?? '',
      logoDataUrl: saved?.logoDataUrl ?? null,
      // Printed on receipts that include a warranty (plan-warranty.md W3). Saved info from before
      // warranties has none.
      warrantyTerms: saved?.warrantyTerms ?? '',
    }
  },

  getters: {
    effectiveLogoUrl: (state) => state.logoDataUrl || defaultLogo,
  },

  actions: {
    // Browser-only mode: updates immediately and returns nothing, as before.
    // API mode: updates immediately, saves on the server, and rolls back if that fails.
    updateInfo(partial) {
      const previous = { shopName: this.shopName, shopAddress: this.shopAddress, shopPhone: this.shopPhone, warrantyTerms: this.warrantyTerms }

      if ('shopName' in partial) this.shopName = partial.shopName
      if ('shopAddress' in partial) this.shopAddress = partial.shopAddress
      if ('shopPhone' in partial) this.shopPhone = partial.shopPhone
      if ('warrantyTerms' in partial) this.warrantyTerms = partial.warrantyTerms

      if (!API_ENABLED) return undefined

      return repository
        .update(partial)
        .then((info) => this.applyServer(info))
        .catch((error) => {
          Object.assign(this, previous)
          throw error
        })
    },

    async uploadLogo(file) {
      const dataUrl = await resizeLogo(file)

      if (!API_ENABLED) {
        this.logoDataUrl = dataUrl
        return
      }

      this.applyServer(await repository.uploadLogo(dataUrlToFile(dataUrl, 'logo.jpg')))
    },

    resetToDefaults() {
      if (!API_ENABLED) {
        this.shopName = ''
        this.shopAddress = ''
        this.shopPhone = ''
        this.logoDataUrl = null
        this.warrantyTerms = ''
        return undefined
      }

      return repository
        .update({ shopName: '', shopAddress: '', shopPhone: '', warrantyTerms: '' })
        .then(() => repository.deleteLogo())
        .then((info) => this.applyServer(info))
    },

    // API mode: pull the latest shop info (another device or staff member may have changed it).
    async refresh() {
      if (!API_ENABLED) return
      this.applyServer(await repository.fetch())
    },

    applyServer(info) {
      this.shopName = info.shopName
      this.shopAddress = info.shopAddress
      this.shopPhone = info.shopPhone
      this.logoDataUrl = info.logoDataUrl
      this.warrantyTerms = info.warrantyTerms ?? ''
    },

    _initPersistence() {
      this.$subscribe(() => {
        repository.save({
          shopName: this.shopName,
          shopAddress: this.shopAddress,
          shopPhone: this.shopPhone,
          logoDataUrl: this.logoDataUrl,
          warrantyTerms: this.warrantyTerms,
        })
      })
    },
  },
})
