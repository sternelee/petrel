// Subscription OAuth (ChatGPT Plus/Pro Codex & Claude Pro/Max) on Cloudflare Workers.
// PKCE & token exchange use Web-standard fetch/crypto and global fetch at call time.

import { addKey, listKeys, listProviders, updateKey, upsertProvider } from '../db/store'
import type { ModelInfo, ProviderRow } from '../types'

export const CODEX_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann'
export const CODEX_AUTHORIZE_URL = 'https://auth.openai.com/oauth/authorize'
export const CODEX_TOKEN_URL = 'https://auth.openai.com/oauth/token'
export const CODEX_ISSUER = 'https://auth.openai.com'
export const CODEX_REDIRECT_URI = 'http://localhost:1455/auth/callback'
export const CODEX_DEVICE_REDIRECT = 'https://auth.openai.com/deviceauth/callback'
export const CODEX_DEVICE_PAGE = 'https://auth.openai.com/codex/device'
export const CODEX_SCOPES = 'openid profile email offline_access api.connectors.read api.connectors.invoke'
export const CODEX_VERSION = '0.177.0'

export const CLAUDE_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e'
export const CLAUDE_AUTHORIZE_URL = 'https://claude.ai/oauth/authorize'
export const CLAUDE_TOKEN_ENDPOINTS = [
  'https://platform.claude.com/v1/oauth/token',
  'https://api.anthropic.com/v1/oauth/token',
  'https://claude.ai/v1/oauth/token',
]
export const CLAUDE_REDIRECT_URI = 'https://platform.claude.com/oauth/code/callback'
export const CLAUDE_SCOPES = 'org:create_api_key user:profile user:inference'
export const CLAUDE_CLI_VERSION = '2.1.326'
export const CLAUDE_CODE_IDENTITY = "You are Claude Code, Anthropic's official CLI for Claude."
const CLAUDE_CODE_IDENTITIES = [
  CLAUDE_CODE_IDENTITY,
  "You are Claude Code, Anthropic's official CLI for Claude, running within the Claude Agent SDK.",
  'You are a Claude agent, built on Anthropic\'s Claude Agent SDK.',
]

export const CODEX_BASE = 'https://chatgpt.com/backend-api/codex'
export const CLAUDE_BASE = 'https://api.anthropic.com/v1'

export const CODEX_STARTER_MODELS: ModelInfo[] = [
  { id: 'gpt-5.5', name: 'GPT-5.5', limit: { context: 400000, output: 128000 }, reasoning: true },
  { id: 'gpt-5.4', name: 'GPT-5.4', limit: { context: 400000, output: 128000 }, reasoning: true },
  { id: 'gpt-5.3-codex', name: 'GPT-5.3 Codex', limit: { context: 400000, output: 128000 }, reasoning: true },
  { id: 'gpt-5.2-codex', name: 'GPT-5.2 Codex', limit: { context: 400000, output: 128000 }, reasoning: true },
  { id: 'gpt-5.2', name: 'GPT-5.2', limit: { context: 400000, output: 128000 }, reasoning: true },
]

