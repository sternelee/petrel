import { fetchSubscriptionModels } from './subscription-oauth'
import { listKeys, listProviders, upsertProvider } from '../db/store'
import type { ProviderRow } from '../types'
import { enrichModels, parseModelsResponse } from './catalog'
import { isMiniMaxProvider, mergeMiniMaxMediaModels } from './minimax-media'
import { OPENROUTER_IMAGES_MODELS_URL, isOpenRouterProvider, parseOpenRouterImageModels } from './openrouter-media'
import { getFreshPluginAuth, getPluginRuntime } from '../plugins/runtime'
import { invalidatePluginModelsCache } from '../gateway/router'

type AnyObj = Record<string, any>

export async function fetchModelsForProvider(db: D1Database, p: ProviderRow, opts: { keyId?: string; apiKey?: string } = {}) {
  const rt = await getPluginRuntime(db)
  const pid = p.plugin_id || p.id
  if (p.kind === 'plugin' || p.plugin_id || rt.authHooks.has(pid)) {
    return refreshPluginProviderModels(db, rt, p, pid, opts)
  }
  const keys = await listKeys(db, p.id)
  const chosen = opts.keyId ? keys.find((k) => k.id === opts.keyId) : keys.find((k) => k.enabled) || keys[0]
  if (p.options?.oauth === 'codex' || p.options?.oauth === 'claude') {
    if (!chosen) throw new Error('尚未添加订阅账号，请先完成授权登录')
    const parsed = await fetchSubscriptionModels(db, p, chosen)
    if (!parsed.length) throw new Error('订阅账号未返回可用模型')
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
        merged.push({ ...fm, disabled: false, fetched: true })
      }
    }
    const options = { ...p.options, fetchedAt: Date.now() }
    await upsertProvider(db, { ...p, baseUrl: p.base_url, models: merged, options }, p)
    return { ok: true, total: merged.length, fetchedCount: parsed.length, models: enrichModels(merged), fetchedAt: options.fetchedAt }
  }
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
  if (isOpenRouterProvider(p)) {
    // OpenRouter's /models lists only text-answering models; fetch its image models separately (magpie PublicCatalogs)
    try {
      const ir = await fetch(OPENROUTER_IMAGES_MODELS_URL, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
      if (ir.ok) {
        const imgModels = parseOpenRouterImageModels(await ir.json().catch(() => null))
        const have = new Set(parsed.map((m) => m.id))
        for (const im of imgModels) {
          if (have.has(im.id)) continue
          have.add(im.id)
          parsed.push(im)
        }
      }
    } catch {}
  }
  if (onlyPrefix) parsed = parsed.filter((m) => m.id.startsWith(onlyPrefix))
  if (isMiniMaxProvider(p)) parsed = mergeMiniMaxMediaModels(parsed)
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


async function refreshPluginProviderModels(db: D1Database, rt: any, p: ProviderRow, pid: string, opts: { keyId?: string }) {
  const cfgProv = rt.providers[pid] || {}
  const baseModels: Record<string, any> = { ...(cfgProv.models || {}) }
  const normalizedBase = Object.fromEntries(Object.entries(baseModels).map(([k, m]: [string, any]) => [k, { ...m, id: m.id || k }]))
  const providerArg = { id: pid, name: cfgProv.name || pid, ...cfgProv, models: normalizedBase }
  const modelsHook = rt.modelsHooks.get(pid)

  let collected: Record<string, any> = {}
  let usedFallback = false
  let lastError = ''

  const callHook = async (auth: AnyObj | undefined, keyIdLabel: string) => {
    if (!modelsHook) return
    try {
      const promise = Promise.resolve(modelsHook(providerArg, { auth }))
      const timeoutP = new Promise<never>((_, rej) => setTimeout(() => rej(new Error('provider.models 超时')), 30000))
      const res = await Promise.race([promise, timeoutP])
      if (!res || typeof res !== 'object') return
      const isFb = Boolean(res[Symbol.for('magpie.fellBack')])
      const entries = Array.isArray(res) ? res.map((m: any) => [m.id, m]) : Object.entries(res)
      if (!entries.length) return
      if (isFb && Object.keys(collected).length) return // keep live results over fallback list
      if (isFb) usedFallback = true
      for (const [k, m] of entries as [string, any][]) {
        const id = String(m?.id || k)
        if (!id) continue
        const prev = collected[id]
        collected[id] = prev ? { ...m, id, limit: { ...(m.limit || {}), ...(prev.limit || {}) }, cost: m.cost || prev.cost } : { ...m, id }
      }
      void keyIdLabel
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e)
    }
  }

  const allKeys = await listKeys(db, pid)
  const enabledKeys = opts.keyId ? allKeys.filter((k) => k.id === opts.keyId) : allKeys.filter((k) => k.enabled)
  if (enabledKeys.length) {
    for (const keyRow of enabledKeys) {
      const auth = await getFreshPluginAuth(db, keyRow, rt.authHooks.get(pid))
      await callHook(auth, keyRow.id)
    }
  } else {
    // No signed-in account: ask hook anyway (many plugins return default/public catalog without auth)
    await callHook(undefined, 'anonymous')
  }

  // Fallback to static config models when hook is absent or failed completely
  if (!Object.keys(collected).length) {
    collected = { ...normalizedBase }
    usedFallback = true
    if (!modelsHook && Object.keys(collected).length === 0) throw new Error('插件未声明模型列表（config 与 provider.models 均为空）')
  }

  // Normalize fields so ModelInfo has id/name/limit/context while keeping OpenCode api/provider fields for modelWire
  const parsed = Object.values(collected).map((m: any) => ({
    ...m,
    id: String(m.id),
    name: m.name || String(m.id),
    limit: m.limit || (m.context || m.context_length ? { context: m.context || m.context_length, output: m.output || m.max_output_tokens } : undefined),
    fetched: true,
  }))

  // Preserve user's disabled selection on known ids and keep manual models
  const oldById = new Map((p.models || []).map((m) => [m.id, m]))
  const merged = parsed.map((m: any) => {
    const old = oldById.get(m.id)
    return old ? { ...old, ...m, disabled: old.disabled, cost: m.cost || old.cost, limit: m.limit || old.limit } : m
  })
  const fetchedIds = new Set(parsed.map((m: any) => m.id))
  for (const m of p.models || []) if (m.manual && !fetchedIds.has(m.id)) merged.push(m)

  invalidatePluginModelsCache(pid)
  const options = { ...p.options, fetchedAt: Date.now() }
  await upsertProvider(db, {
    id: p.id,
    pluginId: pid,
    kind: 'plugin',
    baseUrl: p.base_url || cfgProv.api || '',
    npm: p.npm || cfgProv.npm || '@ai-sdk/openai-compatible',
    models: merged,
    options,
  }, (await listProviders(db)).find((x) => x.id === p.id))

  return { ok: true, total: merged.length, fetchedCount: parsed.length, models: enrichModels(merged), fetchedAt: options.fetchedAt, ...(usedFallback ? { note: lastError ? `在线目录未取到（${lastError.slice(0, 120)}），已使用内置模型列表` : '已加载插件内置模型列表' } : {}) }
}

