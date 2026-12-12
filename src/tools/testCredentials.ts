import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { checkAdminKey, type KeyDeps } from './apiKeys.js'
import { checkStandardKey, type ConversionDeps, type CredentialCheck } from './shared.js'

const checkShape = {
  variable: z.enum(['POLYDOC_API_KEY', 'POLYDOC_ADMIN_API_KEY']),
  ok: z.boolean(),
  status: z.number(),
  message: z.string(),
}

const testCredentialsOutputShape = {
  ok: z.boolean(),
  status: z.number(),
  message: z.string(),
  checks: z.array(z.object(checkShape)),
}

export interface CredentialDeps {
  conversion?: ConversionDeps
  keys?: KeyDeps
}

/**
 * Check every configured key. `ok` holds when all checks pass; `status` is 200
 * then, else the status of the first failed check.
 */
export async function runTestCredentials(deps: CredentialDeps): Promise<CallToolResult> {
  const checks: CredentialCheck[] = []
  if (deps.conversion) checks.push(await checkStandardKey(deps.conversion))
  if (deps.keys) checks.push(await checkAdminKey(deps.keys))

  const failed = checks.find((c) => !c.ok)
  const message = checks.map((c) => c.message).join(' ')
  return {
    content: [{ type: 'text', text: message }],
    structuredContent: { ok: !failed, status: failed?.status ?? 200, message, checks },
  }
}

export function registerTestCredentials(server: McpServer, deps: CredentialDeps): void {
  server.registerTool(
    'polydoc_test_credentials',
    {
      title: 'PolyDoc: Test Credentials',
      description:
        'Verify each configured PolyDoc key: the API key with a minimal sandbox render, which never draws production quota, and the admin key by listing the keys, which changes nothing.',
      inputSchema: {},
      outputSchema: testCredentialsOutputShape,
      annotations: {
        title: 'PolyDoc: Test Credentials',
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => runTestCredentials(deps)
  )
}
