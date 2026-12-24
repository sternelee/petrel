// Routing group strategies & ordering logic aligned with magpie's internal/provider/routing.go,
// group.go and internal/routes — implemented as pure functions for testability.

export interface StrategyMeta {
  value: string // '' is magpie's default (Quota first / smart)
  label: string
  en: string
  hint: string
}

// Order mirrors GROUP_ROUTE_OPTS in magpie's routing plugin client.js
export const GROUP_STRATEGIES: StrategyMeta[] = [
  { value: '', label: '额度优先', en: 'Quota first', hint: '跨全部成员的账号与密钥一起分配：优先分给额度充足、近期用量较少的账号；失败冷却中的排最后。' },
  { value: 'order', label: '按顺序', en: 'In order', hint: '按成员顺序逐个尝试：第一个模型直到答不了才换下一个；每个模型内部再按自身账号优先级与权重依次尝试。' },
  { value: 'drain', label: '用到耗尽', en: 'Until used up', hint: '固定在同一个账号/密钥上连续发送直到耗尽或失败；随后换列表中的下一个，即使之前账号额度恢复也不会退回（用 X-Petrel-Account 或恢复不影响）。' },
  { value: 'pace-drain', label: '到期前先用完', en: 'Before expiry, one by one', hint: '先按额度剩余/刷新速度挑出最该先用的账号，随后像「用到耗尽」一样固定在其上直到不可用，再重新挑选。' },
  { value: 'rotate', label: '轮流', en: 'In turn', hint: '每条消息按顺序轮到下一个成员/账号（轮询）；同一段对话的连续请求在「会话保持」开启时留在同一账号。' },
  { value: 'usage', label: '最少使用', en: 'Least used first', hint: '近期发送 Token 最少的账号优先（额度信息可用时以剩余额度最多优先），让负载在账号间更均匀。' },
  { value: 'pace', label: '到期前分配', en: 'Use before expiry', hint: '优先分配给按剩余时长折算用量最少的账号，避免临期额度浪费（按近期 Token 与权重折算排序）。' },
  { value: 'free', label: '免费优先', en: 'Free first', hint: '模型免费（free 或价格为 0）的成员整体优先尝试，其余付费成员排在后面；各成员内部仍按各自账号顺序。' },
  { value: 'fast', label: '速度优先', en: 'Speed first', hint: '按近期首 token 耗时（TTFT）从快到慢排序，相近速度保持原顺序；未测过速的成员每 5 次请求获得 1 次优先实测机会。' },
  { value: 'cheap', label: '最便宜优先', en: 'Cheapest first', hint: '按模型每百万 token 的价格（输入+输出合计）从低到高选择成员，价格未知排最后，同价保持原顺序；成员内部按账号顺序。' },
  { value: 'expiring', label: '免费额度按到期', en: 'Free quota by expiry', hint: '免费套餐或免费模型的账号优先（已知到期时间越早越先用），用完后才轮到付费账号。' },
  { value: 'free-cheap', label: '先免费再便宜', en: 'Free, then cheapest', hint: '先用完免费额度，随后付费成员按价格从低到高排列（同价按列表顺序）。' },
  { value: 'fit', label: '小上下文优先', en: 'Small context first', hint: '分配给窗口刚好装得下本次请求的模型中上下文最小的那个，把长上下文大模型留给长请求；装不下的成员直接跳过，窗口未知排最后。' },
  { value: 'weight', label: '按权重', en: 'By weight', hint: '平滑加权轮询：权重 3 与 1 会按 a, a, b, a… 均匀分配（可在成员旁设置 0.1–1000 的权重）；故障或冷却成员自动跳过。' },
  { value: 'manual', label: '手动指定', en: 'Manual', hint: '所有请求只发往你在组卡片上手动选中的那个成员（Pick）及其自身账号；其他成员不会自动接管它的失败。' },
]

