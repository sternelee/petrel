// Short-lived server-side response cache for read-only GET routes (Hono middleware).
// Cuts repeated round-trips when switching console views; every 200 GET response is cached in the
// isolate's memory for a per-path TTL and any non-GET request on the same router clears the cache.

import type { Context, Next } from 'hono'

interface CacheEntry {
  status: number
  contentType: string
  body: ArrayBuffer
  expires: number
  storedAt: number
}

const MAX_ENTRIES = 400
const memory = new Map<string, CacheEntry>()

function fnv1a(str: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0
  return h.toString(16)
}

export function clearApiCache(): void {
  memory.clear()
}

export function apiCacheSize(): number {
  return memory.size
}

/** Per-path TTL in ms; 0 disables caching. Path is the URL pathname (e.g. /api/providers). */
export function apiCacheTtlMs(pathname: string): number {
  const p = pathname || ''
  if (!p.startsWith('/api/') && !p.startsWith('/v1/models')) return 0
  if (p === '/api/providers/presets') return 300_000
  if (p === '/api/group-meta') return 120_000
  if (p === '/api/redact') return 30_000
  if (p === '/api/oauth/presets') return 30_000
  if (p === '/api/allowances' || p === '/api/plugins/quotas') return 20_000
  if (p === '/api/checkin') return 15_000
  if (p === '/api/plugins' || p === '/api/mcp-tools') return 10_000
  if (p.startsWith('/v1/models')) return 10_000
  if (p === '/api/usage') return 6_000
  if (
    p === '/api/overview' ||
    p === '/api/providers' ||
    /^\/api\/providers\/[^/]+\/keys$/.test(p) ||
    p === '/api/groups' ||
    p === '/api/gateway-keys' ||
    p === '/api/routing/preview'
  )
    return 5_000
  if (p.startsWith('/api/')) return 4_000
  return 0
}

function setEntry(key: string, entry: CacheEntry): void {
  if (memory.size >= MAX_ENTRIES) {
    const oldest = memory.keys().next().value
    if (oldest !== undefined) memory.delete(oldest)
  }
  memory.delete(key)
  memory.set(key, entry)
}

export interface ApiCacheOptions {
  ttlMs?: (pathname: string) => number
  now?: () => number
}

export function createApiCacheMiddleware(opts: ApiCacheOptions = {}) {
  const ttlFor = opts.ttlMs || apiCacheTtlMs
  const now = opts.now || (() => Date.now())
  return async (c: Context, next: Next) => {
    const method = c.req.method.toUpperCase()
    const mutating = method === 'POST' || method === 'PUT' || method === 'DELETE' || method === 'PATCH'
    if (mutating) {
      // Mutations: invalidate before and after so the next read is fresh.
      clearApiCache()
      await next()
      clearApiCache()
      return
    }
    if (method !== 'GET' && method !== 'HEAD') return next()
    const url = new URL(c.req.url)
    const pathname = url.pathname
    const ttl = ttlFor(pathname)
    if (!(ttl > 0)) return next()
    const cc = (c.req.header('cache-control') || '').toLowerCase()
    if (cc.includes('no-cache') || cc.includes('no-store') || url.searchParams.get('_fresh') === '1') return next()
    // Cache key includes the caller's Authorization header so responses never leak across tokens.
    const auth = c.req.header('authorization') || ''
    const key = `${method} ${pathname}${url.search}|${fnv1a(auth)}`
    const t = now()
    const hit = memory.get(key)
    if (hit && hit.expires > t) {
      return new Response(hit.body, {
        status: hit.status,
        headers: {
          'content-type': hit.contentType,
          'x-petrel-cache': 'HIT',
          'x-petrel-cache-age': String(Math.max(0, Math.floor((t - hit.storedAt) / 1000))),
          'x-petrel-cache-ttl': String(Math.ceil(ttl / 1000)),
        },
      })
    }
    if (hit) memory.delete(key)
    await next()
    const res = c.res
    if (res && res.status === 200) {
      try {
        const contentType = res.headers.get('content-type') || 'application/json'
        const body = await res.clone().arrayBuffer()
        if (body.byteLength <= 2_000_000) {
          setEntry(key, { status: res.status, contentType, body, expires: now() + ttl, storedAt: now() })
        }
        const headers = new Headers(res.headers)
        headers.set('x-petrel-cache', 'MISS')
        headers.set('x-petrel-cache-ttl', String(Math.ceil(ttl / 1000)))
        c.res = new Response(res.body, { status: res.status, statusText: res.statusText, headers })
      } catch {
        // body already consumed or not clonable; pass through untouched
      }
    }
  }
}

export const apiCacheMiddleware = createApiCacheMiddleware()
