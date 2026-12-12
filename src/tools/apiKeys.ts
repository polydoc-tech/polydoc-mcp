import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { AdminConfig } from '../polydoc/config.js'
import {
  PolyDocApiError,
  PolyDocTimeoutError,
  UserInputError,
} from '../polydoc/errors.js'
import {
  apiKeySchema,
  apiKeyShape,
  createdApiKeySchema,
  type ApiKey,
  type KeyRequest,
  type KeyRequestFn,
} from '../polydoc/keys.js'
import { prepareKeysDir, writeKeyFile } from '../polydoc/output.js'
import { errorResult, type CredentialCheck } from './shared.js'

export interface KeyDeps {
  config: AdminConfig
  keyRequest: KeyRequestFn
}

/** The label rule of the key endpoints, from docs.polydoc.tech/guides/api-keys/. */
export const MAX_LABEL_LENGTH = 64

const labelSchema = z
  .string()
  .min(1)
  .max(MAX_LABEL_LENGTH)
  .describe(
    `1 to ${MAX_LABEL_LENGTH} characters: letters, digits, spaces, hyphens and underscores. Unique among the account's keys, for example the client project's name.`
  )

const keyIdSchema = z.uuid().describe('The key id, from polydoc_list_api_keys.')

const keyOutput = { key: z.object(apiKeyShape) }

const annotationsFor = (title: string, kind: 'read' | 'create' | 'change') => ({
  title,
  readOnlyHint: kind === 'read',
  destructiveHint: kind === 'change',
  idempotentHint: kind !== 'create',
  openWorldHint: false,
})

const countKeys = (n: number): string =>
  n === 1 ? '1 API key' : `${n} API keys`

async function call(deps: KeyDeps, request: KeyRequest): Promise<unknown> {
  return deps.keyRequest(request, {
    apiKey: deps.config.adminApiKey,
    baseUrl: deps.config.baseUrl,
  })
}

function noAnswer(err: PolyDocTimeoutError): string {
  return `No answer from PolyDoc within ${Math.round(err.timeoutMs / 1000)} s.`
}

function keyFailure(err: unknown): CallToolResult {
  if (err instanceof UserInputError) return errorResult(err.message)
  if (err instanceof PolyDocTimeoutError) {
    return errorResult(
      `${noAnswer(err)} Run polydoc_list_api_keys to see whether the change took effect.`
    )
  }
  if (err instanceof PolyDocApiError) {
    if (err.status === 401) {
      return errorResult(
        'PolyDoc rejected the admin key (401). Check the key set in POLYDOC_ADMIN_API_KEY: a disabled or deleted admin key gets 401.'
      )
    }
    return errorResult(`PolyDoc API error ${err.status}: ${err.message}`)
  }
  throw err
}

function keyResult(summary: string, key: ApiKey): CallToolResult {
  return {
    content: [
      { type: 'text', text: summary },
      { type: 'text', text: JSON.stringify(key, null, 2) },
    ],
    structuredContent: { key },
  }
}

/** Spaces in the label become underscores; the id keeps the name unique. */
function keyFileName(key: ApiKey): string {
  return `${key.label.replace(/[^\p{L}\p{N}_-]/gu, '_')}-${key.id}.key`
}

async function createKey(
  label: string,
  deps: KeyDeps
): Promise<CallToolResult> {
  // Before the create, so a folder that cannot be written fails while no key exists yet.
  const keysDir =
    deps.config.newKeyDelivery === 'file'
      ? await prepareKeysDir(deps.config.outputDir)
      : null

  const lost = (why: string) =>
    errorResult(
      `${why} The key "${label}" may have been created anyway, and then nobody received it. ` +
        'Run polydoc_list_api_keys: if a key with this label exists that was not there before, ' +
        'delete it with polydoc_delete_api_key, then create it again.'
    )
  let answer: unknown
  try {
    answer = await call(deps, {
      method: 'POST',
      path: '/api-keys',
      body: { label },
    })
  } catch (err) {
    if (err instanceof PolyDocTimeoutError) return lost(noAnswer(err))
    throw err
  }
  const parsed = createdApiKeySchema.safeParse(answer)
  if (!parsed.success)
    return lost('PolyDoc answered in a shape this server does not know.')
  const { token, ...key } = parsed.data
  const created = `Created standard key "${key.label}" (id ${key.id}).`

  if (keysDir === null) {
    return {
      content: [
        {
          type: 'text',
          text:
            `${created} The key is in this result. Store it in a secret manager now: PolyDoc cannot show it again. ` +
            'Do not send it anywhere the user did not ask for.',
        },
        { type: 'text', text: JSON.stringify({ ...key, token }, null, 2) },
      ],
      structuredContent: { key, delivery: 'inline', token },
    }
  }

  let filePath: string
  try {
    filePath = await writeKeyFile(keysDir, keyFileName(key), token)
  } catch (err) {
    return errorResult(
      `${created} Writing it to a file failed: ${(err as Error).message}. The key cannot be recovered: ` +
        `delete it with polydoc_delete_api_key and id ${key.id}, then create it again.`
    )
  }
  return {
    content: [
      {
        type: 'text',
        text:
          `${created} The key is in the file ${filePath}, readable only by the user running this server; it is not in this result. ` +
          'Tell the user to move it to a secret manager: PolyDoc cannot show it again.',
      },
      { type: 'text', text: JSON.stringify(key, null, 2) },
    ],
    structuredContent: { key, delivery: 'file', filePath },
  }
}