export const CLAUDE_STARTER_MODELS: ModelInfo[] = [
  { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', limit: { context: 200000, output: 64000 }, reasoning: true },
  { id: 'claude-opus-4-6', name: 'Claude Opus 4.6', limit: { context: 200000, output: 64000 }, reasoning: true },
  { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', limit: { context: 200000, output: 64000 }, reasoning: true },
  { id: 'claude-opus-4-5', name: 'Claude Opus 4.5', limit: { context: 200000, output: 64000 }, reasoning: true },
  { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', limit: { context: 200000, output: 64000 } },
]

export const OAUTH_PROVIDER_INFO = [
  { kind: 'codex', defaultId: 'chatgpt', name: 'ChatGPT Plus / Pro', subtitle: 'Codex 订阅 · 支持设备码登录（推荐）或浏览器授权', methods: ['device', 'browser'] },
  { kind: 'claude', defaultId: 'claude', name: 'Claude Pro / Max', subtitle: 'Claude Code 订阅 · 浏览器授权后粘贴授权码', methods: ['browser'] },
]

// ---- Encoding & PKCE ----

function b64UrlEncode(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function b64UrlDecodeToString(s: string): string {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/')
  const padded = pad + '='.repeat((4 - (pad.length % 4)) % 4)
  const bin = atob(padded)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

export async function makePkce(): Promise<{ verifier: string; challenge: string; state: string }> {
  const vb = crypto.getRandomValues(new Uint8Array(32))
  const verifier = b64UrlEncode(vb)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  const challenge = b64UrlEncode(digest)
  const sb = crypto.getRandomValues(new Uint8Array(24))
  const state = Array.from(sb, (b) => b.toString(16).padStart(2, '0')).join('')
  return { verifier, challenge, state }
}

export function buildCodexAuthUrl(challenge: string, state: string): string {
  const q = new URLSearchParams({
    response_type: 'code', client_id: CODEX_CLIENT_ID, redirect_uri: CODEX_REDIRECT_URI,
    scope: CODEX_SCOPES, code_challenge: challenge, code_challenge_method: 'S256',
    id_token_add_organizations: 'true', codex_cli_simplified_flow: 'true', state, originator: 'codex_cli_rs',
  })
  return `${CODEX_AUTHORIZE_URL}?${q.toString()}`
}

export function buildClaudeAuthUrl(challenge: string, state: string): string {
  const q = new URLSearchParams({
    code: 'true', response_type: 'code', client_id: CLAUDE_CLIENT_ID, redirect_uri: CLAUDE_REDIRECT_URI,
    scope: CLAUDE_SCOPES, code_challenge: challenge, code_challenge_method: 'S256', state,
  })
  return `${CLAUDE_AUTHORIZE_URL}?${q.toString()}`
}

export function parsePastedCode(rawInput: string, expectedState?: string): { code: string; state?: string } {
  const input = String(rawInput || '').trim()
  if (!input) throw new Error('请粘贴授权码或浏览器地址栏中的完整回调 URL')
  let code = ''
  let state = ''
  if (/^https?:\/\//i.test(input)) {
    try {
      const u = new URL(input)
      code = u.searchParams.get('code') || ''
      state = u.searchParams.get('state') || ''
    } catch { throw new Error('粘贴的 URL 无法解析') }
  } else if (input.includes('code=') && input.includes('state=')) {
    const sp = new URLSearchParams(input.replace(/^\?/, ''))
    code = sp.get('code') || ''
    state = sp.get('state') || ''
  } else {
    const hash = input.indexOf('#')
    if (hash > 0) { code = input.slice(0, hash); state = input.slice(hash + 1) }
    else code = input
  }
  code = decodeURIComponent(code).trim()
  state = decodeURIComponent(state).trim()
  if (!code) throw new Error('未能从中解析出授权码（code）')
  if (expectedState && state && state !== expectedState) throw new Error('state 与本次登录不匹配，请使用本次弹窗给出的授权链接（不要混用其他次登录的授权码）')
  return { code, state: state || expectedState }
}

export function decodeJwtPayload(jwt: string): Record<string, any> {
  try {
    const part = String(jwt || '').split('.')[1]
    if (!part) return {}
    return JSON.parse(b64UrlDecodeToString(part)) || {}
  } catch { return {} }
}

function codexHeaders(): Record<string, string> {
  return {
    originator: 'codex_cli_rs',
    'User-Agent': `codex_cli_rs/${CODEX_VERSION} (Mac OS X 26.6.0; arm64)`,
  }
}

export function extractCodexAccountInfo(idToken: string | undefined) {
  const claims = idToken ? decodeJwtPayload(idToken) : {}
  const auth = claims['https://api.openai.com/auth'] || {}
  return {
    accountId: String(auth.chatgpt_account_id || ''),
    planRaw: String(auth.chatgpt_plan_type || ''),
    email: String(claims.email || ''),
  }
}

export function formatPlanName(raw: string | undefined): string | undefined {
  const p = String(raw || '').trim().toLowerCase()
  if (!p) return undefined
  const map: Record<string, string> = { plus: 'Plus', pro: 'Pro', free: 'Free', team: 'Team', business: 'Business', enterprise: 'Enterprise', max: 'Max' }
  return map[p] || p.charAt(0).toUpperCase() + p.slice(1)
}

// ---- Token exchange & refresh ----

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  })
  const text = await res.text()
  let json: any = {}
  try { json = JSON.parse(text) } catch {}
  return { status: res.status, ok: res.ok, json, text }
}

async function postForm(url: string, form: Record<string, string>, headers: Record<string, string> = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(30000),
  })
  const text = await res.text()
  let json: any = {}
  try { json = JSON.parse(text) } catch {}
  return { status: res.status, ok: res.ok, json, text }
}