export const AFFINITY_OPTIONS = [
  { value: '', label: 'Auto（自动）', hint: '默认在对话轮次间尽量保持同一账号（尤其保护提示词缓存）；账号冷却/故障时再切换并记住新的。' },
  { value: 'session', label: 'Session（整段会话）', hint: '同一段对话从开始到结束固定使用同一个被选中的账号（按会话 ID 或首条用户消息识别）。' },
  { value: 'turn', label: 'Turn（单轮保持）', hint: '同一轮工具调用循环内保持同一账号（工具调用不跨账号）。' },
  { value: 'off', label: 'Off（关闭）', hint: '不做会话粘性，每个请求完全按当前路由策略重新选择。' },
  { value: 'strict', label: 'Strict（严格保持）', hint: '会话一旦绑定某个账号就绝不迁回主选账号（即使原主选恢复）。配合「原账号不可用时拒绝」可禁止自动改派。' },
]

export interface GroupRule {
  use: string
  more?: string[]
  tokens?: number
  images?: boolean
  agents?: string[]
}

export function normalizeRouting(r?: string | null): string {
  const v = r ?? ''
  if (v === 'round-robin') return 'rotate'
  if (v === 'least-tokens') return 'usage'
  if (v === 'smart' || v === 'quota') return ''
  return v
}

export function strategyMeta(r?: string | null): StrategyMeta | undefined {
  const n = normalizeRouting(r)
  return GROUP_STRATEGIES.find((s) => s.value === n)
}

export interface OrderableSeat {
  keyId: string
  providerId: string
  memberRef: string
  contextWindow?: number
  isFree?: boolean
  price?: number // combined input+output USD per 1M tokens; undefined = unknown price
  expiresAt?: number
  priority: number
  weight: number
}

export interface OrderGroupConfig {
  routing?: string
  pick?: string
  weights?: Record<string, number>
  rules?: GroupRule[]
  first?: string
}

export interface OrderRuntimeCtx {
  memberOrder: string[] // group member refs in configured order (for member-contiguous strategies)
  estTokens?: number
  hasImages?: boolean
  callerAgent?: string
  requestNo?: number
  smoothCurrent: Record<string, number> // smooth WRR mutable weights state
  usageTokens: Record<string, number> // recent tokens sent per keyId
  speedMs: Record<string, number> // recent TTFT ms per keyId
  rotateCounter?: number
  drainCursor?: string // sticky keyId for drain strategies
}

export function ruleMatches(rule: GroupRule, ctx: OrderRuntimeCtx): boolean {
  if (rule.tokens && (ctx.estTokens || 0) < rule.tokens) return false
  if (rule.images && !ctx.hasImages) return false
  if (rule.agents && rule.agents.length) {
    const agent = (ctx.callerAgent || '').toLowerCase()
    if (!rule.agents.some((a) => agent.includes(String(a).toLowerCase()))) return false
  }
  return true
}

function byAccountPref(a: OrderableSeat, b: OrderableSeat): number {
  return (b.priority || 0) - (a.priority || 0) || (b.weight || 1) - (a.weight || 1)
}

function uniqueStrings(arr: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const x of arr) if (x && !seen.has(x)) { seen.add(x); out.push(x) }
  return out
}

// Expand ordered member refs into seats: each member's own accounts in provider order
function expandByMembers<T extends OrderableSeat>(pool: T[], memberOrder: string[]): T[] {
  const byMember = new Map<string, T[]>()
  const leftovers: T[] = []
  const knownMembers = new Set(memberOrder)
  for (const s of pool) {
    if (!knownMembers.has(s.memberRef)) { leftovers.push(s); continue }
    const arr = byMember.get(s.memberRef) || []
    arr.push(s)
    byMember.set(s.memberRef, arr)
  }
  const out: T[] = []
  for (const m of memberOrder) {
    const arr = byMember.get(m)
    if (arr) out.push(...[...arr].sort(byAccountPref))
  }
  out.push(...leftovers.sort(byAccountPref))
  return out
}

