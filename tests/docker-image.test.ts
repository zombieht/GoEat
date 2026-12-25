import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { prepareStandalone } from '../scripts/prepare-standalone.mjs'

const prebuilds = 'node_modules/better-sqlite3/prebuilds'
const img = 'node_modules/@img'
const duplicated = ['public', 'drizzle', '.next/static']

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'goeat-standalone-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const files = [
    'server.js',
    '.next/server/app.js',
    ...duplicated.map((dir) => dir + '/file'),
    img + '/colour/index.js',
    prebuilds + '/README',
    ...[
      'linux-x64',
      'linux-arm64',
      'linuxmusl-x64',
      'linuxmusl-arm64',
      'darwin-arm64',
      'win32-x64',
    ].flatMap((platform) => [
      prebuilds + '/' + platform + '.node',
      img + '/sharp-' + platform + '/binding.node',
      img + '/sharp-libvips-' + platform + '/lib.so',
    ]),
  ]
  for (const name of files) {
    const path = join(root, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, 'fixture')
  }
  return root
}

for (const arch of ['x64', 'arm64']) {
  test(
    '镜像裁剪只保留目标平台的 SQLite 和 Sharp，保留服务端文件及共享依赖 ' +
      arch,
    async (t) => {
      const root = await fixture(t)
      await prepareStandalone(root, arch)
      await prepareStandalone(root, arch)
      for (const dir of duplicated)
        assert.equal(existsSync(join(root, dir)), false)
      assert.ok(existsSync(join(root, '.next/server/app.js')))
      assert.deepEqual((await readdir(join(root, prebuilds))).sort(), [
        'README',
        'linux-' + arch + '.node',
      ])
      assert.deepEqual((await readdir(join(root, img))).sort(), [
        'colour',
        'sharp-libvips-linux-' + arch,
        'sharp-linux-' + arch,
      ])
    },
  )
}

test('未知架构或缺少当前平台模块时中止构建，保留原文件', async (t) => {
  const root = await fixture(t)
  await assert.rejects(prepareStandalone(root, 'amd64'), /不支持/)
  for (const file of [
    prebuilds + '/linux-x64.node',
    img + '/sharp-linux-arm64',
  ]) {
    await rm(join(root, file), { recursive: true })
    await assert.rejects(
      prepareStandalone(root, file.endsWith('.node') ? 'x64' : 'arm64'),
      /ENOENT/,
    )
  }
  assert.ok(existsSync(join(root, 'public/file')))
})
