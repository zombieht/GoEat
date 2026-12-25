import assert from 'node:assert/strict'
import { mkdtemp, mkdir, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  cleanupExpiredImportFiles,
} from '../lib/recipe/import-image-files'

test('cleanupExpiredImportFiles removes expired files and preserves fresh files', async () => {
  const uploadDir = await mkdtemp(join(tmpdir(), 'goeat-import-'))
  const importsDir = join(uploadDir, 'imports')
  await mkdir(importsDir)
  const expired = join(importsDir, 'expired.webp')
  const fresh = join(importsDir, 'fresh.webp')
  await writeFile(expired, 'old')
  await writeFile(fresh, 'new')
  await utimes(expired, new Date(1_000), new Date(1_000))
  await utimes(fresh, new Date(9_000), new Date(9_000))

  await cleanupExpiredImportFiles(uploadDir, 5_000, 10_000)

  await assert.rejects(stat(expired))
  assert.equal((await stat(fresh)).isFile(), true)
})
