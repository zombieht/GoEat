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