export interface OAuthTokens {
  access: string
  refresh: string
  expires: number
  idToken?: string
  accountId?: string
  plan?: string
  email?: string
}

export async function exchangeCodexCode(code: string, verifier: string, redirectUri: string): Promise<OAuthTokens> {
  const r = await postForm(CODEX_TOKEN_URL, {
    grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: CODEX_CLIENT_ID, code_verifier: verifier,
  }, codexHeaders())
  if (!r.ok || !r.json?.access_token || !r.json?.refresh_token) {
    throw new Error(`ChatGPT Token 交换失败（HTTP ${r.status}）：${String(r.json?.error_description || r.json?.error || r.text).slice(0, 220)}`)
  }
  const info = extractCodexAccountInfo(r.json.id_token)
  const expiresIn = Number(r.json.expires_in || 3600)
  return {
    access: r.json.access_token, refresh: r.json.refresh_token,
    expires: Date.now() + expiresIn * 1000,
    idToken: r.json.id_token, accountId: info.accountId || undefined,
    plan: formatPlanName(info.planRaw), email: info.email || undefined,
  }
}

export async function startCodexDeviceAuth(): Promise<{ deviceAuthId: string; userCode: string; intervalSec: number }> {
  const r = await postJson(`${CODEX_ISSUER}/api/accounts/deviceauth/usercode`, { client_id: CODEX_CLIENT_ID }, codexHeaders())
  if (r.status === 404) throw new Error('ChatGPT 当前未开启设备码登录，请改用浏览器授权登录')
  if (r.status !== 200 || !r.json?.device_auth_id) {
    throw new Error(`ChatGPT 设备码申请失败（HTTP ${r.status}）：${r.text.slice(0, 200)}`)
  }
  const uc = r.json.user_code || r.json.usercode || ''
  const rawInt = Number(r.json.interval)
  return { deviceAuthId: String(r.json.device_auth_id), userCode: String(uc), intervalSec: Number.isFinite(rawInt) && rawInt > 0 ? rawInt : 5 }
}

export async function pollCodexDeviceOnce(deviceAuthId: string, userCode: string): Promise<{ status: 'pending' | 'done' | 'error'; auth?: OAuthTokens; error?: string }> {
  const r = await postJson(`${CODEX_ISSUER}/api/accounts/deviceauth/token`, { device_auth_id: deviceAuthId, user_code: userCode }, codexHeaders())
  if (r.status === 403 || r.status === 404) return { status: 'pending' }
  if (!r.ok) return { status: 'error', error: `ChatGPT 设备授权查询失败（HTTP ${r.status}）：${r.text.slice(0, 160)}` }
  const code = r.json?.authorization_code
  const verifier = r.json?.code_verifier
  if (!code || !verifier) return { status: 'pending' }
  try {
    const auth = await exchangeCodexCode(String(code), String(verifier), CODEX_DEVICE_REDIRECT)
    return { status: 'done', auth }
  } catch (e) {
    return { status: 'error', error: e instanceof Error ? e.message : String(e) }
  }
}

