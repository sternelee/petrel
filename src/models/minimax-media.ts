// MiniMax media models & API adapters — aligned with magpie draw_minimax.go / video_minimax.go.
// MiniMax's /v1/models lists chat models only; its image and video models are fixed sets
// served on dedicated APIs: image-01 / image-01-live at /v1/image_generation, H3 image models
// at OpenAI-shaped /v1/images/generations + /v1/images/edits, H3 video models via /v2/video_generation.

import type { ModelInfo, ProviderRow } from '../types'

export const MINIMAX_HOSTS = ['api.minimax.io', 'api.minimaxi.com', 'api.minimax.cn']

export const MINIMAX_IMAGE_MODELS: ModelInfo[] = [
  { id: 'image-01', name: 'MiniMax Image-01', kind: 'image' },
  { id: 'image-01-live', name: 'MiniMax Image-01 Live', kind: 'image' },
  { id: 'MiniMax-H3-Image', name: 'MiniMax H3 Image', kind: 'image' },
  { id: 'MiniMax-H3-Image-Highspeed', name: 'MiniMax H3 Image Highspeed', kind: 'image' },
]

export const MINIMAX_VIDEO_MODELS: ModelInfo[] = [
  { id: 'MiniMax-H3', name: 'MiniMax H3', kind: 'video' },
  { id: 'MiniMax-H3-Highspeed', name: 'MiniMax H3 Highspeed', kind: 'video' },
  { id: 'MiniMax-H3-Lite', name: 'MiniMax H3 Lite', kind: 'video' },
  { id: 'MiniMax-H3-Max', name: 'MiniMax H3 Max', kind: 'video' },
]

export const MINIMAX_MEDIA_MODELS: ModelInfo[] = [...MINIMAX_IMAGE_MODELS, ...MINIMAX_VIDEO_MODELS]

export function isMiniMaxProvider(p: Pick<ProviderRow, 'base_url' | 'kind' | 'plugin_id' | 'options'>): boolean {
  if (p.kind === 'plugin' || p.plugin_id) return false
  const oauth = p.options?.oauth
  if (oauth === 'codex' || oauth === 'claude') return false
  try {
    const host = new URL(String(p.base_url || '')).host.toLowerCase()
    return MINIMAX_HOSTS.includes(host)
  } catch {
    return false
  }
}

/** MiniMax's fixed media models are always available on a MiniMax API-key provider, even though /v1/models omits them. */
export function mergeMiniMaxMediaModels(models: ModelInfo[]): ModelInfo[] {
  const have = new Set(models.map((m) => m.id))
  const missing = MINIMAX_MEDIA_MODELS.filter((m) => !have.has(m.id))
  return missing.length ? [...models, ...missing.map((m) => ({ ...m }))] : models
}

export function isMiniMaxH3Image(modelId: string): boolean {
  const id = String(modelId || '').toLowerCase()
  return id === 'minimax-h3-image' || id === 'minimax-h3-image-highspeed'
}

export function isMiniMaxLegacyImage(modelId: string): boolean {
  const id = String(modelId || '').toLowerCase()
  return id === 'image-01' || id === 'image-01-live'
}

export function isMiniMaxVideoModel(modelId: string): boolean {
  const id = String(modelId || '').toLowerCase()
  return MINIMAX_VIDEO_MODELS.some((m) => m.id.toLowerCase() === id)
}

/** Width/height for MiniMax image_generation from an OpenAI "size" string ("1024x1024", "16:9", "2K"…). */
export function minimaxImageSize(size?: string): { width?: number; height?: number; aspect_ratio?: string } {
  const s = String(size || '').trim().toLowerCase()
  if (!s || s === 'auto') return {}
  if (/^\d+(\.\d+)?:\d+(\.\d+)?$/.test(s)) return { aspect_ratio: s }
  const m = /^(\d+)x(\d+)$/.exec(s)
  if (m) {
    const w = Number(m[1]), h = Number(m[2])
    if (w >= 512 && h >= 512 && w <= 2048 && h <= 2048) return { width: w, height: h }
    // derive aspect ratio for non-standard crop sizes MiniMax's image_generation doesn't accept
    const ratios: [string, number][] = [['1:1', 1], ['16:9', 16 / 9], ['4:3', 4 / 3], ['3:2', 1.5], ['2:3', 2 / 3], ['3:4', 0.75], ['9:16', 9 / 16], ['21:9', 21 / 9]]
    const r = w / h
    let best = ratios[0][0], diff = Infinity
    for (const [k, v] of ratios) { const d = Math.abs(v - r); if (d < diff) { diff = d; best = k } }
    return { aspect_ratio: best }
  }
  return {}
}

export interface MiniMaxDrawInput {
  model: string
  prompt: string
  n?: number
  size?: string
  response_format?: string
  images?: string[]
  extra?: Record<string, unknown>
}

