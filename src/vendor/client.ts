/**
 * Vendored from @shortgenius/sdk (packages/sdk/src/client.ts).
 *
 * Copied in so this n8n community node has ZERO runtime dependencies, which is
 * required for n8n verified-community-node eligibility. It relies only on
 * built-ins (fetch, URL, AbortSignal, crypto via webhooks.ts). Keep in sync
 * with the upstream SDK if the surface changes.
 *
 * ShortGenius is single-user: the API key alone authenticates and there is NO
 * organization parameter anywhere. Errors come back as a flat `{ message }`
 * body with the HTTP status carrying the category (NOT RFC 9457).
 */

import { ShortGeniusError, type ShortGeniusErrorBody } from './error'
import { constructWebhookEvent } from './webhooks'

/**
 * Configuration for the ShortGenius SDK client.
 */
export interface ShortGeniusOptions {
  /** API key generated at https://shortgenius.com/developers/keys (starts with `sg-`). */
  apiKey: string
  /** Override the base URL. Defaults to https://api.shortgenius.com/v1. */
  baseUrl?: string
  /** Per-request timeout in ms. Defaults to 120000 (generation can be slow). */
  timeoutMs?: number
  /** Optional fetch override — for tests or custom runtimes. */
  fetch?: typeof fetch
}

interface RequestOptions {
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  query?: Record<string, string | number | boolean | undefined>
  body?: unknown
}

// ---------------------------------------------------------------------------
// Lightweight types for the most-used response shapes (from openapi.yaml).
// Anything not modelled here comes back as `unknown` — callers cast as needed.
// ---------------------------------------------------------------------------

export type ContentType =
  | 'Custom'
  | 'News'
  | 'Quiz'
  | 'History'
  | 'Scary'
  | 'Motivational'
  | 'Bedtime'
  | 'FunFacts'
  | 'LifeTips'
  | 'ELI5'
  | 'Philosophy'
  | 'Blog'
  | 'Ad'

export type AspectRatio = '9:16' | '16:9' | '1:1'
export type ImageQuality = 'low' | 'medium' | 'high'
export type PublishingState = 'pending' | 'processing' | 'completed' | 'skipped' | 'error'
export type MediaState = 'pending' | 'generating' | 'completed' | 'error'

export interface Video {
  id: string
  title: string | null
  caption: string | null
  created_at: string
  updated_at: string | null
  series_id: string
  publishing_state: PublishingState
  publish_at: string | null
}

export interface Series {
  id: string
  created_at: string
  updated_at: string | null
  next_posting_at: string | null
  [key: string]: unknown
}

export interface Voice {
  id: string
  name: string
  [key: string]: unknown
}

export interface Connection {
  id: string
  type: string
  [key: string]: unknown
}

export interface ImageStyle {
  id: string
  name: string
  [key: string]: unknown
}

export interface Image {
  id: string
  url: string | null
  state: MediaState
  [key: string]: unknown
}

export interface Credits {
  balance: { credits: number }
}

export class ShortGenius {
  private readonly apiKey: string
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch

  constructor(opts: ShortGeniusOptions) {
    if (!opts?.apiKey) {
      throw new Error('ShortGenius: pass `apiKey` — generate one at https://shortgenius.com/developers/keys.')
    }
    this.apiKey = opts.apiKey
    this.baseUrl = (opts.baseUrl ?? 'https://api.shortgenius.com/v1').replace(/\/$/, '')
    this.timeoutMs = opts.timeoutMs ?? 120_000
    this.fetchImpl = opts.fetch ?? fetch
  }

