/**
 * Vendored from @shortgenius/sdk (packages/sdk/src/error.ts).
 *
 * Copied in so this n8n community node has ZERO runtime dependencies, which is
 * required for n8n verified-community-node eligibility. Keep in sync with the
 * upstream SDK if the error envelope changes.
 *
 * Typed error surface for SDK consumers.
 *
 * The ShortGenius API returns errors as a flat `{ message }` body with the
 * HTTP status carrying the category (401 unauthorized, 400 invalid, etc.).
 * Every non-2xx response is parsed into a ShortGeniusError so callers can
 * branch on `err.status` rather than string-matching `err.message`. This is
 * NOT the RFC 9457 Problem Details envelope — there is no `code`/`type` field.
 */

export interface ShortGeniusErrorBody {
  message?: string | null
}

export class ShortGeniusError extends Error {
  readonly status: number
  /** The raw `message` field from the API response body, if present. */
  readonly detail: string
  /** Request id from the `x-request-id` response header, when available. */
  readonly requestId?: string

  constructor(opts: { status: number; message?: string | null; requestId?: string }) {
    const detail = opts.message ?? ''
    super(detail ? `ShortGenius API error (${opts.status}): ${detail}` : `ShortGenius API error: HTTP ${opts.status}`)
    this.name = 'ShortGeniusError'
    this.status = typeof opts.status === 'number' ? opts.status : 0
    this.detail = detail
    this.requestId = opts.requestId
  }

  // Convenience guards for the most common branching points.
  isUnauthenticated(): boolean {
    return this.status === 401
  }

  isForbidden(): boolean {
    return this.status === 403
  }

  isNotFound(): boolean {
    return this.status === 404
  }

  isInvalidRequest(): boolean {
    return this.status === 400 || this.status === 422
  }

  isRateLimited(): boolean {
    return this.status === 429
  }
}
