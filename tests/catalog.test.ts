import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import recipes from '../lib/catalog.json'
import { installCatalog } from '../lib/db/catalog'

test('内置图文齐全，技巧不会进入饭局，二次启动不覆盖修改', () => {
  const dir = mkdtempSync(join(tmpdir(), 'goeat-'))
  const db = new Database(':memory:')
  try {
    migrate(drizzle(db), { migrationsFolder: join(process.cwd(), 'drizzle') })
    installCatalog(db, dir)
    assert.equal(recipes.length, 341)
    for (const recipe of recipes) {
      assert.ok(existsSync('public/recipes/' + recipe.id + '.webp'))
      assert.ok(recipe.instructions, recipe.name)
    }
    const rows = db.prepare('SELECT image_path FROM dishes').all() as {
      image_path: string
    }[]
    assert.equal(rows.length, 324)
    for (const row of rows) assert.ok(existsSync(join(dir, row.image_path)))
    db.prepare("DELETE FROM dishes WHERE name = '西红柿炒鸡蛋'").run()
    installCatalog(db, dir)
    assert.equal(db.prepare('SELECT count(*) FROM dishes').pluck().get(), 323)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
