import 'server-only'
import {
  chatCompletionsUrl,
  usesModernOpenAiParams,
  type StoredLlmConfig,
} from './config'
import { LlmHttpError, requestLlmJson } from './http'
import { completionContent } from './json'

const MAX_LLM_RESPONSE = 256 * 1024

// 确认不支持 response_format 或旧版 max_tokens/temperature 参数的服务记在进程内，后续直接跳过重试
const g = globalThis as unknown as {
  __goeatNoJsonMode?: Set<string>
  __goeatModernTokenParam?: Set<string>
}
const noJsonMode = (g.__goeatNoJsonMode ??= new Set<string>())
const modernTokenParam = (g.__goeatModernTokenParam ??= new Set<string>())

function isLegacyParamError(error: unknown): boolean {
  if (!(error instanceof LlmHttpError) || error.status !== 400) return false
  const detail = error.detail ?? ''
  return /max_completion_tokens|max_tokens|temperature/i.test(detail)
}

export type ChatJsonOptions = {
  system: string
  user: string
  images?: string[]
  maxTokens: number
  timeoutMs: number
  temperature?: number
  /**
   * 请求 JSON 模式（response_format: json_object）。
   * 只有新功能显式开启。服务不支持时自动去掉重试。
   */
  jsonMode?: boolean
}

/**
 * 通用「要一个 JSON 对象」的对话调用（OpenAI 兼容 chat/completions）。
 * 返回模型正文，由调用方解析校验。
 */
export async function chatJson(
  config: StoredLlmConfig,
  options: ChatJsonOptions,
): Promise<string> {
  if (!config.enabled) throw new Error('LLM_NOT_CONFIGURED')
  const endpoint = new URL(chatCompletionsUrl(config.baseUrl))
  const target = `${endpoint.toString()}#${config.model}`

  // 参数降级和空正文重试共用一次调用的预算。
  const deadline = Date.now() + options.timeoutMs
  let attempted = false
  const send = async (jsonMode: boolean, modern: boolean) => {
    const tokenLimit = modern
      ? Math.max(options.maxTokens, 1024)
      : options.maxTokens
    const payload: Record<string, unknown> = {
      model: config.model,
      ...(modern
        ? { max_completion_tokens: tokenLimit }
        : {
            temperature: options.temperature ?? 0,
            max_tokens: tokenLimit,
          }),
      ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
      messages: [
        { role: 'system', content: options.system },
        {
          role: 'user',
          content: options.images?.length
            ? [
                { type: 'text', text: options.user },
                ...options.images.map((url) => ({
                  type: 'image_url',
                  image_url: { url },
                })),
              ]
            : options.user,
        },
      ],
    }
    const body = JSON.stringify(payload)
    const remaining = deadline - Date.now()
    if (remaining <= 0 || (attempted && remaining < 2000))
      throw new LlmHttpError('LLM_TIMEOUT')
    attempted = true
    const data = await requestLlmJson(endpoint, {
      apiKey: config.apiKey,
      allowPrivateNetwork: config.allowPrivateNetwork,
      maxResponseBytes: MAX_LLM_RESPONSE,
      timeoutMs: remaining,
      method: 'POST',
      body,
    })
    const content = completionContent(data)
    if (content === null) throw new Error('LLM_REQUEST_FAILED')
    return content
  }

  const call = async (jsonMode: boolean) => {
    const preferModern =
      modernTokenParam.has(target) || usesModernOpenAiParams(config.model)
    try {
      return await send(jsonMode, preferModern)
    } catch (error) {
      if (!preferModern && isLegacyParamError(error)) {
        const content = await send(jsonMode, true)
        modernTokenParam.add(target)
        return content
      }
      throw error
    }
  }

  if (!options.jsonMode || noJsonMode.has(target)) return call(false)

  let first: string
  try {
    first = await call(true)
  } catch (error) {
    const maybeUnsupported =
      error instanceof LlmHttpError &&
      (error.status === 400 || error.status === 422)
    if (!maybeUnsupported) throw error
    // 400/422 也可能是模型名、上下文长度等其他原因：去掉后真成功了，才认定是不支持 JSON 模式
    const content = await call(false)
    noJsonMode.add(target)
    return content
  }
  // 部分推理模型开了 JSON 模式会回空正文：不带参数再试一次
  return first.trim() ? first : call(false)
}
