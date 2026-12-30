import 'server-only'
import { createReadStream } from 'node:fs'
import { lstat, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import type Database from 'better-sqlite3'
import { strToU8, Zip, ZipPassThrough } from 'fflate'
import { db } from '@/lib/db/client'
import { UPLOAD_DIR } from '@/lib/env'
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

  async function* encode() {
    const chunks: Uint8Array[] = []
    const archive = new Zip((error, chunk) => {
      if (error) throw error
      chunks.push(chunk)
    })
    function add(name: string, data: Uint8Array) {
      const entry = new ZipPassThrough(name)
      archive.add(entry)
      entry.push(data, true)
    }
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
      add('backup-manifest.json', strToU8(JSON.stringify(manifest, null, 2)))
      yield* chunks.splice(0)

      // 消费者拉取下一块时才继续读取快照，限制慢连接占用的内存。
      const entry = new ZipPassThrough('app.db')
      archive.add(entry)
      for await (const chunk of createReadStream(snapshot, {
        highWaterMark: 64 * 1024,
      })) {
        entry.push(chunk)
        yield* chunks.splice(0)
      }
      entry.push(new Uint8Array(), true)
      yield* chunks.splice(0)
      for await (const file of walkUploads(uploadDir)) {
        const data = await readFile(file.filePath).catch(() => null)
        if (!data) continue
        add(file.archivePath, data)
        yield* chunks.splice(0)
      }
      archive.end()
      yield* chunks
    } finally {
      archive.terminate()
      await rm(dir, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  const source = encode()
  const raw = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = await source.next()
      if (chunk.done) controller.close()
      else controller.enqueue(chunk.value)
    },
    async cancel() {
      await source.return(undefined)
    },
  })
  return options.onFinished ? onStreamFinished(raw, options.onFinished) : raw
}

type ExportKind = 'backup' | 'menu'
const state = globalThis as typeof globalThis & {
  __goeatLeases?: Partial<Record<ExportKind, { expires: number }>>
}

/** 每类导出独占五分钟，过期连接结束时不能释放新连接的租约。 */
export function leasedExport(
  kind: ExportKind,
  build: () => ReadableStream<Uint8Array>,
) {
  const leases = (state.__goeatLeases ??= {})
  const now = Date.now()
  if ((leases[kind]?.expires ?? 0) > now) return null
  const lease = { expires: now + 300_000 }
  leases[kind] = lease
  function release() {
    if (leases[kind] === lease) delete leases[kind]
  }
  try {
    return onStreamFinished(build(), release)
  } catch (error) {
    release()
    throw error
  }
}

function onStreamFinished(
  raw: ReadableStream<Uint8Array>,
  onFinished: () => void,
) {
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
