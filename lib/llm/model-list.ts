import type { LlmProvider } from './config'

const MAX_DISCOVERED_MODELS = 200

export function modelsUrl(baseUrl: string): string {
  const url = new URL(baseUrl)
  let path = url.pathname.replace(/\/+$/, '')
  path = path.replace(/\/(chat\/completions|images\/generations)$/, '')
  if (!path.endsWith('/models')) {
    path = `${path}/models`
  }
  url.pathname = path || '/models'
  url.search = ''
  url.hash = ''
  return url.toString()
}

export function parseModelIds(
  value: unknown,
  limit = MAX_DISCOVERED_MODELS,
): string[] {
  if (
    typeof value !== 'object' ||
    value === null ||
    !Array.isArray((value as { data?: unknown }).data)
  ) {
    throw new Error('LLM_MODELS_INVALID')
  }
  const ids = [
    ...new Set(
      (value as { data: unknown[] }).data
        .map((item) =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as { id?: unknown }).id === 'string'
            ? (item as { id: string }).id.trim()
            : '',
        )
        .filter((id) => id.length > 0 && id.length <= 200),
    ),
  ]
    .sort()
    .slice(0, Math.max(0, Math.min(limit, MAX_DISCOVERED_MODELS)))
  if (ids.length === 0) throw new Error('LLM_MODELS_INVALID')
  return ids
}

export function chooseDiscoveredModel(
  models: readonly string[],
  currentModel: string,
  provider: LlmProvider,
): string {
  if (models.length === 0) return currentModel
  if (models.includes(currentModel)) return currentModel
  if (provider === 'deepseek' && models.includes('deepseek-chat')) {
    return 'deepseek-chat'
  }
  return models[0]
}

// Google 的模型目录同时包含生图、语音、向量等专用模型。
// 仅对官方接口筛选，保留代理服务自定义的模型 ID。
export function isSpecializedGeminiModel(id: string): boolean {
  return /(?:^|-)(?:nano-banana|image|tts|audio|embedding|live|transcribe|robotics|computer-use|decision)(?:-|$)/i.test(
    id,
  )
}

// OpenAI 模型目录包含生图、语音、向量、审核、视频、旧版补全和仅支持 Responses API 的专用模型。
// 仅对官方接口筛选，保留代理服务自定义的模型 ID。
export function isSpecializedOpenAiModel(id: string): boolean {
  return (
    /^(?:gpt-image-|dall-e-|text-embedding-|embedding-|tts-|whisper-|omni-moderation|text-moderation|babbage-|davinci-|curie|ada\b|text-|sora-|computer-use-|codex-)/i.test(
      id,
    ) ||
    /(?:^|-)(?:realtime|transcribe|tts|audio|moderation|embedding|codex|deep-research)(?:-|$)/i.test(
      id,
    )
  )
}

export function chatModelIds(endpoint: URL, ids: string[]): string[] {
  if (endpoint.hostname === 'api.openai.com') {
    const models = ids.filter((id) => !isSpecializedOpenAiModel(id))
    if (!models.length) throw new Error('LLM_MODELS_INVALID')
    return models
  }
  if (endpoint.hostname !== 'generativelanguage.googleapis.com') return ids
  const models = [
    ...new Set(ids.map((id) => id.replace(/^models\//, ''))),
  ].filter((id) => id.startsWith('gemini-') && !isSpecializedGeminiModel(id))
  if (!models.length) throw new Error('LLM_MODELS_INVALID')
  const preferred = 'gemini-flash-lite-latest'
  return models.includes(preferred)
    ? [preferred, ...models.filter((id) => id !== preferred)]
    : models
}

export function isGeminiImageModel(id: string) {
  return /(?:^|-)(?:nano-banana|image)(?:-|$)/i.test(id)
}

export function imageModelIds(endpoint: URL, ids: string[]) {
  const google = endpoint.hostname === 'generativelanguage.googleapis.com'
  const openai = endpoint.hostname === 'api.openai.com'
  if (!google && !openai) return ids
  const models = google
    ? [...new Set(ids.map((id) => id.replace(/^models\//, '')))].filter(
        (id) => id.startsWith('gemini-') && isGeminiImageModel(id),
      )
    : ids.filter((id) => /^(gpt-image-|dall-e-)/.test(id))
  if (!models.length) throw new Error('LLM_MODELS_INVALID')
  return models
}
