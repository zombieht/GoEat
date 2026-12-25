import { LlmHttpError } from './http'

export type LlmDiscoveryErrorKey =
  | 'err.llmModelsAuthInvalid'
  | 'err.llmModelsRateLimited'
  | 'err.llmModelsTimeout'
  | 'err.llmModelsResponseInvalid'
  | 'err.llmModelsFailed'

export function llmDiscoveryErrorKey(error: unknown): LlmDiscoveryErrorKey {
  const code = error instanceof Error ? error.message : ''
  switch (code) {
    case 'LLM_AUTH_INVALID':
      return 'err.llmModelsAuthInvalid'
    case 'LLM_RATE_LIMITED':
      return 'err.llmModelsRateLimited'
    case 'LLM_TIMEOUT':
      return 'err.llmModelsTimeout'
    case 'LLM_RESPONSE_INVALID':
    case 'LLM_MODELS_INVALID':
      return 'err.llmModelsResponseInvalid'
    default:
      return 'err.llmModelsFailed'
  }
}

/** 为面向管理员的测试/拉取模型提示补充 HTTP 状态码与精简原因，便于排查配置问题。 */
export function formatLlmError(baseMessage: string, error: unknown): string {
  if (error instanceof LlmHttpError) {
    const parts: string[] = []
    if (error.status) parts.push(`HTTP ${error.status}`)
    if (error.detail) parts.push(error.detail)
    if (parts.length > 0) return `${baseMessage}（${parts.join('：')}）`
  }
  return baseMessage
}
