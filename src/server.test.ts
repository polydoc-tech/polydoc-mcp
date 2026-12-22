import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import os from 'node:os'
import path from 'node:path'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { registerAllTools } from './tools/register.js'
import { writeBinaryFile } from './polydoc/output.js'
import type { ConvertFn } from './polydoc/client.js'
import type { Config } from './polydoc/config.js'
import type { KeyRequest, KeyRequestFn } from './polydoc/keys.js'
import { PolyDocApiError, PolyDocTimeoutError } from './polydoc/errors.js'

// A full MCP round-trip through the real SDK over an in-memory transport: this
// exercises schema registration, zod input validation, and the
// content/structuredContent (incl. output-schema) envelope, no network needed.

let outputDir: string

beforeEach(async () => {
  outputDir = await mkdtemp(path.join(os.tmpdir(), 'polydoc-mcp-server-'))
})

afterEach(async () => {
  await rm(outputDir, { recursive: true, force: true })
})

const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])
const fakeConvert: ConvertFn = async (request) => ({
  kind: 'binary',
  bytes: request.endpoint.includes('screenshot')
    ? new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    : pdfBytes,
  contentType: request.endpoint.includes('screenshot') ? 'image/png' : 'application/pdf',
  conversionId: 'conv-rt',
  creditUsed: '1',
})

const noKeyApi: KeyRequestFn = async () => {
  throw new Error('no key API in this test')
}

async function connect(
  convert: ConvertFn = fakeConvert,
  overrides: Partial<Config> = {},
  keyRequest: KeyRequestFn = noKeyApi
): Promise<Client> {
  const server = new McpServer({ name: 'polydoc-mcp', version: 'test' })
  const config: Config = {
    apiKey: 'k',
    baseUrl: 'https://api.example',
    sandbox: false,
    outputDir,
    newKeyDelivery: 'file',
    ...overrides,
  }
  registerAllTools(server, { config, convert, writeFile: writeBinaryFile, keyRequest })

  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test-client', version: 'test' })
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  return client
}