export async function refreshCodexTokens(stored: any): Promise<OAuthTokens> {
  const r = await postJson(CODEX_TOKEN_URL, {
    client_id: CODEX_CLIENT_ID, grant_type: 'refresh_token', refresh_token: stored.refresh, refresh_reason: 'proactive',
  }, codexHeaders())
  if (!r.ok || !r.json?.access_token) {
    const err = new Error(`ChatGPT Token 续期失败（HTTP ${r.status}）：${String(r.json?.error || r.json?.error_description || r.text).slice(0, 180)}`) as any
    if (r.status === 400 || r.status === 401) err.expired = true
    throw err
  }
  const info = extractCodexAccountInfo(r.json.id_token || stored.idToken)
  const expiresIn = Number(r.json.expires_in || 3600)
  return {
    access: r.json.access_token,
    refresh: r.json.refresh_token || stored.refresh,
    expires: Date.now() + expiresIn * 1000,
    idToken: r.json.id_token || stored.idToken,
    accountId: info.accountId || stored.accountId,
    plan: formatPlanName(info.planRaw) || stored.plan,
    email: info.email || stored.email,
  }
}

export async function exchangeClaudeCode(code: string, state: string | undefined, verifier: string): Promise<OAuthTokens> {
  const payload: Record<string, string> = {
    grant_type: 'authorization_code', code, redirect_uri: CLAUDE_REDIRECT_URI, client_id: CLAUDE_CLIENT_ID, code_verifier: verifier,
  }
  if (state) payload.state = state
  let lastMsg = ''
  for (const url of CLAUDE_TOKEN_ENDPOINTS) {
    try {
      const r = await postJson(url, payload, { 'User-Agent': 'claude-cli/2.1.326 (external, cli)' })
      if (r.ok && r.json?.access_token) {
        const info = extractCodexAccountInfo(r.json.id_token)
        return {
          access: r.json.access_token, refresh: r.json.refresh_token || '',
          expires: Date.now() + Number(r.json.expires_in || 28800) * 1000,
          email: info.email || undefined, plan: formatPlanName(r.json.subscription_type || r.json.plan) || undefined,
        }
      }
      lastMsg = `HTTP ${r.status} ${r.text.slice(0, 160)}`
      // Fallback to form-urlencoded on first endpoint if JSON refused with 400/415
      if (r.status === 400 || r.status === 415) {
        const rf = await postForm(url, payload, { 'User-Agent': 'claude-cli/2.1.326 (external, cli)' })
        if (rf.ok && rf.json?.access_token) {
          return { access: rf.json.access_token, refresh: rf.json.refresh_token || '', expires: Date.now() + Number(rf.json.expires_in || 28800) * 1000 }
        }
      }
    } catch (e) { lastMsg = e instanceof Error ? e.message : String(e) }
  }
  throw new Error(`Claude Token 交换失败：${lastMsg || '所有端点均失败'}`)
}

export async function refreshClaudeTokens(stored: any): Promise<OAuthTokens> {
  let lastMsg = ''
  for (const url of CLAUDE_TOKEN_ENDPOINTS) {
    try {
      const r = await postJson(url, { grant_type: 'refresh_token', refresh_token: stored.refresh, client_id: CLAUDE_CLIENT_ID }, { 'User-Agent': 'claude-cli/2.1.326 (external, cli)' })
      if (r.ok && r.json?.access_token) {
        return {
          ...stored,
          access: r.json.access_token,
          refresh: r.json.refresh_token || stored.refresh,
          expires: Date.now() + Number(r.json.expires_in || 28800) * 1000,
        }
      }
      lastMsg = `HTTP ${r.status} ${String(r.json?.error_description || r.json?.error || r.text).slice(0, 150)}`
      if (r.status === 400 || r.status === 401) {
        const err = new Error(`Claude Token 续期被拒绝（${lastMsg}），请重新授权登录`) as any
        err.expired = true
        throw err
      }
    } catch (e: any) {
      if (e?.expired) throw e
      lastMsg = e?.message || String(e)
    }
  }
  throw new Error(`Claude Token 续期失败：${lastMsg}`)
}

// ---- Stored OAuth keys & provider persistence ----

export function parseStoredSecret(secret: string): any {
  try { return JSON.parse(secret) } catch { return { type: 'api', key: secret } }
}