// Move seats belonging to ruleTargets (in rule target order) ahead of the rest
function putTargetsFirst<T extends OrderableSeat>(ordered: T[], targets: string[]): T[] {
  if (!targets.length) return ordered
  const rank = new Map(targets.map((t, i) => [t, i]))
  const hit: T[] = []
  const rest: T[] = []
  for (const s of ordered) (rank.has(s.memberRef) ? hit : rest).push(s)
  hit.sort((a, b) => rank.get(a.memberRef)! - rank.get(b.memberRef)!)
  return [...hit, ...rest]
}

export function orderGroupSeats<T extends OrderableSeat>(inputSeats: T[], cfg: OrderGroupConfig, rt: OrderRuntimeCtx): T[] {
  const routing = normalizeRouting(cfg.routing)
  const est = rt.estTokens || 0

  // Roomy filter: members whose known context window is smaller than the request are left out
  const roomy = est > 0
    ? inputSeats.filter((s) => s.contextWindow === undefined || s.contextWindow >= est)
    : [...inputSeats]
  if (roomy.length <= 1 && routing !== 'weight') {
    if (routing === 'manual') {
      const target = cfg.pick || rt.memberOrder[0]
      return roomy.filter((s) => !target || s.memberRef === target).sort(byAccountPref)
    }
    return roomy
  }

  // Manual: only the picked member's seats, and no cross-member takeover on failure
  if (routing === 'manual') {
    const target = cfg.pick || rt.memberOrder[0]
    return roomy.filter((s) => !target || s.memberRef === target).sort(byAccountPref)
  }

  const baseMemberOrder = rt.memberOrder.length
    ? rt.memberOrder.filter((m) => roomy.some((s) => s.memberRef === m))
    : uniqueStrings(roomy.map((s) => s.memberRef))

  let ordered: T[] = []

  // ---- Member-contiguous strategies (each member whole, over its own accounts) ----
  if (routing === 'order') {
    ordered = expandByMembers(roomy, baseMemberOrder)
  } else if (routing === 'free') {
    const freeM = baseMemberOrder.filter((m) => roomy.find((s) => s.memberRef === m)?.isFree)
    const paidM = baseMemberOrder.filter((m) => !roomy.find((s) => s.memberRef === m)?.isFree)
    ordered = expandByMembers(roomy, [...freeM, ...paidM])
  } else if (routing === 'cheap' || routing === 'free-cheap') {
    const priceOf = (m: string) => {
      const s = roomy.find((x) => x.memberRef === m)
      return s?.price !== undefined ? s.price : Number.POSITIVE_INFINITY
    }
    const sortedM = [...baseMemberOrder].sort((a, b) => {
      if (routing === 'free-cheap') {
        const fa = roomy.find((s) => s.memberRef === a)?.isFree ? 1 : 0
        const fb = roomy.find((s) => s.memberRef === b)?.isFree ? 1 : 0
        if (fa !== fb) return fb - fa
      }
      return priceOf(a) - priceOf(b)
    })
    ordered = expandByMembers(roomy, sortedM)
  } else if (routing === 'fit') {
    const ctxOf = (m: string) => roomy.find((s) => s.memberRef === m)?.contextWindow ?? Number.POSITIVE_INFINITY
    const sortedM = [...baseMemberOrder].sort((a, b) => ctxOf(a) - ctxOf(b))
    ordered = expandByMembers(roomy, sortedM)
  } else {
    // ---- Pooled strategies over all members' accounts/keys ----
    const pool = [...roomy]

    if (routing === 'rotate') {
      const off = ((rt.rotateCounter || 0) % pool.length + pool.length) % pool.length
      ordered = [...pool.slice(off), ...pool.slice(0, off)]
    } else if (routing === 'weight') {
      // Smooth weighted round-robin pick (mutates rt.smoothCurrent for next request)
      const wOf = (s: T) => Math.max(0.01, cfg.weights?.[s.memberRef] ?? s.weight ?? 1)
      const totalW = pool.reduce((sum, s) => sum + wOf(s), 0)
      let bestIdx = 0
      let bestVal = -Infinity
      pool.forEach((s, i) => {
        const cur = (rt.smoothCurrent[s.keyId] || 0) + wOf(s)
        rt.smoothCurrent[s.keyId] = cur
        if (cur > bestVal + 1e-9) { bestVal = cur; bestIdx = i }
      })
      rt.smoothCurrent[pool[bestIdx].keyId] -= totalW
      const winner = pool[bestIdx]
      const rest = pool.filter((_, i) => i !== bestIdx).sort((a, b) => (rt.smoothCurrent[b.keyId] || 0) - (rt.smoothCurrent[a.keyId] || 0))
      ordered = [winner, ...rest]
    } else if (routing === 'usage' || routing === 'pace' || routing === '') {
      // Smart / quota-first / least-used / pace: least recent tokens first, then weight
      ordered = [...pool].sort((a, b) => {
        const ua = rt.usageTokens[a.keyId] || 0
        const ub = rt.usageTokens[b.keyId] || 0
        return ua - ub || byAccountPref(a, b)
      })
    } else if (routing === 'drain' || routing === 'pace-drain') {
      let basePool = [...pool]
      if (routing === 'pace-drain') {
        basePool.sort((a, b) => (rt.usageTokens[a.keyId] || 0) - (rt.usageTokens[b.keyId] || 0) || byAccountPref(a, b))
      }
      const curIdx = rt.drainCursor ? basePool.findIndex((s) => s.keyId === rt.drainCursor) : -1
      if (curIdx > 0) ordered = [basePool[curIdx], ...basePool.slice(0, curIdx), ...basePool.slice(curIdx + 1)]
      else ordered = basePool
    } else if (routing === 'fast') {
      const measured = pool.filter((s) => rt.speedMs[s.keyId] !== undefined)
      const unmeasured = pool.filter((s) => rt.speedMs[s.keyId] === undefined)
      measured.sort((a, b) => {
        const sa = rt.speedMs[a.keyId], sb = rt.speedMs[b.keyId]
        if (Math.abs(sa - sb) / Math.max(sa, sb, 1) < 0.1) return 0 // within 10% keep listed order
        return sa - sb
      })
      ordered = [...measured, ...unmeasured]
      if (unmeasured.length && (rt.requestNo || 0) % 5 === 0) {
        const firstUn = unmeasured[0]
        ordered = [firstUn, ...ordered.filter((s) => s.keyId !== firstUn.keyId)]
      }
    } else if (routing === 'expiring') {
      const isFreeTier = (s: T) => Boolean(s.isFree)
      const free = pool.filter(isFreeTier).sort((a, b) => (a.expiresAt || Infinity) - (b.expiresAt || Infinity))
      const paid = pool.filter((s) => !isFreeTier(s)).sort((a, b) => (rt.usageTokens[a.keyId] || 0) - (rt.usageTokens[b.keyId] || 0) || byAccountPref(a, b))
      ordered = [...free, ...paid]
    } else {
      // Legacy fallback 'random' / unknown group routing values: keep listed order
      ordered = pool
    }
  }

  // Group rules: matching rule targets lead (in rule order), others follow in strategy order
  const matchedTargets: string[] = []
  for (const rule of cfg.rules || []) {
    if (!ruleMatches(rule, rt)) continue
    for (const t of [rule.use, ...(rule.more || [])]) if (t && !matchedTargets.includes(t)) matchedTargets.push(t)
  }
  ordered = putTargetsFirst(ordered, matchedTargets)

  // Group 'first' (pinned first member / account): ahead of routing order (resting already excluded)
  if (cfg.first) {
    const f = cfg.first
    const isMatch = (s: T) =>
      s.memberRef === f ||
      s.memberRef === f.replace(/^member:/, '') ||
      s.keyId === f ||
      `${s.providerId}/${s.keyId}` === f
    ordered = [...ordered.filter(isMatch), ...ordered.filter((s) => !isMatch(s))]
  }

  return ordered
}
