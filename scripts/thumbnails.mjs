import { mkdir, readFile, stat } from 'node:fs/promises'
import sharp from 'sharp'

const output = 'public/thumbnails'
const scriptTime = (await stat(new URL(import.meta.url))).mtimeMs
await mkdir(output, { recursive: true })

async function thumbnail(source, name, width) {
  const target = output + '/' + name + '.webp'
  const existing = await stat(target).catch(() => null)
  if (
    existing?.size &&
    existing.mtimeMs >= Math.max(scriptTime, (await stat(source)).mtimeMs)
  )
    return
  await sharp(source)
    .resize({ width, withoutEnlargement: true })
    .webp({ quality: width === 1280 ? 76 : width === 768 ? 78 : 73 })
    .toFile(target)
}

await thumbnail('public/kitchen/family.webp', 'family', 768)
await thumbnail('public/kitchen/family.webp', 'family-desktop', 1280)
if (!process.argv.includes('--banner-only')) {
  const recipes = JSON.parse(await readFile('lib/catalog.json', 'utf8'))
  // 限制解码并发，避免构建过程中同时载入数百张长图。
  async function worker() {
    while (recipes.length) {
      const { id, category } = recipes.pop()
      const source = 'public/recipes/' + id
      await thumbnail(source + '.webp', id + '-poster', 384)
      if (category === 'tips') continue
      for (const size of [112, 384])
        await thumbnail(source + '-cover.webp', id + '-' + size, size)
    }
  }
  await Promise.all([worker(), worker()])
}
