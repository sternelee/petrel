// Vendor Coding Plan quota readers ported from magpie's internal/provider/planquota.go
// and commandcode_plan.go (Zhipu GLM / Z.ai, Kimi Code, Command Code).

export interface PlanWindow {
  name: string
  used?: number
  span?: number // seconds
  resetsAt?: string // ISO string
  display?: string
  balance?: number
  unit?: string
  aside?: boolean
  [k: string]: unknown
}

export interface PlanQuotaResult {
  plan?: string
  user?: string
  renew?: string
  windows: PlanWindow[]
  error?: string
  signIn?: string
  source: 'zhipu' | 'zhipu-team' | 'kimi-code' | 'commandcode' | 'openrouter' | 'minimax'
}

type AnyObj = Record<string, any>

export function hostOfUrl(u: string): string {
  try { return new URL(u).hostname.toLowerCase() } catch { return '' }
}

// Returns a plan quota descriptor for providers magpie knows how to query, else null.
export function planQuotaSourceFor(baseUrl: string, presetId?: string): { kind: PlanQuotaResult['source']; url: string; bearer: boolean; team?: boolean } | null {
  const h = hostOfUrl(baseUrl)
  if (h === 'open.bigmodel.cn' || h === 'api.z.ai') {
    return { kind: 'zhipu', url: `https://${h}/api/monitor/usage/quota/limit`, bearer: false }
  }
  if ((h === 'api.kimi.com' || h === 'api.kimi.ai') && (baseUrl.includes('/coding') || String(presetId || '').startsWith('kimi-code'))) {
    let u = baseUrl.replace(/\/+$/, '')
    if (u.endsWith('/coding')) u += '/v1'
    return { kind: 'kimi-code', url: `${u}/usages`, bearer: true }
  }
  if (h === 'openrouter.ai') {
    return { kind: 'openrouter', url: 'https://openrouter.ai/api/v1/credits', bearer: true }
  }
  if (h === 'api.minimaxi.com' || h === 'api.minimax.io') {
    return { kind: 'minimax', url: `https://${h}/v1/token_plan/remains`, bearer: true }
  }
  if (h === 'api.commandcode.ai') {
    return { kind: 'commandcode', url: 'https://api.commandcode.ai/alpha/billing/credits', bearer: true }
  }
  return null
}

function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    if (Number.isFinite(n)) return n
  }
  return undefined
}

function clampPct(n: number): number {
  return Math.max(0, Math.min(100, n))
}

function parseResetIso(d: AnyObj): string | undefined {
  if (!d) return undefined
  for (const k of ['resetTime', 'resetAt', 'reset_at', 'reset_time']) {
    const v = d[k]
    if (typeof v === 'string' && v.trim()) {
      const t = Date.parse(v)
      if (!Number.isNaN(t)) return new Date(t).toISOString()
    }
    const n = num(v)
    if (n !== undefined && n > 0) return new Date(n > 1e11 ? n : n * 1000).toISOString()
  }
  return undefined
}

// ---- Zhipu GLM ----

export function zhipuEnvelopeError(b: AnyObj): { code: number; msg: string; status: number } | null {
  if (b?.success !== false) return null
  const code = Number(b?.code || 0)
  const msg = String(b?.msg || '').trim()
  if (!code && !msg) return null
  let status = 502
  if (code >= 1000 && code <= 1005) status = 401
  else if (code === 1113 || (code >= 1302 && code <= 1399)) status = 429
  else if (code === 1220) status = 403
  else if ((code >= 1210 && code <= 1229) || code === 1261 || code === 1301) status = 400
  return { code, msg, status }
}

