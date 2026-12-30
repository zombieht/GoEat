import 'server-only'
import * as http from 'node:http'
import * as https from 'node:https'
import { createPinnedLookup } from '@/lib/net/pinned-lookup'
import { assertSafeRemoteUrl } from './ssrf'

export { createPinnedLookup } from '@/lib/net/pinned-lookup'

export type RemoteResource = {
  body: Buffer
  contentType: string
  finalUrl: string
}

const LIMITS = {
  bytes: 5 * 1024 * 1024,
  contentTypes: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/avif',
  ],
}

const REDIRECTS = new Set([301, 302, 303, 307, 308])
const MAX_REDIRECTS = 5
const REQUEST_TIMEOUT_MS = 10_000

function headerValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '')
}

async function requestOnce(
  url: URL,
  signal: AbortSignal,
): Promise<{ redirect: URL } | { body: Buffer; contentType: string }> {
  // URL 会自动去掉对应协议的默认端口。
  if (url.port) throw new Error('UNSAFE_URL')
  const lookupFn = await createPinnedLookup(url)
  signal.throwIfAborted()
  const transport = url.protocol === 'https:' ? https : http
  const { bytes, contentTypes } = LIMITS

  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (
      error?: Error,
      result?: { redirect: URL } | { body: Buffer; contentType: string },
    ) => {
      if (settled) return
      settled = true
      if (error) reject(error)
      else resolve(result!)
    }

    const request = transport.request(
      url,
      {
        method: 'GET',
        agent: false,
        signal,
        lookup: lookupFn,
        headers: {
          Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif',
          'Accept-Encoding': 'identity',
          'User-Agent': 'GoEat Image Fetcher/1.0',
        },
      },
      (response) => {
        const status = response.statusCode ?? 0
        if (REDIRECTS.has(status)) {
          const location = headerValue(response.headers.location)
          response.destroy()
          if (!location) return finish(new Error('BAD_REDIRECT'))
          try {
            return finish(undefined, { redirect: new URL(location, url) })
          } catch {
            return finish(new Error('BAD_REDIRECT'))
          }
        }
        if (status < 200 || status >= 300) {
          response.destroy()
          return finish(new Error('REMOTE_STATUS'))
        }

        const encoding = headerValue(response.headers['content-encoding'])
          .split(';')[0]
          .trim()
          .toLowerCase()
        if (encoding && encoding !== 'identity') {
          response.destroy()
          return finish(new Error('UNSUPPORTED_ENCODING'))
        }

        const contentType = headerValue(response.headers['content-type'])
          .split(';')[0]
          .trim()
          .toLowerCase()
        if (!contentTypes.includes(contentType)) {
          response.destroy()
          return finish(new Error('UNSUPPORTED_CONTENT_TYPE'))
        }
        const declaredLength = Number(
          headerValue(response.headers['content-length']),
        )
        if (Number.isFinite(declaredLength) && declaredLength > bytes) {
          response.destroy()
          return finish(new Error('REMOTE_BODY_TOO_LARGE'))
        }

        const chunks: Buffer[] = []
        let size = 0
        response.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > bytes) {
            response.destroy(new Error('REMOTE_BODY_TOO_LARGE'))
            return
          }
          chunks.push(chunk)
        })
        response.on('end', () =>
          finish(undefined, {
            body: Buffer.concat(chunks, size),
            contentType,
          }),
        )
        response.on('error', (error) => finish(error))
      },
    )
    request.on('error', (error) => finish(error))
    request.end()
  })
}

export async function safeFetchResource(
  input: string | URL,
): Promise<RemoteResource> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout>
  // DNS 解析本身不可取消；超时后即使解析返回也不能再发起连接。
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error('REMOTE_TIMEOUT')
      reject(error)
      controller.abort(error)
    }, REQUEST_TIMEOUT_MS)
  })
  try {
    return await Promise.race([
      followRedirects(input, controller.signal),
      timeout,
    ])
  } finally {
    clearTimeout(timer!)
  }
}

async function followRedirects(
  input: string | URL,
  signal: AbortSignal,
): Promise<RemoteResource> {
  let url = assertSafeRemoteUrl(input)
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const response = await requestOnce(url, signal)
    if ('redirect' in response) {
      if (redirects === MAX_REDIRECTS) throw new Error('TOO_MANY_REDIRECTS')
      if (url.protocol === 'https:' && response.redirect.protocol === 'http:') {
        throw new Error('UNSAFE_URL')
      }
      url = assertSafeRemoteUrl(response.redirect)
      continue
    }
    return {
      ...response,
      finalUrl: url.toString(),
    }
  }
  throw new Error('TOO_MANY_REDIRECTS')
}
