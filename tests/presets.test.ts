import { describe, expect, test } from 'bun:test'
import { PROVIDER_PRESETS } from '../src/providers-presets'
import { matchBrandKey } from '../src/ui/brand-icons'

describe('magpie provider presets catalog', () => {
  const byId = new Map(PROVIDER_PRESETS.map((p) => [p.id, p]))

  test('contains a large unique set of presets from magpie across categories', () => {
    expect(PROVIDER_PRESETS.length).toBeGreaterThanOrEqual(70)
    expect(byId.size).toBe(PROVIDER_PRESETS.length) // unique ids
    const cats = new Set(PROVIDER_PRESETS.map((p) => p.category))
    expect(cats.has('vendor')).toBe(true)
    expect(cats.has('relay')).toBe(true)
    expect(cats.has('local')).toBe(true)
    // well-known new vendors and relays from magpie exist
    for (const id of ['moonshot-cn', 'kimi-code', 'zhipu', 'volcengine', 'qwen-cn', 'minimax-cn', 'siliconflow', 'together', 'fireworks', 'aihubmix', 'xiaomi', 'deepseek']) {
      expect(byId.has(id)).toBe(true)
    }
  })

  test('URLs follow petrel path composition rules (chat + /chat/completions, anth + /messages)', () => {
    for (const p of PROVIDER_PRESETS) {
      if (p.kind !== 'gemini') {
        expect(/^https?:\/\//.test(p.baseUrl)).toBe(true)
      }
      if (p.kind === 'anthropic') {
        expect(p.baseUrl.endsWith('/v1')).toBe(true)
        expect(p.baseUrl.includes('/v1/v1')).toBe(false)
      }
      if (p.kind === 'chat') {
        expect(p.baseUrl.endsWith('/chat/completions')).toBe(false)
      }
      for (const r of p.regions || []) {
        if (r.kind === 'anthropic') expect(r.baseUrl.endsWith('/v1')).toBe(true)
        expect(/^https?:\/\//.test(r.baseUrl)).toBe(true)
      }
    }
  })

  test('zhipu coding plan region and anthropic URLs match magpie endpoints', () => {
    const z = byId.get('zhipu')!
    expect(z.baseUrl).toBe('https://open.bigmodel.cn/api/paas/v4')
    const coding = z.regions!.find((r) => r.id === 'coding')!
    expect(coding.baseUrl).toBe('https://open.bigmodel.cn/api/coding/paas/v4')
    expect(coding.anthropicUrl).toBe('https://open.bigmodel.cn/api/anthropic/v1')
  })

  test('curated models and special preset flags preserved', () => {
    expect(byId.get('openai')!.models[0].cost).toBeDefined()
    expect(byId.get('deepseek')!.models.length).toBeGreaterThan(0)
    expect(byId.get('ollama')?.noKey).toBe(true)
    expect(byId.get('ollama')?.category).toBe('local')
    expect(byId.get('clinepass')?.only).toBe('cline-pass/')
  })

  test('brand icon mapping covers new vendors', () => {
    expect(matchBrandKey('xiaomi')).toBe('XiaomiMiMo')
    expect(matchBrandKey('siliconflow')).toBe('SiliconCloud')
    expect(matchBrandKey('volcengine')).toBe('Volcengine')
    expect(matchBrandKey('aihubmix')).toBe('AiHubMix')
  })
})
