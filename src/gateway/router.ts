import { listGroups, listKeys, listProviders } from '../db/store'
import type { GroupRow, KeyRow, ModelInfo, ProviderRow } from '../types'
import { pluginModelsForAccount, type PluginRuntime } from '../plugins/runtime'
import { isMiniMaxProvider, mergeMiniMaxMediaModels } from '../models/minimax-media'
import {
  normalizeRouting,
  orderGroupSeats,
  type GroupRule,
} from './group-routing'

export interface Seat {
  provider: ProviderRow
  providerId: string
  model: ModelInfo
  key: KeyRow | null
  keyId: string // '' when no key
  memberRef: string // group's member string that produced this seat (e.g. 'openai/gpt-5')
  label: string
  accountRef: string
  tokens: number
  contextWindow?: number
  isFree?: boolean
  price?: number
  expiresAt?: number
  priority: number
  weight: number
}

export function fingerprintSync(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0
  }
  return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 10)
}

export function hashSessionSeed(text: string): string {
  // Four-seed FNV-1a hex digest (128-bit string, sync & fast for conversation affinity keys)
  let out = ''
  for (const seed of [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]) {
    let h = seed >>> 0
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0
    out += h.toString(16).padStart(8, '0')
  }
  return out
}

const modelsCache = new Map<string, { at: number; models: ModelInfo[] }>()

export function invalidatePluginModelsCache(pid?: string): void {
  if (!pid) { modelsCache.clear(); return }
  for (const k of [...modelsCache.keys()]) if (k.startsWith(pid + ':')) modelsCache.delete(k)
}

export async function effectiveProviders(db: D1Database, rt: PluginRuntime): Promise<{ all: ProviderRow[]; modelsByProvider: Map<string, ModelInfo[]> }> {
  const dbProviders = await listProviders(db)
  const all: ProviderRow[] = [...dbProviders]
  const modelsByProvider = new Map<string, ModelInfo[]>()

  for (const p of dbProviders) {
    if (isMiniMaxProvider(p)) {
      const withMedia = mergeMiniMaxMediaModels(p.models)
      if (withMedia !== p.models) {
        const idx = all.findIndex((x) => x.id === p.id)
        if (idx >= 0) all[idx] = { ...all[idx], models: withMedia }
        modelsByProvider.set(p.id, withMedia)
        continue
      }
    }
    const merged = new Map(p.models.map((m) => [m.id, m]))
    modelsByProvider.set(p.id, p.models)
    void merged
  }

  for (const [pid, authHook] of rt.authHooks) {
    const cfgProv = rt.providers[pid] || {}
    const models: ModelInfo[] = Object.entries(cfgProv.models || {}).map(([k, m]: [string, any]) => ({ ...m, id: m.id || k }))
    modelsByProvider.set(pid, models)
    const existingIdx = all.findIndex((p) => p.id === pid || p.plugin_id === pid)
    if (existingIdx === -1) {
      all.push({
        id: pid, name: cfgProv.name || pid, kind: 'plugin', base_url: cfgProv.api || '',
        npm: cfgProv.npm || '@ai-sdk/openai-compatible', plugin_id: pid, models, icon: rt.providerIcons?.[pid] || cfgProv.icon || undefined,
        headers: {}, options: {}, enabled: true, created_at: 0,
      })
    } else {
      // DB rows carry the user's saved model selection (disabled flags, custom settings); never overwrite with plugin defaults once present.
      all[existingIdx] = {
        ...all[existingIdx],
        plugin_id: all[existingIdx].plugin_id || pid,
        icon: all[existingIdx].icon || rt.providerIcons?.[pid] || undefined,
        models: (!(all[existingIdx].models || []).length && models.length) ? models : all[existingIdx].models,
      }
    }
    void authHook
  }
  return { all, modelsByProvider }
}