/** Build MiniMax's legacy /v1/image_generation body (image-01 / image-01-live) from an OpenAI images request. */
export function buildMiniMaxImageBody(input: MiniMaxDrawInput): Record<string, unknown> {
  const want = String(input.response_format || 'base64').toLowerCase()
  const req: Record<string, unknown> = {
    model: input.model,
    prompt: input.prompt,
    n: Math.min(Math.max(Number(input.n || 1), 1), 9),
    response_format: want === 'url' ? 'url' : 'base64',
    ...minimaxImageSize(input.size),
  }
  if (input.images?.length) {
    req.subject_reference = input.images.map((url) => ({ type: 'character', image_file: url }))
  }
  for (const k of ['seed', 'prompt_optimizer', 'aigc_watermark', 'style']) {
    if (input.extra && input.extra[k] !== undefined) req[k] = input.extra[k]
  }
  return req
}

export interface MiniMaxImageResult {
  data?: Array<Record<string, unknown>>
  error?: { status: number; message: string }
}

/** Convert MiniMax image_generation response ({data:{image_base64|image_urls}, base_resp}) into OpenAI images JSON. */
export function convertMiniMaxImageResponse(body: any, model: string): { json: Record<string, unknown>; status: number } {
  const baseResp = body?.base_resp
  const code = Number(baseResp?.status_code || 0)
  if (code !== 0) {
    const msg = String(baseResp?.status_msg || `MiniMax error ${code}`)
    let status = 502
    if (code === 1004 || code === 2049) status = 401
    else if (code === 1008) status = 402
    else if (code === 1026 || code === 2013) status = 400
    else if (code === 1002) status = 429
    return { status, json: { error: { message: `MiniMax: ${msg}`, type: 'api_error', code: String(code), model } } }
  }
  const b64 = Array.isArray(body?.data?.image_base64) ? body.data.image_base64 : []
  const urls = Array.isArray(body?.data?.image_urls) ? body.data.image_urls : []
  const data: Array<Record<string, unknown>> = []
  for (const s of b64) if (s) data.push({ b64_json: String(s) })
  for (const u of urls) if (u) data.push({ url: String(u) })
  if (!data.length) {
    const failed = Number(body?.metadata?.failed_count || 0)
    const msg = failed > 0 ? `MiniMax held back ${failed} image(s) as sensitive content` : 'MiniMax answered with no image'
    return { status: 502, json: { error: { message: msg, type: 'api_error', model } } }
  }
  return { status: 200, json: { created: Math.floor(Date.now() / 1000), model, data } }
}

// ---- Video (MiniMax H3) request builders ----
export const MINIMAX_VIDEO_LIMITS: Record<string, { resolutions: string[]; minSeconds: number }> = {
  'MiniMax-H3': { resolutions: ['768P', '2K'], minSeconds: 4 },
  'MiniMax-H3-Highspeed': { resolutions: ['768P'], minSeconds: 4 },
  'MiniMax-H3-Lite': { resolutions: ['768P', '480P'], minSeconds: 4 },
  'MiniMax-H3-Max': { resolutions: ['768P', '480P'], minSeconds: 5 },
}

export function minimaxVideoLimit(model: string) {
  return MINIMAX_VIDEO_LIMITS[model] || MINIMAX_VIDEO_LIMITS['MiniMax-H3']
}

/** Build MiniMax's /v2/video_generation body from an OpenAI-style video create request. */
export function buildMiniMaxVideoBody(body: Record<string, any>): Record<string, unknown> {
  const model = String(body.model || 'MiniMax-H3')
  const lim = minimaxVideoLimit(model)
  const content: Array<Record<string, unknown>> = [{ type: 'text', text: String(body.prompt || '') }]
  const put = (url: string, role: string) => content.push({ type: 'image_url', image_url: { url }, role })
  if (typeof body.image_url === 'string') put(body.image_url, 'first_frame')
  if (typeof body.first_frame_image === 'string') put(body.first_frame_image, 'first_frame')
  if (typeof body.last_frame_image === 'string') put(body.last_frame_image, 'last_frame')
  for (const ref of Array.isArray(body.reference_images) ? body.reference_images : []) {
    if (typeof ref === 'string') put(ref, 'reference_image')
    else if (ref?.image_url?.url || ref?.url) put(String(ref.image_url?.url || ref.url), 'reference_image')
  }
  const secs = Math.min(Math.max(Number(body.seconds || body.duration || 5) || 5, lim.minSeconds), 15)
  const req: Record<string, unknown> = {
    model,
    content,
    duration: secs,
    resolution: String(body.resolution || lim.resolutions[0]),
  }
  if (body.aspect_ratio || body.size) {
    const r = String(body.aspect_ratio || body.size)
    if (/^\d+:\d+$/.test(r)) req.aspect_ratio = r
  }
  return req
}

export function minimaxVideoHost(baseUrl: string): string {
  try {
    const u = new URL(baseUrl)
    return u.origin
  } catch {
    return baseUrl.replace(/\/+$/, '')
  }
}
