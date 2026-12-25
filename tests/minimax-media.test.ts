import { describe, expect, test } from 'bun:test'
import {
  MINIMAX_MEDIA_MODELS,
  buildMiniMaxImageBody,
  buildMiniMaxVideoBody,
  convertMiniMaxImageResponse,
  isMiniMaxH3Image,
  isMiniMaxLegacyImage,
  isMiniMaxProvider,
  mergeMiniMaxMediaModels,
  minimaxImageSize,
} from '../src/models/minimax-media'
import { modelKindOf } from '../src/models/catalog'

describe('MiniMax media model presets (aligned with magpie draw_minimax / video_minimax)', () => {
  test('host detection accepts minimax hosts and excludes plugins/subscriptions', () => {
    expect(isMiniMaxProvider({ base_url: 'https://api.minimaxi.com/v1', kind: 'chat', plugin_id: null, options: {} })).toBe(true)
    expect(isMiniMaxProvider({ base_url: 'https://api.minimax.io/v1', kind: 'chat', plugin_id: null, options: {} })).toBe(true)
    expect(isMiniMaxProvider({ base_url: 'https://api.minimax.cn/v1', kind: 'chat', plugin_id: null, options: {} })).toBe(true)
    expect(isMiniMaxProvider({ base_url: 'https://api.minimaxi.com/v1', kind: 'plugin', plugin_id: 'x', options: {} })).toBe(false)
    expect(isMiniMaxProvider({ base_url: 'https://api.minimaxi.com/v1', kind: 'chat', plugin_id: null, options: { oauth: 'codex' } })).toBe(false)
    expect(isMiniMaxProvider({ base_url: 'https://api.minimaxi.com/anthropic/v1', kind: 'anthropic', plugin_id: null, options: {} })).toBe(true)
  })

  test('merges image and video models with proper kinds without duplicating', () => {
    const seed = [{ id: 'MiniMax-M4', name: 'MiniMax-M4' }]
    const merged = mergeMiniMaxMediaModels(seed)
    expect(merged.length).toBe(1 + MINIMAX_MEDIA_MODELS.length)
    expect(merged.filter((m) => modelKindOf(m) === 'image').map((m) => m.id)).toEqual([
      'image-01', 'image-01-live', 'MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed',
    ])
    expect(merged.filter((m) => modelKindOf(m) === 'video').map((m) => m.id)).toEqual([
      'MiniMax-H3', 'MiniMax-H3-Highspeed', 'MiniMax-H3-Lite', 'MiniMax-H3-Max',
    ])
    const again = mergeMiniMaxMediaModels(merged)
    expect(again.length).toBe(merged.length)
  })

  test('classifies legacy vs H3 image models', () => {
    expect(isMiniMaxLegacyImage('image-01')).toBe(true)
    expect(isMiniMaxLegacyImage('image-01-live')).toBe(true)
    expect(isMiniMaxH3Image('MiniMax-H3-Image')).toBe(true)
    expect(isMiniMaxH3Image('MiniMax-H3-Image-Highspeed')).toBe(true)
    expect(isMiniMaxLegacyImage('MiniMax-H3-Image')).toBe(false)
  })
})

describe('MiniMax image_generation request/response conversion', () => {
  test('maps OpenAI size to MiniMax width/height, aspect_ratio, tier', () => {
    expect(minimaxImageSize('1024x1024')).toEqual({ width: 1024, height: 1024 })
    expect(minimaxImageSize('1280x720')).toEqual({ width: 1280, height: 720 })
    expect(minimaxImageSize('16:9')).toEqual({ aspect_ratio: '16:9' })
    expect(minimaxImageSize('4096x4096')).toEqual({ aspect_ratio: '1:1' })
    expect(minimaxImageSize('')).toEqual({})
  })

  test('builds legacy body with prompt, n, response_format and subject_reference', () => {
    const b = buildMiniMaxImageBody({ model: 'image-01', prompt: 'a cat', n: 2, size: '1024x1024', images: ['https://x/a.png'] })
    expect(b).toEqual({ model: 'image-01', prompt: 'a cat', n: 2, response_format: 'base64', width: 1024, height: 1024, subject_reference: [{ type: 'character', image_file: 'https://x/a.png' }] })
    const u = buildMiniMaxImageBody({ model: 'image-01-live', prompt: 'p', response_format: 'url', size: '16:9' })
    expect(u).toMatchObject({ response_format: 'url', aspect_ratio: '16:9' })
  })

  test('converts image_base64 and image_urls to OpenAI data[], and maps base_resp errors', () => {
    const ok = convertMiniMaxImageResponse({ data: { image_base64: ['QUJD', 'REVG'] }, base_resp: { status_code: 0 } }, 'image-01')
    expect(ok.status).toBe(200)
    expect((ok.json.data as any[]).map((d) => d.b64_json)).toEqual(['QUJD', 'REVG'])
    const urls = convertMiniMaxImageResponse({ data: { image_urls: ['https://img/1.png'] }, base_resp: { status_code: 0 } }, 'image-01')
    expect((urls.json.data as any[])[0].url).toBe('https://img/1.png')
    const err = convertMiniMaxImageResponse({ base_resp: { status_code: 1008, status_msg: 'insufficient balance' } }, 'image-01')
    expect(err.status).toBe(402)
    expect(JSON.stringify(err.json)).toContain('insufficient balance')
    expect(convertMiniMaxImageResponse({ base_resp: { status_code: 1002, status_msg: 'rate limit' } }, 'image-01').status).toBe(429)
    const empty = convertMiniMaxImageResponse({ data: {}, metadata: { failed_count: 2 }, base_resp: { status_code: 0 } }, 'image-01')
    expect(empty.status).toBe(502)
    expect(JSON.stringify(empty.json)).toContain('sensitive')
  })
})

describe('MiniMax video body builder', () => {
  test('builds /v2/video_generation body with content text/frames and limits', () => {
    const b = buildMiniMaxVideoBody({ model: 'MiniMax-H3-Lite', prompt: 'a bird', seconds: 1, resolution: '480P', image_url: 'https://x/a.png' })
    expect(b.model).toBe('MiniMax-H3-Lite')
    expect(b.duration).toBe(4)
    expect(b.resolution).toBe('480P')
    expect((b.content as any[])[0]).toEqual({ type: 'text', text: 'a bird' })
    expect((b.content as any[])[1]).toEqual({ type: 'image_url', image_url: { url: 'https://x/a.png' }, role: 'first_frame' })
  })
})