// Returns null when account-specific model list is unknown / fell back (do NOT filter accounts by fallback lists).
async function pluginAccountModels(db: D1Database, rt: PluginRuntime, pid: string, key: KeyRow, fallback: ModelInfo[]): Promise<ModelInfo[] | null> {
  if (!rt.modelsHooks.has(pid)) return fallback
  const cacheKey = `${pid}:${key.id}`
  const cached = modelsCache.get(cacheKey)
  if (cached && Date.now() - cached.at < 60_000) return cached.models
  try {
    const res = await pluginModelsForAccount(db, rt, pid, key)
    if (res.fellBack || !res.models.length) return null
    if (modelsCache.size > 300) modelsCache.clear()
    modelsCache.set(cacheKey, { at: Date.now(), models: res.models })
    return res.models
  } catch {
    return null
  }
}

export interface ResolveOptions {
  pin?: string
  allowedModels?: string[]
  estTokens?: number
  hasImages?: boolean
  callerAgent?: string
  kv?: KVNamespace
  sessionSeed?: string
  includeResting?: boolean // patience retry rounds may re-ask resting seats
  noAffinity?: boolean // for routing preview / dry runs
}

export interface ResolveResult {
  seats: Seat[]
  group?: GroupRow
  bareAllowedByKey: boolean
  strategy?: string
  affinityMissing?: boolean
  affinityKey?: string // cache key used for sticky session binding on success
  trace?: string[]
}

// Runtime state (per isolate; KV backs cross-isolate affinity)
const rrCounters = new Map<string, number>()
const smoothCurrentMap = new Map<string, Record<string, number>>()
const drainCursors = new Map<string, string>()
const speedMap = new Map<string, number>() // keyId -> recent TTFT ms
const affL1 = new Map<string, { at: number; rec: { keyId: string; modelId: string; exp: number } }>()

export function recordSeatMetrics(keyId: string, m: { ttftMs?: number; totalTokens?: number }): void {
  if (!keyId) return
  if (m.ttftMs && m.ttftMs > 0) speedMap.set(keyId, m.ttftMs)
  if (speedMap.size > 2000) speedMap.clear()
}

export function noteDrainSuccess(groupId: string, keyId: string): void {
  if (groupId && keyId) drainCursors.set(groupId, keyId)
}

export function rememberAffinity(affKey: string, seat: Seat, ttlSec: number, kv?: KVNamespace): Promise<void> {
  if (!affKey || !seat.keyId) return Promise.resolve()
  const rec = { keyId: seat.keyId, modelId: seat.model.id, exp: Date.now() + ttlSec * 1000 }
  affL1.set(affKey, { at: Date.now(), rec })
  if (affL1.size > 2000) affL1.clear()
  if (kv) return kv.put(affKey, JSON.stringify(rec), { expirationTtl: Math.max(60, ttlSec) }).catch(() => {})
  return Promise.resolve()
}

async function readAffinity(affKey: string, kv?: KVNamespace): Promise<{ keyId: string; modelId?: string } | null> {
  const l1 = affL1.get(affKey)
  if (l1 && l1.rec.exp > Date.now()) return l1.rec
  if (kv) {
    try {
      const rec = (await kv.get(affKey, 'json')) as { keyId: string; exp?: number } | null
      if (rec?.keyId) return rec
    } catch {}
  }
  return null
}

export function matchesGroupPattern(pattern: string, fullId: string): boolean {
  const p = String(pattern || '').trim()
  if (!p) return false
  if (p.startsWith('re:')) {
    try { return new RegExp(p.slice(3), 'i').test(fullId) } catch { return false }
  }
  return matchPattern(p, fullId)
}