  // Internal request primitive. Public resource methods compose this.
  private async request<R>(opts: RequestOptions): Promise<R> {
    const url = new URL(`${this.baseUrl}${opts.path}`)
    if (opts.query) {
      for (const [k, v] of Object.entries(opts.query)) {
        if (v !== undefined) url.searchParams.set(k, String(v))
      }
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${this.apiKey}`
    }
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json'

    const res = await this.fetchImpl(url.toString(), {
      method: opts.method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs)
    })

    if (!res.ok) {
      const requestId = res.headers.get('x-request-id') ?? undefined
      let message: string | null = null
      const ct = res.headers.get('Content-Type') ?? ''
      if (ct.includes('application/json')) {
        const body = (await res.json().catch(() => null)) as ShortGeniusErrorBody | null
        message = body?.message ?? null
      } else {
        message = (await res.text().catch(() => '')).slice(0, 500) || null
      }
      throw new ShortGeniusError({ status: res.status, message, requestId })
    }

    if (res.status === 204) return undefined as R
    return (await res.json()) as R
  }

  // ---------------------------------------------------------------------------
  // Videos — draft (write a script), then create (render). Drafting and
  // creation are separate so you can review/edit the script before rendering.
  // Created videos render asynchronously; poll get() until publishing_state is
  // 'completed', or subscribe to the video.completed webhook.
  // ---------------------------------------------------------------------------
  readonly videos = {
    draft: (body: { topic: string; duration: string; locale?: string }) =>
      this.request<unknown>({ method: 'POST', path: '/videos/drafts', body }),
    draftFromUrl: (body: { url: string; prompt?: string; locale?: string }) =>
      this.request<unknown>({ method: 'POST', path: '/videos/drafts/url', body }),
    draftFromScript: (body: { script: string }) =>
      this.request<unknown>({ method: 'POST', path: '/videos/drafts/script', body }),
    draftQuiz: (body: { topic: string; locale?: string }) =>
      this.request<unknown>({ method: 'POST', path: '/videos/drafts/quiz', body }),
    draftNews: (body: { topic: string; locale?: string }) =>
      this.request<unknown>({ method: 'POST', path: '/videos/drafts/news', body }),
    generateTopics: (body: {
      parent_topic?: string
      locale?: string
      number_of_topics?: number
      content_type?: ContentType
    }) => this.request<string[]>({ method: 'POST', path: '/videos/topics', body }),
    create: (body: Record<string, unknown> & { connection_ids: string[]; title: string; caption: string }) =>
      this.request<Video>({ method: 'POST', path: '/videos', body }),
    list: (query: { page?: number; limit?: number } = {}) =>
      this.request<{ videos: Video[]; has_more: boolean }>({ method: 'GET', path: '/videos', query }),
    get: (id: string) => this.request<Video>({ method: 'GET', path: `/videos/${id}` })
  }

  // ---------------------------------------------------------------------------
  // Series — a recurring channel of videos on a schedule.
  // ---------------------------------------------------------------------------
  readonly series = {
    create: (body: Record<string, unknown> & { connection_ids: string[] }) =>
      this.request<Series>({ method: 'POST', path: '/series', body }),
    list: (query: { page?: number; limit?: number } = {}) =>
      this.request<{ series: Series[]; has_more: boolean }>({ method: 'GET', path: '/series', query }),
    get: (id: string) => this.request<Series & { episodes: Video[] }>({ method: 'GET', path: `/series/${id}` })
  }

  // ---------------------------------------------------------------------------
  // Images — generate from a prompt. Async unless wait_for_generation=true;
  // otherwise poll get() until state is 'completed'.
  // ---------------------------------------------------------------------------
  readonly images = {
    create: (body: {
      prompt: string
      aspect_ratio: AspectRatio
      image_style_id?: string | null
      wait_for_generation?: boolean
      quality?: ImageQuality
      [key: string]: unknown
    }) => this.request<Image>({ method: 'POST', path: '/images', body }),
    list: (query: { page?: number; limit?: number } = {}) =>
      this.request<{ images: Image[]; has_more: boolean }>({ method: 'GET', path: '/images', query }),
    get: (id: string) => this.request<Image>({ method: 'GET', path: `/images/${id}` }),
    styles: () => this.request<ImageStyle[]>({ method: 'GET', path: '/images/styles' })
  }

  // ---------------------------------------------------------------------------
  // Audio — text-to-speech. Async unless wait_for_generation=true.
  // ---------------------------------------------------------------------------
  readonly audio = {
    createSpeech: (body: { text: string; voice_id: string; locale?: string; wait_for_generation?: boolean }) =>
      this.request<unknown>({ method: 'POST', path: '/audio/speech', body }),
    list: (query: { page?: number; limit?: number } = {}) =>
      this.request<{ audio: unknown[]; has_more: boolean }>({ method: 'GET', path: '/audio', query }),
    get: (id: string) => this.request<unknown>({ method: 'GET', path: `/audio/${id}` }),
    voices: (query: { locale?: string; page?: number; limit?: number } = {}) =>
      this.request<Voice[]>({ method: 'GET', path: '/audio/voices', query }),
    voice: (id: string) => this.request<Voice>({ method: 'GET', path: `/audio/voices/${id}` })
  }

  // ---------------------------------------------------------------------------
  // Music — soundtrack library (genres + tracks).
  // ---------------------------------------------------------------------------
  readonly music = {
    genres: () => this.request<unknown[]>({ method: 'GET', path: '/music/genres' }),
    tracks: (genreId: string) => this.request<unknown[]>({ method: 'GET', path: `/music/genres/${genreId}` })
  }

  // Publishing destinations (TikTok, YouTube, etc.) the user has connected.
  readonly connections = {
    list: () => this.request<Connection[]>({ method: 'GET', path: '/connections' })
  }

  // Credit balance — also the auth/connection test endpoint.
  readonly credits = {
    get: () => this.request<Credits>({ method: 'GET', path: '/credits' })
  }

  // ---------------------------------------------------------------------------
  // Webhook endpoints — subscribe to lifecycle events (video.created,
  // video.completed, video.published, series.created, image.completed,
  // audio.completed). createEndpoint returns the signing `secret` once.
  // ---------------------------------------------------------------------------
  readonly webhooks = {
    listEndpoints: () => this.request<Array<{ id: string; [key: string]: unknown }>>({
      method: 'GET',
      path: '/webhook_endpoints'
    }),
    createEndpoint: (body: { url: string; events: string[]; description?: string }) =>
      this.request<{ id: string; secret: string }>({ method: 'POST', path: '/webhook_endpoints', body }),
    deleteEndpoint: (id: string) =>
      this.request<void>({ method: 'DELETE', path: `/webhook_endpoints/${id}` }),
    /**
     * Parse + verify an inbound webhook delivery. Throws WebhookSignatureError
     * on any signature failure — always catch and return 4xx so we retry.
     */
    constructEvent: constructWebhookEvent
  }
}
