import { z } from 'zod'
import {
  extractApiErrorMessage,
  PolyDocApiError,
  PolyDocTimeoutError,
} from './errors.js'

/**
 * PolyDoc's auth waits up to about 90 s for its database before it answers 503,
 * so a shorter timeout would abort requests that still get an answer. An MCP
 * client may give up sooner on its own (the SDK client after 60 s); in file
 * delivery the key still reaches its file then, in inline delivery it is lost.
 */
export const KEY_REQUEST_TIMEOUT_MS = 120_000

/** A key's metadata as the key endpoints return it. No field holds the secret. */
export const apiKeyShape = {
  id: z.string(),
  label: z.string(),
  type: z.enum(['standard', 'admin']),
  preview: z.string(),
  disabled: z.boolean(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  createdByKeyId: z.string().nullable(),
}
export const apiKeySchema = z.object(apiKeyShape)
export type ApiKey = z.infer<typeof apiKeySchema>

/** Only the create answer carries the new key, in `token`. */
export const createdApiKeySchema = apiKeySchema.extend({ token: z.string() })

export interface KeyRequest {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  path: string
  body?: Record<string, unknown>
}

export interface KeyRequestOptions {
  apiKey: string
  baseUrl: string
  timeoutMs?: number
}

/** Calls a key endpoint and returns the answer's `data`. */
export type KeyRequestFn = (
  request: KeyRequest,
  opts: KeyRequestOptions
) => Promise<unknown>

/** Throws PolyDocApiError on any non-2xx answer, PolyDocTimeoutError after the timeout. */
export const keyRequest: KeyRequestFn = async (request, opts) => {
  const timeoutMs = opts.timeoutMs ?? KEY_REQUEST_TIMEOUT_MS
  const headers: Record<string, string> = {
    Authorization: `Bearer ${opts.apiKey}`,
    Accept: 'application/json',
  }
  if (request.body) headers['Content-Type'] = 'application/json'

  let res: Response
  let raw: string
  try {
    res = await fetch(`${opts.baseUrl}${request.path}`, {
      method: request.method,
      headers,
      body: request.body ? JSON.stringify(request.body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    })
    raw = await res.text()
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new PolyDocTimeoutError(timeoutMs)
    }
    throw err
  }

  let body: unknown = raw
  try {
    body = JSON.parse(raw)
  } catch {
    // leave body as the raw string
  }
  if (!res.ok) {
    const message =
      extractApiErrorMessage(body) ??
      `PolyDoc request failed with status ${res.status}`
    throw new PolyDocApiError(res.status, message, body)
  }
  return (body as { data?: unknown } | undefined)?.data
}
