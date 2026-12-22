// Shrinks a photo in the browser before upload (plan §3.4: slips ≤ 1600 px and ≤ 2 MB).
// Re-encoding also drops the photo's metadata (e.g. GPS location) before it leaves the phone.

const DEFAULT_MAX_SIDE = 1600
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024
const QUALITY_STEPS = [0.85, 0.75, 0.65]

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the image.'))), type, quality)
  })
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file, { imageOrientation: 'from-image' })
  }
  return null
}

// Resolves to a JPEG File within the limits. Where the browser can't decode images (old
// browsers, tests), a file already within the size limit is returned unchanged.
export async function shrinkImage(file, { maxSide = DEFAULT_MAX_SIDE, maxBytes = DEFAULT_MAX_BYTES, name } = {}) {
  const bitmap = await decode(file).catch(() => null)
  if (!bitmap) {
    if (file.size <= maxBytes) return file
    throw new Error('image-too-large')
  }

  let scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const outputName = name || `${(file.name || 'photo').replace(/\.[^.]+$/, '')}.jpg`

  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const context = canvas.getContext('2d')
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)

      for (const quality of QUALITY_STEPS) {
        const blob = await canvasToBlob(canvas, 'image/jpeg', quality)
        if (blob.size <= maxBytes) return new File([blob], outputName, { type: 'image/jpeg' })
      }
      scale *= 0.75
    }
  } finally {
    bitmap.close?.()
  }

  throw new Error('image-too-large')
}
