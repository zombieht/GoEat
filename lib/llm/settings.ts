import 'server-only'
import { getSettingsMap } from '@/lib/settings'
import {
  LLM_DEFAULTS,
  toPublicLlmConfig,
  type LlmProvider,
  type PublicLlmConfig,
  type StoredLlmConfig,
} from './config'

export const LLM_SETTING_KEYS = {
  provider: 'llm.provider',
  baseUrl: 'llm.baseUrl',
  model: 'llm.model',
  apiKey: 'llm.apiKey',
  enabled: 'llm.enabled',
  allowPrivateNetwork: 'llm.allowPrivateNetwork',
} as const

export function getStoredLlmConfig(
  map?: ReadonlyMap<string, string>,
): StoredLlmConfig {
  const values = map ?? getSettingsMap()
  const provider: LlmProvider =
    values.get(LLM_SETTING_KEYS.provider) === 'openai'
      ? 'openai'
      : 'deepseek'
  return {
    provider,
    baseUrl:
      values.get(LLM_SETTING_KEYS.baseUrl) || LLM_DEFAULTS[provider].baseUrl,
    model: values.get(LLM_SETTING_KEYS.model) || LLM_DEFAULTS[provider].model,
    apiKey: values.get(LLM_SETTING_KEYS.apiKey) || '',
    enabled: values.get(LLM_SETTING_KEYS.enabled) === '1',
    allowPrivateNetwork:
      values.get(LLM_SETTING_KEYS.allowPrivateNetwork) === '1',
  }
}

export function getPublicLlmConfig(
  map?: ReadonlyMap<string, string>,
): PublicLlmConfig {
  return toPublicLlmConfig(getStoredLlmConfig(map))
}
