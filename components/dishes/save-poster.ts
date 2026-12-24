// Rasterize a detached copy. Only the authenticated same-origin cover is embedded.
export async function savePoster(
  source: SVGSVGElement,
  name: string,
  height: number,
) {
  const clone = source.cloneNode(true) as SVGSVGElement
  clone.removeAttribute('class')
  const scale = Math.min(3, 15000 / height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(360 * scale)
  canvas.height = Math.round(height * scale)
  clone.setAttribute('width', String(canvas.width))
  clone.setAttribute('height', String(canvas.height))
  const image = clone.querySelector('image')
  if (image) {
    const res = await fetch(image.href.baseVal, { mode: 'same-origin' })
    if (!res.ok || !res.headers.get('content-type')?.startsWith('image/')) {
      throw new Error('Cover unavailable')
    }
    const blob = await res.blob()
    const encoded = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
    image.setAttribute('href', encoded)
  }
  const svg = new XMLSerializer().serializeToString(clone)
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    context.drawImage(img, 0, 0)
    const png = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) =>
        blob ? resolve(blob) : reject(new Error('PNG export failed')),
      )
    })
    const link = document.createElement('a')
    link.download = name.replace(/[\\/:*?"<>|]/g, '_') + '.png'
    link.href = URL.createObjectURL(png)
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  } finally {
    URL.revokeObjectURL(url)
  }
}
