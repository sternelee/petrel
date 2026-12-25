import type { ModelInfo } from '../types'

type AnyObj = Record<string, any>

const FAMILY_PATTERNS: [string, RegExp][] = [
  ['claude-opus', /claude[-_]opus/i],
  ['claude-sonnet', /claude[-_]sonnet/i],
  ['claude-haiku', /claude[-_]haiku/i],
  ['gpt-5', /^gpt[-_]?5/i],
  ['gpt-4', /^gpt[-_]?4/i],
  ['o-series', /^o[134](-|$)/i],
  ['gemini-flash', /gemini.*flash/i],
  ['gemini-pro', /gemini.*pro/i],
  ['glm', /^glm[-_]?\d/i],
  ['deepseek', /^deepseek/i],
  ['kimi', /^kimi|^moonshot/i],
  ['qwen', /^qwen/i],
  ['grok', /^grok/i],
  ['llama', /^llama/i],
  ['mistral', /^mistral|^mixtral/i],
]

export function modelFamily(id: string): string {
  let base = ''
  for (const [name, re] of FAMILY_PATTERNS) { if (re.test(id)) { base = name; break } }
  if (!base) base = id.toLowerCase().split(/[-_/:]/)[0] || 'other'
  if (/flash/i.test(id) && !base.includes('flash')) base += '-flash'
  else if (/reasoner/i.test(id) && !base.includes('reasoner')) base += '-reasoner'
  else if (/thinking/i.test(id) && !base.includes('thinking')) base += '-thinking'
  return base
}

export function contextLabel(ctx?: number): string | undefined {
  if (!ctx || ctx <= 0) return undefined
  if (ctx >= 1_000_000) return `${Number((ctx / 1_000_000).toFixed(1))}M`
  if (ctx >= 1_000) return `${Math.round(ctx / 1000)}K`
  return String(ctx)
}

// ---- model kinds (media / retrieval models) — aligned with magpie modelkind.go & catalog ServesOf/ImagesAPI/FilmsID ----
export type ModelKind = '' | 'image' | 'video' | 'speech' | 'transcription' | 'embedding' | 'rerank'

export const MODEL_KINDS: { value: ModelKind; label: string; en: string; tag: string; endpoint?: string }[] = [
  { value: '', label: '对话模型（自动）', en: 'Chat', tag: '', endpoint: '' },
  { value: 'image', label: '图像模型', en: 'Image model', tag: 'image', endpoint: '/v1/images/generations' },
  { value: 'video', label: '视频模型', en: 'Video model', tag: 'video', endpoint: '/v1/videos' },
  { value: 'speech', label: '语音合成', en: 'Speech model', tag: 'speech', endpoint: '/v1/audio/speech' },
  { value: 'transcription', label: '语音转文字', en: 'Transcription model', tag: 'transcription', endpoint: '/v1/audio/transcriptions' },
  { value: 'embedding', label: '嵌入模型', en: 'Embedding model', tag: 'embedding', endpoint: '/v1/embeddings' },
  { value: 'rerank', label: '重排模型', en: 'Rerank model', tag: 'rerank', endpoint: '/v1/rerank' },
]
export const MODEL_KIND_VALUES = MODEL_KINDS.map((k) => k.value)
export function modelKindMeta(kind?: string) {
  return MODEL_KINDS.find((k) => k.value === (kind || '')) || MODEL_KINDS[0]
}

function bareModelId(id: string): string {
  const s = String(id || '').toLowerCase()
  const i = s.lastIndexOf('/')
  return i >= 0 ? s.slice(i + 1) : s
}