describe('PolyDoc MCP server (in-memory round-trip)', () => {
  it('advertises the five tools', async () => {
    const client = await connect()
    const { tools } = await client.listTools()
    const names = tools.map((t) => t.name).sort()
    expect(names).toEqual([
      'polydoc_generate_einvoice',
      'polydoc_html_to_pdf',
      'polydoc_markdown_to_pdf',
      'polydoc_screenshot',
      'polydoc_test_credentials',
    ])
    await client.close()
  })

  it('runs html_to_pdf and returns a jailed file path', async () => {
    const client = await connect()
    const res = await client.callTool({
      name: 'polydoc_html_to_pdf',
      arguments: { html: '<h1>round trip</h1>', filename: 'rt.pdf' },
    })
    expect(res.isError).toBeFalsy()
    const sc = res.structuredContent as Record<string, unknown>
    expect(sc.delivery).toBe('download')
    expect(sc.filePath).toBe(path.join(outputDir, 'rt.pdf'))
    await client.close()
  })

  it('runs markdown_to_pdf: sends the rendered HTML document with the PDF options', async () => {
    const seen: Array<Record<string, unknown>> = []
    const capture: ConvertFn = async (request, opts) => {
      seen.push(request.body)
      return fakeConvert(request, opts)
    }
    const client = await connect(capture)
    const res = await client.callTool({
      name: 'polydoc_markdown_to_pdf',
      arguments: {
        markdown: '# Report\n\n- [x] done\n',
        lang: 'de-CH',
        pdfOptions: { pdfua: { verify: true } },
        filename: 'md.pdf',
      },
    })
    expect(res.isError).toBeFalsy()
    expect((res.structuredContent as Record<string, unknown>).filePath).toBe(path.join(outputDir, 'md.pdf'))
    expect(seen).toHaveLength(1)
    const source = seen[0].source as string
    expect(source.startsWith('<!doctype html>')).toBe(true)
    expect(source).toContain('<html lang="de-CH">')
    expect(source).toContain('<title>Report</title>')
    expect(source).toContain('<h1 id="report">Report</h1>')
    expect(source).toContain('<input type="checkbox" disabled checked>')
    expect(seen[0].pdf).toEqual({ pdfua: { verify: true } })
    await client.close()
  })

  it('refuses markdown_to_pdf without Markdown or with a malformed language tag', async () => {
    let calls = 0
    const counting: ConvertFn = async (request, opts) => {
      calls++
      return fakeConvert(request, opts)
    }
    const client = await connect(counting)
    for (const args of [{ markdown: '' }, { markdown: '# x', lang: 'en" onload="x' }]) {
      const res = await client.callTool({ name: 'polydoc_markdown_to_pdf', arguments: args })
      expect(res.isError).toBe(true)
    }
    expect(calls).toBe(0)
    await client.close()
  })

  it('rejects input that violates the schema', async () => {
    const client = await connect()
    const res = await client.callTool({
      name: 'polydoc_html_to_pdf',
      arguments: { url: 'https://x', timeout: -1 },
    })
    expect(res.isError).toBe(true)
    const text = (res.content as Array<{ type: string; text?: string }>)
      .map((c) => c.text ?? '')
      .join(' ')
    expect(text).toMatch(/validation|too small|invalid/i)
    await client.close()
  })

  it('forwards buyerReference (BT-10) and orderReference (BT-13) to the API', async () => {
    const requests: Parameters<ConvertFn>[0][] = []
    const client = await connect(async (request, opts) => {
      requests.push(request)
      return fakeConvert(request, opts)
    })
    const res = await client.callTool({
      name: 'polydoc_generate_einvoice',
      arguments: {
        html: '<h1>INV-1</h1>',
        invoice: {
          number: 'INV-1',
          issueDate: '2026-09-18',
          dueDate: '2026-10-18',
          currencyCode: 'EUR',
          seller: {
            name: 'Acme GmbH',
            address: { line1: 'Hauptstr. 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE' },
          },
          buyer: {
            name: 'Buyer SARL',
            address: { line1: 'Rue 2', city: 'Paris', postalCode: '75001', countryCode: 'FR' },
          },
          lines: [{ description: 'Widget', quantity: 1, unitPrice: 10, lineTotal: 10 }],
          totalNetAmount: 10,
          totalTaxAmount: 0,
          totalGrossAmount: 10,
          buyerReference: 'LEITWEG-1',
          orderReference: '4500012345',
        },
      },
    })
    expect(res.isError).toBeFalsy()
    expect(requests).toHaveLength(1)
    const body = requests[0].body as { eInvoice: { invoice: Record<string, unknown> } }
    expect(body.eInvoice.invoice.buyerReference).toBe('LEITWEG-1')
    expect(body.eInvoice.invoice.orderReference).toBe('4500012345')
    await client.close()
  })

  it('forwards contactName (BT-41/56), electronicAddress (BT-34/49) and buyerItemId (BT-156)', async () => {
    const requests: Parameters<ConvertFn>[0][] = []
    const client = await connect(async (request, opts) => {
      requests.push(request)
      return fakeConvert(request, opts)
    })
    const res = await client.callTool({
      name: 'polydoc_generate_einvoice',
      arguments: {
        html: '<h1>INV-2</h1>',
        invoice: {
          number: 'INV-2',
          issueDate: '2026-09-20',
          dueDate: '2026-10-20',
          currencyCode: 'EUR',
          seller: {
            name: 'Acme GmbH',
            address: { line1: 'Hauptstr. 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE' },
            contactName: 'Billing Department',
            electronicAddress: { schemeId: '0088', id: '4004301000005' },
          },
          buyer: {
            name: 'Buyer SARL',
            address: { line1: 'Rue 2', city: 'Paris', postalCode: '75001', countryCode: 'FR' },
            contactName: 'Accounts Payable',
            electronicAddress: { schemeId: 'EM', id: 'invoices@buyer.example' },
          },
          lines: [{ description: 'Widget', buyerItemId: 'ART-4711', quantity: 1, unitPrice: 10, lineTotal: 10 }],
          totalNetAmount: 10,
          totalTaxAmount: 0,
          totalGrossAmount: 10,
        },
      },
    })
    expect(res.isError).toBeFalsy()
    expect(requests).toHaveLength(1)
    const invoice = (requests[0].body as { eInvoice: { invoice: Record<string, never> } }).eInvoice.invoice
    const seller = invoice.seller as unknown as Record<string, unknown>
    const buyer = invoice.buyer as unknown as Record<string, unknown>
    const lines = invoice.lines as unknown as Record<string, unknown>[]
    expect(seller.contactName).toBe('Billing Department')
    expect(seller.electronicAddress).toEqual({ schemeId: '0088', id: '4004301000005' })
    expect(buyer.contactName).toBe('Accounts Payable')
    expect(buyer.electronicAddress).toEqual({ schemeId: 'EM', id: 'invoices@buyer.example' })
    expect(lines[0].buyerItemId).toBe('ART-4711')
    await client.close()
  })

  it('forwards deliverTo (BT-70, BG-15) and deliveryDate (BT-72)', async () => {
    const requests: Parameters<ConvertFn>[0][] = []
    const client = await connect(async (request, opts) => {
      requests.push(request)
      return fakeConvert(request, opts)
    })
    const deliverTo = {
      name: 'Acme Warehouse North',
      address: {
        line1: 'Lagerstr. 7',
        line2: 'Tor 3',
        city: 'Hamburg',
        postalCode: '20095',
        countryCode: 'DE',
      },
    }
    const res = await client.callTool({
      name: 'polydoc_generate_einvoice',
      arguments: {
        html: '<h1>INV-4</h1>',
        invoice: {
          number: 'INV-4',
          issueDate: '2026-09-24',
          dueDate: '2026-10-24',
          deliveryDate: '2026-09-22',
          currencyCode: 'EUR',
          seller: {
            name: 'Acme GmbH',
            address: { line1: 'Hauptstr. 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE' },
          },
          buyer: {
            name: 'Buyer SARL',
            address: { line1: 'Rue 2', city: 'Paris', postalCode: '75001', countryCode: 'FR' },
          },
          deliverTo,
          lines: [{ description: 'Widget', quantity: 1, unitPrice: 10, lineTotal: 10 }],
          totalNetAmount: 10,
          totalTaxAmount: 0,
          totalGrossAmount: 10,
        },
      },
    })
    expect(res.isError).toBeFalsy()
    expect(requests).toHaveLength(1)
    const invoice = (requests[0].body as { eInvoice: { invoice: Record<string, unknown> } }).eInvoice.invoice
    expect(invoice.deliverTo).toEqual(deliverTo)
    expect(invoice.deliveryDate).toBe('2026-09-22')
    await client.close()
  })

  it('rejects a deliverTo address without countryCode (BR-57)', async () => {
    const requests: Parameters<ConvertFn>[0][] = []
    const client = await connect(async (request, opts) => {
      requests.push(request)
      return fakeConvert(request, opts)
    })
    const res = await client.callTool({
      name: 'polydoc_generate_einvoice',
      arguments: {
        html: '<h1>INV-5</h1>',
        invoice: {
          number: 'INV-5',
          issueDate: '2026-09-24',
          dueDate: '2026-10-24',
          currencyCode: 'EUR',
          seller: {
            name: 'Acme GmbH',
            address: { line1: 'Hauptstr. 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE' },
          },
          buyer: {
            name: 'Buyer SARL',
            address: { line1: 'Rue 2', city: 'Paris', postalCode: '75001', countryCode: 'FR' },
          },
          deliverTo: { name: 'Acme Warehouse North', address: { line1: 'Lagerstr. 7', city: 'Hamburg' } },
          lines: [{ description: 'Widget', quantity: 1, unitPrice: 10, lineTotal: 10 }],
          totalNetAmount: 10,
          totalTaxAmount: 0,
          totalGrossAmount: 10,
        },
      },
    })
    expect(res.isError).toBe(true)
    const text = (res.content as Array<{ type: string; text?: string }>)
      .map((c) => c.text ?? '')
      .join(' ')
    expect(text).toMatch(/countryCode/)
    expect(requests).toHaveLength(0)
    await client.close()
  })

  const allowanceInvoice = (extra: Record<string, unknown>) => ({
    number: 'INV-6',
    issueDate: '2026-10-27',
    dueDate: '2026-11-26',
    currencyCode: 'EUR',
    seller: {
      name: 'Acme GmbH',
      address: { line1: 'Hauptstr. 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE' },
      taxId: 'DE123456789',
    },
    buyer: {
      name: 'Buyer SARL',
      address: { line1: 'Rue 2', city: 'Paris', postalCode: '75001', countryCode: 'FR' },
    },
    taxSummary: [{ categoryCode: 'S', rate: 19, taxableAmount: 23, taxAmount: 4.37 }],
    totalNetAmount: 23,
    totalTaxAmount: 4.37,
    totalGrossAmount: 27.37,
    ...extra,
  })

  it('forwards line and document allowances and charges (BG-20, BG-21, BG-27, BG-28)', async () => {
    const requests: Parameters<ConvertFn>[0][] = []
    const client = await connect(async (request, opts) => {
      requests.push(request)
      return fakeConvert(request, opts)
    })
    const lines = [
      {
        description: 'Widget',
        quantity: 2,
        unitPrice: 10,
        lineTotal: 19,
        vatRate: 19,
        vatCategoryCode: 'S',
        allowances: [{ amount: 2, baseAmount: 20, percentage: 10, reason: 'Volume discount', reasonCode: '95' }],
        charges: [{ amount: 1, reason: 'Packaging', reasonCode: 'ABL' }],
      },
    ]
    const allowances = [{ amount: 1, reason: 'Early order', vatCategoryCode: 'S', vatRate: 19 }]
    const charges = [{ amount: 5, reasonCode: 'FC', vatCategoryCode: 'S', vatRate: 19 }]
    const res = await client.callTool({
      name: 'polydoc_generate_einvoice',
      arguments: { html: '<h1>INV-6</h1>', invoice: allowanceInvoice({ lines, allowances, charges }) },
    })
    expect(res.isError).toBeFalsy()
    expect(requests).toHaveLength(1)
    const invoice = (requests[0].body as { eInvoice: { invoice: Record<string, unknown> } }).eInvoice.invoice
    expect(invoice.lines).toEqual(lines)
    expect(invoice.allowances).toEqual(allowances)
    expect(invoice.charges).toEqual(charges)
    await client.close()
  })

  it.each([
    [
      'a document-level allowance without vatCategoryCode (BR-32)',
      {
        lines: [{ description: 'Widget', quantity: 1, unitPrice: 24, lineTotal: 24 }],
        allowances: [{ amount: 1, reason: 'Early order', vatRate: 19 }],
      },
      /vatCategoryCode/,
    ],
    [
      'a negative line allowance amount',
      {
        lines: [
          {
            description: 'Widget',
            quantity: 1,
            unitPrice: 21,
            lineTotal: 23,
            allowances: [{ amount: -2, reason: 'Volume discount' }],
          },
        ],
      },
      /amount/,
    ],
  ])('rejects %s', async (_name, extra, field) => {
    const requests: Parameters<ConvertFn>[0][] = []
    const client = await connect(async (request, opts) => {
      requests.push(request)
      return fakeConvert(request, opts)
    })
    const res = await client.callTool({
      name: 'polydoc_generate_einvoice',
      arguments: { html: '<h1>INV-7</h1>', invoice: allowanceInvoice(extra) },
    })
    expect(res.isError).toBe(true)
    const text = (res.content as Array<{ type: string; text?: string }>)
      .map((c) => c.text ?? '')
      .join(' ')
    expect(text).toMatch(field)
    expect(requests).toHaveLength(0)
    await client.close()
  })

  const creditNoteLines = [
    { description: 'Widget', quantity: 1, unitPrice: 23, lineTotal: 23, vatRate: 19, vatCategoryCode: 'S' },
  ]

  it('forwards typeCode (BT-3), precedingInvoiceReference (BG-3) and salesOrderReference (BT-14)', async () => {
    const requests: Parameters<ConvertFn>[0][] = []
    const client = await connect(async (request, opts) => {
      requests.push(request)
      return fakeConvert(request, opts)
    })
    const res = await client.callTool({
      name: 'polydoc_generate_einvoice',
      arguments: {
        html: '<h1>CN-1</h1>',
        invoice: allowanceInvoice({
          lines: creditNoteLines,
          typeCode: '381',
          precedingInvoiceReference: { id: 'INV-6', issueDate: '2026-10-27' },
          salesOrderReference: 'SO-2026-0815',
          paymentMeans: { typeCode: '58' },
        }),
      },
    })
    expect(res.isError).toBeFalsy()
    expect(requests).toHaveLength(1)
    const invoice = (requests[0].body as { eInvoice: { invoice: Record<string, unknown> } }).eInvoice.invoice
    expect(invoice.typeCode).toBe('381')
    expect(invoice.precedingInvoiceReference).toEqual({ id: 'INV-6', issueDate: '2026-10-27' })
    expect(invoice.salesOrderReference).toBe('SO-2026-0815')
    expect(invoice.paymentMeans).toEqual({ typeCode: '58' })
    await client.close()
  })

  it.each([
    ['an empty typeCode', { typeCode: '' }, /typeCode/],
    [
      'a precedingInvoiceReference without id (BR-55)',
      { precedingInvoiceReference: { issueDate: '2026-10-27' } },
      /precedingInvoiceReference\.id/,
    ],
    [
      'a precedingInvoiceReference with an empty id',
      { precedingInvoiceReference: { id: '' } },
      /precedingInvoiceReference\.id/,
    ],
  ])('rejects %s', async (_name, extra, field) => {
    const requests: Parameters<ConvertFn>[0][] = []
    const client = await connect(async (request, opts) => {
      requests.push(request)
      return fakeConvert(request, opts)
    })
    const res = await client.callTool({
      name: 'polydoc_generate_einvoice',
      arguments: { html: '<h1>CN-2</h1>', invoice: allowanceInvoice({ lines: creditNoteLines, ...extra }) },
    })
    expect(res.isError).toBe(true)
    const text = (res.content as Array<{ type: string; text?: string }>)
      .map((c) => c.text ?? '')
      .join(' ')
    expect(text).toMatch(field)
    expect(requests).toHaveLength(0)
    await client.close()
  })

  it('rejects the retired minimum profile', async () => {
    const client = await connect()
    const res = await client.callTool({
      name: 'polydoc_generate_einvoice',
      arguments: {
        html: '<h1>INV-3</h1>',
        profile: 'minimum',
        invoice: {
          number: 'INV-3',
          issueDate: '2026-09-20',
          dueDate: '2026-10-20',
          currencyCode: 'EUR',
          seller: {
            name: 'Acme GmbH',
            address: { line1: 'Hauptstr. 1', city: 'Berlin', postalCode: '10115', countryCode: 'DE' },
          },
          buyer: {
            name: 'Buyer SARL',
            address: { line1: 'Rue 2', city: 'Paris', postalCode: '75001', countryCode: 'FR' },
          },
          lines: [{ description: 'Widget', quantity: 1, unitPrice: 10, lineTotal: 10 }],
          totalNetAmount: 10,
          totalTaxAmount: 0,
          totalGrossAmount: 10,
        },
      },
    })
    expect(res.isError).toBe(true)
    await client.close()
  })

  it('runs test_credentials and reports ok', async () => {
    const client = await connect()
    const res = await client.callTool({ name: 'polydoc_test_credentials', arguments: {} })
    const sc = res.structuredContent as Record<string, unknown>
    expect(sc.ok).toBe(true)
    expect(sc.status).toBe(200)
    await client.close()
  })
})

