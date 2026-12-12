import os from 'node:os'
import path from 'node:path'

export const DEFAULT_BASE_URL = 'https://api.polydoc.tech'

/** Every admin key starts with this prefix; standard keys start with `api_`. */
export const ADMIN_KEY_PREFIX = 'pd_admin_'

export const NEW_KEY_DELIVERY_MODES = ['file', 'inline'] as const
export type NewKeyDelivery = (typeof NEW_KEY_DELIVERY_MODES)[number]

export interface Config {
  /** Standard key. The conversion tools are registered only when it is set. */
  apiKey?: string
  /** Admin key. The key management tools are registered only when it is set. */
  adminApiKey?: string
  baseUrl: string
  /** Default sandbox mode; a tool call may override it per request. */
  sandbox: boolean
  /** Absolute directory binary downloads are written into (the write jail root). */
  outputDir: string
  /**
   * How polydoc_create_api_key hands over a new key. Set by whoever installs the
   * server, never by a tool argument, so a prompt cannot ask for the key inline.
   */
  newKeyDelivery: NewKeyDelivery
}

export type StandardConfig = Config & { apiKey: string }
export type AdminConfig = Config & { adminApiKey: string }

function isTruthy(value: string | undefined): boolean {
  if (!value) return false
  return ['true', '1', 'yes', 'on'].includes(value.trim().toLowerCase())
}

function parseDelivery(value: string | undefined): NewKeyDelivery {
  const mode = value?.trim().toLowerCase() || 'file'
  if (!(NEW_KEY_DELIVERY_MODES as readonly string[]).includes(mode)) {
    throw new Error(
      `POLYDOC_NEW_KEY_DELIVERY must be ${NEW_KEY_DELIVERY_MODES.join(' or ')}, not "${value}".`
    )
  }
  return mode as NewKeyDelivery
}

/**
 * Build the typed config from the environment. Throws when no key is set, or when
 * a key sits in the wrong variable, so the server fails before it connects.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const apiKey = env.POLYDOC_API_KEY?.trim() || undefined
  const adminApiKey = env.POLYDOC_ADMIN_API_KEY?.trim() || undefined

  if (!apiKey && !adminApiKey) {
    throw new Error(
      'Set POLYDOC_API_KEY (a standard key, for conversions), POLYDOC_ADMIN_API_KEY (an admin key, for managing API keys), or both. Create keys at dashboard.polydoc.tech.'
    )
  }
  if (apiKey?.startsWith(ADMIN_KEY_PREFIX)) {
    throw new Error(
      'POLYDOC_API_KEY holds an admin key. Admin keys cannot convert: set a standard key there, and the admin key in POLYDOC_ADMIN_API_KEY.'
    )
  }
  if (adminApiKey && !adminApiKey.startsWith(ADMIN_KEY_PREFIX)) {
    throw new Error(
      `POLYDOC_ADMIN_API_KEY must hold an admin key, which starts with ${ADMIN_KEY_PREFIX}. A standard key belongs in POLYDOC_API_KEY.`
    )
  }

  const baseUrl = (env.POLYDOC_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, '')
  const outputDir = path.resolve(
    env.POLYDOC_OUTPUT_DIR?.trim() || path.join(os.tmpdir(), 'polydoc')
  )

  return {
    apiKey,
    adminApiKey,
    baseUrl,
    sandbox: isTruthy(env.POLYDOC_SANDBOX),
    outputDir,
    // Only the key tools read it, so a server without an admin key ignores it.
    newKeyDelivery: adminApiKey ? parseDelivery(env.POLYDOC_NEW_KEY_DELIVERY) : 'file',
  }
}