export function parseZhipuPlan(body: AnyObj): { plan?: string; windows: PlanWindow[] } {
  const env = zhipuEnvelopeError(body)
  if (env) {
    const err = new Error(`${env.code} ${env.msg}`.trim()) as Error & { status?: number }
    err.status = env.status
    throw err
  }
  if (body?.success === false || !body?.data) {
    throw new Error(String(body?.msg || 'no plan in the reply'))
  }
  const d = body.data
  const wins: PlanWindow[] = []
  for (const l of d.limits || []) {
    const w: PlanWindow = { name: 'Allowance' }
    const p = num(l.percentage)
    if (p !== undefined) w.used = p
    const rt = num(l.nextResetTime)
    if (rt && rt > 0) w.resetsAt = new Date(rt).toISOString()
    const lt = String(l.type || '').toUpperCase()
    if (lt === 'TIME_LIMIT') {
      w.name = 'MCP · Month'
      w.aside = true
      w.span = 30 * 86400
    } else if (Number(l.unit) === 3) {
      const n = Math.max(Number(l.number) || 0, 1)
      const hours = Number(l.number) <= 0 ? 5 : n
      w.name = `${hours} hours`
      w.span = hours * 3600
    } else if (Number(l.unit) === 6) {
      w.name = '7 days'
      w.span = 7 * 86400
    }
    wins.push(w)
  }
  wins.sort((a, b) => Number(Boolean(a.aside)) - Number(Boolean(b.aside)))
  const level = String(d.level || '').trim()
  const plan = level ? level[0].toUpperCase() + level.slice(1) : undefined
  return { plan, windows: wins }
}

// ---- Kimi Code ----

export function parseKimiCodePlan(b: AnyObj): { windows: PlanWindow[] } {
  const limits = Array.isArray(b.limits) ? b.limits : []
  const out: PlanWindow[] = []

  const windowFromRow = (d: AnyObj, name: string, spanSec: number): PlanWindow | null => {
    if (!d) return null
    const limit = num(d.limit)
    if (limit === undefined || limit <= 0) return null
    let used = num(d.used)
    if (used === undefined) {
      const left = num(d.remaining)
      if (left === undefined) return null
      used = limit - left
    }
    return { name, span: spanSec, used: clampPct((used / limit) * 100), resetsAt: parseResetIso(d) }
  }

  for (const l of limits) {
    const win = l.window || {}
    const d = l.detail || win
    const n = num(win.duration) || 0
    const unit = String(win.timeUnit || '').toUpperCase()
    let spanSec = 0
    if (unit.includes('MINUTE')) spanSec = n * 60
    else if (unit.includes('HOUR')) spanSec = n * 3600
    else if (unit.includes('DAY')) spanSec = n * 86400
    else if (unit.includes('WEEK')) spanSec = n * 7 * 86400
    else if (unit.includes('MONTH')) spanSec = n * 30 * 86400

    let name = 'Allowance'
    if (spanSec === 30 * 86400) name = 'Month'
    else if (spanSec > 86400 && spanSec % 86400 === 0) name = `${spanSec / 86400} days`
    else if (spanSec >= 3600 && spanSec % 3600 === 0) name = `${spanSec / 3600} hours`
    else if (spanSec > 0) name = `${Math.round(spanSec / 60)} minutes`
    const w = windowFromRow(d, name, spanSec)
    if (w) out.push(w)
  }
  const wk = windowFromRow(b.usage, '7 days', 7 * 86400)
  if (wk) out.push(wk)

  // Monthly / ratio shares from `usages` replace same-span windows (magpie behavior)
  const camel = (s: string) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase())
  const shareDefs: [string, string, number][] = [
    ['limit_5h', '5 hours', 5 * 3600],
    ['limit_7d', '7 days', 7 * 86400],
    ['limit_month_total', 'Month', 30 * 86400],
    ['limit_month_code', 'Month', 30 * 86400],
  ]
  const shares: PlanWindow[] = []
  for (const [key, name, spanSec] of shareDefs) {
    const d = b.usages?.[key] || b.usages?.[camel(key)]
    if (!d) continue
    if (shares.some((s) => s.span === spanSec)) continue
    const ratio = num(d.used_ratio ?? d.usedRatio)
    if (ratio === undefined) continue
    shares.push({ name, span: spanSec, used: clampPct(ratio * 100), resetsAt: parseResetIso(d) })
  }
  if (shares.length) {
    for (let i = out.length - 1; i >= 0; i--) if (shares.some((s) => s.span === out[i].span)) out.splice(i, 1)
    out.push(...shares)
    out.sort((a, b) => (a.span || Number.MAX_SAFE_INTEGER) - (b.span || Number.MAX_SAFE_INTEGER))
  }
  if (!out.length) throw new Error('no usage in the reply')

  // Booster wallet (加油包)
  const wallet = b.booster_wallet || b.boosterWallet
  const bal = wallet?.balance
  if (bal && bal.type === 'BOOSTER') {
    const amount = num(bal.amount)
    if (amount !== undefined && amount > 0) {
      const l = num(bal.amountLeft)
      const left = l !== undefined && l > 0 ? Math.round(l / 1e6) / 100 : 0
      let unit = 'USD'
      for (const k of ['monthlyChargeLimit', 'monthlyUsed']) {
        if (wallet[k]?.currency) { unit = String(wallet[k].currency); break }
      }
      out.push({ name: 'Extra usage', balance: left, unit, aside: true })
    }
  }
  return { windows: out }
}