/** Infer what a model serves from its id / modalities (magpie ServesOf + ImagesAPI + FilmsID). */
export function inferModelKind(m: ModelInfo): ModelKind {
  const raw = String(m.id || '').toLowerCase()
  const id = bareModelId(raw)
  if (id.startsWith('gpt-live-') || id.startsWith('gpt-realtime-')) return ''
  if (id.includes('rerank')) return 'rerank'
  if (id.includes('embed') || id.startsWith('bge-') || id.startsWith('voyage-')) return 'embedding'
  if (id.includes('whisper') || id.includes('transcribe') || (id.startsWith('mimo-') && (id.endsWith('-asr') || id.includes('-asr-')))) return 'transcription'
  if (id.startsWith('tts-') || id.includes('-tts')) return 'speech'
  if (id.includes('sora') || id.includes('seedance') || (/\b(video|t2v|i2v)\b/.test(id) && !/cogvideox/.test(id))) return 'video'
  const outs = (m.modalities as AnyObj)?.output as string[] | undefined
  if (Array.isArray(outs) && outs.includes('image') && !outs.includes('text') && !id.includes('deep-research')) return 'image'
  if (id.includes('deep-research') || id.endsWith('/auto')) {} else {
    for (const w of ['gpt-image', 'chatgpt-image', 'dall-e', 'imagen', 'imagine', 'muse-image', 'qwen-image', 'wanx', 'wan2', 'seedream', 'cogview', 'flux', 'stable-diffusion', 'sdxl', 'kolors', 'hidream', 'sensenova-u1', 'hy-image', 'h3-image', 'z-image']) {
      if (id.includes(w)) return 'image'
    }
  }
  return ''
}

/** Effective kind: the user's explicit mark (m.kind) wins, else inferred from id/modalities. */
export function modelKindOf(m: ModelInfo): ModelKind {
  const explicit = typeof m.kind === 'string' ? m.kind.trim().toLowerCase() : ''
  if (explicit && (MODEL_KIND_VALUES as string[]).includes(explicit)) return explicit as ModelKind
  return inferModelKind(m)
}

/** Whether the model should be treated as free: plan-free, explicit free, $0 price, or "free" in its name — unless it costs credits (rate > 0). */
export function isFreeModel(m: ModelInfo): boolean {
  if (Number(m.rate || 0) > 0) return false
  if (m.free) return true
  if (m.zero) return true
  const c = m.cost
  if (c && c.input === 0 && c.output === 0) return true
  return /(^|[-_/:])free($|[-_])/i.test(String(m.id || ''))
}

/** Format a credits rate tag like magpie's rateTag: "4×", "0.042×", with "rateWas" before discount. */
export function formatRateMultiplier(rate?: number, rateWas?: number): { label: string; was?: string; title: string } | null {
  const r = Number(rate || 0)
  const w = Number(rateWas || 0)
  if (!(r > 0) && !(w > r)) return null
  const times = (n: number) => (n < 0.001 ? '<0.001' : String(+n.toFixed(3))) + '×'
  const label = r > 0 ? times(r) : ''
  const was = w > r ? times(w) : undefined
  const title = r > 0
    ? (was ? `每次请求消耗 ${label} 积分额度（优惠前 ${was}）` : `每次请求消耗 ${label} 积分额度`)
    : `当前免费（优惠前 ${was}）`
  return { label, was, title }
}

export function modelCategories(m: ModelInfo): string[] {
  const id = String(m.id || '').toLowerCase()
  const cats: string[] = []
  const kind = modelKindOf(m)
  if (m.reasoning || /reasoner|thinking|deep[-_]?r1|o[134][-_]/.test(id)) cats.push('推理')
  const inMods = (m.modalities as AnyObj)?.input as string[] | undefined
  if (kind === 'image' || kind === 'video') cats.push(kind === 'image' ? '图像' : '视频')
  if (kind === 'speech' || kind === 'transcription') cats.push('语音')
  if (kind === 'embedding') cats.push('嵌入')
  if (kind === 'rerank') cats.push('重排')
  if (kind === '' && ((inMods && inMods.includes('image')) || /vision|-vl|4o|flash|multimodal/.test(id))) cats.push('多模态')
  if (kind === '' && /coder|code|-coding|编程/.test(id)) cats.push('代码')
  if (isFreeModel(m)) cats.push('免费')
  if (!cats.length) cats.push('文本')
  return cats
}

export function modelVersionScore(id: string): number {
  // Extract numeric version tuple for "latest per family" sorting
  const m = id.match(/(\d+(?:\.\d+)?(?:\.\d+)?)/)
  if (!m) return 0
  return m[1].split('.').reduce((acc, part, idx) => acc + Number(part) * Math.pow(1000, 2 - idx), 0)
}

export function classifyModel(m: ModelInfo) {
  const kind = modelKindOf(m)
  return {
    family: modelFamily(String(m.id || '')),
    categories: modelCategories(m),
    contextLabel: contextLabel(m.limit?.context),
    kind,
    native_endpoints: kind ? ([modelKindMeta(kind).endpoint].filter(Boolean) as string[]) : undefined,
  }
}

