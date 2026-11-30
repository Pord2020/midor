import dns from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'

export class SafeFetchError extends Error {
  constructor(
    public readonly code: 'invalid_url' | 'blocked_address' | 'too_many_redirects' | 'too_large' | 'timeout' | 'upstream_error',
    message: string,
  ) {
    super(message)
    this.name = 'SafeFetchError'
  }
}

export function isPublicAddress(raw: string): boolean {
  const ip = raw.toLowerCase().replace(/^\[|\]$/g, '')
  if (ip.startsWith('::ffff:')) return isPublicAddress(ip.slice(7))
  if (net.isIPv4(ip)) {
    const [a, b, c] = ip.split('.').map(Number)
    return !(
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) ||
      (a === 192 && b === 168) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    )
  }
  if (net.isIPv6(ip)) {
    return !(
      ip === '::' || ip === '::1' ||
      ip.startsWith('fc') || ip.startsWith('fd') ||
      /^fe[89ab]/.test(ip) || ip.startsWith('ff') ||
      ip.startsWith('100:') || ip.startsWith('64:ff9b:1:') ||
      ip.startsWith('2001:db8:') || ip.startsWith('2001:10:') ||
      ip.startsWith('2002:')
    )
  }
  return false
}

type ResolvedAddress = { address: string; family: 4 | 6 }

export async function resolvePublicUrl(
  raw: string,
  lookup: typeof dns.lookup = dns.lookup,
): Promise<{ url: URL; addresses: ResolvedAddress[] }> {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new SafeFetchError('invalid_url', 'URL inválida')
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new SafeFetchError('invalid_url', 'Solo se permiten URLs HTTP(S) sin credenciales')
  }

  const normalizedHostname = url.hostname.replace(/^\[|\]$/g, '')
  const literalFamily = net.isIP(normalizedHostname)
  const addresses: ResolvedAddress[] = literalFamily
    ? [{ address: normalizedHostname, family: literalFamily as 4 | 6 }]
    : (await lookup(url.hostname, { all: true, verbatim: true }))
        .map((entry) => ({ address: entry.address, family: entry.family as 4 | 6 }))

  if (addresses.length === 0 || addresses.some((entry) => !isPublicAddress(entry.address))) {
    throw new SafeFetchError('blocked_address', 'El destino no es una dirección pública permitida')
  }
  return { url, addresses }
}

export type SafeBufferResponse = {
  body: Buffer
  contentType: string | null
  finalUrl: string
  status: number
  contentRange: string | null
  contentLength: string | null
}

export async function fetchPublicBuffer(
  raw: string,
  options: {
    maxBytes: number
    timeoutMs?: number
    maxRedirects?: number
    headers?: Record<string, string>
    method?: 'GET' | 'HEAD'
  },
): Promise<SafeBufferResponse> {
  const timeoutMs = options.timeoutMs ?? 15_000
  const maxRedirects = options.maxRedirects ?? 4
  if (!Number.isSafeInteger(options.maxBytes) || options.maxBytes < 1) {
    throw new SafeFetchError('too_large', 'Límite de descarga inválido')
  }

  async function requestOne(current: string, redirects: number): Promise<SafeBufferResponse> {
    const { url, addresses } = await resolvePublicUrl(current)
    const pinned = addresses[0]!
    const transport = url.protocol === 'https:' ? https : http

    return new Promise<SafeBufferResponse>((resolve, reject) => {
      let settled = false
      const finishReject = (error: Error) => {
        if (settled) return
        settled = true
        reject(error)
      }
      const req = transport.request(url, {
        method: options.method ?? 'GET',
        headers: options.headers,
        servername: url.protocol === 'https:' ? url.hostname : undefined,
        lookup: (_hostname, _lookupOptions, callback) => {
          callback(null, pinned.address, pinned.family)
        },
      }, (res) => {
        const status = res.statusCode ?? 502
        if ([301, 302, 303, 307, 308].includes(status)) {
          res.resume()
          const location = res.headers.location
          if (!location || redirects >= maxRedirects) {
            finishReject(new SafeFetchError('too_many_redirects', 'Demasiadas redirecciones'))
            return
          }
          requestOne(new URL(location, url).toString(), redirects + 1).then(resolve, finishReject)
          return
        }
        if (status < 200 || status >= 300) {
          res.resume()
          finishReject(new SafeFetchError('upstream_error', `El origen respondió ${status}`))
          return
        }
        const declared = Number(res.headers['content-length'] ?? 0)
        if ((options.method ?? 'GET') !== 'HEAD' && Number.isFinite(declared) && declared > options.maxBytes) {
          res.destroy()
          finishReject(new SafeFetchError('too_large', 'El recurso supera el límite permitido'))
          return
        }
        const chunks: Buffer[] = []
        let total = 0
        res.on('data', (chunk: Buffer | string) => {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          total += buffer.length
          if (total > options.maxBytes) {
            res.destroy(new SafeFetchError('too_large', 'El recurso supera el límite permitido'))
            return
          }
          chunks.push(buffer)
        })
        res.on('error', finishReject)
        res.on('end', () => {
          if (settled) return
          settled = true
          resolve({
            body: Buffer.concat(chunks, total),
            contentType: typeof res.headers['content-type'] === 'string' ? res.headers['content-type'] : null,
            finalUrl: url.toString(),
            status,
            contentRange: typeof res.headers['content-range'] === 'string' ? res.headers['content-range'] : null,
            contentLength: typeof res.headers['content-length'] === 'string' ? res.headers['content-length'] : null,
          })
        })
      })
      req.setTimeout(timeoutMs, () => {
        req.destroy(new SafeFetchError('timeout', 'Tiempo de descarga agotado'))
      })
      req.on('error', (error) => {
        finishReject(error instanceof SafeFetchError
          ? error
          : new SafeFetchError('upstream_error', 'No se pudo descargar el recurso'))
      })
      req.end()
    })
  }

  return requestOne(raw, 0)
}
