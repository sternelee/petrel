import { listKeys, upsertProvider } from '../db/store'
import type { ProviderRow } from '../types'
import { enrichModels, parseModelsResponse } from './catalog'

type AnyObj = Record<string, any>

export async function fetchModelsForProvider(db: D1Database, p: ProviderRow, opts: { keyId?: string; apiKey?: string } = {}) {
  if (p.kind === 'plugin' || p.plugin_id) {
    throw new Error('插件供应商的模型由插件 provider.models 钩子自动提供，无需拉取')
  }
  const keys = await listKeys(db, p.id)
  const chosen = opts.keyId ? keys.find((k) => k.id === opts.keyId) : keys.find((k) => k.enabled) || keys[0]
  let apiKey = opts.apiKey
  if (!apiKey && chosen) {
    apiKey = chosen.secret
    if (apiKey.startsWith('{')) {
      try { const j = JSON.parse(apiKey); apiKey = j.key || j.access || apiKey } catch {}
    }
  }
  if (!apiKey) apiKey = 'local' // NoKey local servers tolerate any bearer

  const base = p.base_url.replace(/\/+$/, '')
  if (!base) throw new Error('供应商 Base URL 为空，无法拉取模型列表')
  const isGemini = p.kind === 'gemini'
  const isAnthropic = p.kind === 'anthropic'
  const url = `${base}/models${isAnthropic ? '?limit=1000' : ''}`
  const headers: Record<string, string> = { accept: 'application/json' }
  if (isGemini) headers['x-goog-api-key'] = apiKey
  else if (isAnthropic) { headers['x-api-key'] = apiKey; headers['anthropic-version'] = '2023-06-01' }
  else headers.authorization = `Bearer ${apiKey}`
  for (const [hk, hv] of Object.entries(p.headers || {})) {
    if (!['content-length', 'host'].includes(hk.toLowerCase())) headers[hk.toLowerCase()] = hv
  }

  let res: Response
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) })
  } catch (e) {
    throw new Error(`请求 ${url} 失败：${e instanceof Error ? e.message : String(e)}`)
  }
  if (!res.ok) {
    const t = await res.text().catch(() => '')
    throw new Error(`上游返回 ${res.status}：${t.slice(0, 240)}`)
  }
  const data = await res.json().catch(() => null)
  const onlyPrefix = String(p.options?.only || '')
  let parsed = parseModelsResponse(p.kind, data, base)
  if (onlyPrefix) parsed = parsed.filter((m) => m.id.startsWith(onlyPrefix))
  if (!parsed.length) throw new Error(`已从 ${url} 获取响应，但未解析到可用模型`)

  const byId = new Map(p.models.map((m) => [m.id, m]))
  const merged = p.models.map((m) => ({ ...m }))
  for (const fm of parsed) {
    const old = byId.get(fm.id)
    if (old) {
      const idx = merged.findIndex((m) => m.id === fm.id)
      merged[idx] = {
        ...old, ...fm,
        disabled: old.disabled, // preserve user's selection
        name: old.name || fm.name,
        cost: old.cost || fm.cost,
        limit: { ...(fm.limit || {}), ...(old.limit || {}) },
        fetched: true,
      }
    } else {
      const pats: string[] = Array.isArray(p.options?.modelPatterns) ? (p.options.modelPatterns as string[]) : []
      merged.push({ ...fm, disabled: pats.length ? !pats.some((pat) => matchSimple(pat, fm.id)) : false })
    }
  }
  const options = { ...p.options, fetchedAt: Date.now() }
  const saved = await upsertProvider(db, { ...p, baseUrl: p.base_url, models: merged, options }, p)
  void saved
  return { ok: true, total: merged.length, fetchedCount: parsed.length, models: enrichModels(merged), fetchedAt: options.fetchedAt }
}

function matchSimple(pat: string, id: string): boolean {
  if (pat.startsWith('re:')) { try { return new RegExp(pat.slice(3), 'i').test(id) } catch { return false } }
  if (pat.includes('*')) {
    try { return new RegExp('^' + pat.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i').test(id) } catch { return false }
  }
  return id.toLowerCase().includes(pat.toLowerCase())
}
