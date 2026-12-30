import { readFile, realpath } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { UPLOAD_DIR } from '@/lib/env'

const TYPES: Record<string, string> = {
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ path: string[] }> },
) {
  const { path } = await params
  const rel = path.join('/')
  const root = resolve(UPLOAD_DIR) + sep
  const resolved = resolve(UPLOAD_DIR, rel)
  // 按解析后的目录边界检查，避免同名前缀的相邻目录和临时导入文件被访问。
  if (
    !resolved.startsWith(root) ||
    resolved.slice(root.length).split(sep, 1)[0].toLowerCase() === 'imports'
  ) {
    return new Response('Not found', { status: 404 })
  }
  try {
    const base = (await realpath(UPLOAD_DIR)) + sep
    const file = await realpath(resolved)
    if (
      !file.startsWith(base) ||
      file.slice(base.length).split(sep, 1)[0].toLowerCase() === 'imports'
    )
      return new Response('Not found', { status: 404 })
    const data = await readFile(file)
    const type =
      TYPES[extname(resolved).toLowerCase()] || 'application/octet-stream'
    return new Response(new Uint8Array(data), {
      headers: {
        'Content-Type': type,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    })
  } catch {
    return new Response('Not found', { status: 404 })
  }
}
