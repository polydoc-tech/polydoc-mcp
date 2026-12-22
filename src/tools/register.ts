import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { ConvertFn } from '../polydoc/client.js'
import type { Config } from '../polydoc/config.js'
import type { KeyRequestFn } from '../polydoc/keys.js'
import type { WriteFileFn } from '../polydoc/output.js'
import { registerHtmlToPdf } from './htmlToPdf.js'
import { registerMarkdownToPdf } from './markdownToPdf.js'
import { registerScreenshot } from './screenshot.js'
import { registerGenerateEinvoice } from './generateEinvoice.js'
import { registerApiKeyTools, type KeyDeps } from './apiKeys.js'
import { registerTestCredentials } from './testCredentials.js'
import type { ConversionDeps } from './shared.js'

export interface ServerDeps {
  config: Config
  convert: ConvertFn
  writeFile: WriteFileFn
  keyRequest: KeyRequestFn
}

/**
 * Register the conversion tools when a standard key is configured, the key tools
 * when an admin key is, and the credential test always.
 */
export function registerAllTools(server: McpServer, deps: ServerDeps): void {
  const { apiKey, adminApiKey } = deps.config

  let conversion: ConversionDeps | undefined
  if (apiKey) {
    conversion = { config: { ...deps.config, apiKey }, convert: deps.convert, writeFile: deps.writeFile }
    registerHtmlToPdf(server, conversion)
    registerMarkdownToPdf(server, conversion)
    registerScreenshot(server, conversion)
    registerGenerateEinvoice(server, conversion)
  }

  let keys: KeyDeps | undefined
  if (adminApiKey) {
    keys = { config: { ...deps.config, adminApiKey }, keyRequest: deps.keyRequest }
    registerApiKeyTools(server, keys)
  }

  registerTestCredentials(server, { conversion, keys })
}
