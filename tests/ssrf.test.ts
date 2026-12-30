import assert from 'node:assert/strict'
import test from 'node:test'
import {
  assertSafeRemoteUrl,
  isPublicIpAddress,
  selectPublicAddress,
} from '../lib/recipe/ssrf'
test('assertSafeRemoteUrl rejects unsafe schemes, credentials, and local hosts', () => {
  for (const value of [
    'file:///etc/passwd',
    'https://user:pass@example.com/a',
    'http://localhost/a',
    'http://api.internal/a',
    'http://127.0.0.1/a',
    'http://[::1]/a',
  ]) {
    assert.throws(() => assertSafeRemoteUrl(value), /UNSAFE_URL/, value)
  }
  assert.equal(
    assertSafeRemoteUrl('https://recipes.example/path').hostname,
    'recipes.example',
  )
})

test('isPublicIpAddress rejects local, private, link-local, carrier, and reserved ranges', () => {
  const rejected = [
    '0.0.0.0',
    '10.0.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.1.1',
    '172.16.0.1',
    '192.168.1.1',
    '192.0.2.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '::',
    '::1',
    'fc00::1',
    'fe80::1',
    '2001:db8::1',
    '::ffff:192.168.1.1',
  ]
  for (const address of rejected) {
    assert.equal(isPublicIpAddress(address), false, address)
  }
  assert.equal(isPublicIpAddress('8.8.8.8'), true)
  assert.equal(isPublicIpAddress('1.1.1.1'), true)
  assert.equal(isPublicIpAddress('2606:4700:4700::1111'), true)
})

test('DNS pinning rejects a hostname when any resolved address is non-public', () => {
  assert.throws(
    () =>
      selectPublicAddress([
        { address: '93.184.216.34', family: 4 },
        { address: '127.0.0.1', family: 4 },
      ]),
    /UNSAFE_URL/,
  )
  assert.deepEqual(
    selectPublicAddress([
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ]),
    { address: '93.184.216.34', family: 4 },
  )
})

test('assertSafeRemoteUrl blocks IPv4-compatible, NAT64 and site-local IPv6', () => {
  for (const value of [
    'http://[::127.0.0.1]/',
    'http://[64:ff9b::7f00:1]/',
    'http://[fec0::1]/',
  ]) {
    assert.throws(() => assertSafeRemoteUrl(value), /UNSAFE_URL/, value)
  }
})

test('图片请求限制默认端口，重定向禁止降级并共享总超时', async (t) => {
  const { createRequire, registerHooks } = await import('node:module')
  const { EventEmitter } = await import('node:events')
  const load = createRequire(import.meta.url)
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      return next(
        specifier === 'server-only'
          ? 'next/dist/compiled/server-only/empty.js'
          : specifier,
        context,
      )
    },
  })
  t.after(() => hooks.deregister())
  const signals: AbortSignal[] = []
  let location = 'http://8.8.8.8/image'
  t.mock.method(
    load('node:https'),
    'request',
    (
      url: URL,
      options: { signal: AbortSignal },
      respond: (res: object) => void,
    ) => {
      signals.push(options.signal)
      const request = new EventEmitter()
      return Object.assign(request, {
        end() {
          respond({ statusCode: 302, headers: { location }, destroy() {} })
        },
      })
    },
  )
  const { safeFetchResource } = load(
    '../lib/recipe/fetch',
  ) as typeof import('../lib/recipe/fetch')
  for (const url of ['https://8.8.8.8:8443', 'http://8.8.8.8:443']) {
    await assert.rejects(safeFetchResource(url), /UNSAFE_URL/)
  }
  assert.equal(signals.length, 0)
  await assert.rejects(safeFetchResource('https://8.8.8.8:443'), /UNSAFE_URL/)
  location = 'https://8.8.8.8:8080/image'
  await assert.rejects(safeFetchResource('https://8.8.8.8'), /UNSAFE_URL/)
  location = '/again'
  signals.length = 0
  await assert.rejects(
    safeFetchResource('https://8.8.8.8'),
    /TOO_MANY_REDIRECTS/,
  )
  assert.equal(signals.length, 6)
  assert.equal(new Set(signals).size, 1)
})
