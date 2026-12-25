// Pure table of media & retrieval gateway endpoints (no runtime imports; safe for unit tests).
import type { ModelKind } from './catalog'

export interface MediaEndpoint {
  /** Public path (without /v1 prefix, e.g. "/images/generations") */
  publicPath: string
  /** Upstream path appended to provider base_url */
  upstreamPath: string
  /** Model kind this endpoint serves */
  kind: Exclude<ModelKind, ''>
  multipart?: boolean
  binaryResponse?: boolean
}

export const MEDIA_ENDPOINTS: MediaEndpoint[] = [
  { publicPath: '/images/generations', upstreamPath: '/images/generations', kind: 'image' },
  { publicPath: '/images/edits', upstreamPath: '/images/edits', kind: 'image', multipart: true },
  { publicPath: '/embeddings', upstreamPath: '/embeddings', kind: 'embedding' },
  { publicPath: '/audio/transcriptions', upstreamPath: '/audio/transcriptions', kind: 'transcription', multipart: true },
  { publicPath: '/audio/translations', upstreamPath: '/audio/translations', kind: 'transcription', multipart: true },
  { publicPath: '/audio/speech', upstreamPath: '/audio/speech', kind: 'speech', binaryResponse: true },
  { publicPath: '/rerank', upstreamPath: '/rerank', kind: 'rerank' },
]

export function findMediaEndpoint(path: string): MediaEndpoint | undefined {
  const clean = path.replace(/^\/v1(?=\/)/, '').replace(/\/+$/, '') || '/'
  return MEDIA_ENDPOINTS.find((e) => e.publicPath === clean)
}
