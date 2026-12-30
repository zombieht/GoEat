import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { after, before, beforeEach, test } from 'node:test'
import sharp from 'sharp'

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'server-only')
      return next('next/dist/compiled/server-only/empty.js', context)
    if (
      [
        '@/lib/auth/user',
        '@/lib/i18n/server',
        '@/lib/llm/settings',
        '@/lib/llm/client',
      ].includes(specifier)
    )
      return { shortCircuit: true, url: import.meta.url }
    return next(specifier, context)
  },
})
const config = { enabled: true, visionEnabled: true, generateEnabled: true }
export const getStoredLlmConfig = () => config
export const getStoredImageConfig = () => ({ enabled: false })
export const getCurrentUser = async () => ({ id: 'u' })
export const getT = async () => (key: string) => key
export const getLocale = async () => 'zh'

type RequestOptions = { images?: string[]; jsonMode?: boolean }
const requests: RequestOptions[] = []
let pending: Promise<void> | undefined
export async function chatJson(_: unknown, request: RequestOptions) {
  requests.push(request)
  await pending
  return JSON.stringify({
    name: '煎蛋',
    ingredients: [{ name: '鸡蛋' }],
    steps: ['煎熟'],
  })
}

let actions: typeof import('../lib/actions/recipe-generate')
let prepare: typeof import('../lib/images-vision').prepareVisionImage
before(async () => {
  actions = await import('../lib/actions/recipe-generate')
  prepare = (await import('../lib/images-vision')).prepareVisionImage
})
beforeEach(() => {
  config.enabled = config.visionEnabled = config.generateEnabled = true
  requests.length = 0
  pending = undefined
})
after(() => hooks.deregister())

function form(mode = 'name') {
  const data = new FormData()
  data.set('mode', mode)
  data.set('name', '煎蛋')
  data.set('people', '2')
  data.set('preferences', '')
  data.set('complete', '0')
  return data
}

test('总开关与菜名、识图开关分别限制请求', async () => {
  for (const [key, mode] of [
    ['enabled', 'name'],
    ['generateEnabled', 'name'],
    ['visionEnabled', 'image'],
  ] as const) {
    config[key] = false
    assert.deepEqual(await actions.generateRecipe(form(mode)), {
      ok: false,
      error: 'dishform.disabled',
    })
    config[key] = true
  }
  assert.equal(requests.length, 0)
})

test('同一成员生成期间拒绝重复请求，模型失败后释放锁', async () => {
  const gate = Promise.withResolvers<void>()
  pending = gate.promise
  const first = actions.generateRecipe(form())
  assert.deepEqual(await actions.generateRecipe(form()), {
    ok: false,
    error: 'dishform.busy',
  })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].jsonMode, true)
  gate.reject(new Error('模型超时'))
  assert.deepEqual(await first, { ok: false, error: 'dishform.failed' })
  pending = undefined
  assert.equal((await actions.generateRecipe(form())).ok, true)
})

function picture(width: number, height: number) {
  return sharp({ create: { width, height, channels: 3, background: 'white' } })
}

test('识图按方向旋转、等比缩放并以 JPEG 和 JSON 模式请求', async () => {
  const data = form('image')
  const png = await picture(4096, 512)
    .withMetadata({ orientation: 6 })
    .png()
    .toBuffer()
  data.append('images', new File([new Uint8Array(png)], 'test.png'))
  assert.equal((await actions.generateRecipe(data)).ok, true)
  assert.equal(requests[0].jsonMode, true)
  const url = requests[0].images![0]
  assert.match(url, /^data:image\/jpeg;base64,/)
  const meta = await sharp(Buffer.from(url.split(',')[1], 'base64')).metadata()
  assert.deepEqual([meta.format, meta.width, meta.height], ['jpeg', 256, 2048])
})

test('识图拒绝伪装格式和超过 1600 万像素的图片，失败时不调用模型', async () => {
  const gif = await picture(10, 10).gif().toBuffer()
  const file = new File([new Uint8Array(gif)], 'fake.jpg', {
    type: 'image/jpeg',
  })
  await assert.rejects(prepare(file), /INVALID_FORMAT/)
  const data = form('image')
  data.append('images', file)
  assert.deepEqual(await actions.generateRecipe(data), {
    ok: false,
    error: 'dishform.invalidImages',
  })
  const large = await picture(4001, 4000).jpeg().toBuffer()
  await assert.rejects(
    prepare(new File([new Uint8Array(large)], 'large.jpg')),
    /pixel limit/i,
  )
  assert.equal(requests.length, 0)
})