const KEY_ID = '8f6d2c1e-4b7a-4c39-9e51-2a7f0b3d6c84'
const ADMIN_ID = '0c1a9e37-6f2d-4e8b-b5a4-91d3c7e2f610'
const SECRET = 'api_eyJsecret-that-must-not-leak'

function apiKey(overrides: Record<string, unknown> = {}) {
  return {
    id: KEY_ID,
    label: 'client acme',
    type: 'standard',
    preview: 'api_eyJ...leak',
    disabled: false,
    createdAt: '2026-12-12T09:30:00.000Z',
    lastUsedAt: null,
    createdByKeyId: ADMIN_ID,
    ...overrides,
  }
}

/** Stands in for the key endpoints and records every request. */
function fakeKeyApi(requests: KeyRequest[] = []): KeyRequestFn {
  return async (request, opts) => {
    expect(opts.apiKey).toBe('pd_admin_k')
    requests.push(request)
    if (request.method === 'GET') return [apiKey()]
    if (request.method === 'POST') return { ...apiKey({ label: request.body!.label }), token: SECRET }
    return apiKey(request.body)
  }
}

const adminOnly: Partial<Config> = { apiKey: undefined, adminApiKey: 'pd_admin_k' }

function text(res: Awaited<ReturnType<Client['callTool']>>): string {
  return (res.content as Array<{ text?: string }>).map((c) => c.text ?? '').join(' ')
}

