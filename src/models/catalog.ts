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

export function modelCategories(m: ModelInfo): string[] {
  const id = String(m.id || '').toLowerCase()
  const cats: string[] = []
  if (m.reasoning || /reasoner|thinking|deep[-_]?r1|o[134][-_]/.test(id)) cats.push('推理')
  const inMods = (m.modalities as AnyObj)?.input as string[] | undefined
  if ((inMods && inMods.includes('image')) || /vision|-vl|4o|flash|multimodal/.test(id)) cats.push('多模态')
  if (/coder|code|-coding|编程/.test(id)) cats.push('代码')
  if (/embed|bge|text-embedding/.test(id)) cats.push('嵌入')
  const cost = m.cost
  if (m.free || (cost && !cost.input && !cost.output)) cats.push('免费')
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
  return {
    family: modelFamily(String(m.id || '')),
    categories: modelCategories(m),
    contextLabel: contextLabel(m.limit?.context),
  }
}

export function enrichModels(models: ModelInfo[]): ModelInfo[] {
  return models.map((m) => ({ ...m, ...classifyModel(m) }))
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
    const item: ModelInfo = {
      id,
      name: m.display_name || m.name || id,
      limit: ctx || out ? { context: ctx, output: out } : undefined,
      ...(cost || pricingPerM ? { cost: cost || pricingPerM } : {}),
      ...({ fetched: true, ownedBy: m.owned_by || m.ownedBy } as AnyObj),
    }
    void baseUrl
    return item
  }).filter((m: ModelInfo) => m.id)
}

