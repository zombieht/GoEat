import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import Database from 'better-sqlite3'
import { chatModelIds, imageModelIds, modelsUrl } from '../lib/llm/model-list'
import { generateCover } from '../lib/llm/cover'
import {
  buildLlmSettingUpdates,
  IMAGE_DEFAULTS,
  LLM_DEFAULTS,
} from '../lib/llm/config'

const migration = readFileSync(
  'drizzle/0010_separate_image_provider.sql',
  'utf8',
)
test('旧配置只在已选生图模型时复制连接信息，未启用的家庭不会自动开启生图', (t) => {
  for (const configured of [false, true]) {
    const sqlite = new Database(':memory:')
    t.after(() => sqlite.close())
    sqlite.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT)')
    const insert = sqlite.prepare(
      'INSERT INTO settings(key,value) VALUES (?,?)',
    )
    for (const [key, value] of Object.entries({
      enabled: '1',
      provider: 'openai',
      baseUrl: LLM_DEFAULTS.gemini.baseUrl,
      apiKey: 'old-key',
      allowPrivateNetwork: '1',
      model: 'gemini-flash-lite-latest',
      imageModel: configured ? 'gemini-nano-banana-3' : '',
      visionEnabled: '1',
      visionModel: configured ? '' : 'other',
    }))
      insert.run('llm.' + key, value)
    sqlite.exec(migration)
    const values = Object.fromEntries(
      sqlite
        .prepare('SELECT key,value FROM settings')
        .raw()
        .all() as string[][],
    )
    assert.equal(values['llm.visionEnabled'], configured ? '1' : '0')
    assert.equal(values['llm.apiKey'], 'old-key')
    assert.equal(
      values['llm.image.model'],
      configured ? 'gemini-nano-banana-3' : undefined,
    )
    for (const key of [
      'apiKey',
      'baseUrl',
      'allowPrivateNetwork',
      'provider',
      'enabled',
    ]) {
      assert.equal(
        values['llm.image.' + key],
        configured ? values['llm.' + key] : undefined,
      )
    }
  }
})

test('模型列表按用途过滤，代理服务保留自定义名称', () => {
  const google = new URL(modelsUrl(LLM_DEFAULTS.gemini.baseUrl))
  const ids = [
    'models/gemini-flash-lite-latest',
    'models/gemini-nano-banana-3',
    'models/gemini-3.1-flash-image',
    'models/gemini-embedding-001',
  ]
  assert.deepEqual(chatModelIds(google, ids), ['gemini-flash-lite-latest'])
  assert.deepEqual(imageModelIds(google, ids), [
    'gemini-nano-banana-3',
    'gemini-3.1-flash-image',
  ])
  assert.deepEqual(imageModelIds(new URL('https://my.example/v1'), ids), ids)
  const openai = new URL(
    modelsUrl('https://api.openai.com/v1/images/generations'),
  )
  assert.equal(openai.pathname, '/v1/models')
  assert.deepEqual(imageModelIds(openai, ['gpt-image-2', 'gpt-4o-mini']), [
    'gpt-image-2',
  ])
})

test('OpenAI 生图走独立的图片端点，不传聊天参数或 response_format', async () => {
  const current = {
    provider: 'openai' as const,
    baseUrl: '',
    model: '',
    apiKey: 'test-key',
    enabled: true,
    allowPrivateNetwork: false,
  }
  const config = buildLlmSettingUpdates(current, current, 'image')
  await generateCover(
    config,
    { name: '鸡蛋羹', description: null, tags: null, instructions: null },
    async (url, opts) => {
      assert.equal(
        url.toString(),
        'https://api.openai.com/v1/images/generations',
      )
      const body = JSON.parse(opts.body!)
      assert.equal(body.model, IMAGE_DEFAULTS.openai)
      assert.equal(body.response_format, undefined)
      assert.equal(body.messages, undefined)
      assert.equal(opts.apiKey, 'test-key')
      return { data: [{ b64_json: 'YWJj' }] }
    },
  )
})
