// Generates src/providers-presets.ts from magpie's exported provider.Presets() JSON.
// Usage: node scripts/build-provider-presets.mjs [magpie-presets.json] [old-petrel-presets.json]
import fs from 'node:fs'
import path from 'node:path'

const srcFile = process.argv[2] || '/tmp/magpie-presets.json'
const oldFile = process.argv[3] || '/tmp/old-presets.json'
const magpie = JSON.parse(fs.readFileSync(srcFile, 'utf8'))
const oldList = fs.existsSync(oldFile) ? JSON.parse(fs.readFileSync(oldFile, 'utf8')) : []
const oldById = Object.fromEntries(oldList.map((p) => [p.id, p]))

const cleanOpenAIBase = (u) => String(u || '').trim().replace(/\/+$/, '').replace(/\/(chat\/completions|responses)$/i, '')
const toPetrelAnthBase = (u) => {
  const t = String(u || '').trim().replace(/\/+$/, '').replace(/\/v1\/messages$/i, '').replace(/\/v1$/i, '')
  return t ? `${t}/v1` : ''
}

function endpointsToTarget(chat, responses, anthropic) {
  const c = chat ? cleanOpenAIBase(chat) : ''
  const r = responses ? cleanOpenAIBase(responses) : ''
  const aRoot = anthropic ? String(anthropic).trim().replace(/\/+$/, '') : ''
  if (c) return { kind: 'chat', baseUrl: c, npm: '@ai-sdk/openai-compatible' }
  if (r) return { kind: 'responses', baseUrl: r, npm: '@ai-sdk/openai' }
  if (aRoot) return { kind: 'anthropic', baseUrl: toPetrelAnthBase(aRoot), npm: '@ai-sdk/anthropic' }
  return null
}

function stringsToModels(ids, only) {
  return (ids || [])
    .filter((id) => !only || String(id).startsWith(only))
    .map((id) => ({ id, name: id }))
}

const out = []

for (const p of magpie) {
  const hasEndpoint = p.chat || p.responses || p.anthropic || p.endpoint
  if (!hasEndpoint) continue // skip decision-only presets and Vertex/Remote without direct URLs

  let target = endpointsToTarget(p.chat, p.responses, p.anthropic)
  if (!target && p.endpoint) {
    // Azure OpenAI style resource endpoint placeholder (OpenAI v1 surface)
    const b = String(p.endpoint).replace(/\/+$/, '').replace(/\/?$/, '/openai/v1')
    target = { kind: 'chat', baseUrl: b, npm: '@ai-sdk/openai-compatible' }
  }
  if (!target) continue

  const old = oldById[p.id]
  // Preserve our curated model costs/windows for well-known presets; otherwise use preset model ids.
  const models = old?.models?.length
    ? old.models
    : stringsToModels(p.models, p.only).length
      ? stringsToModels(p.models, p.only)
      : []

  const regions = (p.regions || []).map((r) => {
    const rt = endpointsToTarget(r.chat, r.responses, r.anthropic) || target
    const rModels = stringsToModels(r.models, p.only)
    return {
      id: r.id,
      name: r.name,
      kind: rt.kind,
      baseUrl: rt.baseUrl,
      npm: rt.npm,
      models: rModels,
      keysUrl: r.keysUrl || p.keysUrl || undefined,
      anthropicUrl: r.anthropic ? toPetrelAnthBase(r.anthropic) : undefined,
      endpoints: {
        ...(r.chat ? { chat: cleanOpenAIBase(r.chat) } : {}),
        ...(r.responses ? { responses: cleanOpenAIBase(r.responses) } : {}),
        ...(r.anthropic ? { anthropic: toPetrelAnthBase(r.anthropic) } : {}),
      },
    }
  })

  const endpoints = {
    ...(p.chat ? { chat: cleanOpenAIBase(p.chat) } : {}),
    ...(p.responses ? { responses: cleanOpenAIBase(p.responses) } : {}),
    ...(p.anthropic ? { anthropic: toPetrelAnthBase(p.anthropic) } : {}),
  }

  out.push({
    id: p.id,
    name: p.id === 'google' ? 'Google Gemini' : (p.short || p.name || p.id),
    fullName: p.name || p.id,
    kind: target.kind,
    baseUrl: target.baseUrl,
    npm: target.npm,
    keysUrl: p.keysUrl || undefined,
    models,
    category: p.kind || 'vendor', // vendor | relay | local
    website: p.website || undefined,
    note: p.note || undefined,
    keyHint: p.keyHint || (p.noKey ? '本地服务，API Key 可留空' : undefined),
    noKey: Boolean(p.noKey),
    noList: Boolean(p.noList),
    only: p.only || undefined,
    endpointHint: p.endpointHint || p.endpointNeeded || undefined,
    anthropicUrl: p.anthropic ? toPetrelAnthBase(p.anthropic) : undefined,
    endpoints,
    regions: regions.length ? regions : undefined,
  })
}

// Keep petrel's native Google Gemini preset (generateContent/streamGenerateContent native protocol)
// alongside magpie's 'google' OpenAI-compatible preset.
const nativeGemini = oldById.gemini
if (nativeGemini) {
  out.push({
    ...nativeGemini,
    name: 'Google Gemini (原生接口)',
    fullName: 'Google Gemini Native generateContent',
    category: 'vendor',
    endpoints: { gemini: nativeGemini.baseUrl },
  })
}

const ts = [
  '// Generated from magpie internal/provider/presets.go via scripts/build-provider-presets.mjs',
  "import type { ModelInfo, ProviderRow } from './types'",
  '',
  'export interface PresetRegion {',
  '  id: string',
  '  name: string',
  "  kind: ProviderRow['kind']",
  '  baseUrl: string',
  '  npm: string',
  '  models: ModelInfo[]',
  '  keysUrl?: string',
  '  anthropicUrl?: string',
  '  endpoints: Record<string, string>',
  '}',
  '',
  'export interface ProviderPreset {',
  '  id: string',
  '  name: string',
  '  fullName?: string',
  "  kind: ProviderRow['kind']",
  '  baseUrl: string',
  '  npm: string',
  '  keysUrl?: string',
  '  models: ModelInfo[]',
  "  category?: 'vendor' | 'relay' | 'local' | string",
  '  website?: string',
  '  note?: string',
  '  keyHint?: string',
  '  noKey?: boolean',
  '  noList?: boolean',
  '  only?: string',
  '  endpointHint?: string',
  '  anthropicUrl?: string',
  '  endpoints?: Record<string, string>',
  '  regions?: PresetRegion[]',
  '}',
  '',
  'export const PROVIDER_PRESETS: ProviderPreset[] = ' + JSON.stringify(out, null, 2) + ' as ProviderPreset[]',
  '',
].join('\n')

fs.writeFileSync(path.resolve('src/providers-presets.ts'), ts)
console.log('Wrote', out.length, 'presets to src/providers-presets.ts (categories:', out.reduce((m, p) => { m[p.category] = (m[p.category] || 0) + 1; return m }, {}), ')')