export function enrichModels(models: ModelInfo[]): ModelInfo[] {
  return models.map((m) => {
    const c = classifyModel(m)
    // Keep the user's explicit kind (undefined = auto); effectiveKind carries the inferred/effective one for display
    return { ...m, ...c, kind: typeof m.kind === 'string' && m.kind ? m.kind : undefined, effectiveKind: c.kind || undefined }
  })
}

export function latestByFamily(models: ModelInfo[]): ModelInfo[] {
  const groups = new Map<string, ModelInfo[]>()
  for (const m of models) {
    const fam = modelFamily(String(m.id || ''))
    const arr = groups.get(fam) || []
    arr.push(m)
    groups.set(fam, arr)
  }
  const out: ModelInfo[] = []
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => modelVersionScore(String(b.id)) - modelVersionScore(String(a.id)) || String(b.id).localeCompare(String(a.id)))
    if (sorted[0]) out.push(sorted[0])
  }
  return out
}

export function matchesModelPattern(pattern: string, modelId: string): boolean {
  const p = pattern.trim()
  if (!p) return false
  if (p.startsWith('re:')) {
    try { return new RegExp(p.slice(3), 'i').test(modelId) } catch { return false }
  }
  if (p.includes('*')) {
    const re = new RegExp('^' + p.split('*').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$', 'i')
    return re.test(modelId)
  }
  return modelId.toLowerCase().includes(p.toLowerCase())
}

// Parse /models responses from OpenAI-compatible, Anthropic and Gemini providers.
export function parseModelsResponse(kind: string, data: any, baseUrl = ''): ModelInfo[] {
  if (!data || typeof data !== 'object') return []
  if (kind === 'gemini' || Array.isArray(data.models)) {
    const arr = Array.isArray(data.models) ? data.models : []
    return arr.map((m: AnyObj) => {
      const rawName = String(m.name || m.id || '')
      const id = rawName.replace(/^models\//, '')
      return {
        id,
        name: m.displayName || m.display_name || id,
        limit: { context: Number(m.inputTokenLimit || m.input_token_limit || 0) || undefined, output: Number(m.outputTokenLimit || m.output_token_limit || 0) || undefined },
        modalities: Array.isArray(m.inputTokenLimit) ? undefined : undefined,
        ...({ fetched: true } as AnyObj),
      }
    }).filter((m: ModelInfo) => Boolean(m.id))
  }
  const arr = Array.isArray(data.data) ? data.data : Array.isArray(data) ? data : []
  return arr.map((m: AnyObj) => {
    const id = String(m.id || m.model || '')
    const ctx = Number(m.context_length || m.max_input_tokens || m.limit?.context || 0) || undefined
    const out = Number(m.max_output_tokens || m.max_completion_tokens || m.max_tokens || m.limit?.output || 0) || undefined
    let cost: ModelInfo['cost'] | undefined
    if (m.pricing && (m.pricing.prompt !== undefined || m.pricing.completion !== undefined)) {
      const inPerM = Number(m.pricing.prompt || 0) * 1_000_000
      const outPerM = Number(m.pricing.completion || 0) * 1_000_000
      cost = { input: inPerM, output: outPerM }
    }
    const pricingPerM = m.pricing && m.pricing.input !== undefined ? { input: Number(m.pricing.input), output: Number(m.pricing.output || 0) } : undefined
    // OpenRouter (and similar relays) expose architecture.input_modalities / output_modalities
    const arch = m.architecture && typeof m.architecture === 'object' ? m.architecture : undefined
    const inMods = Array.isArray(arch?.input_modalities) ? arch.input_modalities.map(String) : Array.isArray(m.input_modalities) ? m.input_modalities.map(String) : undefined
    const outMods = Array.isArray(arch?.output_modalities) ? arch.output_modalities.map(String) : Array.isArray(m.output_modalities) ? m.output_modalities.map(String) : undefined
    const modalities = inMods || outMods ? { ...(inMods ? { input: inMods } : {}), ...(outMods ? { output: outMods } : {}) } : undefined
    const item: ModelInfo = {
      id,
      name: m.display_name || m.name || id,
      limit: ctx || out ? { context: ctx, output: out } : undefined,
      ...(modalities ? { modalities } : {}),
      ...(cost || pricingPerM ? { cost: cost || pricingPerM } : {}),
      ...({ fetched: true, ownedBy: m.owned_by || m.ownedBy } as AnyObj),
    }
    void baseUrl
    return item
  }).filter((m: ModelInfo) => m.id)
}

