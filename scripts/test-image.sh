#!/usr/bin/env bash
set -euo pipefail
image=${1:?需要本地镜像名称}

# 仅用最终镜像中的文件和依赖，按应用实际运行身份检查。
docker run --rm -i --user app \
  --mount "type=bind,src=$PWD/lib/catalog.json,dst=/tmp/catalog.json,readonly" \
  --entrypoint node "$image" - <<'JS'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const Database = require('better-sqlite3')
const sharp = require('sharp')

async function verify() {
  assert.notEqual(process.getuid(), 0)
  fs.accessSync('/app/docker-entrypoint.sh', fs.constants.X_OK)
  fs.accessSync('/app', fs.constants.W_OK)
  fs.accessSync('drizzle/meta/_journal.json', fs.constants.R_OK)
  assert.ok(fs.readdirSync('.next/static/chunks').length > 0)
  const platform = 'linux-' + process.arch
  assert.deepEqual(fs.readdirSync('node_modules/better-sqlite3/prebuilds')
    .filter(name => name.endsWith('.node')), [platform + '.node'])
  assert.deepEqual(fs.readdirSync('node_modules/@img')
    .filter(name => name.startsWith('sharp-')).sort(),
    ['sharp-libvips-' + platform, 'sharp-' + platform].sort())

  const db = new Database('/tmp/smoke.db')
  db.exec("CREATE TABLE test(value TEXT); INSERT INTO test VALUES('ok')")
  assert.equal(db.prepare('SELECT value FROM test').pluck().get(), 'ok')
  db.close()

  fs.accessSync('public/thumbnails/family.webp', fs.constants.R_OK)
  fs.accessSync('public/thumbnails/family-desktop.webp', fs.constants.R_OK)
  const catalog = require('/tmp/catalog.json')
  const dishes = catalog.filter(recipe => recipe.category !== 'tips')
  assert.ok(dishes.length >= 324)
  for (const { id, category } of catalog) {
    fs.accessSync('public/recipes/' + id + '.webp', fs.constants.R_OK)
    fs.accessSync('public/recipes/' + id + '-cover.webp', fs.constants.R_OK)
    const sizes = category === 'tips' ? ['poster'] : ['poster', '112', '384']
    for (const size of sizes) {
      fs.accessSync('public/thumbnails/' + id + '-' + size + '.webp', fs.constants.R_OK)
    }
  }
  const { info } = await sharp('public/recipes/' + dishes[0].id + '-cover.webp')
    .resize(32, 32).webp().toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.format, info.width, info.height], ['webp', 32, 32])
  console.log(platform, dishes.length, '道菜，SQLite 读写和 Sharp 转码通过')
}
verify().catch(error => { console.error(error); process.exitCode = 1 })
JS

# 输出本地镜像大小供参考，不设硬性红线。
docker image ls "$image" --format '镜像 {{.Repository}}:{{.Tag}} 本地占用 {{.Size}}'
