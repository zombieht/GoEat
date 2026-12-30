import { coverFailure } from '../lib/services/cover-queue'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { decodeCover, generateCover } from '../lib/llm/cover'
import type { StoredLlmConfig } from '../lib/llm/config'

const config: StoredLlmConfig = {
  provider: 'openai',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  apiKey: 'test',
  model: 'models/gemini-nano-banana-3',
  enabled: true,
  allowPrivateNetwork: false,
}
const dish = {
  name: '红烧肉',
  description: '家常做法',
  tags: ['荤菜'],
  instructions: '五花肉切块。',
}

test('官方 Nano Banana 使用内置封面作参考，仅读取模型输出图片', async () => {
  const sample = await readFile('public/recipes/6dea6bca4a3b7848-cover.webp')
  const buffer = await generateCover(
    config,
    dish,
    async (endpoint, options) => {
      assert.equal(
        endpoint.toString(),
        'https://generativelanguage.googleapis.com/v1beta/interactions',
      )
      assert.equal(options.googleInteractions, true)
      const body = JSON.parse(options.body!)
      assert.equal(body.model, 'gemini-nano-banana-3')
      assert.equal(body.store, false)
      assert.equal(body.response_format.aspect_ratio, '4:3')
      assert.match(body.input[0].text, /红烧肉/)
      assert.match(body.input[0].text, /五花肉切块/)
      assert.equal(body.input[1].data, sample.toString('base64'))
      return {
        steps: [
          { type: 'user_input', content: body.input },
          { type: 'model_output', content: [{ type: 'image', data: 'YWJj' }] },
        ],
      }
    },
  )
  assert.equal(buffer.toString(), 'abc')
})

test('无生图配置或关闭 AI 时不发请求', async () => {
  for (const options of [{ enabled: false }, { model: '  ' }]) {
    await assert.rejects(
      generateCover({ ...config, ...options }, dish, async () => assert.fail()),
      /COVER_DISABLED/,
    )
  }
})

test('不将用户输入或远端 URL 当作生成结果', () => {
  assert.throws(
    () =>
      decodeCover({
        steps: [
          { type: 'user_input', content: [{ type: 'image', data: 'YWJj' }] },
        ],
      }),
    /COVER_MISSING/,
  )
  assert.throws(
    () => decodeCover({ data: [{ url: 'https://example.com/cover' }] }),
    /COVER_MISSING/,
  )
})

test('错误结构、拒画和损坏的编码不再发起生图', () => {
  for (const result of [
    { steps: 42 },
    { data: [] },
    { data: [{ b64_json: 'bad!' }] },
  ]) {
    assert.throws(
      () => decodeCover(result),
      (error) => !coverFailure(error).retry,
    )
  }
})
