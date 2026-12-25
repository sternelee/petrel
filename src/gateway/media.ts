// Media & retrieval gateway endpoints (image generation/edits, embeddings, speech/transcription, rerank),
// aligned with magpie's /v1/images/generations, /v1/images/edits, /v1/embeddings, /v1/audio/*, /v1/rerank.

import type { ModelInfo, UsageRow } from '../types'
import {
  authenticateGateway,
  checkKeyModelAllowed,
  checkRateAndQuota,
  errorBody,
  setCooldown,
  type GatewayAuth,
} from './executor'
import { effectiveProviders, resolveCandidates, type Seat } from './router'
import { getPluginRuntime } from '../plugins/runtime'
import { bumpGatewayKeyUsage, insertUsage } from '../db/store'
import { modelKindMeta, modelKindOf, type ModelKind } from '../models/catalog'
import { MEDIA_ENDPOINTS, findMediaEndpoint, type MediaEndpoint } from '../models/media-endpoints'
export { MEDIA_ENDPOINTS, findMediaEndpoint, type MediaEndpoint }
import { codexModelHeaders, ensureSubscriptionAuth, parseStoredSecret } from '../models/subscription-oauth'

type AnyObj = Record<string, any>


function jsonError(kind: string, status: number, message: string, type = 'invalid_request_error'): Response {
  return new Response(JSON.stringify(errorBody('chat', status, message, type)), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** Whether a model can serve the given media kind (explicit user mark, or inferred from id/modalities). */
export function modelServesKind(m: ModelInfo, kind: Exclude<ModelKind, ''>): boolean {
  return modelKindOf(m) === kind
}

interface ParsedIncoming {
  model: string
  /** parsed JSON body when JSON endpoint */
  json?: AnyObj
  /** raw body bytes (used for multipart forward) */
  raw: Uint8Array
  contentType: string
  /** parsed multipart FormData when multipart endpoint */
  form?: FormData
}

async function parseIncoming(contentType: string, raw: Uint8Array, isMultipart: boolean): Promise<ParsedIncoming> {
  const ct = contentType || ''
  if (isMultipart || /multipart\/form-data/i.test(ct)) {
    const req = new Request('http://petrel.local/incoming', {
      method: 'POST',
      headers: { 'content-type': ct },
      body: raw,
    })
    let form: FormData | undefined
    try { form = await req.formData() } catch { form = undefined }
    const model = form ? String(form.get('model') || '').trim() : ''
    return { model, raw, contentType: ct, form }
  }
  let json: AnyObj | undefined
  try {
    const parsed = JSON.parse(new TextDecoder().decode(raw))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) json = parsed
  } catch {}
  const model = json && typeof json.model === 'string' ? json.model.trim() : ''
  return { model, json, raw, contentType: ct || 'application/json' }
}

async function rebuildMultipart(form: FormData, model: string): Promise<{ body: ArrayBuffer; contentType: string }> {
  const fd = new FormData()
  for (const [k, v] of form.entries()) {
    if (k === 'model') continue
    fd.append(k, v as any)
  }
  fd.append('model', model)
  const res = new Response(fd)
  const contentType = res.headers.get('content-type') || 'multipart/form-data'
  return { body: await res.arrayBuffer(), contentType }
}

interface AttemptPlan {
  seat: Seat
  headers: Record<string, string>
  url: string
  body: BodyInit
  contentType: string
}

async function prepareAttempt(
  db: D1Database,
  ep: MediaEndpoint,
  incoming: ParsedIncoming,
  seat: Seat,
  apiModel: string,
): Promise<AttemptPlan | { skip: string }> {
  const provider = seat.provider
  const base = String(provider.base_url || '').replace(/\/+$/, '')
  if (!base) return { skip: `provider ${provider.id} has no base URL` }
  const url = base + ep.upstreamPath
  const oauthKind = provider.options?.oauth === 'codex' || provider.options?.oauth === 'claude' ? provider.options.oauth : undefined
  const headers: Record<string, string> = {}
  if (oauthKind === 'claude') {
    return { skip: 'Claude订阅(OAuth) 不提供 OpenAI 风格的媒体端点（图像/嵌入/语音），请使用 API Key 供应商' }
  }
  if (!seat.key) return { skip: `provider ${provider.id} has no API key` }
  if (oauthKind === 'codex') {
    const auth = await ensureSubscriptionAuth(db, seat.key)
    Object.assign(headers, codexModelHeaders(auth.access, auth.accountId))
    delete headers['content-type']
    headers.accept = ep.binaryResponse ? '*/*' : 'application/json'
  } else {
    const stored = parseStoredSecret(seat.key.secret)
    const keyStr = stored?.type === 'api' ? String((stored as AnyObj).key || seat.key.secret) : String(stored?.key || seat.key.secret)
    if (provider.kind === 'anthropic') {
      headers['x-api-key'] = keyStr
      headers['anthropic-version'] = '2023-06-01'
    } else if (provider.kind === 'gemini') {
      headers['x-goog-api-key'] = keyStr
    } else {
      headers.authorization = `Bearer ${keyStr}`
    }
  }
  for (const [k, v] of Object.entries(provider.headers || {})) {
    if (typeof v === 'string') headers[k.toLowerCase()] = v
  }

  let body: BodyInit
  let contentType: string
  if (ep.multipart) {
    if (!incoming.form) return { skip: '无法解析 multipart/form-data 请求体（需要包含 model 字段与文件）' }
    const rebuilt = await rebuildMultipart(incoming.form, apiModel)
    body = rebuilt.body
    contentType = rebuilt.contentType
  } else {
    const out: AnyObj = incoming.json ? { ...incoming.json } : {}
    out.model = apiModel
    body = JSON.stringify(out)
    contentType = 'application/json'
  }
  headers['content-type'] = contentType
  // content-length is derived by fetch; drop hop-by-hop provider headers already filtered by loading
  return { seat, headers, url, body, contentType }
}

function extractUsage(ep: MediaEndpoint, json: AnyObj | undefined, rawLen: number): { input: number; output: number } {
  if (ep.kind === 'embedding' && json?.usage) {
    return { input: Number(json.usage.prompt_tokens || json.usage.total_tokens || 0) || 0, output: 0 }
  }
  if (ep.kind === 'transcription' && json?.usage) {
    return { input: Number(json.usage.prompt_tokens || json.usage.input_tokens || 0) || 0, output: Number(json.usage.output_tokens || json.usage.completion_tokens || 0) || 0 }
  }
  if (ep.kind === 'image' && json?.usage) {
    const u = json.usage
    const total = Number(u.total_tokens || 0) || 0
    if (total) return { input: Number(u.input_tokens || 0) || 0, output: Number(u.output_tokens || 0) || total }
  }
  if (ep.kind === 'rerank' && json?.usage) {
    return { input: Number(json.usage.total_tokens || json.usage.prompt_tokens || 0) || 0, output: 0 }
  }
  void rawLen
  return { input: 0, output: 0 }
}

const failOverOn = (status: number) => status === 401 || status === 408 || status === 409 || status === 429 || status >= 500

async function recordMediaUsage(
  db: D1Database,
  env: Env,
  gwAuth: GatewayAuth,
  ep: MediaEndpoint,
  requestedModel: string,
  fullModel: string,
  seat: Seat | null,
  input: number,
  output: number,
  started: number,
  status: number,
  errorType: string,
  ctx?: { waitUntil(p: Promise<unknown>): void },
): Promise<void> {
  const urow: UsageRow = {
    ts: Date.now(),
    gateway_key_id: gwAuth.gatewayKey?.id || '',
    provider_id: seat?.provider.id || '',
    key_id: seat?.key?.id || '',
    account_label: seat?.label || '',
    model: fullModel,
    requested_model: requestedModel,
    protocol: ep.kind,
    input_tokens: input || 0,
    output_tokens: output || 0,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    cost: 0,
    ms: Date.now() - started,
    ttft_ms: Date.now() - started,
    status,
    error_type: errorType,
    redacted: 0,
    stream: 0,
  } as unknown as UsageRow
  const task = (async () => {
    try {
      await insertUsage(db, urow)
      await bumpGatewayKeyUsage(db, urow.gateway_key_id, urow.input_tokens + urow.output_tokens)
    } catch (e) {
      console.warn('failed to write media usage log:', e)
    }
  })()
  if (ctx?.waitUntil) ctx.waitUntil(task)
  else await task
  void env
}

async function collectSeatsForKind(
  db: D1Database,
  rt: Awaited<ReturnType<typeof getPluginRuntime>>,
  ep: MediaEndpoint,
  requested: string,
  allowedModels: string[] | undefined,
  pin: string | undefined,
): Promise<Seat[]> {
  const kind = ep.kind
  // 1) Explicit model reference (provider/model, group/..., or bare model id)
  if (requested && requested !== 'default') {
    const resolved = await resolveCandidates(db, rt, requested, { pin, allowedModels })
    const byKind = resolved.seats.filter((s) => modelServesKind(s.model, kind))
    if (byKind.length) return byKind
    // If the explicitly named model exists but is not marked/inferred as this kind, do NOT use it silently
    // unless it's a group? Return empty → handled below by message. However allow explicit provider/model with
    // unknown kind when user explicitly requests it on the matching endpoint? To match magpie (refuses chat models
    // on media APIs unless marked), we keep the kind check strict.
    return []
  }
  // 2) No model named: scan enabled providers' enabled models of this kind
  const { all } = await effectiveProviders(db, rt)
  const candidates: string[] = []
  for (const p of all) {
    if (!p.enabled || p.options?.onlyGroups) continue
    for (const m of p.models) {
      if (m.disabled) continue
      if (!modelServesKind(m, kind)) continue
      candidates.push(`${p.id}/${m.id}`)
      if (candidates.length >= 24) break
    }
    if (candidates.length >= 24) break
  }
  const out: Seat[] = []
  for (const ref of candidates) {
    const r = await resolveCandidates(db, rt, ref, { pin, allowedModels })
    for (const s of r.seats) if (modelServesKind(s.model, kind)) out.push(s)
  }
  return out
}

export interface HandleMediaOptions {
  env: Env
  path: string
  headers: Headers
  url: URL
  rawBody: Uint8Array
  contentType: string
  executionCtx?: { waitUntil(p: Promise<unknown>): void }
}

export async function handleMediaRequest(opts: HandleMediaOptions): Promise<Response> {
  const ep = findMediaEndpoint(opts.path)
  if (!ep) return jsonError('media', 404, `Unknown media endpoint ${opts.path}`, 'not_found')

  const db = opts.env.DB
  const started = Date.now()
  let gwAuth: GatewayAuth
  try {
    gwAuth = await authenticateGateway(db, opts.env, opts.headers, opts.url)
    checkRateAndQuota(gwAuth.gatewayKey)
  } catch (e: any) {
    const status = Number(e?.status) || 401
    return jsonError(ep.kind, status, e?.message || String(e))
  }

  let incoming: ParsedIncoming
  try {
    incoming = await parseIncoming(opts.contentType, opts.rawBody, Boolean(ep.multipart))
  } catch (e: any) {
    return jsonError(ep.kind, 400, `Invalid request body: ${e?.message || e}`)
  }

  if (!ep.multipart && !incoming.json) {
    await recordMediaUsage(db, opts.env, gwAuth, ep, '', '', null, 0, 0, started, 400, 'invalid_json', opts.executionCtx)
    return jsonError(ep.kind, 400, `Request body must be a JSON object (endpoint ${ep.publicPath})`)
  }
  const requested = incoming.model
  const pinRaw = opts.headers.get('x-petrel-account') || undefined
  let pin: string | undefined
  if (pinRaw) { try { pin = decodeURIComponent(pinRaw) } catch { pin = pinRaw } }

  const rt = await getPluginRuntime(db)
  let seats: Seat[]
  try {
    seats = await collectSeatsForKind(db, rt, ep, requested, gwAuth.gatewayKey?.models, pin)
  } catch (e: any) {
    return jsonError(ep.kind, 500, `Failed to resolve model: ${e?.message || e}`)
  }
  if (!seats.length) {
    const meta = modelKindMeta(ep.kind)
    const msg = requested && requested !== 'default'
      ? `No available ${meta.en} for model "${requested}". 请在供应商编辑器中把模型标记为「${meta.label}」并按需勾选，或使用 provider/model 形式指定（如 openai/whisper-1）。`
      : `No available ${meta.en}. 请在供应商编辑器中把某个模型标记为「${meta.label}」并确保供应商与密钥启用（端点：${meta.endpoint}）。`
    await recordMediaUsage(db, opts.env, gwAuth, ep, requested, '', null, 0, 0, started, 404, 'no_available_candidate', opts.executionCtx)
    return jsonError(ep.kind, 404, msg, 'model_not_found')
  }

  let lastError: { status: number; body: string } | null = null
  for (const seat of seats) {
    const fullId = `${seat.provider.id}/${seat.model.id}`
    try {
      checkKeyModelAllowed(gwAuth.gatewayKey, fullId)
    } catch (e: any) {
      lastError = { status: Number(e?.status) || 403, body: e?.message || String(e) }
      continue
    }
    const apiModel = String((seat.model as AnyObj).api?.id || seat.model.id)
    const plan = await prepareAttempt(db, ep, incoming, seat, apiModel)
    if ('skip' in plan) {
      lastError = { status: 400, body: plan.skip }
      continue
    }
    let res: Response
    try {
      res = await fetch(plan.url, { method: 'POST', headers: plan.headers, body: plan.body })
    } catch (e: any) {
      lastError = { status: 502, body: e?.message || String(e) }
      if (seat.key && !pin) await setCooldown(db, seat.key.id, Date.now() + 30_000)
      await recordMediaUsage(db, opts.env, gwAuth, ep, requested, fullId, seat, 0, 0, started, 502, 'network_error', opts.executionCtx)
      continue
    }

    const ct = res.headers.get('content-type') || (ep.binaryResponse ? 'application/octet-stream' : 'application/json')
    if (!res.ok && !pin && failOverOn(res.status)) {
      const errText = await res.text().catch(() => '')
      const retryAfter = Number(res.headers.get('retry-after')) || 0
      const cooldownMs = res.status === 429 ? Math.min(300_000, (retryAfter || 60) * 1000) : res.status === 401 ? 300_000 : 30_000
      if (seat.key) await setCooldown(db, seat.key.id, Date.now() + cooldownMs)
      lastError = { status: res.status, body: errText.slice(0, 2000) }
      await recordMediaUsage(db, opts.env, gwAuth, ep, requested, fullId, seat, 0, 0, started, res.status, `upstream_${res.status}`, opts.executionCtx)
      continue
    }

    const buf = await res.arrayBuffer()
    let usage = { input: 0, output: 0 }
    if (!ep.binaryResponse) {
      try {
        const j = JSON.parse(new TextDecoder().decode(buf))
        usage = extractUsage(ep, j, buf.byteLength)
      } catch {}
    }
    await recordMediaUsage(db, opts.env, gwAuth, ep, requested, fullId, seat, usage.input, usage.output, started, res.status, res.ok ? '' : `upstream_${res.status}`, opts.executionCtx)
    const outHeaders: Record<string, string> = { 'content-type': ct }
    const retryAfter = res.headers.get('retry-after')
    if (retryAfter) outHeaders['retry-after'] = retryAfter
    return new Response(buf, { status: res.status, headers: outHeaders })
  }

  const status = lastError?.status || 502
  await recordMediaUsage(db, opts.env, gwAuth, ep, requested, '', null, 0, 0, started, status, `upstream_${status}`, opts.executionCtx)
  // If upstream returned an error body that is JSON, pass it through; else wrap into OpenAI-style error
  if (lastError && lastError.body) {
    try {
      const parsed = JSON.parse(lastError.body)
      return new Response(JSON.stringify(parsed), { status, headers: { 'content-type': 'application/json' } })
    } catch {}
    return jsonError(ep.kind, status, lastError.body.slice(0, 1000), status >= 500 ? 'api_error' : 'invalid_request_error')
  }
  return jsonError(ep.kind, status, 'All media attempts failed', 'api_error')
}
