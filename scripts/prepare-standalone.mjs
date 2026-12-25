import { access, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// builder 和 runner 使用相同的 Debian glibc 平台。Node 的 x64 对应 Docker amd64。
export async function prepareStandalone(root, arch) {
  if (!['x64', 'arm64'].includes(arch)) {
    throw new Error(`不支持的镜像架构 ${arch}`)
  }
  const modules = join(root, 'node_modules')
  const prebuilds = join(modules, 'better-sqlite3', 'prebuilds')
  const img = join(modules, '@img')
  const sqlite = `linux-${arch}.node`
  const sharp = [`sharp-linux-${arch}`, `sharp-libvips-linux-${arch}`]

  // 依赖布局变化时中止构建，避免输出缺失原生模块的镜像。
  await access(join(root, 'server.js'))
  await access(join(prebuilds, sqlite))
  for (const name of sharp) await access(join(img, name))

  // Next.js 文件追踪可能只包含部分资源，runner 会单独复制完整目录。
  for (const name of ['public', 'drizzle', '.next/static']) {
    await rm(join(root, name), { recursive: true, force: true })
  }
  for (const name of await readdir(prebuilds)) {
    if (name.endsWith('.node') && name !== sqlite)
      await rm(join(prebuilds, name))
  }
  for (const name of await readdir(img)) {
    if (name.startsWith('sharp-') && !sharp.includes(name)) {
      await rm(join(img, name), { recursive: true })
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (
    process.platform !== 'linux' ||
    !process.report.getReport().header.glibcVersionRuntime
  ) {
    throw new Error('仅适用于 Linux glibc 镜像构建阶段')
  }
  prepareStandalone('.next/standalone', process.arch).catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
