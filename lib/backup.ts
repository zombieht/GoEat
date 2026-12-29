import 'server-only'
import { lstat, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import type Database from 'better-sqlite3'
import { strToU8 } from 'fflate'
import { db } from '@/lib/db/client'
import { UPLOAD_DIR } from '@/lib/env'
import { streamArchive, type ArchiveEntry } from '@/lib/menu-archive'
import { APP_VERSION } from '@/lib/version'

export type BackupOptions = {
  sqlite?: Database.Database
  uploadDir?: string
  onFinished?: () => void
}

async function* walkUploads(
  dir: string,
  prefix = '',
): AsyncGenerator<{ archivePath: string; filePath: string }> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    // 跳过隐藏文件、临时导入目录、密钥文件及符号链接。
    if (entry.name.startsWith('.') || entry.name.endsWith('.secret')) continue
    if (!prefix && entry.name.toLowerCase() === 'imports') continue
    const full = join(dir, entry.name)
    const rel = prefix ? posix.join(prefix, entry.name) : entry.name
    let st
    try {
      st = await lstat(full)
    } catch {
      continue
    }
    if (st.isSymbolicLink()) continue
    if (st.isDirectory()) {
      yield* walkUploads(full, rel)
    } else if (st.isFile()) {
      yield { archivePath: posix.join('uploads', rel), filePath: full }
    }
  }
}

/**
 * 构建在线安全备份 ZIP 流：
 * - 通过 SQLite 在线 backup API 生成一致性单文件快照（无需停服）。
 * - 打包 uploads/ 下有效文件，严格排除 imports/ 临时目录与所有密钥文件。
 * - 无论下载完成、出错或中途取消，均保证删除临时目录并触发 onFinished。
 */
export function buildBackupArchive(options: BackupOptions = {}) {
  const sqlite = options.sqlite ?? db.$client
  const uploadDir = options.uploadDir ?? UPLOAD_DIR

  async function* entries(): AsyncGenerator<ArchiveEntry> {
    const dir = await mkdtemp(join(tmpdir(), 'goeat-backup-'))
    const snapshot = join(dir, 'app.db')
    try {
      await sqlite.backup(snapshot)
      const manifest = {
        app: 'goeat',
        version: APP_VERSION,
        createdAt: new Date().toISOString(),
        includesSecrets: false,
        files: {
          database: 'app.db',
          uploadsDir: 'uploads/',
        },
        note: 'Restoring requires keeping your existing *.secret files (or environment secrets) separately.',
      }
      yield {
        name: 'backup-manifest.json',
        data: strToU8(JSON.stringify(manifest, null, 2)),
      }
      yield {
        name: 'app.db',
        data: await readFile(snapshot),
      }
      for await (const file of walkUploads(uploadDir)) {
        try {
          yield {
            name: file.archivePath,
            data: await readFile(file.filePath),
          }
        } catch {
          // 备份期间被并发删除的图片直接跳过，避免中断整份备份。
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  const raw = streamArchive(entries())
  if (!options.onFinished) return raw

  const onFinished = options.onFinished
  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    onFinished()
  }

  const reader = raw.getReader()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (done) {
          finish()
          controller.close()
        } else if (value) {
          controller.enqueue(value)
        }
      } catch (err) {
        finish()
        controller.error(err)
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason)
      } finally {
        finish()
      }
    },
  })
}
