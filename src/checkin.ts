import { getSetting, listKeys, putSetting, updateKey } from './db/store'
import { getFreshPluginAuth, getPluginRuntime, makeScopedClient, parseStoredAuth, type AuthHook, type PluginRuntime } from './plugins/runtime'

type AnyObj = Record<string, any>

export interface CheckinSettings {
  enabled: boolean // master switch for scheduled check-ins
  disabledProviders: string[] // provider ids excluded from auto check-in
  accountOverrides: Record<string, boolean> // keyRow.id -> true (force include) / false (exclude)
}

export const DEFAULT_CHECKIN_SETTINGS: CheckinSettings = { enabled: true, disabledProviders: [], accountOverrides: {} }

const VALID_OUTCOMES = new Set(['claimed', 'done', 'ineligible', 'inactive', 'captcha', 'action_required', 'failed'])
const TERMINAL_TODAY = new Set(['claimed', 'done', 'ineligible', 'inactive', 'captcha', 'action_required'])

export function beijingDay(now = Date.now()): string {
  return new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10)
}

export async function getCheckinSettings(db: D1Database): Promise<CheckinSettings> {
  const cur = await getSetting<Partial<CheckinSettings>>(db, 'checkin_settings', {})
  return {
    enabled: cur.enabled ?? DEFAULT_CHECKIN_SETTINGS.enabled,
    disabledProviders: Array.isArray(cur.disabledProviders) ? cur.disabledProviders : [],
    accountOverrides: cur.accountOverrides && typeof cur.accountOverrides === 'object' ? cur.accountOverrides : {},
  }
}

export async function saveCheckinSettings(db: D1Database, patch: Partial<CheckinSettings>): Promise<CheckinSettings> {
  const next = { ...(await getCheckinSettings(db)), ...patch }
  await putSetting(db, 'checkin_settings', next)
  return next
}

function accountIncluded(settings: CheckinSettings, pid: string, keyId: string, metadata: AnyObj): boolean {
  if (keyId in settings.accountOverrides) return Boolean(settings.accountOverrides[keyId])
  if (metadata.checkin === false) return false
  if (settings.disabledProviders.includes(pid)) return false
  return true
}

export interface CheckinRunItem {
  provider: string
  keyId: string
  account: string
  outcome: string
  credit?: number
  streak?: number
  message?: string
}

export async function runAccountCheckin(db: D1Database, rt: PluginRuntime, pid: string, keyId: string): Promise<CheckinRunItem> {
  const authHook = rt.authHooks.get(pid) as AuthHook | undefined
  const keyRow = (await listKeys(db, pid)).find((k) => k.id === keyId)
  if (!authHook?.checkin || !keyRow) throw new Error(`Check-in is not available for ${pid}/${keyId}`)

  // Refresh token if needed, and provide scoped client so checkin hook can persist refreshed tokens.
  const current = await getFreshPluginAuth(db, keyRow, authHook)
  let liveAuth: AnyObj = current
  const client = makeScopedClient(db, keyRow, () => liveAuth, (v) => { liveAuth = v })
  const getAuth = async () => liveAuth

  let res: AnyObj = {}
  try {
    const raw = await Promise.race([
      Promise.resolve(authHook.checkin(getAuth, { id: pid, client })),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Check-in timed out after 30s')), 30000)),
    ])
    res = (raw && typeof raw === 'object') ? raw as AnyObj : {}
  } catch (e) {
    res = { outcome: 'failed', message: e instanceof Error ? e.message : String(e) }
  }
  const outcome = VALID_OUTCOMES.has(res.outcome) ? String(res.outcome) : 'failed'
  const normalized: AnyObj = { ...res, outcome }
  void client

  const prev = parseStoredAuth(keyRow.secret)
  void prev
  const meta = { ...keyRow.metadata }
  const today = beijingDay()
  const attemptsToday = meta.lastCheckinDate === today ? Number(meta.checkinAttempts || 0) + 1 : 1
  meta.lastCheckinDate = today
  meta.checkinAttempts = attemptsToday
  meta.lastCheckinAt = Date.now()
  meta.lastCheckinResult = normalized
  await updateKey(db, keyId, { metadata: meta })

  return {
    provider: pid,
    keyId,
    account: keyRow.label,
    outcome,
    ...(res.credit !== undefined ? { credit: Number(res.credit) } : {}),
    ...(res.streak !== undefined ? { streak: Number(res.streak) } : {}),
    ...(res.message ? { message: String(res.message).slice(0, 300) } : {}),
  }
}

// Runs scheduled (or forced) check-ins. Per Beijing day, terminal outcomes are not repeated;
// 'failed' outcomes are retried on later runs up to 4 attempts/day (like magpie's later retry).
export async function runScheduledCheckins(db: D1Database, opts: { force?: boolean; provider?: string } = {}): Promise<{ ran: number; skipped: number; results: CheckinRunItem[] }> {
  const settings = await getCheckinSettings(db)
  if (!settings.enabled && !opts.force) return { ran: 0, skipped: 0, results: [] }
  const rt = await getPluginRuntime(db)
  const today = beijingDay()
  const results: CheckinRunItem[] = []
  let skipped = 0

  for (const [pid, authHook] of rt.authHooks) {
    if (!authHook.checkin) continue
    if (opts.provider && opts.provider !== pid) continue
    if (settings.disabledProviders.includes(pid) && !opts.force) { skipped++; continue }
    const keys = await listKeys(db, pid)
    for (const k of keys) {
      if (!k.enabled && !opts.force) continue
      if (!accountIncluded(settings, pid, k.id, k.metadata)) { skipped++; continue }
      const meta = k.metadata || {}
      if (!opts.force && meta.lastCheckinDate === today) {
        const prevOutcome = String((meta.lastCheckinResult as AnyObj)?.outcome || '')
        const attempts = Number(meta.checkinAttempts || 1)
        if (TERMINAL_TODAY.has(prevOutcome) || attempts >= 4) { skipped++; continue }
      }
      try {
        results.push(await runAccountCheckin(db, rt, pid, k.id))
      } catch (e) {
        results.push({ provider: pid, keyId: k.id, account: k.label, outcome: 'failed', message: e instanceof Error ? e.message : String(e) })
      }
    }
  }
  await putSetting(db, 'last_checkin_run', { at: Date.now(), beijingDay: today, count: results.length, results })
  return { ran: results.length, skipped, results }
}