// ---- Command Code ----

const CMD_PLANS = [
  { id: 'individual-provider', name: 'Provider', monthly: 0, units: false },
  { id: 'individual-pro-v1', name: 'Pro', monthly: 80, units: true },
  { id: 'individual-goat', name: 'GOAT', monthly: 70, units: true },
  { id: 'individual-ultra', name: 'Ultra', monthly: 300, units: false },
  { id: 'individual-max', name: 'Max', monthly: 150, units: false },
  { id: 'individual-pro', name: 'Pro', monthly: 30, units: true },
  { id: 'individual-go', name: 'Go', monthly: 10, units: true },
  { id: 'teams-pro', name: 'Teams Pro', monthly: 40, units: false },
]

function cmdPlanOf(id: string): { name: string; monthly: number; units: boolean } {
  const s = String(id || '').toLowerCase().replace(/_/g, '-')
  for (const p of CMD_PLANS) if (s.startsWith(p.id)) return { name: p.name, monthly: p.monthly, units: p.units }
  return { name: '', monthly: 0, units: false }
}

function cmdResetTime(v: unknown): string | undefined {
  if (typeof v === 'string' && v.trim()) {
    const t = Date.parse(v)
    if (!Number.isNaN(t)) return new Date(t).toISOString()
  }
  const n = num(v)
  if (!n || n <= 0) return undefined
  return new Date(n < 1e12 ? n * 1000 : n).toISOString()
}

export function parseCommandCodePlan(c: AnyObj, periodEndIso?: string, renew?: string): { plan?: string; windows: PlanWindow[] } {
  const wins: PlanWindow[] = []
  const wl = c?.windowLimits
  for (const item of [
    { name: '5 hours', span: 5 * 3600, w: wl?.fiveHour },
    { name: 'Weekly', span: 7 * 86400, w: wl?.weekly },
  ]) {
    if (!item.w) continue
    const used = num(item.w.used)
    const cap = num(item.w.cap)
    if (used === undefined || cap === undefined || cap <= 0) continue
    wins.push({ name: item.name, span: item.span, used: Math.min(100, (Math.max(0, used) / cap) * 100), resetsAt: cmdResetTime(item.w.resetAt) })
  }

  const planId = String(c?.credits?.planId || '')
  const info = cmdPlanOf(planId)
  let monthly = 0
  let left = 0
  let known = false
  const vals = [c?.credits?.monthlyCredits, c?.credits?.purchasedCredits, c?.credits?.freeCredits]
  vals.forEach((v, i) => {
    const n = num(v)
    if (n !== undefined) {
      const m = Math.max(0, n)
      if (i === 0) monthly = m
      left += m
      known = true
    }
  })

  let plan = info.name || undefined
  const cleanEnd = periodEndIso && Date.parse(periodEndIso) > Date.now() ? periodEndIso : undefined
  if (info.monthly > 0 && info.units) {
    const pool = Math.max(info.monthly, monthly)
    let display = `${Number((pool - monthly).toFixed(2))} / ${Number(pool.toFixed(2))} credits`
    const extra = left - monthly
    if (extra > 0.01) display += ` + $${extra.toFixed(2)} extra`
    wins.push({ name: 'Credits', span: 30 * 86400, used: Math.min(100, ((pool - monthly) / pool) * 100), display, resetsAt: cleanEnd })
  } else if (info.monthly > 0) {
    const pool = Math.max(info.monthly, monthly) + left - monthly
    if (pool > 0) wins.push({ name: 'Credits', span: 30 * 86400, used: Math.min(100, ((pool - left) / pool) * 100), display: `$${(pool - left).toFixed(2)} / $${pool.toFixed(2)}`, resetsAt: cleanEnd })
  } else if (!wins.length && known && left > 0) {
    wins.push({ name: '余额', balance: Number(left.toFixed(2)), unit: 'USD' })
  }
  if (!wins.length && !plan) throw new Error('no plan in the reply')
  return { plan, windows: wins }
}


