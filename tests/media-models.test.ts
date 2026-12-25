import { describe, expect, test } from 'bun:test'
import {
  classifyModel,
  formatRateMultiplier,
  inferModelKind,
  isFreeModel,
  modelKindOf,
  modelKindMeta,
} from '../src/models/catalog'
import { findMediaEndpoint } from '../src/models/media-endpoints'

describe('model kind inference (aligned with magpie ServesOf / ImagesAPI / FilmsID)', () => {
  test('infers embedding, transcription, speech, rerank, image and video from ids', () => {
    expect(inferModelKind({ id: 'text-embedding-3-small' })).toBe('embedding')
    expect(inferModelKind({ id: 'bge-m3' })).toBe('embedding')
    expect(inferModelKind({ id: 'voyage-4' })).toBe('embedding')
    expect(inferModelKind({ id: 'openai/whisper-1' })).toBe('transcription')
    expect(inferModelKind({ id: 'gpt-4o-transcribe' })).toBe('transcription')
    expect(inferModelKind({ id: 'mimo-v2-asr' })).toBe('transcription')
    expect(inferModelKind({ id: 'tts-1' })).toBe('speech')
    expect(inferModelKind({ id: 'gpt-4o-mini-tts' })).toBe('speech')
    expect(inferModelKind({ id: 'bge-reranker-v2-m3' })).toBe('rerank')
    expect(inferModelKind({ id: 'gpt-image-1' })).toBe('image')
    expect(inferModelKind({ id: 'dall-e-3' })).toBe('image')
    expect(inferModelKind({ id: 'flux-1.1-pro' })).toBe('image')
    expect(inferModelKind({ id: 'qwen-image' })).toBe('image')
    expect(inferModelKind({ id: 'sora-2' })).toBe('video')
    expect(inferModelKind({ id: 'seedance-2-5' })).toBe('video')
    expect(inferModelKind({ id: 'gpt-live-transcribe' })).toBe('')
    expect(inferModelKind({ id: 'gpt-realtime-whisper' })).toBe('')
  })

  test('output modalities image-only marks image; chat models stay chat', () => {
    expect(inferModelKind({ id: 'custom-drawer', modalities: { output: ['image'] } })).toBe('image')
    expect(inferModelKind({ id: 'gemini-2.5-flash-image', modalities: { input: ['text', 'image'], output: ['text', 'image'] } })).toBe('')
    expect(inferModelKind({ id: 'gpt-5.5' })).toBe('')
    expect(inferModelKind({ id: 'deepseek-v4.1-flash' })).toBe('')
  })

  test('explicit kind (user mark) overrides inference and invalid values fall back', () => {
    expect(modelKindOf({ id: 'gpt-5.5', kind: 'image' })).toBe('image')
    expect(modelKindOf({ id: 'whisper-1', kind: 'embedding' })).toBe('embedding')
    expect(modelKindOf({ id: 'gpt-5.5', kind: 'bogus' })).toBe('')
    expect(modelKindMeta('transcription').endpoint).toBe('/v1/audio/transcriptions')
  })

  test('classifyModel exposes kind and native endpoint', () => {
    const c = classifyModel({ id: 'text-embedding-3-large' })
    expect(c.kind).toBe('embedding')
    expect(c.native_endpoints).toEqual(['/v1/embeddings'])
    expect(c.categories).toContain('嵌入')
    const img = classifyModel({ id: 'gpt-image-1' })
    expect(img.kind).toBe('image')
    expect(img.native_endpoints).toEqual(['/v1/images/generations'])
  })
})

describe('credits rate multiplier tag & free logic (aligned with magpie rateTag / listsFree)', () => {
  test('formats rate and discounted rateWas like magpie', () => {
    expect(formatRateMultiplier(4, 0)).toEqual({ label: '4×', was: undefined, title: expect.stringContaining('4×') })
    expect(formatRateMultiplier(1.6, 0)?.label).toBe('1.6×')
    expect(formatRateMultiplier(0.042, 0)?.label).toBe('0.042×')
    expect(formatRateMultiplier(0.0004, 0)?.label).toBe('<0.001×')
    const disc = formatRateMultiplier(0.5, 2)
    expect(disc?.label).toBe('0.5×')
    expect(disc?.was).toBe('2×')
    const freeNow = formatRateMultiplier(0, 0.1)
    expect(freeNow?.label).toBe('')
    expect(freeNow?.was).toBe('0.1×')
    expect(formatRateMultiplier(0, 0)).toBeNull()
    expect(formatRateMultiplier(undefined, undefined)).toBeNull()
  })

  test('models with rate > 0 are never treated as free even when listed cost is 0', () => {
    const factory = { id: 'claude-fable-5.1', cost: { input: 0, output: 0 }, rate: 4 }
    expect(isFreeModel(factory)).toBe(false)
    expect(classifyModel(factory).categories).not.toContain('免费')
    expect(isFreeModel({ id: 'glm-4-flash', cost: { input: 0, output: 0 } })).toBe(true)
    expect(isFreeModel({ id: 'some-model', free: true })).toBe(true)
    expect(isFreeModel({ id: 'free-model-name' })).toBe(true)
    expect(isFreeModel({ id: 'gpt-5.5', cost: { input: 1.25, output: 10 } })).toBe(false)
  })
})

describe('media endpoint table', () => {
  test('maps /v1 and unprefixed paths to upstream paths and kinds', () => {
    expect(findMediaEndpoint('/v1/images/generations')).toMatchObject({ upstreamPath: '/images/generations', kind: 'image' })
    expect(findMediaEndpoint('/images/generations')).toMatchObject({ upstreamPath: '/images/generations', kind: 'image' })
    expect(findMediaEndpoint('/v1/images/edits')).toMatchObject({ multipart: true, kind: 'image' })
    expect(findMediaEndpoint('/v1/embeddings')).toMatchObject({ upstreamPath: '/embeddings', kind: 'embedding' })
    expect(findMediaEndpoint('/v1/audio/transcriptions')).toMatchObject({ multipart: true, kind: 'transcription' })
    expect(findMediaEndpoint('/v1/audio/speech')).toMatchObject({ binaryResponse: true, kind: 'speech' })
    expect(findMediaEndpoint('/v1/rerank')).toMatchObject({ kind: 'rerank' })
    expect(findMediaEndpoint('/v1/chat/completions')).toBeUndefined()
  })
})

import { enrichModels } from '../src/models/catalog'
describe('enrichModels keeps explicit kind and adds effectiveKind', () => {
  test('auto model stays kind undefined with effectiveKind inferred; explicit mark preserved', () => {
    const out = enrichModels([{ id: 'whisper-1' }, { id: 'gpt-5.5', kind: 'image' }])
    expect(out[0].kind).toBeUndefined()
    expect(out[0].effectiveKind).toBe('transcription')
    expect(out[0].categories).toContain('语音')
    expect(out[1].kind).toBe('image')
    expect(out[1].effectiveKind).toBe('image')
  })
})
