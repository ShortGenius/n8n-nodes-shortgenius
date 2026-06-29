/**
 * Vendored copy of @shortgenius/sdk.
 *
 * The ShortGenius SDK source is vendored here to keep this n8n community node
 * free of runtime dependencies (a requirement for n8n verified-community-node
 * eligibility). The files under this directory mirror
 * packages/sdk/src/{client,error,webhooks}.ts and have ZERO npm dependencies —
 * they rely only on built-ins (fetch, URL, AbortSignal, crypto.subtle,
 * TextEncoder). Keep in sync with the upstream SDK.
 *
 * ShortGenius is single-user: the API key alone authenticates and there is NO
 * organization parameter. The connection/auth test hits GET /credits.
 *
 * Usage:
 *
 *   import { ShortGenius } from '../../vendor'
 *   const sg = new ShortGenius({ apiKey: '...' })
 */

export { ShortGenius } from './client'
export type {
  ShortGeniusOptions,
  Video,
  Series,
  Voice,
  Connection,
  ImageStyle,
  Image,
  Credits,
  ContentType,
  AspectRatio,
  ImageQuality,
  PublishingState,
  MediaState
} from './client'
export { ShortGeniusError } from './error'
export type { ShortGeniusErrorBody } from './error'
export { constructWebhookEvent, WebhookSignatureError } from './webhooks'
export type { WebhookEvent, WebhookEventType } from './webhooks'