// ---- OpenRouter credits & key limit ----
export function parseOpenRouterCredits(c: AnyObj, keyInfo?: AnyObj | null): { windows: PlanWindow[] } {
  const total = num(c?.data?.total_credits)
  if (total === undefined) throw new Error('no credits in the reply')
  const used = num(c.data.total_usage) ?? 0
  const left = Math.max(0, total - used)
  const wins: PlanWindow[] = []
  if (keyInfo && keyInfo.limit !== null && keyInfo.limit !== undefined) {
    const lim = num(keyInfo.limit)
    const limLeft = num(keyInfo.limit_remaining)
    const kUsed = num(keyInfo.usage)
    if (lim !== undefined && lim > 0) {
      const lRem = limLeft !== undefined ? limLeft : Math.max(0, lim - (kUsed || 0))
      const usedPct = limLeft !== undefined ? clampPct((1 - limLeft / lim) * 100) : clampPct(((kUsed || 0) / lim) * 100)
      wins.push({ name: 'Key limit', used: usedPct, display: `$${Number(lRem.toFixed(2))} left of $${Number(lim.toFixed(2))}`, span: 30 * 86400 })
    }
  }
  wins.push({ name: 'Credits 余额', balance: Number(left.toFixed(2)), unit: 'USD', balanceText: '$' + left.toFixed(2) })
  if (total > 0) wins.push({ name: 'Credits 已用', used: clampPct((used / total) * 100), aside: true, display: `$${used.toFixed(2)} / $${total.toFixed(2)}（购买额度）` })
  return { windows: wins }
}

// ---- MiniMax Token Plan (magpie readMiniMaxPlan) ----
function miniMaxCount(count: number | undefined, total: number | undefined, left: number | undefined): { used: number; total: number } | null {
  if (count === undefined || total === undefined || left === undefined || total <= 0 || count < 0 || count > total) return null
  const asUsed = Math.abs(((total - count) / total) * 100 - left)
  const asLeft = Math.abs((count / total) * 100 - left)
  if (Math.min(asUsed, asLeft) > 1) return null
  return asUsed < asLeft ? { used: count, total } : { used: total - count, total }
}

export function parseMiniMaxPlan(b: AnyObj): { windows: PlanWindow[] } {
  if (!b.base_resp) throw new Error('no plan in the reply')
  if (Number(b.base_resp.status_code) !== 0) throw new Error(String(b.base_resp.status_msg || `MiniMax said ${b.base_resp.status_code}`))
  const toMs = (n: number) => (n < 1e12 ? n * 1000 : n)
  const out: PlanWindow[] = []
  for (const k of b.model_remains || []) {
    const mName = String(k.model_name || '').trim()
    if (!mName || (Number(k.current_interval_status) === 3 && Number(k.current_weekly_status) === 3 && !k.current_interval_total_count && !k.current_weekly_total_count)) continue
    const general = mName.toLowerCase() === 'general'
    const intervals: [number | undefined, number, number, number, boolean, number | undefined, number | undefined][] = [
      [num(k.current_interval_remaining_percent), Number(k.current_interval_status), Number(k.start_time), Number(k.end_time), false, num(k.current_interval_usage_count), num(k.current_interval_total_count)],
      [num(k.current_weekly_remaining_percent), Number(k.current_weekly_status), Number(k.weekly_start_time), Number(k.weekly_end_time), true, num(k.current_weekly_usage_count), num(k.current_weekly_total_count)],
    ]
    for (const [left, status, start, end, week, count, total] of intervals) {
      if (status === 3 || (left === undefined && status !== 2)) continue
      let used = 100
      if (status !== 2 && left !== undefined) used = clampPct(100 - left)
      let span = 0
      if (start > 0 && end > start) span = (toMs(end) - toMs(start)) / 1000
      else if (week) span = 7 * 86400
      let name = 'Allowance'
      if (week) name = '7 days'
      else if (span > 86400 && span % 86400 === 0) name = `${span / 86400} days`
      else if (span >= 3600 && span % 3600 === 0) name = `${span / 3600} hours`
      else if (span > 0) name = `${Math.round(span / 60)} minutes`
      const w: PlanWindow = { name, span, used }
      if (end > 0) w.resetsAt = new Date(toMs(end)).toISOString()
      const cnt = miniMaxCount(count, total, left)
      if (cnt) {
        w.amount = status === 2 ? cnt.total : cnt.used
        w.limit = cnt.total
        w.display = `${w.amount} / ${w.limit}`
        if (mName.toLowerCase() === 'video') w.unit = 'videos'
      }
      if (!general) {
        w.name = mName[0].toUpperCase() + mName.slice(1) + ' · ' + w.name
        w.aside = true
      }
      out.push(w)
    }
  }
  // General windows first
  out.sort((a, b) => Number(Boolean(a.aside)) - Number(Boolean(b.aside)))
  return { windows: out }
}

