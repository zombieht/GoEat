import type Database from 'better-sqlite3'
import { copyFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import recipes from '../catalog.json'

/** Install only once. Subsequent boots must respect edits, deletions and archives. */
export function installCatalog(sqlite: Database.Database, uploads: string) {
  const key = 'goeat.catalog.v1'
  const installed = sqlite.prepare('SELECT 1 FROM settings WHERE key = ?')
  if (installed.get(key)) return
  const insert = sqlite.prepare(
    'INSERT INTO dishes (id, name, tags, instructions, image_path, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  )
  mkdirSync(join(uploads, 'dishes'), { recursive: true })
  sqlite
    .transaction(() => {
      if (installed.get(key)) return
      const now = Math.floor(Date.now() / 1000)
      for (const [index, recipe] of recipes.entries()) {
        const { id, name, tag, instructions, category } = recipe
        if (category === 'tips') continue
        const cover = 'dishes/howtocook-' + id + '.webp'
        copyFileSync(
          join(process.cwd(), 'public/recipes', id + '-cover.webp'),
          join(uploads, cover),
        )
        const tags = name.startsWith('凉拌') ? [tag, '凉菜'] : [tag]
        insert.run(
          crypto.randomUUID(),
          name,
          JSON.stringify(tags),
          instructions,
          cover,
          now - index,
        )
      }
      sqlite
        .prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
        .run(key, '1')
    })
    .immediate()
}
