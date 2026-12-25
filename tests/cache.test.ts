import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { createApiCacheMiddleware, apiCacheTtlMs, clearApiCache, apiCacheSize } from '../src/cache'

function makeApp(ttlMs?: (p: string) => number) {
  const app = new Hono()
  app.use('/api/*', createApiCacheMiddleware(ttlMs ? { ttlMs } : undefined))
  let hits = 0
  app.get('/api/thing', (c) => {
    hits++
    return c.json({ hits })
  })
  app.post('/api/thing', (c) => {
    hits++
    return c.json({ ok: true, hits })
  })
  return { app, getHits: () => hits }
}

describe('api cache middleware', () => {
  test('caches repeated GET responses and reports HIT/MISS headers', async () => {
    clearApiCache()
    const { app, getHits } = makeApp(() => 5000)
    const r1 = await app.request('/api/thing', { headers: { authorization: 'Bearer a' } })
    expect(await r1.json()).toEqual({ hits: 1 })
    expect(r1.headers.get('x-petrel-cache')).toBe('MISS')
    const r2 = await app.request('/api/thing', { headers: { authorization: 'Bearer a' } })
    expect(await r2.json()).toEqual({ hits: 1 })
    expect(r2.headers.get('x-petrel-cache')).toBe('HIT')
    expect(r2.headers.get('x-petrel-cache-ttl')).toBe('5')
    expect(getHits()).toBe(1)
  })

  test('separates cache entries by Authorization header and query string', async () => {
    clearApiCache()
    const { app, getHits } = makeApp(() => 5000)
    await app.request('/api/thing', { headers: { authorization: 'Bearer a' } })
    const rb = await app.request('/api/thing', { headers: { authorization: 'Bearer b' } })
    expect(rb.headers.get('x-petrel-cache')).toBe('MISS')
    expect(getHits()).toBe(2)
    const q = await app.request('/api/thing?x=1', { headers: { authorization: 'Bearer a' } })
    expect(q.headers.get('x-petrel-cache')).toBe('MISS')
  })

  test('non-GET invalidates the cache; no-cache request bypasses and refreshes', async () => {
    clearApiCache()
    const { app, getHits } = makeApp(() => 5000)
    await app.request('/api/thing', { headers: { authorization: 'Bearer a' } })
    const hit = await app.request('/api/thing', { headers: { authorization: 'Bearer a' } })
    expect(hit.headers.get('x-petrel-cache')).toBe('HIT')
    await app.request('/api/thing', { method: 'POST', headers: { authorization: 'Bearer a' }, body: '{}' })
    const after = await app.request('/api/thing', { headers: { authorization: 'Bearer a' } })
    expect(after.headers.get('x-petrel-cache')).toBe('MISS')
    expect(getHits()).toBe(3)
    const nc = await app.request('/api/thing', { headers: { authorization: 'Bearer a', 'cache-control': 'no-cache' } })
    expect(nc.headers.get('x-petrel-cache')).toBeNull()
    expect(await nc.json()).toEqual({ hits: 4 })
    clearApiCache()
  })

  test('expires entries after TTL and skips non-200 responses', async () => {
    clearApiCache()
    let now = 1000
    const app = new Hono()
    app.use('/api/*', createApiCacheMiddleware({ ttlMs: () => 1000, now: () => now }))
    let n = 0
    app.get('/api/x', (c) => { n++; return c.json({ n }) })
    app.get('/api/err', (c) => c.json({ error: 'bad' }, 500))
    await app.request('/api/x')
    now = 1500
    expect((await app.request('/api/x')).headers.get('x-petrel-cache')).toBe('HIT')
    now = 2500
    const r = await app.request('/api/x')
    expect(r.headers.get('x-petrel-cache')).toBe('MISS')
    expect(n).toBe(2)
    const e = await app.request('/api/err')
    expect(e.status).toBe(500)
    expect(apiCacheSize()).toBe(1)
    clearApiCache()
  })

  test('ttl table covers console read endpoints and mutations are uncached', () => {
    expect(apiCacheTtlMs('/api/providers')).toBe(5000)
    expect(apiCacheTtlMs('/api/providers/presets')).toBe(300000)
    expect(apiCacheTtlMs('/api/overview')).toBe(5000)
    expect(apiCacheTtlMs('/api/usage')).toBe(6000)
    expect(apiCacheTtlMs('/api/redact')).toBe(30000)
    expect(apiCacheTtlMs('/api/nope')).toBe(4000)
    expect(apiCacheTtlMs('/v1/chat/completions')).toBe(0)
    expect(apiCacheTtlMs('/admin')).toBe(0)
  })
})
