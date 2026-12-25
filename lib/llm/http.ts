import * as http from 'node:http'
import * as https from 'node:https'
import { createPinnedLookup } from '@/lib/net/pinned-lookup'
import { assertSafeRemoteUrl } from '@/lib/recipe/ssrf'

export type LlmJsonRequestOptions = {
  apiKey: string
  allowPrivateNetwork: boolean
  maxResponseBytes: number
  timeoutMs: number
  method?: 'GET' | 'POST'
  body?: string
  googleInteractions?: boolean
}

const MAX_ERROR_BODY_BYTES = 4 * 1024

export class LlmHttpError extends Error {
  constructor(
    code: string,
    readonly status?: number,
    readonly detail?: string,
  ) {
    super(code)
    this.name = 'LlmHttpError'
  }
}

function extractErrorDetail(raw: string): string | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  let message = ''
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: string | { message?: unknown; code?: unknown }
      message?: unknown
    }
    if (typeof parsed.error === 'string') {
      message = parsed.error
    } else if (parsed.error && typeof parsed.error === 'object') {
      if (typeof parsed.error.message === 'string') {
        message = parsed.error.message
      } else if (typeof parsed.error.code === 'string') {
        message = parsed.error.code
      }
    } else if (typeof parsed.message === 'string') {
      message = parsed.message
    }
  } catch {
    // 非 JSON 错误页（如 HTML 网关错误页）不直接暴露整段标签
    if (!trimmed.startsWith('<')) message = trimmed
  }
  const cleaned = message
    .replace(/\s+/g, ' ')
    // 防止服务端把请求中的密钥原样反射到错误消息中
    .replace(/\b(?:sk|AIza)[A-Za-z0-9_-]{8,}\b/g, '[redacted]')
    .trim()
    .slice(0, 180)
  return cleaned || undefined
}

export function assertLlmEndpointUrl(
  input: string | URL,
  allowPrivateNetwork: boolean,
): URL {
  let url: URL
  try {
    url = input instanceof URL ? new URL(input) : new URL(input)
  } catch {
    throw new Error('LLM_UNSAFE_ENDPOINT')
  }

  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username ||
    url.password
  ) {
    throw new Error('LLM_UNSAFE_ENDPOINT')
  }
  if (!allowPrivateNetwork) {
    if (url.protocol !== 'https:') throw new Error('LLM_UNSAFE_ENDPOINT')
    try {
      return assertSafeRemoteUrl(url)
    } catch {
      throw new Error('LLM_UNSAFE_ENDPOINT')
    }
  }
  return url
}

function isJsonContentType(value: string | string[] | undefined): boolean {
  const contentType = String(Array.isArray(value) ? value[0] : value ?? '')
    .split(';')[0]
    .trim()
    .toLowerCase()
  return (
    contentType === 'application/json' ||
    /^application\/[a-z0-9.+-]+\+json$/.test(contentType)
  )
}

export async function requestLlmJson(
  input: URL,
  options: LlmJsonRequestOptions,
): Promise<unknown> {
  const endpoint = assertLlmEndpointUrl(input, options.allowPrivateNetwork)
  const lookup = await createPinnedLookup(endpoint, {
    allowPrivateNetwork: options.allowPrivateNetwork,
  })
  const transport = endpoint.protocol === 'https:' ? https : http
  const method = options.method ?? 'GET'
  const body = options.body ?? ''
  const headers: Record<string, string | number> = {
    Accept: 'application/json',
  }
  if (options.googleInteractions) {
    headers['x-goog-api-key'] = options.apiKey
    headers['Api-Revision'] = '2026-05-20'
  } else if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json'
    headers['Content-Length'] = Buffer.byteLength(body)
  }

  const raw = await new Promise<string>((resolve, reject) => {
    let settled = false
    const finish = (error?: Error, result?: string) => {
      if (settled) return
      settled = true
      clearTimeout(totalTimer)
      if (error) reject(error)
      else resolve(result ?? '')
    }
    const request = transport.request(
      endpoint,
      {
        method,
        agent: false,
        lookup,
        headers,
      },
      (response) => {
        const status = response.statusCode ?? 0
        if (status < 200 || status >= 300) {
          const errChunks: Buffer[] = []
          let errSize = 0
          const code =
            status === 401 || status === 403
              ? 'LLM_AUTH_INVALID'
              : status === 429
                ? 'LLM_RATE_LIMITED'
                : 'LLM_REQUEST_FAILED'
          response.on('data', (chunk: Buffer) => {
            if (errSize >= MAX_ERROR_BODY_BYTES) return
            const remaining = MAX_ERROR_BODY_BYTES - errSize
            const slice =
              chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
            errChunks.push(slice)
            errSize += slice.length
          })
          response.on('end', () => {
            const detail = extractErrorDetail(
              Buffer.concat(errChunks, errSize).toString('utf8'),
            )
            finish(new LlmHttpError(code, status, detail))
          })
          response.on('error', () => finish(new LlmHttpError(code, status)))
          return
        }
        if (!isJsonContentType(response.headers['content-type'])) {
          response.resume()
          return finish(new LlmHttpError('LLM_RESPONSE_INVALID', status))
        }

        const declaredLength = Number(response.headers['content-length'])
        if (
          Number.isFinite(declaredLength) &&
          declaredLength > options.maxResponseBytes
        ) {
          response.resume()
          return finish(new LlmHttpError('LLM_RESPONSE_TOO_LARGE', status))
        }

        const chunks: Buffer[] = []
        let size = 0
        response.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > options.maxResponseBytes) {
            response.destroy(
              new LlmHttpError('LLM_RESPONSE_TOO_LARGE', status),
            )
            return
          }
          chunks.push(chunk)
        })
        response.on('end', () =>
          finish(undefined, Buffer.concat(chunks, size).toString('utf8')),
        )
        response.on('error', (error) => finish(error))
      },
    )
    request.on('error', (error) =>
      finish(
        error.message.startsWith('LLM_')
          ? error
          : new LlmHttpError('LLM_CONNECTION_FAILED'),
      ),
    )
    request.setTimeout(options.timeoutMs, () =>
      request.destroy(new LlmHttpError('LLM_TIMEOUT')),
    )
    const totalTimer = setTimeout(
      () => request.destroy(new LlmHttpError('LLM_TIMEOUT')),
      options.timeoutMs,
    )
    request.end(method === 'POST' ? body : undefined)
  })

  try {
    return JSON.parse(raw)
  } catch {
    throw new LlmHttpError('LLM_RESPONSE_INVALID')
  }
}