// ---- Fetcher for API-key providers ----

async function getJson(url: string, headers: Record<string, string>, timeoutMs = 12000): Promise<{ status: number; body: AnyObj }> {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'Accept-Language': 'en-US,en', ...headers }, signal: AbortSignal.timeout(timeoutMs) })
  const body = (await res.json().catch(() => ({}))) as AnyObj
  return { status: res.status, body }
}

export async function fetchProviderPlanQuota(baseUrl: string, presetId: string | undefined, key: string, options: AnyObj = {}): Promise<PlanQuotaResult> {
  const src = planQuotaSourceFor(baseUrl, presetId)
  if (!src) throw new Error('该供应商没有已知的套餐额度接口')

  if (src.kind === 'zhipu') {
    const headers = { Authorization: key }
    let parsed: { plan?: string; windows: PlanWindow[] } | null = null
    let errMsg = ''
    let signIn: string | undefined
    try {
      const r = await getJson(src.url, headers)
      parsed = parseZhipuPlan(r.body)
    } catch (e) {
      errMsg = e instanceof Error ? e.message : String(e)
      const st = (e as any)?.status || 0
      if (st === 401 || st === 403) signIn = 'expired'
    }
    // Team fallback when personal returned no windows or errored (not key refusal)
    if ((!parsed || !parsed.windows.length) && !signIn) {
      try {
        const teamHeaders: Record<string, string> = { Authorization: key }
        if (options.teamOrg && options.teamProject) {
          teamHeaders['Bigmodel-Organization'] = String(options.teamOrg)
          teamHeaders['Bigmodel-Project'] = String(options.teamProject)
          teamHeaders['Set-Language'] = hostOfUrl(src.url).includes('bigmodel.cn') ? 'zh' : 'en'
        }
        const tr = await getJson(src.url + '?type=2', teamHeaders)
        const tp = parseZhipuPlan(tr.body)
        if (tp.windows.length) return { source: 'zhipu-team', plan: tp.plan || 'GLM Coding Team', windows: tp.windows }
      } catch (e) { if (!errMsg) errMsg = e instanceof Error ? e.message : String(e) }
      if (!parsed && errMsg) return { source: 'zhipu', error: errMsg, signIn, windows: [] }
    }
    // Personal booster pack (bigmodel.cn only)
    if (parsed && hostOfUrl(src.url) === 'open.bigmodel.cn') {
      try {
        const br = await getJson('https://open.bigmodel.cn/api/biz/boosterPack/usage/remaining', { Authorization: key }, 8000)
        const d = br.body?.data || {}
        const pct = num(d.remainingPercent)
        if (br.body?.success !== false && pct !== undefined) {
          const leftRaw = num(d.totalBalance)
          const total = num(d.totalMagnitude)
          const left = Math.max(0, leftRaw !== undefined ? leftRaw : (total || 0) * pct / 100)
          parsed.windows.push({ name: 'Booster pack', balance: Number(left.toFixed(2)), unit: 'credits', aside: true })
        }
      } catch {}
    }
    if (parsed) return { source: 'zhipu', plan: parsed.plan || (signIn ? undefined : 'GLM Coding Plan'), windows: parsed.windows }
    return { source: 'zhipu', error: errMsg || 'no plan in the reply', signIn, windows: [] }
  }

  if (src.kind === 'kimi-code') {
    const r = await getJson(src.url, { Authorization: `Bearer ${key}` }, 15000)
    if (r.status >= 300) {
      return { source: 'kimi-code', error: `HTTP ${r.status}：${JSON.stringify(r.body?.error?.message || r.body?.msg || r.body).slice(0, 180)}`, signIn: r.status === 401 ? 'expired' : undefined, windows: [] }
    }
    try {
      const p = parseKimiCodePlan(r.body)
      return { source: 'kimi-code', plan: 'Kimi Code', windows: p.windows }
    } catch (e) {
      return { source: 'kimi-code', error: e instanceof Error ? e.message : String(e), windows: [] }
    }
  }

  if (src.kind === 'openrouter') {
    const r = await getJson(src.url, { Authorization: `Bearer ${key}` }, 10000)
    if (r.status >= 300) {
      return { source: 'openrouter', plan: 'OpenRouter', error: `HTTP ${r.status}：${String(r.body?.error?.message || r.body?.message || '').slice(0, 160)}`, signIn: r.status === 401 ? 'expired' : undefined, windows: [] }
    }
    let keyInfo: AnyObj | null = null
    try {
      const kr = await getJson('https://openrouter.ai/api/v1/key', { Authorization: `Bearer ${key}` }, 8000)
      if (kr.status < 300) keyInfo = kr.body?.data || null
    } catch {}
    try {
      const p = parseOpenRouterCredits(r.body, keyInfo)
      return { source: 'openrouter', plan: 'OpenRouter', windows: p.windows }
    } catch (e) {
      return { source: 'openrouter', plan: 'OpenRouter', error: e instanceof Error ? e.message : String(e), windows: [] }
    }
  }

  if (src.kind === 'minimax') {
    const h = hostOfUrl(src.url)
    if ((h === 'api.minimaxi.com' || h === 'api.minimax.cn') && key.startsWith('sk-api-')) {
      return { source: 'minimax', error: 'no plan in the reply', windows: [] } // pay-as-you-go wallet key, not Coding Plan
    }
    const r = await getJson(src.url, { Authorization: `Bearer ${key}` }, 12000)
    if (r.status >= 300) {
      return { source: 'minimax', plan: 'MiniMax Token Plan', error: `HTTP ${r.status}：${String(r.body?.base_resp?.status_msg || r.body?.error?.message || '').slice(0, 160)}`, signIn: r.status === 401 ? 'expired' : undefined, windows: [] }
    }
    try {
      const p = parseMiniMaxPlan(r.body)
      return { source: 'minimax', plan: 'MiniMax Token Plan', windows: p.windows }
    } catch (e) {
      return { source: 'minimax', error: e instanceof Error ? e.message : String(e), windows: [] }
    }
  }

  // Command Code
  const r = await getJson(src.url, { Authorization: `Bearer ${key}` }, 12000)
  if (r.status >= 300) {
    return { source: 'commandcode', plan: 'Command Code', error: `HTTP ${r.status}：${String(r.body?.error?.message || r.body?.message || JSON.stringify(r.body)).slice(0, 180)}`, signIn: r.status === 401 ? 'expired' : undefined, windows: [] }
  }
  let periodEnd: string | undefined
  let renew: string | undefined
  let subPlanId = ''
  try {
    const sr = await getJson('https://api.commandcode.ai/alpha/billing/subscriptions', { Authorization: `Bearer ${key}` }, 8000)
    const d = sr.body?.data
    if (d && sr.body?.success !== false && d.planId && d.status !== 'canceled' && d.status !== 'incomplete_expired') {
      subPlanId = String(d.planId)
      periodEnd = cmdResetTime(d.currentPeriodEnd)
      if (d.cancelAtPeriodEnd !== undefined) renew = d.cancelAtPeriodEnd ? 'off' : 'auto'
    }
  } catch {}
  try {
    const rawPlanId = String(r.body?.credits?.planId || '')
    if (!rawPlanId && subPlanId && r.body?.credits) r.body.credits.planId = subPlanId
    const p = parseCommandCodePlan(r.body, periodEnd, renew)
    return { source: 'commandcode', plan: p.plan || cmdPlanOf(subPlanId).name || undefined, renew, windows: p.windows }
  } catch (e) {
    return { source: 'commandcode', error: e instanceof Error ? e.message : String(e), windows: [] }
  }
}