export function isSubscriptionProvider(p: ProviderRow): boolean {
  return p.options?.oauth === 'codex' || p.options?.oauth === 'claude'
}

export function starterProviderTemplate(kind: 'codex' | 'claude', id?: string) {
  if (kind === 'codex') {
    return {
      id: id || 'chatgpt', name: 'ChatGPT（Codex 订阅）', kind: 'responses' as const, baseUrl: CODEX_BASE, npm: '@ai-sdk/openai',
      models: CODEX_STARTER_MODELS, headers: {}, options: { oauth: 'codex', fetchModels: false, iconKind: 'chatgpt' },
    }
  }
  return {
    id: id || 'claude', name: 'Claude Pro / Max（订阅）', kind: 'anthropic' as const, baseUrl: CLAUDE_BASE, npm: '@ai-sdk/anthropic',
    models: CLAUDE_STARTER_MODELS, headers: {}, options: { oauth: 'claude', fetchModels: false, iconKind: 'claude' },
  }
}

export async function saveOAuthAccountToDb(db: D1Database, providerId: string, kind: 'codex' | 'claude', tokens: OAuthTokens): Promise<{ providerId: string; account: string; plan?: string; keyId: string }> {
  const existing = (await listProviders(db)).find((p) => p.id === providerId)
  const tmpl = starterProviderTemplate(kind, providerId)
  if (!existing) {
    await upsertProvider(db, {
      id: tmpl.id, name: tmpl.name, kind: tmpl.kind, baseUrl: tmpl.baseUrl, npm: tmpl.npm, models: tmpl.models, headers: {}, options: tmpl.options,
    })
  }
  const label = tokens.email || tokens.accountId || (kind === 'codex' ? 'ChatGPT 账号' : 'Claude 账号')
  const secret = JSON.stringify({ type: 'oauth', providerKind: kind, ...tokens })
  const keys = await listKeys(db, providerId)
  const match = keys.find((k) => {
    const s = parseStoredSecret(k.secret)
    if (tokens.accountId && s.accountId) return s.accountId === tokens.accountId
    if (tokens.email && (s.email || s.metadata?.email)) return (s.email || s.metadata?.email) === tokens.email
    return s.key === tokens.access
  })
  let keyId = match?.id || ''
  if (match) {
    await updateKey(db, match.id, { secret, authType: 'oauth', label, cooldownUntil: 0 })
  } else {
    const k = await addKey(db, providerId, { label, key: secret, authType: 'oauth', metadata: { accountId: tokens.accountId, email: tokens.email, plan: tokens.plan, oauth: kind } })
    keyId = k.id
  }
  return { providerId, account: label, plan: tokens.plan, keyId }
}

const inflightRefresh = new Map<string, Promise<any>>()

export async function ensureSubscriptionAuth(db: D1Database, keyRow: { id: string; secret: string; auth_type: string }): Promise<OAuthTokens> {
  const s = parseStoredSecret(keyRow.secret)
  if (keyRow.auth_type !== 'oauth' && s.type !== 'oauth') {
    return { access: keyRow.secret, refresh: '', expires: 0 } // plain API key fallback
  }
  const kind = s.providerKind === 'claude' || s.refresh?.startsWith('sk-ant-') ? 'claude' : (s.providerKind === 'codex' ? 'codex' : undefined)
  const isClaude = kind === 'claude' || (!kind && keyRow.secret.includes('sk-ant-oat'))
  const expires = Number(s.expires || 0)
  if (expires && Date.now() < expires - 120_000) return s as OAuthTokens

  const ck = keyRow.id
  let p = inflightRefresh.get(ck)
  if (!p) {
    p = (async () => {
      try {
        const fresh = isClaude ? await refreshClaudeTokens(s) : await refreshCodexTokens(s)
        const out = { ...s, ...fresh, providerKind: isClaude ? 'claude' : 'codex' }
        await updateKey(db, ck, { secret: JSON.stringify(out), authType: 'oauth', cooldownUntil: 0 })
        return out
      } finally { inflightRefresh.delete(ck) }
    })()
    inflightRefresh.set(ck, p)
  }
  return p
}