export async function resolveCandidates(db: D1Database, rt: PluginRuntime, requestedModel: string, options: ResolveOptions = {}): Promise<ResolveResult> {
  const { all: providers } = await effectiveProviders(db, rt)
  const groups = await listGroups(db)
  const now = Date.now()
  const pin = options.pin

  const trace: string[] = []
  const pairs: { provider: ProviderRow; model: ModelInfo; memberRef: string }[] = []
  const seenPair = new Set<string>()
  const pushPair = (p: ProviderRow, m: ModelInfo, memberRef: string) => {
    const k = `${p.id}::${m.id}`
    if (seenPair.has(k)) return
    seenPair.add(k)
    pairs.push({ provider: p, model: { ...m, id: m.id }, memberRef })
  }

  let group: GroupRow | undefined
  let memberOrder: string[] = []
  let groupRefs: string[] = [requestedModel]
  let routing = 'order'

  const gIdRaw = requestedModel.replace(/^group\//i, '')
  const foundGroup = groups.find((g) =>
    g.id.toLowerCase() === gIdRaw.toLowerCase() ||
    (g.options?.listedAs && String(g.options.listedAs).toLowerCase() === gIdRaw.toLowerCase()) ||
    g.name === requestedModel,
  )

  if (foundGroup) {
    group = foundGroup
    routing = normalizeRouting(foundGroup.routing || '')
    const opts = foundGroup.options || {}
    const offSet = new Set<string>(Array.isArray(opts.off) ? (opts.off as string[]) : [])

    // Named members first, then pattern-matched members (magpie withMatches)
    const named = (foundGroup.models || []).filter((m) => !offSet.has(m))
    const matched: string[] = []
    const matchPats: string[] = Array.isArray(opts.match) ? (opts.match as string[]) : []
    if (matchPats.length) {
      for (const p of providers) {
        if (!p.enabled) continue
        for (const m of p.models) {
          if (m.disabled) continue
          const full = `${p.id}/${m.id}`
          if (named.includes(full)) continue
          if (matchPats.some((pat) => matchesGroupPattern(pat, full))) matched.push(full)
        }
      }
    }
    memberOrder = [...new Set([...named, ...matched])]

    if (!foundGroup.enabled && !pin) {
      return { seats: [], group, bareAllowedByKey: false, strategy: routing }
    }
    groupRefs = memberOrder
  }

  const visitRef = (ref: string, depth: number, rootMemberRef: string) => {
    if (depth > 5) return
    const gid = ref.replace(/^group\//i, '')
    const g = groups.find((x) => x.id.toLowerCase() === gid.toLowerCase() || String(x.options?.listedAs || '').toLowerCase() === gid.toLowerCase())
    if (ref.startsWith('group/') || (g && !ref.includes('/'))) {
      if (g) {
        if (g.enabled) for (const m of g.models) visitRef(m, depth + 1, rootMemberRef || m)
      }
      return
    }
    const slash = ref.indexOf('/')
    if (slash > 0) {
      const pid = ref.slice(0, slash)
      const mid = ref.slice(slash + 1)
      const p = providers.find((x) => x.id === pid || x.name === pid)
      if (p) {
        const m = p.models.find((mm) => mm.id === mid || (mm as any).key === mid)
        if (m && !m.disabled) pushPair(p, { ...m, id: mid }, rootMemberRef || ref)
        else trace.push(`visitRef: provider=${p.id} modelFound=${Boolean(m)} disabled=${Boolean(m?.disabled)} (models len=${p.models.length})`)
        return
      }
      // Bare model id that itself contains '/' (e.g. OpenRouter's "black-forest-labs/flux-3-1-image"):
      // no provider matched the first segment, so search that exact model id across providers.
      let foundBare = false
      for (const p2 of providers) {
        if (!p2.enabled) continue
        const m2 = p2.models.find((mm) => mm.id === ref && !mm.disabled)
        if (m2) { pushPair(p2, { ...m2, id: ref }, rootMemberRef || `${p2.id}/${m2.id}`); foundBare = true }
      }
      if (!foundBare) trace.push(`visitRef: provider '${pid}' not found among ${providers.length} providers`)
      return
    }
    for (const p of providers) {
      if (!p.enabled) continue
      const m = p.models.find((mm) => mm.id === ref && !mm.disabled)
      if (m) pushPair(p, m, rootMemberRef || `${p.id}/${m.id}`)
    }
  }
  for (const ref of groupRefs) visitRef(ref, 0, group ? ref : '')

  const seats: Seat[] = []
  const providerKeysCache = new Map<string, KeyRow[]>()
  const pairAllowed = (modelId: string, fullId: string) => {
    const allowed = options.allowedModels
    if (!allowed || !allowed.length) return true
    return allowed.some((pat) => matchPattern(pat, modelId) || matchPattern(pat, fullId))
  }

  for (const { provider, model, memberRef } of pairs) {
    if (!group && !provider.enabled && !pin) { trace.push('skip provider disabled: ' + provider.id); continue }
    if (!pairAllowed(model.id, `${provider.id}/${model.id}`)) { trace.push('skip not allowed by gateway key: ' + model.id); continue }
    let keys = providerKeysCache.get(provider.id)
    if (!keys) {
      keys = await listKeys(db, provider.id)
      providerKeysCache.set(provider.id, keys)
    }
    // Per-provider account preference order (priority, weight, oldest first)
    const sortedKeys = [...keys].sort((a, b) => (b.priority - a.priority) || (b.weight - a.weight) || (a.created_at - b.created_at))
    let candidates = sortedKeys.filter((k) => k.enabled)
    if (pin) {
      candidates = keys.filter((k) => pin === `${provider.id}/${fingerprintSync(k.secret)}` || pin === `${provider.id}/${k.id}` || pin === k.id)
    } else if (!options.includeResting) {
      candidates = candidates.filter((k) => !k.cooldown_until || k.cooldown_until <= now)
    }

    trace.push(`pair ${provider.id}/${model.id}: keys total=${keys.length} enabled=${keys.filter(k=>k.enabled).length} candidates=${candidates.length}`)
    for (const key of candidates) {
      let effectiveModel = model
      if (provider.kind === 'plugin' || rt.authHooks.has(provider.id)) {
        const avail = await pluginAccountModels(db, rt, provider.plugin_id || provider.id, key, provider.models)
        const found = avail?.find((m) => m.id === model.id)
        if (avail && avail.length && !found && !pin) { trace.push(`skip by pluginAccountModels: avail=${avail.length} ids=${avail.slice(0,6).map(x=>x.id).join(',')} want=${model.id}`); continue }
        if (found) effectiveModel = { ...found, id: model.id, name: found.name || model.name, cost: found.cost || model.cost, limit: found.limit || model.limit, npm: (found as any).npm || model.npm }
      }
      const c = effectiveModel.cost as Record<string, unknown> | undefined
      const price = c && (c.input !== undefined || c.output !== undefined) ? Number(c.input || 0) + Number(c.output || 0) : undefined
      const isFree = Boolean(effectiveModel.free) || (c !== undefined && !Number(c.input || 0) && !Number(c.output || 0))
      seats.push({
        provider,
        providerId: provider.id,
        model: effectiveModel,
        key,
        keyId: key.id,
        memberRef,
        label: key.label || String(key.metadata?.accountId || key.metadata?.email || key.id),
        accountRef: fingerprintSync(key.secret),
        tokens: 0,
        contextWindow: effectiveModel.limit?.context,
        isFree,
        price,
        expiresAt: typeof key.metadata?.expires === 'number' ? key.metadata.expires : undefined,
        priority: key.priority,
        weight: key.weight,
      })
    }
  }

  // Non-group models: sort by account priority/weight (existing behavior)
  if (!group) {
    seats.sort((a, b) => (b.priority || 0) - (a.priority || 0) || (b.weight || 1) - (a.weight || 1))
    return { seats, bareAllowedByKey: true, trace }
  }

  const poolKey = group.id
  // Recent tokens per key (last hour) for usage / smart / pace ordering
  const usageTokens: Record<string, number> = {}
  try {
    const { results } = await db.prepare('SELECT key_id, SUM(input_tokens + output_tokens) AS tok FROM usage_logs WHERE ts >= ? GROUP BY key_id').bind(Date.now() - 3600_000).all<{ key_id: string; tok: number }>()
    for (const r of results || []) usageTokens[r.key_id] = Number(r.tok || 0)
  } catch {}

  const speedMs: Record<string, number> = {}
  for (const s of seats) if (speedMap.has(s.keyId)) speedMs[s.keyId] = speedMap.get(s.keyId)!

  const smoothCurrent = smoothCurrentMap.get(poolKey) || {}
  smoothCurrentMap.set(poolKey, smoothCurrent)
  if (smoothCurrentMap.size > 500) smoothCurrentMap.clear()

  const routingMode = routing
  let rotateCounter = rrCounters.get(poolKey) || 0
  if (routingMode === 'rotate') {
    rotateCounter += 1
    rrCounters.set(poolKey, rotateCounter)
  }

  const cfg = {
    routing: routingMode,
    pick: group.options?.pick as string | undefined,
    weights: group.options?.weights as Record<string, number> | undefined,
    rules: (group.options?.rules as GroupRule[]) || [],
    first: group.options?.first as string | undefined,
  }
  const ctx = {
    memberOrder,
    estTokens: options.estTokens,
    hasImages: options.hasImages,
    callerAgent: options.callerAgent,
    requestNo: Date.now() % 100000,
    smoothCurrent,
    usageTokens,
    speedMs,
    rotateCounter: rotateCounter - 1,
    drainCursor: drainCursors.get(poolKey),
  }

  let ordered = orderGroupSeats(seats, cfg, ctx)

  // Plugin routing strategy `<plugin>/<name>` overrides with its returned index order (magpie pluginRouting)
  const pluginStrategy = rt.strategies[routingMode]
  if (pluginStrategy) {
    try {
      const seatMeta = ordered.map((s, i) => ({
        key: fingerprintSync(s.keyId + s.memberRef), account: s.label, known: true, learns: true,
        used: usageTokens[s.keyId] || 0, soon: 0, pace: 0, weight: s.weight || 1, resting: 0, tokens: usageTokens[s.keyId] || 0,
        _i: i,
      }))
      const order = await Promise.race([
        Promise.resolve(pluginStrategy({ provider: seats[0]?.provider.id, group: poolKey }, seatMeta, group.options || {})),
        new Promise<unknown>((resolve) => setTimeout(() => resolve(null), 5000)),
      ])
      if (Array.isArray(order) && order.length && order.every((n) => Number.isInteger(n) && n >= 0 && n < ordered.length)) {
        const byOrig = new Map(ordered.map((s, i) => [i, s]))
        const picked = order.map((n) => byOrig.get(n)).filter((x): x is Seat => Boolean(x))
        if (picked.length) ordered = picked
      }
    } catch (e) {
      console.warn('plugin group strategy failed:', e)
    }
  }

  if (routingMode === 'drain' || routingMode === 'pace-drain') {
    if (ordered[0]) drainCursors.set(poolKey, ordered[0].keyId)
  }

  // Session affinity (magpie Stays / Affinity): keep a conversation on its chosen account
  let affinityKey: string | undefined
  const affinity = String(group.options?.affinity || '')
  if (!options.noAffinity && !pin && affinity !== 'off' && options.sessionSeed) {
    affinityKey = `petrel-aff:${poolKey}:${options.sessionSeed}`
    const rec = await readAffinity(affinityKey, options.kv)
    if (rec?.keyId) {
      const idx = ordered.findIndex((s) => s.keyId === rec.keyId)
      if (idx >= 0) {
        const chosen = ordered[idx]
        ordered = [chosen, ...ordered.slice(0, idx), ...ordered.slice(idx + 1)]
      } else if (affinity === 'strict' && group.options?.noReroute) {
        return { seats: [], group, bareAllowedByKey: true, strategy: routingMode, affinityMissing: true, affinityKey }
      }
    }
  }

  return { seats: ordered, group, bareAllowedByKey: true, strategy: routingMode, affinityKey, trace }
}

export function matchPattern(pattern: string, value: string): boolean {
  if (pattern === '*' || pattern === value) return true
  if (pattern.includes('*')) {
    const re = new RegExp('^' + pattern.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$')
    return re.test(value)
  }
  return false
}
