import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import http from 'node:http'
import { fetchPublicBuffer, isPublicAddress, resolvePublicUrl, SafeFetchError } from './safe-fetch'

function fakeRequest(handler: (url: URL, options: Record<string, unknown>, respond: (status: number, headers?: Record<string, string>, body?: Buffer) => void, req: EventEmitter & { destroy(error?: Error): void }) => void) {
  return ((url: URL, options: Record<string, unknown>, callback: (response: PassThrough & { statusCode?: number; headers: Record<string, string> }) => void) => {
    const req = new EventEmitter() as EventEmitter & {
      setTimeout(ms: number, callback: () => void): void
      destroy(error?: Error): void
      end(): void
    }
    let timeout: (() => void) | null = null
    req.setTimeout = (_ms, callback) => { timeout = callback }
    req.destroy = (error) => { if (error) queueMicrotask(() => req.emit('error', error)) }
    req.end = () => handler(url, options, (status, headers = {}, body = Buffer.alloc(0)) => {
      const response = new PassThrough() as PassThrough & { statusCode?: number; headers: Record<string, string> }
      response.statusCode = status
      response.headers = headers
      callback(response)
      response.end(body)
    }, req)
    Object.defineProperty(req, 'triggerTimeout', { value: () => timeout?.() })
    return req
  }) as unknown as typeof http.request
}

describe('safe outbound fetch boundary', () => {
  it('rejects loopback, private, link-local, mapped and metadata addresses', () => {
    for (const ip of ['127.0.0.1', '10.0.0.8', '172.16.1.2', '192.168.1.1', '169.254.169.254', '198.51.100.3', '203.0.113.8', '::1', 'fd00::1', '2002:7f00:1::', '::ffff:127.0.0.1']) {
      assert.equal(isPublicAddress(ip), false, ip)
    }
    for (const ip of ['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111']) {
      assert.equal(isPublicAddress(ip), true, ip)
    }
  })

  it('blocks direct private URLs and DNS answers containing any private address', async () => {
    await assert.rejects(resolvePublicUrl('http://127.0.0.1/admin'), (error: unknown) =>
      error instanceof SafeFetchError && error.code === 'blocked_address')
    const fakeLookup = (async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ]) as unknown as typeof import('node:dns/promises').lookup
    await assert.rejects(resolvePublicUrl('https://example.test/media', fakeLookup), (error: unknown) =>
      error instanceof SafeFetchError && error.code === 'blocked_address')
  })

  it('rejects non-http protocols and embedded credentials', async () => {
    await assert.rejects(resolvePublicUrl('file:///etc/passwd'), /HTTP\(S\)/)
    await assert.rejects(resolvePublicUrl('https://user:pass@example.com/a'), /sin credenciales/)
  })

  it('keeps a public hostname and its approved addresses for a pinned request', async () => {
    const fakeLookup = (async () => [{ address: '93.184.216.34', family: 4 }]) as unknown as typeof import('node:dns/promises').lookup
    const result = await resolvePublicUrl('https://example.test/image.png', fakeLookup)
    assert.equal(result.url.hostname, 'example.test')
    assert.deepEqual(result.addresses, [{ address: '93.184.216.34', family: 4 }])
  })

  it('pins the approved address and revalidates a redirect before a second request', async () => {
    const original = http.request
    let requests = 0
    http.request = fakeRequest((url, options, respond) => {
      requests += 1
      const lookup = options.lookup as (hostname: string, options: unknown, callback: (error: null, address: string, family: number) => void) => void
      lookup(url.hostname, {}, (_error, address, family) => {
        assert.equal(address, '1.1.1.1')
        assert.equal(family, 4)
      })
      respond(302, { location: 'http://127.0.0.1/internal' })
    })
    try {
      await assert.rejects(fetchPublicBuffer('http://1.1.1.1/start', { maxBytes: 100 }), (error: unknown) =>
        error instanceof SafeFetchError && error.code === 'blocked_address')
      assert.equal(requests, 1)
    } finally {
      http.request = original
    }
  })

  it('enforces declared and streamed byte limits', async () => {
    const original = http.request
    http.request = fakeRequest((_url, _options, respond) => {
      respond(200, { 'content-length': '20' }, Buffer.alloc(20))
    })
    try {
      await assert.rejects(fetchPublicBuffer('http://1.1.1.1/large', { maxBytes: 10 }), (error: unknown) =>
        error instanceof SafeFetchError && error.code === 'too_large')
    } finally {
      http.request = original
    }
  })

  it('turns a socket timeout into a bounded public error', async () => {
    const original = http.request
    http.request = fakeRequest((_url, _options, _respond, req) => {
      ;(req as unknown as { triggerTimeout(): void }).triggerTimeout()
    })
    try {
      await assert.rejects(fetchPublicBuffer('http://1.1.1.1/slow', { maxBytes: 10, timeoutMs: 1 }), (error: unknown) =>
        error instanceof SafeFetchError && error.code === 'timeout')
    } finally {
      http.request = original
    }
  })
})