// ---- Upstream body & header adaptation ----

export function adaptCodexBody(rawBody: Record<string, any>, apiModel: string): Record<string, any> {
  const m = structuredClone(rawBody)
  m.model = apiModel
  // Fields Codex backend rejects (magpie codex_request.go line 582)
  for (const k of ['max_output_tokens', 'max_completion_tokens', 'temperature', 'top_p', 'previous_response_id', 'user', 'safety_identifier', 'prompt_cache_options']) {
    delete m[k]
  }
  m.store = false
  m.stream = true
  if (typeof m.instructions !== 'string' || !m.instructions.trim()) {
    m.instructions = 'You are a helpful coding assistant.'
  }
  if (!Array.isArray(m.input)) m.input = []
  if (m.tool_choice === undefined || m.tool_choice === null || m.tool_choice === '') m.tool_choice = 'auto'
  if (m.parallel_tool_calls === undefined) m.parallel_tool_calls = true
  if (!m.text || typeof m.text !== 'object') m.text = { verbosity: 'medium' }
  const effort = String(m.reasoning?.effort || '')
  if (effort === 'ultra') m.reasoning = { ...(m.reasoning || {}), effort: 'max' }
  if (m.reasoning && typeof m.reasoning === 'object' && !m.reasoning.summary && effort !== 'none') m.reasoning.summary = 'auto'
  if (effort !== 'none') {
    const inc = Array.isArray(m.include) ? m.include : []
    if (!inc.includes('reasoning.encrypted_content')) inc.push('reasoning.encrypted_content')
    m.include = inc
  } else delete m.include
  return m
}

export function codexModelHeaders(access: string, accountId?: string): Record<string, string> {
  const h: Record<string, string> = {
    authorization: `Bearer ${access}`,
    originator: 'codex_cli_rs',
    'user-agent': `codex_cli_rs/${CODEX_VERSION} (Mac OS X 26.6.0; arm64) Apple_Terminal/465`,
    version: CODEX_VERSION,
    'content-type': 'application/json',
  }
  if (accountId) h['chatgpt-account-id'] = accountId
  return h
}

export function adaptClaudeSubscriptionBody(rawBody: Record<string, any>): Record<string, any> {
  const m = structuredClone(rawBody)
  const billing = `x-anthropic-billing-header: cc_version=${CLAUDE_CLI_VERSION}; cc_entrypoint=cli;`
  const identity = CLAUDE_CODE_IDENTITY
  const hasIdentity = (s: unknown) => {
    const str = typeof s === 'string' ? s : JSON.stringify(s || '')
    return CLAUDE_CODE_IDENTITIES.some((p) => str.includes(p))
  }
  const stripBilling = (txt: string) => txt.replace(/^x-anthropic-billing-header:[^\n]*\n?/m, '')
  if (Array.isArray(m.system)) {
    let blocks = m.system.filter((b: any) => b?.type !== 'text' || !/^x-anthropic-billing-header:/.test(String(b.text || '')))
    const already = blocks.some((b: any) => b?.type === 'text' && CLAUDE_CODE_IDENTITIES.some((id) => String(b.text || '').includes(id)))
    const head: any[] = [{ type: 'text', text: billing }]
    if (!already) head.push({ type: 'text', text: identity })
    m.system = [...head, ...blocks]
  } else {
    const orig = stripBilling(String(m.system || ''))
    m.system = [
      { type: 'text', text: billing },
      ...(hasIdentity(orig) ? [] : [{ type: 'text', text: identity }]),
      ...(orig.trim() ? [{ type: 'text', text: orig }] : []),
    ]
  }
  return m
}

