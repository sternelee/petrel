import { describe, expect, test } from 'bun:test'
import {
  buildOpenRouterImageBody,
  isOpenRouterProvider,
  modelServesMediaKind,
  parseOpenRouterImageModels,
} from '../src/models/openrouter-media'
import { parseModelsResponse } from '../src/models/catalog'

describe('OpenRouter image catalog parsing (magpie PublicCatalogs / openRouterDrawer)', () => {
  test('detects openrouter host and excludes plugins', () => {
    expect(isOpenRouterProvider({ base_url: 'https://openrouter.ai/api/v1', kind: 'chat', plugin_id: null })).toBe(true)
    expect(isOpenRouterProvider({ base_url: 'https://openrouter.ai/api/v1', kind: 'plugin', plugin_id: 'x' })).toBe(false)
    expect(isOpenRouterProvider({ base_url: 'https://api.openai.com/v1', kind: 'chat', plugin_id: null })).toBe(false)
  })

  test('parses image-only rows as kind image and text+image rows as chat-capable with image output', () => {
    const rows = parseOpenRouterImageModels({
      data: [
        { id: 'black-forest-labs/flux-3-1-image', name: 'Black Forest Labs: FLUX 3.1 Image', architecture: { input_modalities: ['text', 'image'], output_modalities: ['image'] }, endpoints: ['/api/v1/images'] },
        { id: 'google/gemini-3-pro-image', name: 'Google: Gemini 3 Pro Image', architecture: { input_modalities: ['text', 'image'], output_modalities: ['image', 'text'] }, endpoints: ['/api/v1/chat/completions', '/api/v1/images'] },
        { id: 'openrouter/auto', name: 'OpenRouter Auto', architecture: { input_modalities: ['text'], output_modalities: ['image', 'text'] }, endpoints: ['/api/v1/chat/completions'] },
        { id: 'x/text-only', name: 'X Text', architecture: { input_modalities: ['text'], output_modalities: ['text'] }, endpoints: ['/api/v1/chat/completions'] },
        { id: 'recraft/recraft-v2', name: 'Recraft V2', architecture: { output_modalities: ['image'] }, endpoints: ['/api/v1/images'] },
      ],
    })
    expect(rows.map((r) => r.id)).toEqual(['black-forest-labs/flux-3-1-image', 'google/gemini-3-pro-image', 'recraft/recraft-v2'])
    expect(rows[0].kind).toBe('image')
    expect(rows[0].name).toBe('FLUX 3.1 Image')
    expect(rows[0].modalities).toEqual({ input: ['text', 'image'], output: ['image'] })
    expect(rows[1].kind).toBeUndefined()
    expect(rows[1].modalities?.output).toEqual(['image', 'text'])
    expect(rows[2].modalities).toEqual({ input: ['text'], output: ['image'] })
  })

  test('modelServesMediaKind accepts explicit/inferred image models and chat models outputting images', () => {
    expect(modelServesMediaKind({ id: 'black-forest-labs/flux-3-1-image', kind: 'image' }, 'image')).toBe(true)
    expect(modelServesMediaKind({ id: 'gpt-image-1' }, 'image')).toBe(true)
    expect(modelServesMediaKind({ id: 'google/gemini-3-pro-image', modalities: { output: ['image', 'text'] } }, 'image')).toBe(true)
    expect(modelServesMediaKind({ id: 'google/gemini-3-pro', modalities: { output: ['text'] } }, 'image')).toBe(false)
    expect(modelServesMediaKind({ id: 'text-embedding-3-small' }, 'embedding')).toBe(true)
  })

  test('parseModelsResponse reads OpenRouter architecture modalities', () => {
    const ms = parseModelsResponse('chat', {
      data: [
        { id: 'google/gemini-3-pro-image-preview', name: 'Google: Gemini 3 Pro Image Preview', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text', 'image'] } },
        { id: 'tencent/hy4.1-flash', name: 'Tencent: Hy4.1 flash', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
      ],
    })
    expect(ms[0].modalities).toEqual({ input: ['text', 'image'], output: ['text', 'image'] })
    expect(ms[1].modalities?.output).toEqual(['text'])
  })
})

describe('OpenRouter /images request builder (magpie openRouterImagesReq)', () => {
  test('maps OpenAI size to aspect_ratio/resolution and keeps ratio/quality/format fields', () => {
    const b = buildOpenRouterImageBody({ model: 'black-forest-labs/flux-3-1-image', prompt: 'a cat', n: 2, size: '1536x1024', quality: 'high', output_format: 'png' })
    expect(b).toMatchObject({ model: 'black-forest-labs/flux-3-1-image', prompt: 'a cat', n: 2, aspect_ratio: '3:2', resolution: '2K', quality: 'high', output_format: 'png' })
    const r = buildOpenRouterImageBody({ model: 'google/gemini-2.5-flash-image', prompt: 'p', size: '1024x1024' })
    expect(r).toMatchObject({ aspect_ratio: '1:1' })
    expect('resolution' in r).toBe(false) // gemini-2* takes no explicit resolution
    const ratio = buildOpenRouterImageBody({ model: 'x/y', prompt: 'p', size: '16:9' })
    expect(ratio.aspect_ratio).toBe('16:9')
    const weird = buildOpenRouterImageBody({ model: 'x/y', prompt: 'p', size: 'auto' })
    expect(weird.size).toBe('auto')
  })

  test('reference images become input_references with image_url data/url', () => {
    const b = buildOpenRouterImageBody({ model: 'm', prompt: 'p', images: ['https://x/a.png', 'data:image/png;base64,AA=='] })
    expect(b.input_references).toEqual([
      { type: 'image_url', image_url: { url: 'https://x/a.png' } },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } },
    ])
  })
})
