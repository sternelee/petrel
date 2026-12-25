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
import { bumpGatewayKeyUsage, insertUsage, listKeys } from '../db/store'
import { modelKindMeta, modelKindOf, type ModelKind } from '../models/catalog'
import { MEDIA_ENDPOINTS, findMediaEndpoint, type MediaEndpoint } from '../models/media-endpoints'
export { MEDIA_ENDPOINTS, findMediaEndpoint, type MediaEndpoint }
import { codexModelHeaders, ensureSubscriptionAuth, parseStoredSecret } from '../models/subscription-oauth'
import { buildMiniMaxImageBody, buildMiniMaxVideoBody, convertMiniMaxImageResponse, isMiniMaxH3Image, isMiniMaxLegacyImage, isMiniMaxProvider, minimaxVideoHost } from '../models/minimax-media'
import { buildOpenRouterImageBody, isOpenRouterProvider, modelServesMediaKind } from '../models/openrouter-media'

type AnyObj = Record<string, any>


function jsonError(kind: string, status: number, message: string, type = 'invalid_request_error'): Response {
  return new Response(JSON.stringify(errorBody('chat', status, message, type)), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** Whether a model can serve the given media kind (explicit user mark, or inferred from id/modalities). */
export function modelServesKind(m: ModelInfo, kind: Exclude<ModelKind, ''>): boolean {
  return modelServesMediaKind(m, kind)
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
  let finalUrl = url
  const minimax = isMiniMaxProvider(provider)
  const openrouter = isOpenRouterProvider(provider)

  // ---- OpenRouter image models: dedicated /api/v1/images API with aspect_ratio/resolution/input_references ----
  if (ep.kind === 'image' && openrouter) {
    let j: AnyObj = {}
    const imgs: string[] = []
    if (ep.multipart) {
      if (!incoming.form) return { skip: '无法解析 multipart/form-data 请求体' }
      const form = incoming.form
      j = {
        prompt: String(form.get('prompt') || ''),
        n: Number(form.get('n') || 1) || 1,
        size: form.get('size') ? String(form.get('size')) : undefined,
        quality: form.get('quality') ? String(form.get('quality')) : undefined,
        background: form.get('background') ? String(form.get('background')) : undefined,
        output_format: form.get('output_format') || form.get('format') ? String(form.get('output_format') || form.get('format')) : undefined,
      }
      const files = [...form.getAll('image'), ...form.getAll('image[]')].filter(Boolean)
      for (const f of files) {
        if (typeof f === 'string') imgs.push(f)
        else if (f && typeof (f as any).arrayBuffer === 'function') {
          const buf = new Uint8Array(await (f as any).arrayBuffer())
          let bin = ''
          for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i])
          imgs.push(`data:${(f as any).type || 'image/png'};base64,${btoa(bin)}`)
        }
      }
    } else {
      j = incoming.json || {}
      const rawImg = j.input_references || j.images || j.image
      if (typeof rawImg === 'string') imgs.push(rawImg)
      else if (Array.isArray(rawImg)) {
        for (const x of rawImg) {
          if (typeof x === 'string') imgs.push(x)
          else if (x?.image_url?.url) imgs.push(String(x.image_url.url))
          else if (x?.url) imgs.push(String(x.url))
        }
      }
    }
    const orBody = buildOpenRouterImageBody({
      model: apiModel,
      prompt: String(j.prompt || ''),
      n: j.n,
      size: j.size,
      quality: j.quality,
      background: j.background,
      output_format: j.output_format,
      format: j.format,
      images: imgs,
    })
    finalUrl = base + '/images'
    body = JSON.stringify(orBody)
    contentType = 'application/json'
  } else if (ep.kind === 'image' && minimax) {
    const isLegacy = isMiniMaxLegacyImage(apiModel) || isMiniMaxLegacyImage(seat.model.id)
    const h3 = isMiniMaxH3Image(apiModel) || isMiniMaxH3Image(seat.model.id)
    if (isLegacy && ep.multipart) {
      return { skip: 'MiniMax image-01/image-01-live 仅支持 /v1/images/generations（不支持 images/edits multipart）；请改用 MiniMax-H3-Image 进行图像编辑' }
    }
    if (isLegacy) {
      const j: AnyObj = incoming.json || {}
      const imgs: string[] = []
      const rawImg = j.image || j.images
      if (typeof rawImg === 'string') imgs.push(rawImg)
      else if (Array.isArray(rawImg)) for (const x of rawImg) { if (typeof x === 'string') imgs.push(x); else if (x?.image_url?.url) imgs.push(String(x.image_url.url)) }
      const mm = buildMiniMaxImageBody({
        model: apiModel,
        prompt: String(j.prompt || ''),
        n: j.n,
        size: j.size,
        response_format: j.response_format,
        images: imgs,
        extra: j,
      })
      finalUrl = minimaxVideoHost(base) + '/v1/image_generation'
      body = JSON.stringify(mm)
      contentType = 'application/json'
    } else if (h3 && ep.multipart) {
      // H3 images/edits (OpenAI clients send multipart): convert to MiniMax's JSON body with images[].image_url data URLs
      if (!incoming.form) return { skip: '无法解析 multipart/form-data 请求体' }
      const form = incoming.form
      const prompt = String(form.get('prompt') || '')
      const n = Number(form.get('n') || 1) || 1
      const images: Array<{ image_url: string }> = []
      const files = [...form.getAll('image'), ...form.getAll('image[]')].filter(Boolean)
      for (const f of files) {
        if (typeof f === 'string') images.push({ image_url: f })
        else if (f && typeof (f as any).arrayBuffer === 'function') {
          const buf = new Uint8Array(await (f as any).arrayBuffer())
          let bin = ''
          for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i])
          const mime = (f as any).type || 'image/png'
          images.push({ image_url: `data:${mime};base64,${btoa(bin)}` })
        }
      }
      if (!images.length) return { skip: 'images/edits 需要提供 image 文件' }
      const j: AnyObj = { model: apiModel, prompt, n, images }
      if (form.get('size')) j.size = String(form.get('size'))
      if (form.get('response_format')) j.response_format = String(form.get('response_format'))
      finalUrl = base + '/images/edits'
      body = JSON.stringify(j)
      contentType = 'application/json'
    } else {
      const out: AnyObj = incoming.json ? { ...incoming.json } : {}
      out.model = apiModel
      body = JSON.stringify(out)
      contentType = 'application/json'
    }
  } else if (ep.multipart) {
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
  return { seat, headers, url: finalUrl, body, contentType }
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
    let outStatus = res.status
    let outCt = ct
    let outBuf: ArrayBuffer | Uint8Array = buf
    if (!ep.binaryResponse) {
      try {
        const j = JSON.parse(new TextDecoder().decode(buf))
        usage = extractUsage(ep, j, buf.byteLength)
        // MiniMax legacy image_generation response -> OpenAI images JSON
        if (res.ok && ep.kind === 'image' && isMiniMaxProvider(seat.provider) && isMiniMaxLegacyImage(apiModel)) {
          if (j && typeof j === 'object' && (j.base_resp !== undefined || j.data?.image_base64 || j.data?.image_urls)) {
            const conv = convertMiniMaxImageResponse(j, seat.model.id)
            outStatus = conv.status
            outBuf = new TextEncoder().encode(JSON.stringify(conv.json))
            outCt = 'application/json'
            if (outStatus !== 200) lastError = { status: outStatus, body: JSON.stringify(conv.json) }
          }
        }
      } catch {}
    }
    await recordMediaUsage(db, opts.env, gwAuth, ep, requested, fullId, seat, usage.input, usage.output, started, outStatus, outStatus < 400 ? '' : `upstream_${outStatus}`, opts.executionCtx)
    const outHeaders: Record<string, string> = { 'content-type': outCt }
    const retryAfter = res.headers.get('retry-after')
    if (retryAfter) outHeaders['retry-after'] = retryAfter
    return new Response(outBuf, { status: outStatus, headers: outHeaders })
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

// ---- Video endpoints (/v1/videos, /v1/videos/:id, /v1/videos/:id/content) ----
// MiniMax H3 video models use /v2/video_generation (async task) + /v2/query/video_generation/<task>;
// other OpenAI-shaped providers are passed through at base + /videos.

const VID_SEP = '~'

function encodeVideoId(providerId: string, upstreamId: string): string {
  return `${providerId}${VID_SEP}${upstreamId}`
}
function decodeVideoId(id: string): { providerId: string; upstreamId: string } | null {
  const i = id.indexOf(VID_SEP)
  if (i <= 0) return null
  return { providerId: id.slice(0, i), upstreamId: id.slice(i + 1) }
}

function mapMiniMaxTaskStatus(statusRaw: unknown): string {
  const s = String(statusRaw || '').toLowerCase()
  if (s === 'success' || s === 'succeeded' || s === 'completed') return 'completed'
  if (s === 'fail' || s === 'failed' || s === 'error' || s === 'canceled' || s === 'cancelled') return 'failed'
  if (s === 'processing' || s === 'running' || s === 'in_progress') return 'in_progress'
  return 'queued'
}

async function providerVideoHeaders(
  db: D1Database,
  provider: Seat['provider'],
  key: Seat['key'],
): Promise<{ headers: Record<string, string> } | { skip: string }> {
  const oauthKind = provider.options?.oauth === 'codex' || provider.options?.oauth === 'claude' ? provider.options.oauth : undefined
  if (oauthKind === 'claude') return { skip: 'Claude 订阅（OAuth）不提供视频端点' }
  if (!key) return { skip: `provider ${provider.id} has no API key` }
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (oauthKind === 'codex') {
    const auth = await ensureSubscriptionAuth(db, key)
    Object.assign(headers, codexModelHeaders(auth.access, auth.accountId))
    headers['content-type'] = 'application/json'
  } else {
    const stored = parseStoredSecret(key.secret)
    const keyStr = stored?.type === 'api' ? String((stored as AnyObj).key || key.secret) : String(stored?.key || key.secret)
    if (provider.kind === 'anthropic') { headers['x-api-key'] = keyStr; headers['anthropic-version'] = '2023-06-01' }
    else if (provider.kind === 'gemini') { headers['x-goog-api-key'] = keyStr }
    else headers.authorization = `Bearer ${keyStr}`
  }
  for (const [k, v] of Object.entries(provider.headers || {})) if (typeof v === 'string') headers[k.toLowerCase()] = v
  headers['content-type'] = 'application/json'
  return { headers }
}

export interface HandleVideoOptions {
  env: Env
  method: string
  path: string
  headers: Headers
  url: URL
  rawBody: Uint8Array
  contentType: string
  executionCtx?: { waitUntil(p: Promise<unknown>): void }
}

export async function handleVideoRequest(opts: HandleVideoOptions): Promise<Response> {
  const clean = opts.path.replace(/^\/v1(?=\/)/, '').replace(/\/+$/, '')
  const db = opts.env.DB
  const started = Date.now()
  let gwAuth: GatewayAuth
  try {
    gwAuth = await authenticateGateway(db, opts.env, opts.headers, opts.url)
    checkRateAndQuota(gwAuth.gatewayKey)
  } catch (e: any) {
    return jsonError('video', Number(e?.status) || 401, e?.message || String(e))
  }
  const rt = await getPluginRuntime(db)
  const videoEp: MediaEndpoint = { publicPath: '/videos', upstreamPath: '/videos', kind: 'video' }

  // ---- POST /v1/videos: create ----
  if (opts.method === 'POST' && (clean === '/videos' || clean === '')) {
    let body: AnyObj
    try {
      body = JSON.parse(new TextDecoder().decode(opts.rawBody))
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object')
    } catch {
      return jsonError('video', 400, 'Request body must be a JSON object: {"model", "prompt", ...}')
    }
    const requested = String(body.model || '').trim()
    const pinRaw = opts.headers.get('x-petrel-account') || undefined
    let pin: string | undefined
    if (pinRaw) { try { pin = decodeURIComponent(pinRaw) } catch { pin = pinRaw } }
    const seats = await collectSeatsForKind(db, rt, videoEp, requested, gwAuth.gatewayKey?.models, pin)
    if (!seats.length) {
      return jsonError('video', 404, requested
        ? `No available Video model for model "${requested}". 请在供应商编辑器中确认该模型已标记为「视频模型」并启用供应商（MiniMax 供应商自带 MiniMax-H3 系列）。`
        : 'No available Video model. 请启用一个带视频模型的供应商（如 MiniMax 的 MiniMax-H3 系列）。', 'model_not_found')
    }
    let lastError: { status: number; body: string } | null = null
    for (const seat of seats) {
      const fullId = `${seat.provider.id}/${seat.model.id}`
      try { checkKeyModelAllowed(gwAuth.gatewayKey, fullId) } catch (e: any) { lastError = { status: Number(e?.status) || 403, body: e?.message || String(e) }; continue }
      const auth = await providerVideoHeaders(db, seat.provider, seat.key)
      if ('skip' in auth) { lastError = { status: 400, body: auth.skip }; continue }
      const apiModel = String((seat.model as AnyObj).api?.id || seat.model.id)
      const minimax = isMiniMaxProvider(seat.provider)
      let url: string
      let payload: AnyObj
      if (minimax) {
        url = minimaxVideoHost(seat.provider.base_url) + '/v2/video_generation'
        payload = buildMiniMaxVideoBody({ ...body, model: apiModel }) as AnyObj
      } else {
        url = seat.provider.base_url.replace(/\/+$/, '') + '/videos'
        payload = { ...body, model: apiModel }
      }
      let res: Response
      try {
        res = await fetch(url, { method: 'POST', headers: auth.headers, body: JSON.stringify(payload) })
      } catch (e: any) {
        lastError = { status: 502, body: e?.message || String(e) }
        if (seat.key && !pin) await setCooldown(db, seat.key.id, Date.now() + 30_000)
        continue
      }
      const txt = await res.text().catch(() => '')
      let j: AnyObj = {}
      try { j = JSON.parse(txt) } catch {}
      if (!res.ok) {
        lastError = { status: res.status, body: txt.slice(0, 1500) }
        if (!pin && failOverOn(res.status)) {
          if (seat.key) await setCooldown(db, seat.key.id, res.status === 429 ? Date.now() + 60_000 : Date.now() + 30_000)
          continue
        }
        break
      }
      if (minimax && j?.base_resp && Number(j.base_resp.status_code || 0) !== 0) {
        const code = Number(j.base_resp.status_code)
        const status = code === 1004 || code === 2049 ? 401 : code === 1008 ? 402 : code === 1002 ? 429 : 400
        await recordMediaUsage(db, opts.env, gwAuth, videoEp, requested, fullId, seat, 0, 0, started, status, `minimax_${code}`, opts.executionCtx)
        return jsonError('video', status, `MiniMax: ${String(j.base_resp.status_msg || 'video generation failed')}`, 'api_error')
      }
      const upstreamId = String(j.task_id || j.id || '')
      if (!upstreamId) {
        lastError = { status: 502, body: 'Upstream returned no video task id' }
        continue
      }
      await recordMediaUsage(db, opts.env, gwAuth, videoEp, requested, fullId, seat, 0, 0, started, 200, '', opts.executionCtx)
      const out = minimax
        ? { id: encodeVideoId(seat.provider.id, upstreamId), object: 'video', created_at: Math.floor(Date.now() / 1000), status: 'queued', model: seat.model.id, provider: seat.provider.id, progress: 0 }
        : { ...(typeof j === 'object' ? j : {}), id: encodeVideoId(seat.provider.id, upstreamId), object: 'video', model: seat.model.id, provider: seat.provider.id }
      return new Response(JSON.stringify(out), { status: res.status === 201 ? 201 : 200, headers: { 'content-type': 'application/json' } })
    }
    return jsonError('video', lastError?.status || 502, lastError?.body || 'All video attempts failed', 'api_error')
  }

  // ---- GET /v1/videos/:id  and  /v1/videos/:id/content ----
  const m = /^\/videos\/([^/]+)(\/content)?$/.exec(clean)
  if (opts.method === 'GET' && m) {
    let idParam: string
    try { idParam = decodeURIComponent(m[1]) } catch { idParam = m[1] }
    const wantContent = Boolean(m[2])
    const decoded = decodeVideoId(idParam)
    const { all: providers } = await effectiveProviders(db, rt)
    const tryProviders = decoded ? providers.filter((p) => p.id === decoded.providerId) : providers.filter((p) => p.enabled)
    if (decoded && !tryProviders.length) return jsonError('video', 404, `Video provider ${decoded.providerId} not found`, 'not_found')
    let lastError: { status: number; body: string } | null = null
    for (const provider of tryProviders) {
      const keys = (await listKeysForVideo(db, provider.id))
      if (!keys.length) continue
      for (const key of keys) {
        const auth = await providerVideoHeaders(db, provider, key)
        if ('skip' in auth) continue
        const minimax = isMiniMaxProvider(provider)
        const upstreamId = decoded ? decoded.upstreamId : idParam
        if (minimax) {
          const host = minimaxVideoHost(provider.base_url)
          const qurl = host + '/v2/query/video_generation/' + encodeURIComponent(upstreamId)
          const qh = { ...auth.headers }; delete qh['content-type']; let r: Response; try { r = await fetch(qurl, { headers: qh }) } catch { continue }
          const txt = await r.text().catch(() => '')
          if (!r.ok) { lastError = { status: r.status, body: txt.slice(0, 600) }; if (r.status === 404) continue; break }
          let j: AnyObj = {}
          try { j = JSON.parse(txt) } catch {}
          const task = j.task || j
          const status = mapMiniMaxTaskStatus(task.status || j.status)
          const url = task?.content?.url || j?.content?.url || task?.url
          if (wantContent) {
            if (!url) {
              const fileId = task?.content?.file_id || j?.content?.file_id
              if (fileId) {
                const furl = host + '/v1/files/retrieve-content?file_id=' + encodeURIComponent(String(fileId))
                const fh = { ...auth.headers }; delete fh['content-type']; const fr = await fetch(furl, { headers: fh })
                if (!fr.ok) return jsonError('video', fr.status, await fr.text().catch(() => 'download failed'), 'api_error')
                return new Response(await fr.arrayBuffer(), { status: 200, headers: { 'content-type': fr.headers.get('content-type') || 'video/mp4' } })
              }
              return jsonError('video', 404, 'Video is not ready yet', 'not_found')
            }
            const fr = await fetch(url)
            if (!fr.ok) return jsonError('video', fr.status, 'Failed to download video', 'api_error')
            return new Response(await fr.arrayBuffer(), { status: 200, headers: { 'content-type': fr.headers.get('content-type') || 'video/mp4' } })
          }
          return new Response(JSON.stringify({
            id: idParam, object: 'video', status, model: provider.models.find((mm) => mm.id === String(bodyModelHint(task)))?.id || undefined,
            provider: provider.id, progress: status === 'completed' ? 100 : 50,
            ...(url ? { url: `${opts.url.origin}/v1/videos/${encodeURIComponent(idParam)}/content` } : {}),
          }), { status: 200, headers: { 'content-type': 'application/json' } })
        }
        // Generic OpenAI-shaped provider: GET base + /videos/<id>
        const url = provider.base_url.replace(/\/+$/, '') + '/videos/' + encodeURIComponent(upstreamId) + (wantContent ? '/content' : '')
        let r: Response
        try { r = await fetch(url, { headers: auth.headers }) } catch { continue }
        if (!r.ok) { lastError = { status: r.status, body: await r.text().catch(() => '') }; if (r.status === 404) continue; break }
        if (wantContent) return new Response(await r.arrayBuffer(), { status: 200, headers: { 'content-type': r.headers.get('content-type') || 'video/mp4' } })
        let j: AnyObj = {}
        try { j = await r.json() } catch {}
        return new Response(JSON.stringify({ ...j, id: idParam, object: 'video', provider: provider.id }), { status: 200, headers: { 'content-type': 'application/json' } })
      }
    }
    return jsonError('video', lastError?.status || 404, lastError?.body || `Video ${idParam} not found`, 'not_found')
  }
  return jsonError('video', 404, `Unknown video endpoint ${opts.path}`, 'not_found')
}

function bodyModelHint(task: AnyObj): string {
  return String(task?.model || task?.task?.model || '')
}

async function listKeysForVideo(db: D1Database, providerId: string) {
  const keys = await listKeys(db, providerId)
  return keys.filter((k) => k.enabled && (!k.cooldown_until || k.cooldown_until <= Date.now()))
}