export function claudeModelHeaders(access: string, sessionSeed?: string): Record<string, string> {
  const h: Record<string, string> = {
    authorization: `Bearer ${access}`,
    'anthropic-version': '2023-06-01',
    'anthropic-beta': 'claude-code-20250219,oauth-2025-04-20',
    'user-agent': 'claude-cli/2.1.326 (external, cli)',
    'x-app': 'cli',
    'content-type': 'application/json',
  }
  if (sessionSeed) {
    const hex = sessionSeed.replace(/[^a-f0-9]/gi, '').padEnd(32, '0').slice(0, 32)
    h['x-claude-code-session-id'] = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
  }
  return h
}

// ---- Subscription quota readers (/wham/usage & /api/oauth/usage) ----

export interface SubWindow {
  name: string; span?: number; used?: number; resetsAt?: string; display?: string; aside?: boolean
}

export function parseCodexWhamUsage(body: any): { plan?: string; windows: SubWindow[] } {
  const rl = body?.rate_limit || body?.rate_limits || {}
  const windows: SubWindow[] = []
  const mk = (w: any): SubWindow | null => {
    if (!w) return null
    const used = Number(w.used_percent)
    if (!Number.isFinite(used)) return null
    const span = Number(w.limit_window_seconds || 0) || (Number(w.window_minutes || 0) * 60) || undefined
    let resetsAt: string | undefined
    if (w.reset_at) { const n = Number(w.reset_at); resetsAt = new Date(n < 1e12 ? n * 1000 : n).toISOString() }
    else if (w.reset_after_seconds) resetsAt = new Date(Date.now() + Number(w.reset_after_seconds) * 1000).toISOString()
    const name = span === 5 * 3600 ? '5 hours' : span === 7 * 86400 ? '7 days' : span === 30 * 86400 ? 'Month' : span ? `${Math.round(span / 60)} minutes` : 'Allowance'
    return { name, span, used: Math.max(0, Math.min(100, used)), resetsAt }
  }
  for (const w of [mk(rl.primary_window || rl.primary), mk(rl.secondary_window || rl.secondary)]) if (w) windows.push(w)
  if (!windows.length && body?.plan_type) {
    // Some shapes put windows directly on body
    for (const w of [mk(body.primary_window), mk(body.secondary_window)]) if (w) windows.push(w)
  }
  return { plan: formatPlanName(body?.plan_type || body?.plan) || 'ChatGPT', windows }
}

export function parseClaudeOauthUsage(body: any): { windows: SubWindow[] } {
  const windows: SubWindow[] = []
  const pushNamed = (name: string, d: any, spanSec: number, aside = false) => {
    if (!d || typeof d !== 'object') return
    const u = d.utilization !== undefined ? Number(d.utilization) : (d.percent !== undefined ? Number(d.percent) : undefined)
    if (u === undefined || !Number.isFinite(u)) return
    windows.push({ name, span: spanSec, used: Math.max(0, Math.min(100, u)), resetsAt: d.resets_at || d.reset_at || undefined, ...(aside ? { aside: true } : {}) })
  }
  pushNamed('5 hours', body?.five_hour, 5 * 3600)
  pushNamed('7 days', body?.seven_day, 7 * 86400)
  for (const key of Object.keys(body || {})) {
    if (/^seven_day_.+/.test(key)) {
      const short = key.replace(/^seven_day_/, '')
      pushNamed(`7 天 · ${short}`, body[key], 7 * 86400, true)
    }
  }
  const limits = Array.isArray(body?.limits) ? body.limits : []
  for (const l of limits) {
    if (l?.kind === 'weekly_scoped') {
      const label = l?.scope?.model?.display_name || l?.scope?.model?.id
      if (!label) continue
      if (windows.some((w) => w.aside && w.name.includes(String(label)))) continue
      const pct = l.percent !== undefined ? Number(l.percent) : Number(l.utilization)
      if (!Number.isFinite(pct)) continue
      windows.push({ name: `7 天 · ${label}`, span: 7 * 86400, used: Math.max(0, Math.min(100, pct)), resetsAt: l.resets_at || undefined, aside: true })
    }
  }
  // Non-aside first
  windows.sort((a, b) => Number(Boolean(a.aside)) - Number(Boolean(b.aside)))
  return { windows }
}

