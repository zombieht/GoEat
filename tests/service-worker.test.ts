import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const source = readFileSync('public/sw.js', 'utf8')
const origin = 'https://goeat.test'

test('安装时缓存离线资源后才跳过等待', async () => {
  const steps: string[] = []
  let installation: Promise<void> | undefined
  runInNewContext(source, {
    caches: {
      open: async () => ({
        async addAll(paths: string[]) {
          assert.ok(paths.includes('/offline.html'))
          assert.ok(paths.includes('/icon-192.png?v=b1'))
          assert.ok(paths.includes('/icon-512.png?v=b1'))
          steps.push('cached')
        },
      }),
    },
    self: {
      async skipWaiting() {
        steps.push('skipWaiting')
      },
      addEventListener(
        type: string,
        callback: (event: Pick<FetchEvent, 'waitUntil'>) => void,
      ) {
        if (type === 'install') {
          callback({
            waitUntil(value) {
              installation = value
            },
          })
        }
      },
    },
  })
  assert.ok(installation)
  await installation
  assert.deepEqual(steps, ['cached', 'skipWaiting'])
})

type FetchEvent = {
  request: Request
  respondWith: (response: Promise<Response>) => void
  waitUntil: (write: Promise<void>) => void
}

function worker(put: (request: Request) => Promise<void>) {
  let fetchHandler: (event: FetchEvent) => void
  const entries = new Set<Request>()
  let scans = 0
  const cache = {
    match: async (request: Request) =>
      request.url.includes('/icon-') ? new Response('cached') : undefined,
    async put(request: Request) {
      await put(request)
      entries.add(request)
    },
    async keys() {
      scans++
      return [...entries]
    },
    delete: async (request: Request) => entries.delete(request),
  }
  runInNewContext(source, {
    URL,
    setTimeout,
    caches: { open: async () => cache },
    fetch: async () => new Response('image', { headers: { 'Content-Type': 'image/webp' } }),
    self: {
      location: { origin },
      addEventListener(type: string, callback: typeof fetchHandler) {
        if (type === 'fetch') fetchHandler = callback
      },
    },
  })
  function load(path: string) {
    let response: Promise<Response> | undefined
    let write: Promise<void> | undefined
    fetchHandler({
      request: new Request(origin + path),
      respondWith(value) { response = value },
      waitUntil(value) { write = value },
    })
    return { response, write }
  }
  return { load, entries, scans: () => scans }
}

test('图片响应不等待缓存写入，写入失败仍能显示', { timeout: 2000 }, async () => {
  let reject!: () => void
  const pending = new Promise<void>((_, fail) => { reject = fail })
  const { load } = worker(() => pending)
  const { response, write } = load('/recipes/0123456789abcdef.webp')
  assert.equal(await (await response)?.text(), 'image')
  reject()
  await write
})

test('并发请求批量清理，独立限制图解和缩略图，不缓存家庭请求', async () => {
  const { load, entries, scans } = worker(async () => {})
  for (const path of ['/api/uploads/a.webp', '/home', '/recipes/0123456789abcdef.webp?v=1']) {
    assert.equal(load(path).response, undefined)
  }
  const writes = []
  for (let i = 0; i < 100; i++) {
    const id = String(i).padStart(16, '0')
    writes.push(load('/thumbnails/' + id + '-384.webp').write)
    if (i < 15) writes.push(load('/recipes/' + id + '.webp').write)
  }
  await Promise.all(writes)
  assert.equal(scans(), 1)
  assert.equal(entries.size, 108)
  assert.equal([...entries].filter((req) => req.url.includes('/recipes/')).length, 12)
})

test('仅精确命中清单图标版本', async () => {
  const { load } = worker(async () => {})
  for (const size of [192, 512]) {
    const path = `/icon-${size}.png`
    assert.equal(await (await load(path + '?v=b1').response)?.text(), 'cached')
    assert.equal(load(path).response, undefined)
    assert.equal(load(path + '?v=b1&x=1').response, undefined)
  }
})
