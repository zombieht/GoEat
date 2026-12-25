import 'server-only'
import { decryptApiKey, encryptApiKey } from './credentials'
import { getSettingsMap } from '@/lib/settings'
import {
  IMAGE_DEFAULTS,
  LLM_DEFAULTS,
  toPublicLlmConfig,
  type ModelKind,
  type LlmProvider,
  type StoredLlmConfig,
} from './config'

function providerFor(
  value: string | undefined,
  baseUrl: string | undefined,
  kind: ModelKind,
): LlmProvider {
  if (value === 'compatible') return value
  if (baseUrl) {
    const host = URL.canParse(baseUrl) ? new URL(baseUrl).hostname : ''
    if (host === 'generativelanguage.googleapis.com') return 'gemini'
    if (host === 'api.openai.com') return 'openai'
    if (host === 'api.deepseek.com' && kind === 'text') return 'deepseek'
    return 'compatible'
  }
  if (value === 'openai' || value === 'gemini') return value
  if (value === 'deepseek' && kind === 'image') return 'compatible'
  return kind === 'image' ? 'gemini' : 'deepseek'
}

export function readModelConfig(
  kind: ModelKind,
  values: ReadonlyMap<string, string> = getSettingsMap(),
) {
  const prefix = kind === 'image' ? 'llm.image.' : 'llm.'
  const get = (key: string) => values.get(prefix + key)
  const provider = providerFor(get('provider'), get('baseUrl'), kind)
  const defaults = LLM_DEFAULTS[provider]
  let apiKey = ''
  let keyUnavailable = false
  try {
    if (get('apiKey')) throw new Error('LLM_MIGRATION_REQUIRED')
    apiKey = decryptApiKey(
      kind,
      get('baseUrl') || '',
      get('encryptedApiKey') || '',
    )
  } catch {
    // 不发送无法验证的凭据，也不能把读取失败当成管理员主动清空。
    keyUnavailable = true
  }
  return {
    provider,
    baseUrl: get('baseUrl') || defaults.baseUrl,
    model:
      get('model') ||
      (kind === 'image' ? IMAGE_DEFAULTS[provider] : defaults.model),
    enabled: !keyUnavailable && get('enabled') === '1',
    apiKey,
    keyUnavailable,
    allowPrivateNetwork: get('allowPrivateNetwork') === '1',
    ...(kind === 'text' && {
      generateEnabled: get('generateEnabled') !== '0',
      visionEnabled: get('visionEnabled') === '1',
      recommendEnabled: get('recommendEnabled') !== '0',
    }),
  }
}

export function getStoredLlmConfig() {
  return readModelConfig('text')
}

export function getStoredImageConfig() {
  return readModelConfig('image')
}

export function getPublicLlmConfig(values: ReadonlyMap<string, string>) {
  return {
    text: toPublicLlmConfig(readModelConfig('text', values)),
    image: toPublicLlmConfig(readModelConfig('image', values)),
  }
}

export function modelSettings(
  kind: ModelKind,
  config: StoredLlmConfig,
): [string, string][] {
  const prefix = kind === 'image' ? 'llm.image.' : 'llm.'
  const entries: [string, string][] = [
    ['provider', config.provider],
    ['model', config.model],
    ['baseUrl', config.baseUrl],
    ['encryptedApiKey', encryptApiKey(kind, config.baseUrl, config.apiKey)],
    ['enabled', config.enabled ? '1' : '0'],
    ['allowPrivateNetwork', config.allowPrivateNetwork ? '1' : '0'],
  ]
  if (kind === 'text') {
    entries.push(
      ['generateEnabled', config.generateEnabled ? '1' : '0'],
      ['visionEnabled', config.visionEnabled ? '1' : '0'],
      ['recommendEnabled', config.recommendEnabled ? '1' : '0'],
    )
  }
  return entries.map(([key, value]) => [prefix + key, value])
}
