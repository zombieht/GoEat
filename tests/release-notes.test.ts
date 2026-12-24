import assert from 'node:assert/strict'
import test from 'node:test'
import { releaseNotes, validateReleaseVersion } from '../scripts/release-notes.mjs'

test('只提取完整匹配的版本，保留中文和 Markdown 格式', () => {
  const body = '### 手机端\n\n- 优化点菜\n- 改善加载'
  const markdown = [
    '# 更新日志',
    '## v0.3.10',
    '后续版本',
    '## v0.3.1',
    '',
    body,
    '',
    '## v0.3.0',
    '家庭同步',
  ].join('\r\n')
  assert.equal(releaseNotes(markdown, 'v0.3.1'), body)
  assert.equal(releaseNotes(markdown, 'v0.3.0'), '家庭同步')
})

test('示例代码中的二级标题不会切断正文或冒充真实版本', () => {
  const body = [
    '```md',
    '## v0.3.0',
    '```',
    '~~~~',
    '## v0.3.1',
    '~~~~',
    '升级说明',
  ].join('\n')
  const markdown = '## v0.3.1\n' + body
  assert.equal(releaseNotes(markdown, 'v0.3.1'), body)
  assert.throws(() => releaseNotes(markdown, 'v0.3.0'), /找不到/)
})

test('拒绝无效标签、缺失或重复的标题和空白正文', () => {
  const tag = 'v0.3.1'
  assert.throws(() => releaseNotes('', 'v0.3.1-rc.1'), /正式版本/)
  assert.throws(() => releaseNotes('## v0.3.10\n内容', tag), /找不到/)
  assert.throws(() => releaseNotes('## v0.3.1\n内容\n## v0.3.1', tag), /重复/)
  assert.throws(() => releaseNotes('## v0.3.1\n \n## v0.3.0\n内容', tag), /为空/)
})

test('发布标签、清单和锁文件中的两个项目版本必须一致', () => {
  const manifest = { version: '1.0.0' }
  const lock = { ...manifest, packages: { '': manifest } }
  const tag = 'v1.0.0'
  validateReleaseVersion(tag, manifest, lock)
  assert.throws(() => validateReleaseVersion('v1.0.1', manifest, lock))
  assert.throws(() => validateReleaseVersion(tag, manifest, { ...lock, version: '0.9.0' }))
  assert.throws(() => validateReleaseVersion(tag, manifest, { ...lock, packages: {} }))
})