describe('API key tools', () => {
  it('registers the key tools only with an admin key, and the conversion tools only with a standard key', async () => {
    const names = async (overrides: Partial<Config>) => {
      const client = await connect(fakeConvert, overrides, fakeKeyApi())
      const { tools } = await client.listTools()
      await client.close()
      return tools.map((t) => t.name).sort()
    }
    expect(await names(adminOnly)).toEqual([
      'polydoc_create_api_key',
      'polydoc_delete_api_key',
      'polydoc_list_api_keys',
      'polydoc_test_credentials',
      'polydoc_update_api_key',
    ])
    expect(await names({ adminApiKey: 'pd_admin_k' })).toHaveLength(9)
    expect(await names({})).not.toContain('polydoc_list_api_keys')
  })

  it('marks update and delete destructive and every key tool closed-world', async () => {
    const client = await connect(fakeConvert, adminOnly, fakeKeyApi())
    const { tools } = await client.listTools()
    const hints = Object.fromEntries(tools.map((t) => [t.name, t.annotations]))
    for (const name of ['polydoc_update_api_key', 'polydoc_delete_api_key']) {
      expect(hints[name]).toMatchObject({ destructiveHint: true, readOnlyHint: false })
    }
    expect(hints.polydoc_list_api_keys).toMatchObject({ readOnlyHint: true })
    expect(hints.polydoc_create_api_key).toMatchObject({ destructiveHint: false, idempotentHint: false })
    for (const name of Object.keys(hints).filter((n) => n.includes('api_key'))) {
      expect(hints[name]?.openWorldHint).toBe(false)
    }
    await client.close()
  })

  it('creates a key into an owner-only file and keeps the secret out of the result', async () => {
    const requests: KeyRequest[] = []
    const client = await connect(fakeConvert, adminOnly, fakeKeyApi(requests))
    const res = await client.callTool({
      name: 'polydoc_create_api_key',
      arguments: { label: 'client acme' },
    })

    expect(res.isError).toBeFalsy()
    expect(requests).toEqual([{ method: 'POST', path: '/api-keys', body: { label: 'client acme' } }])
    expect(JSON.stringify(res)).not.toContain(SECRET)
    const sc = res.structuredContent as Record<string, unknown>
    const file = path.join(outputDir, 'keys', `client_acme-${KEY_ID}.key`)
    expect(sc).toMatchObject({ delivery: 'file', filePath: file, key: { id: KEY_ID } })
    expect(await readFile(file, 'utf8')).toBe(`${SECRET}\n`)
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600)
    await client.close()
  })

  it('never overwrites a file, and names the created key so it can be deleted', async () => {
    const client = await connect(fakeConvert, adminOnly, fakeKeyApi())
    const file = path.join(outputDir, 'keys', `client_acme-${KEY_ID}.key`)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, 'older\n')

    const res = await client.callTool({
      name: 'polydoc_create_api_key',
      arguments: { label: 'client acme' },
    })

    expect(res.isError).toBe(true)
    expect(text(res)).toContain(`polydoc_delete_api_key and id ${KEY_ID}`)
    expect(JSON.stringify(res)).not.toContain(SECRET)
    expect(await readFile(file, 'utf8')).toBe('older\n')
    await client.close()
  })

  it('creates no key when the keys folder cannot be made', async () => {
    const requests: KeyRequest[] = []
    const blocked = path.join(outputDir, 'not-a-folder')
    await writeFile(blocked, '')
    const client = await connect(fakeConvert, { ...adminOnly, outputDir: blocked }, fakeKeyApi(requests))

    const res = await client.callTool({
      name: 'polydoc_create_api_key',
      arguments: { label: 'client acme' },
    })

    expect(res.isError).toBe(true)
    expect(requests).toEqual([])
    await client.close()
  })

  it('says a key may exist when the create gets no answer or an unknown one', async () => {
    const answers: Array<() => unknown> = [
      () => {
        throw new PolyDocTimeoutError(120_000)
      },
      () => ({ id: KEY_ID, token: SECRET }),
    ]
    for (const answer of answers) {
      const client = await connect(fakeConvert, adminOnly, async () => answer())
      const res = await client.callTool({
        name: 'polydoc_create_api_key',
        arguments: { label: 'client acme' },
      })
      expect(res.isError).toBe(true)
      expect(text(res)).toContain('may have been created anyway')
      expect(JSON.stringify(res)).not.toContain(SECRET)
      await client.close()
    }
  })

  it('returns the secret only when the installer chose inline delivery', async () => {
    const client = await connect(
      fakeConvert,
      { ...adminOnly, newKeyDelivery: 'inline' },
      fakeKeyApi()
    )
    const res = await client.callTool({
      name: 'polydoc_create_api_key',
      arguments: { label: 'client acme' },
    })

    expect(res.structuredContent).toMatchObject({ delivery: 'inline', token: SECRET })
    await expect(stat(path.join(outputDir, 'keys'))).rejects.toMatchObject({ code: 'ENOENT' })
    await client.close()
  })

  it('accepts no delivery argument from the caller', async () => {
    const client = await connect(fakeConvert, adminOnly, fakeKeyApi())
    const { tools } = await client.listTools()
    const create = tools.find((t) => t.name === 'polydoc_create_api_key')!
    expect(Object.keys(create.inputSchema.properties ?? {})).toEqual(['label'])
    await client.close()
  })

  it('lists keys, and updates and deletes by id', async () => {
    const requests: KeyRequest[] = []
    const client = await connect(fakeConvert, adminOnly, fakeKeyApi(requests))

    const list = await client.callTool({ name: 'polydoc_list_api_keys', arguments: {} })
    expect((list.structuredContent as { keys: unknown[] }).keys).toHaveLength(1)

    const upd = await client.callTool({
      name: 'polydoc_update_api_key',
      arguments: { id: KEY_ID, disabled: true },
    })
    expect(upd.structuredContent).toMatchObject({ key: { disabled: true } })

    await client.callTool({ name: 'polydoc_delete_api_key', arguments: { id: KEY_ID } })

    expect(requests).toEqual([
      { method: 'GET', path: '/api-keys' },
      { method: 'PATCH', path: `/api-keys/${KEY_ID}`, body: { disabled: true } },
      { method: 'DELETE', path: `/api-keys/${KEY_ID}` },
    ])
    await client.close()
  })

  it('refuses an empty update and an id that is not a key id before calling the API', async () => {
    const requests: KeyRequest[] = []
    const client = await connect(fakeConvert, adminOnly, fakeKeyApi(requests))

    const empty = await client.callTool({ name: 'polydoc_update_api_key', arguments: { id: KEY_ID } })
    expect(empty.isError).toBe(true)
    expect(text(empty)).toContain('Give label, disabled or both.')

    const badId = await client.callTool({ name: 'polydoc_delete_api_key', arguments: { id: '../x' } })
    expect(badId.isError).toBe(true)

    expect(requests).toEqual([])
    await client.close()
  })

  it("passes the API's refusal on as an error result", async () => {
    const client = await connect(fakeConvert, adminOnly, async () => {
      throw new PolyDocApiError(403, 'Manage this key in the dashboard.')
    })
    const res = await client.callTool({ name: 'polydoc_delete_api_key', arguments: { id: KEY_ID } })
    expect(res.isError).toBe(true)
    expect(text(res)).toBe('PolyDoc API error 403: Manage this key in the dashboard.')
    await client.close()
  })

  it('checks each configured key in test_credentials', async () => {
    const requests: KeyRequest[] = []
    const client = await connect(fakeConvert, { adminApiKey: 'pd_admin_k' }, fakeKeyApi(requests))
    const res = await client.callTool({ name: 'polydoc_test_credentials', arguments: {} })
    const sc = res.structuredContent as { ok: boolean; checks: Array<{ variable: string; ok: boolean }> }
    expect(sc.ok).toBe(true)
    expect(sc.checks.map((c) => [c.variable, c.ok])).toEqual([
      ['POLYDOC_API_KEY', true],
      ['POLYDOC_ADMIN_API_KEY', true],
    ])
    expect(requests).toEqual([{ method: 'GET', path: '/api-keys' }])
    await client.close()
  })

  it('reports a rejected admin key as not ok', async () => {
    const client = await connect(fakeConvert, adminOnly, async () => {
      throw new PolyDocApiError(401, 'Invalid API token.')
    })
    const res = await client.callTool({ name: 'polydoc_test_credentials', arguments: {} })
    expect(res.structuredContent).toMatchObject({ ok: false, status: 401 })
    expect(text(res)).toContain('POLYDOC_ADMIN_API_KEY')
    await client.close()
  })
})
