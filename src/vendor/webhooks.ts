/**
 * Vendored from @shortgenius/sdk (packages/sdk/src/webhooks.ts).
 *
 * Copied in so this n8n community node has ZERO runtime dependencies, which is
 * required for n8n verified-community-node eligibility. It relies only on
 * built-ins (crypto.subtle, TextEncoder). Keep in sync with the upstream SDK.
 *
 * Webhook signature verification — Stripe-compatible pattern.
 *
 * ShortGenius signs every delivery with:
 *   ShortGenius-Signature: t=<unix>,v1=<hex-hmac-sha256>
 *
 * where the signed payload is `${t}.${rawBody}` (timestamp dot raw body) and
 * the HMAC secret is the endpoint's whsec_... value returned once at creation
 * time. v1 is the lowercase hex digest of HMAC-SHA256.
 */

export type WebhookEventType =
  | 'video.created'
  | 'video.completed'
  | 'video.published'
  | 'series.created'
  | 'image.completed'
  | 'audio.completed'

export interface WebhookEvent<T = unknown> {
  id: string
  type: WebhookEventType
  created: number
  data: T
}

export class WebhookSignatureError extends Error {
  readonly code: 'invalid_signature' | 'replay_window_exceeded' | 'malformed_header'

  constructor(code: WebhookSignatureError['code'], message: string) {
    super(message)
    this.name = 'WebhookSignatureError'
    this.code = code
  }
}

// 5-minute replay window matches the server-side signing convention.
const REPLAY_WINDOW_SECONDS = 5 * 60

const parseSignatureHeader = (header: string): { t: number; v1: string } => {
  const parts = header.split(',').map(s => s.trim())
  let t: number | undefined
  let v1: string | undefined
  for (const part of parts) {
    const eq = part.indexOf('=')
    if (eq === -1) continue
    const k = part.slice(0, eq)
    const v = part.slice(eq + 1)
    if (k === 't') t = parseInt(v, 10)
    if (k === 'v1') v1 = v
  }
  if (t === undefined || Number.isNaN(t) || !v1) {
    throw new WebhookSignatureError(
      'malformed_header',
      `ShortGenius-Signature must be "t=<unix>,v1=<digest>" — got "${header}".`
    )
  }
  return { t, v1 }
}

const hmacSha256Hex = async (secret: string, payload: string): Promise<string> => {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload))
  const bytes = new Uint8Array(digest)
  let hex = ''
  for (let i = 0; i < bytes.length; i++) hex += bytes[i]!.toString(16).padStart(2, '0')
  return hex
}

// Constant-time compare. Short-circuit on length mismatch is fine — the digest
// length (SHA-256 = 64 hex chars) is not a secret.
const safeCompare = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false
  let result = 0
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return result === 0
}

/**
 * Verify a webhook delivery and parse its payload as a typed WebhookEvent.
 *
 * Throws WebhookSignatureError with a stable `code` on failure:
 *   - malformed_header: ShortGenius-Signature isn't in t=…,v1=… form
 *   - replay_window_exceeded: timestamp is >5 minutes from now
 *   - invalid_signature: digest doesn't match
 */
export const constructWebhookEvent = async <T = unknown>(
  rawBody: string,
  signatureHeader: string,
  secret: string,
  options: { now?: number } = {}
): Promise<WebhookEvent<T>> => {
  const { t, v1 } = parseSignatureHeader(signatureHeader)
  const nowSec = Math.floor((options.now ?? Date.now()) / 1000)
  if (Math.abs(nowSec - t) > REPLAY_WINDOW_SECONDS) {
    throw new WebhookSignatureError(
      'replay_window_exceeded',
      `Signature timestamp ${t} is outside the ${REPLAY_WINDOW_SECONDS}-second window (now=${nowSec}).`
    )
  }

  const expected = await hmacSha256Hex(secret, `${t}.${rawBody}`)
  if (!safeCompare(expected.toLowerCase(), v1.toLowerCase())) {
    throw new WebhookSignatureError('invalid_signature', 'HMAC digest mismatch. Check the endpoint secret.')
  }

  return JSON.parse(rawBody) as WebhookEvent<T>
}
