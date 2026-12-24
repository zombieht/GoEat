import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// 只识别代码块外的二级标题，保留正文中的小标题、列表和命令。
export function releaseNotes(markdown, tag) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) {
    throw new Error('需要正式版本标签，例如 v1.0.0')
  }

  const lines = markdown.split(/\r?\n/)
  let start = -1
  let end = lines.length
  let fence = null
  for (const [index, line] of lines.entries()) {
    if (fence) {
      if (fence.test(line)) fence = null
      continue
    }
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      fence = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`)
      continue
    }

    const heading = /^ {0,3}##\s+(.+)$/.exec(line)
    if (!heading) continue
    if (start !== -1 && end === lines.length) end = index
    if (heading[1].trim() !== tag) continue
    if (start !== -1) throw new Error(`重复的版本标题：## ${tag}`)
    start = index + 1
  }
  if (start === -1) throw new Error(`找不到版本标题：## ${tag}`)
  const notes = lines.slice(start, end).join('\n').trim()
  if (!notes) throw new Error(`${tag} 的更新说明为空`)
  return notes
}

export function validateReleaseVersion(tag, manifest, lock) {
  const version = manifest.version
  if (!version || tag !== 'v' + version || lock.version !== version ||
      lock.packages?.['']?.version !== version) {
    throw new Error('标签、package.json 和 package-lock.json 中的版本必须一致')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    validateReleaseVersion(
      process.argv[2],
      JSON.parse(readFileSync('package.json', 'utf8')),
      JSON.parse(readFileSync('package-lock.json', 'utf8')),
    )
    const changelog = readFileSync('CHANGELOG.md', 'utf8')
    console.log(releaseNotes(changelog, process.argv[2]))
  } catch (error) {
    console.error('发布校验失败：' + error.message)
    process.exitCode = 1
  }
}
