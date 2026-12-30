import assert from 'node:assert/strict'
import { mkdtemp, mkdir, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { zipSync } from 'fflate'
import { withArchive } from '../lib/menu-archive'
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

test('ZIP 条目数包含被过滤的文件，超过 5000 即拒绝', async () => {
  const entries = Object.fromEntries(
    Array.from({ length: 5001 }, (_, i) => [String(i), new Uint8Array()]),
  )
  const zip = zipSync(entries, { level: 0 })
  await assert.rejects(
    withArchive(
      new Blob([new Uint8Array(zip)]),
      () => false,
      async () => null,
    ),
    { code: 'BAD_FILE' },
  )
})

test('压缩与直存条目均可读取，伪造解压长度返回文件错误', async () => {
  const data = Buffer.alloc(100_000, 1)
  const read = (zip: Buffer) =>
    withArchive(
      new Blob([new Uint8Array(zip)]),
      () => true,
      async (files) => files.get('a')!(),
    )
  for (const level of [0, 6] as const) {
    const zip = Buffer.from(zipSync({ a: data }, { level }))
    assert.deepEqual(await read(zip), data)
    if (level === 0) continue
    const central = zip.indexOf(Buffer.from([0x50, 0x4b, 1, 2]))
    zip.writeUInt32LE(1, central + 24)
    await assert.rejects(read(zip), { code: 'BAD_FILE' })
  }
})

test('ZIP 声明解压总量超过 300 MiB 时在消费文件前拒绝', async () => {
  const entries = Object.fromEntries(
    Array.from({ length: 21 }, (_, i) => [String(i), new Uint8Array([1])]),
  )
  const zip = Buffer.from(zipSync(entries))
  const signature = Buffer.from([0x50, 0x4b, 1, 2])
  for (
    let pos = zip.indexOf(signature);
    pos >= 0;
    pos = zip.indexOf(signature, pos + 4)
  ) {
    zip.writeUInt32LE(15 * 1024 * 1024, pos + 24)
  }
  await assert.rejects(
    withArchive(
      new Blob([new Uint8Array(zip)]),
      () => true,
      async () => assert.fail(),
    ),
    { code: 'TOO_LARGE' },
  )
})