export function registerApiKeyTools(server: McpServer, deps: KeyDeps): void {
  server.registerTool(
    'polydoc_list_api_keys',
    {
      title: 'PolyDoc: List API Keys',
      description:
        "List every API key of the account, newest first: id, label, type (standard or admin), a preview of the key's start and end, disabled, createdAt, lastUsedAt and createdByKeyId. Never returns a key's secret.",
      inputSchema: {},
      outputSchema: { keys: z.array(z.object(apiKeyShape)) },
      annotations: annotationsFor('PolyDoc: List API Keys', 'read'),
    },
    async () => {
      try {
        const keys = z
          .array(apiKeySchema)
          .parse(await call(deps, { method: 'GET', path: '/api-keys' }))
        return {
          content: [
            { type: 'text', text: countKeys(keys.length) + '.' },
            { type: 'text', text: JSON.stringify(keys, null, 2) },
          ],
          structuredContent: { keys },
        }
      } catch (err) {
        return keyFailure(err)
      }
    }
  )

  const delivery =
    deps.config.newKeyDelivery === 'inline'
      ? 'The new key is returned in the result: store it in a secret manager, and do not send it anywhere the user did not ask for.'
      : 'The new key is written to a file readable only by the user running this server, and the result gives its path, not the key.'
  server.registerTool(
    'polydoc_create_api_key',
    {
      title: 'PolyDoc: Create API Key',
      description:
        `Create a standard API key, which converts documents, for example one key per client project. ${delivery} ` +
        'PolyDoc shows a key only once. Answers 409 when another key has the label, 422 at the account key limit.',
      inputSchema: { label: labelSchema },
      outputSchema: {
        ...keyOutput,
        delivery: z.enum(['file', 'inline']),
        filePath: z.string().optional(),
        token: z.string().optional(),
      },
      annotations: annotationsFor('PolyDoc: Create API Key', 'create'),
    },
    async ({ label }) => {
      try {
        return await createKey(label, deps)
      } catch (err) {
        return keyFailure(err)
      }
    }
  )

  server.registerTool(
    'polydoc_update_api_key',
    {
      title: 'PolyDoc: Update API Key',
      description:
        'Rename, disable or enable a standard key that was created through the API. A disabled key gets 401 until it is enabled again. ' +
        'Keys made in the dashboard and admin keys answer 403: the user manages those in the dashboard.',
      inputSchema: {
        id: keyIdSchema,
        label: labelSchema.optional(),
        disabled: z
          .boolean()
          .optional()
          .describe('true disables the key, false enables it.'),
      },
      outputSchema: keyOutput,
      annotations: annotationsFor('PolyDoc: Update API Key', 'change'),
    },
    async ({ id, label, disabled }) => {
      try {
        if (label === undefined && disabled === undefined) {
          throw new UserInputError('Give label, disabled or both.')
        }
        const body: Record<string, unknown> = {}
        if (label !== undefined) body.label = label
        if (disabled !== undefined) body.disabled = disabled
        const key = apiKeySchema.parse(
          await call(deps, { method: 'PATCH', path: `/api-keys/${id}`, body })
        )
        return keyResult(`Updated key "${key.label}" (id ${key.id}).`, key)
      } catch (err) {
        return keyFailure(err)
      }
    }
  )

  server.registerTool(
    'polydoc_delete_api_key',
    {
      title: 'PolyDoc: Delete API Key',
      description:
        'Delete a standard key that was created through the API. It stops working at once and cannot be restored. ' +
        'A key that is already deleted answers 404. Keys made in the dashboard and admin keys answer 403.',
      inputSchema: { id: keyIdSchema },
      outputSchema: keyOutput,
      annotations: annotationsFor('PolyDoc: Delete API Key', 'change'),
    },
    async ({ id }) => {
      try {
        const key = apiKeySchema.parse(
          await call(deps, { method: 'DELETE', path: `/api-keys/${id}` })
        )
        return keyResult(`Deleted key "${key.label}" (id ${key.id}).`, key)
      } catch (err) {
        return keyFailure(err)
      }
    }
  )
}

/** Check the admin key by listing the keys, which changes nothing. */
export async function checkAdminKey(deps: KeyDeps): Promise<CredentialCheck> {
  const variable = 'POLYDOC_ADMIN_API_KEY'
  try {
    const keys = z
      .array(apiKeySchema)
      .parse(await call(deps, { method: 'GET', path: '/api-keys' }))
    return {
      variable,
      ok: true,
      status: 200,
      message: `The admin key in POLYDOC_ADMIN_API_KEY was accepted (${countKeys(keys.length)} listed).`,
    }
  } catch (err) {
    if (err instanceof PolyDocTimeoutError)
      return { variable, ok: false, status: 0, message: err.message }
    if (err instanceof PolyDocApiError) {
      const message =
        err.status === 401
          ? 'PolyDoc admin key rejected (401). Check the key set in POLYDOC_ADMIN_API_KEY.'
          : `Credential check of POLYDOC_ADMIN_API_KEY failed (${err.status}): ${err.message}`
      return { variable, ok: false, status: err.status, message }
    }
    throw err
  }
}
