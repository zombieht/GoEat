import { readdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'

export async function cleanupExpiredImportFiles(
  uploadDir: string,
  maxAgeMs: number,
  now = Date.now(),
): Promise<void> {
  const dir = join(uploadDir, 'imports')
  const files = await readdir(dir).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  await Promise.all(
    files.map(async (file) => {
      const path = join(dir, file)
      try {
        const info = await stat(path)
        if (info.isFile() && now - info.mtimeMs > maxAgeMs) {
          await unlink(path)
        }
      } catch {
        // A file may already have been removed.
      }
    }),
  )
}
