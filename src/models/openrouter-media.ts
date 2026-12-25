// OpenRouter media support — aligned with magpie catalog/public.go (PublicCatalogs/openRouterDrawer)
// and gateway/draw.go (drawOpenRouterImages/openRouterImagesReq/openRouterSize).
// OpenRouter's /models lists only text-answering models; its image models (FLUX, Seedream, GPT Image,
// Riverflow, Recraft …) are listed by /models?output_modalities=image and drawn at /api/v1/images.

import type { ModelInfo, ProviderRow } from '../types'
import { modelKindOf } from './catalog'

type AnyObj = Record<string, any>

export const OPENROUTER_IMAGES_MODELS_URL = 'https://openrouter.ai/api/v1/models?output_modalities=image'

export function isOpenRouterProvider(p: Pick<ProviderRow, 'base_url' | 'kind' | 'plugin_id'>): boolean {
  if (p.kind === 'plugin' || p.plugin_id) return false
  try {
    return new URL(String(p.base_url || '')).hostname.toLowerCase() === 'openrouter.ai'
  } catch {
    return false
  }
}

function stripVendorPrefix(name: string): string {
  const i = name.indexOf(': ')
  return i > 0 && i + 2 < name.length ? name.slice(i + 2) : name
}

/**
 * Parse OpenRouter's /models?output_modalities=image (or /images/models) into ModelInfo rows.
 * Keeps rows whose output modalities include image; when `endpoints` is a list, only those asked at /api/v1/images
 * (drops routers such as openrouter/auto). Image-only rows get kind 'image'; rows that also answer text stay chat
 * models (kind '') but carry output modalities including image so the images endpoint can select them.
 */
export function parseOpenRouterImageModels(data: any): ModelInfo[] {
  const arr = Array.isArray(data?.data) ? data.data : []
  const out: ModelInfo[] = []
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue
    const m = raw as AnyObj
    const id = String(m.id || '').trim()
    const arch = m.architecture
    if (!id || !arch || typeof arch !== 'object') continue
    const outs: string[] = Array.isArray(arch.output_modalities) ? arch.output_modalities.map(String) : []
    if (!outs.includes('image')) continue
    if (Array.isArray(m.endpoints) && m.endpoints.length && !m.endpoints.includes('/api/v1/images')) continue
    const ins: string[] = Array.isArray(arch.input_modalities) ? arch.input_modalities.map(String) : []
    const name = stripVendorPrefix(String(m.name || id)) || id
    const simple: ModelInfo = {
      id,
      name,
      modalities: { input: ins.length ? ins : ['text'], output: outs },
      ...(typeof m.created === 'number' && m.created > 0 ? { created: m.created } : {}),
    }
    // image-only models cannot chat: they are image models
    if (!outs.includes('text')) simple.kind = 'image'
    out.push(simple)
  }
  return out
}

/** Whether a model can serve a media kind: explicit/inferred kind matches, or it can output images (chat models like gemini-3-pro-image). */
export function modelServesMediaKind(m: ModelInfo, kind: string): boolean {
  if (modelKindOf(m) === kind) return true
  if (kind === 'image') {
    const outs = (m.modalities as AnyObj)?.output
    if (Array.isArray(outs) && outs.includes('image')) return true
  }
  return false
}

const OPENROUTER_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '9:16', '16:9', '21:9']

function openRouterAspect(size: string): string {
  const s = String(size || '').trim().toLowerCase()
  if (!s) return ''
  if (s.includes(':')) return s
  const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(s)
  if (!m) return ''
  const x = Number(m[1]), y = Number(m[2])
  if (!(x > 0) || !(y > 0)) return ''
  let best = '', bestD = Infinity
  for (const r of OPENROUTER_RATIOS) {
    const [a, b] = r.split(':').map(Number)
    const d = Math.abs(Math.log(x / y) - Math.log(a / b))
    if (d < bestD) { bestD = d; best = r }
  }
  return best
}

function openRouterResolution(size: string): string {
  const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(String(size || '').trim().toLowerCase())
  if (!m) return ''
  const max = Math.max(Number(m[1]), Number(m[2]))
  if (max > 2048) return '4K'
  if (max > 1024) return '2K'
  return ''
}

function takesImageSize(model: string): boolean {
  let m = String(model || '').toLowerCase().trim()
  const i = m.lastIndexOf('/')
  if (i >= 0) m = m.slice(i + 1)
  if (m.startsWith('gemini-2')) return false
  if (m.startsWith('gemini-') || m.startsWith('nano-banana')) return !m.includes('lite')
  return true
}

export interface OpenRouterDrawInput {
  model: string
  prompt: string
  n?: number
  size?: string
  quality?: string
  background?: string
  output_format?: string
  format?: string
  images?: string[]
}

/** Build OpenRouter's dedicated /images request body from an OpenAI images request (magpie openRouterImagesReq). */
export function buildOpenRouterImageBody(input: OpenRouterDrawInput): Record<string, unknown> {
  const req: Record<string, unknown> = { model: input.model, prompt: String(input.prompt || ''), n: Math.max(Number(input.n || 1), 1) }
  for (const [k, v] of [['quality', input.quality], ['background', input.background], ['output_format', input.output_format || input.format]] as const) {
    if (v) req[k] = String(v)
  }
  const size = String(input.size || '').trim()
  if (size) {
    if (size.includes(':')) req.aspect_ratio = size
    else {
      const r = openRouterAspect(size)
      if (!r) req.size = size
      else {
        req.aspect_ratio = r
        const res = openRouterResolution(size)
        if (res && takesImageSize(input.model)) req.resolution = res
      }
    }
  }
  if (input.images?.length) {
    req.input_references = input.images.map((url) => ({ type: 'image_url', image_url: { url } }))
  }
  return req
}
