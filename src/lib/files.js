// "data:image/jpeg;base64,…" → File, for uploading an image that was kept as a data URL.
export function dataUrlToFile(dataUrl, name) {
  const [meta, base64] = dataUrl.split(',')
  const type = /data:([^;]+)/.exec(meta)?.[1] ?? 'image/jpeg'
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new File([bytes], name, { type })
}