export async function fetchSubscriptionQuota(db: D1Database, keyRow: any, kind: 'codex' | 'claude') {
  try {
    const auth = await ensureSubscriptionAuth(db, keyRow)
    if (kind === 'codex') {
      const headers = { ...codexModelHeaders(auth.access, auth.accountId), Accept: 'application/json' }
      const r = await fetch('https://chatgpt.com/backend-api/wham/usage', { headers, signal: AbortSignal.timeout(15000) })
      const body = await r.json().catch(() => ({})) as any
      if (!r.ok) return { plan: 'ChatGPT', error: `HTTP ${r.status}：${String(body?.error?.message || body?.detail || '').slice(0, 160)}`, signIn: r.status === 401 ? 'expired' : undefined, windows: [] }
      const q = parseCodexWhamUsage(body)
      return { plan: q.plan || auth.plan || 'ChatGPT', user: auth.email, windows: q.windows }
    }
    const headers = { Authorization: `Bearer ${auth.access}`, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'claude-cli/2.1.326 (external, cli)', Accept: 'application/json' }
    const r = await fetch('https://api.anthropic.com/api/oauth/usage', { headers, signal: AbortSignal.timeout(15000) })
    const body = await r.json().catch(() => ({})) as any
    if (!r.ok) return { plan: auth.plan || 'Claude Pro/Max', error: `HTTP ${r.status}：${String(body?.error?.message || '').slice(0, 160)}`, signIn: r.status === 401 ? 'expired' : undefined, windows: [] }
    const q = parseClaudeOauthUsage(body)
    return { plan: auth.plan || 'Claude 订阅', user: auth.email, windows: q.windows }
  } catch (e: any) {
    return { plan: kind === 'codex' ? 'ChatGPT' : 'Claude 订阅', error: e?.message || String(e), signIn: e?.expired ? 'expired' : undefined, windows: [] }
  }
}

// ---- OAuth model list fetching (/codex/models & /v1/models) ----

export async function fetchSubscriptionModels(db: D1Database, provider: ProviderRow, keyRow: any): Promise<ModelInfo[]> {
  const kind = provider.options?.oauth === 'claude' ? 'claude' : 'codex'
  const auth = await ensureSubscriptionAuth(db, keyRow)
  if (kind === 'codex') {
    const base = provider.base_url.replace(/\/+$/, '')
    const r = await fetch(`${base}/models?client_version=${encodeURIComponent(CODEX_VERSION)}`, { headers: codexModelHeaders(auth.access, auth.accountId), signal: AbortSignal.timeout(20000) })
    const body = await r.json().catch(() => ({})) as any
    if (!r.ok) throw new Error(`Codex /models 返回 HTTP ${r.status}：${JSON.stringify(body).slice(0, 160)}`)
    return (Array.isArray(body.models) ? body.models : [])
      .filter((m: any) => m && m.slug && m.visibility !== 'hidden')
      .map((m: any) => ({
        id: String(m.slug), name: m.display_name || m.slug,
        limit: { context: Number(m.context_window || m.max_context_window || 0) || undefined },
        reasoning: Array.isArray(m.supported_reasoning_levels) && m.supported_reasoning_levels.length > 0,
      }))
  }
  const r = await fetch('https://api.anthropic.com/v1/models?limit=100', {
    headers: { Authorization: `Bearer ${auth.access}`, 'anthropic-version': '2023-06-01', 'anthropic-beta': 'claude-code-20250219,oauth-2025-04-20', 'User-Agent': 'claude-cli/2.1.326 (external, cli)' },
    signal: AbortSignal.timeout(20000),
  })
  const body = await r.json().catch(() => ({})) as any
  if (!r.ok) throw new Error(`Anthropic /v1/models 返回 HTTP ${r.status}：${JSON.stringify(body).slice(0, 160)}`)
  return (Array.isArray(body.data) ? body.data : []).map((m: any) => ({
    id: String(m.id), name: m.display_name || m.id,
    limit: { context: m.max_input_tokens || undefined, output: m.max_tokens || undefined },
  }))
}
