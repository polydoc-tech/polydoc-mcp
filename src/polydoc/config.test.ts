import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadConfig } from './config.js'

const STANDARD = 'api_eyJstandard'
const ADMIN = 'pd_admin_eyJadmin'

describe('loadConfig', () => {
  it('accepts a standard key alone', () => {
    const c = loadConfig({ POLYDOC_API_KEY: STANDARD })
    expect(c.apiKey).toBe(STANDARD)
    expect(c.adminApiKey).toBeUndefined()
    expect(c.newKeyDelivery).toBe('file')
    expect(c.outputDir).toBe(path.join(os.tmpdir(), 'polydoc'))
  })

  it('accepts an admin key alone', () => {
    const c = loadConfig({ POLYDOC_ADMIN_API_KEY: ADMIN })
    expect(c.apiKey).toBeUndefined()
    expect(c.adminApiKey).toBe(ADMIN)
  })

  it('accepts both keys', () => {
    const c = loadConfig({
      POLYDOC_API_KEY: STANDARD,
      POLYDOC_ADMIN_API_KEY: ADMIN,
    })
    expect([c.apiKey, c.adminApiKey]).toEqual([STANDARD, ADMIN])
  })

  it('refuses to start with no key', () => {
    expect(() => loadConfig({ POLYDOC_API_KEY: '  ' })).toThrow(
      /POLYDOC_ADMIN_API_KEY/
    )
  })

  it('refuses an admin key in POLYDOC_API_KEY', () => {
    expect(() => loadConfig({ POLYDOC_API_KEY: ADMIN })).toThrow(
      /holds an admin key/
    )
  })

  it('refuses a standard key in POLYDOC_ADMIN_API_KEY', () => {
    expect(() => loadConfig({ POLYDOC_ADMIN_API_KEY: STANDARD })).toThrow(
      /starts with pd_admin_/
    )
  })

  it('reads the key delivery mode and refuses an unknown one', () => {
    const env = { POLYDOC_ADMIN_API_KEY: ADMIN }
    expect(
      loadConfig({ ...env, POLYDOC_NEW_KEY_DELIVERY: 'Inline' }).newKeyDelivery
    ).toBe('inline')
    expect(
      loadConfig({ ...env, POLYDOC_NEW_KEY_DELIVERY: 'file' }).newKeyDelivery
    ).toBe('file')
    expect(() =>
      loadConfig({ ...env, POLYDOC_NEW_KEY_DELIVERY: 'dashboard' })
    ).toThrow(/must be file or inline/)
  })
})
