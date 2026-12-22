import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { convert } from '../src/polydoc/client.js'
import { buildRequestBody, type PolyDocParams } from '../src/polydoc/buildRequestBody.js'
import { apiKeySchema, createdApiKeySchema, keyRequest } from '../src/polydoc/keys.js'
import { markdownToHtml } from '../src/markdown/render.js'

// Live smoke test against the real PolyDoc API. Skipped unless POLYDOC_API_KEY is
// set; always uses sandbox so it draws sandbox quota, never production. Requests
// go through the same client.convert + buildRequestBody the server uses, so this
// validates the client against the live contract. Calls are spaced for the
// ~5 requests/sec sandbox limit.
const API_KEY = process.env.POLYDOC_API_KEY
const BASE = (process.env.POLYDOC_BASE_URL ?? 'https://api.polydoc.tech').replace(/\/+$/, '')
const TEMPLATE_ID = process.env.POLYDOC_TEMPLATE_ID ?? 'jlE-whg'
const SPACING_MS = 400

const space = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, SPACING_MS))

function run(params: PolyDocParams) {
  return convert(buildRequestBody(params), { apiKey: API_KEY!, baseUrl: BASE, sandbox: true })
}

const dl = { mode: 'download' as const }

describe.skipIf(!API_KEY)('PolyDoc live API (sandbox)', () => {
  it('PDF from inline HTML returns a PDF', async () => {
    const res = await run({ operation: 'pdf', sourceType: 'html', html: '<h1>Smoke</h1>', delivery: dl })
    expect(res.kind).toBe('binary')
    if (res.kind === 'binary') {
      expect(res.contentType).toContain('application/pdf')
      expect(res.bytes.length).toBeGreaterThan(1000)
      expect(Buffer.from(res.bytes.subarray(0, 5)).toString('latin1')).toBe('%PDF-')
    }
    await space()
  })

  it('PDF from a saved template renders', async () => {
    const res = await run({
      operation: 'pdf',
      sourceType: 'template',
      templateId: TEMPLATE_ID,
      delivery: dl,
    })
    expect(res.kind).toBe('binary')
    if (res.kind === 'binary') expect(res.contentType).toContain('application/pdf')
    await space()
  })

  it('Screenshot of a URL returns a PNG', async () => {
    const res = await run({
      operation: 'screenshot',
      sourceType: 'url',
      url: 'https://example.com',
      screenshotOptions: { imageType: 'png' },
      delivery: dl,
    })
    expect(res.kind).toBe('binary')
    if (res.kind === 'binary') expect(res.contentType).toContain('image/png')
    await space()
  })

  it('E-Invoice (ZUGFeRD / EN 16931) returns a hybrid PDF', async () => {
    const invoice = {
      number: 'INV-SMOKE-1',
      issueDate: '2026-06-04',
      dueDate: '2026-07-04',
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
      lines: [
        {
          description: 'Widget',
          quantity: 2,
          unitPrice: 10,
          lineTotal: 20,
          vatRate: 19,
          vatCategoryCode: 'S',
        },
      ],
      taxSummary: [{ categoryCode: 'S', rate: 19, taxableAmount: 20, taxAmount: 3.8 }],
      paymentTerms: 'Net 30 days',
      totalNetAmount: 20,
      totalTaxAmount: 3.8,
      totalGrossAmount: 23.8,
    }
    const res = await run({
      operation: 'einvoice',
      sourceType: 'html',
      html: '<h1>Invoice INV-SMOKE-1</h1>',
      eInvoiceStandard: 'zugferd',
      eInvoiceProfile: 'en16931',
      invoice,
      delivery: dl,
    })
    expect(res.kind).toBe('binary')
    if (res.kind === 'binary') expect(res.contentType).toContain('application/pdf')
    await space()
  })

  it('the shipped ZUGFeRD example, with allowances and charges, returns a hybrid PDF', async () => {
    const example = JSON.parse(
      await readFile(new URL('../examples/einvoice-zugferd.json', import.meta.url), 'utf8')
    ) as { arguments: { html: string; standard: 'zugferd'; profile: string; invoice: Record<string, unknown> } }
    const { html, standard, profile, invoice } = example.arguments
    expect(invoice.charges).toBeDefined()
    const res = await run({
      operation: 'einvoice',
      sourceType: 'html',
      html,
      eInvoiceStandard: standard,
      eInvoiceProfile: profile,
      invoice,
      delivery: dl,
    })
    expect(res.kind).toBe('binary')
    if (res.kind === 'binary') expect(res.contentType).toContain('application/pdf')
    await space()
  })

  it('the shipped Markdown example passes PDF/A-3b and PDF/UA-1 with verify', async () => {
    const example = JSON.parse(
      await readFile(new URL('../examples/markdown-report.json', import.meta.url), 'utf8')
    ) as { arguments: { markdown: string; title: string; lang: string; pdfOptions: Record<string, unknown> } }
    const { markdown, title, lang, pdfOptions } = example.arguments
    const res = await run({
      operation: 'pdf',
      sourceType: 'html',
      html: markdownToHtml(markdown, { title, lang }),
      pdfOptions,
      delivery: dl,
    })
    expect(res.kind).toBe('binary')
    if (res.kind === 'binary') expect(Buffer.from(res.bytes.subarray(0, 5)).toString('latin1')).toBe('%PDF-')
    await space()
  })

  async function creditNoteFromExample(typeCode: string) {
    const example = JSON.parse(
      await readFile(new URL('../examples/einvoice-zugferd.json', import.meta.url), 'utf8')
    ) as { arguments: { html: string; standard: 'zugferd'; profile: string; invoice: Record<string, unknown> } }
    const { html, standard, profile, invoice } = example.arguments
    return run({
      operation: 'einvoice',
      sourceType: 'html',
      html,
      eInvoiceStandard: standard,
      eInvoiceProfile: profile,
      invoice: {
        ...invoice,
        number: 'CN-2026-001',
        typeCode,
        precedingInvoiceReference: { id: invoice.number, issueDate: invoice.issueDate },
      },
      delivery: dl,
    })
  }

  it('a credit note (381) with a preceding invoice reference returns a hybrid PDF', async () => {
    const res = await creditNoteFromExample('381')
    expect(res.kind).toBe('binary')
    if (res.kind === 'binary') expect(res.contentType).toContain('application/pdf')
    await space()
  })

  it('a typeCode outside the EN 16931 list is refused with 422 naming BR-CL-01', async () => {
    await expect(creditNoteFromExample('999')).rejects.toMatchObject({
      status: 422,
      message: expect.stringMatching(/BR-CL-01/),
    })
    await space()
  })

  it('credential check (minimal sandbox screenshot) succeeds', async () => {
    const res = await run({
      operation: 'screenshot',
      sourceType: 'html',
      html: '<p>polydoc</p>',
      screenshotOptions: { imageType: 'png' },
      delivery: dl,
    })
    expect(res.kind).toBe('binary')
  })
})

// Live key round trip. Skipped unless POLYDOC_ADMIN_API_KEY is set. It creates one
// standard key, disables it and deletes it; the create and the delete send the
// account at most one notice email, as the API limits those to one an hour.
const ADMIN_KEY = process.env.POLYDOC_ADMIN_API_KEY

describe.skipIf(!ADMIN_KEY)('PolyDoc live key API', () => {
  const opts = { apiKey: ADMIN_KEY!, baseUrl: BASE }

  it('creates, lists, disables and deletes a standard key', async () => {
    const label = `mcp-smoke-${Date.now()}`
    const answer = (await keyRequest(
      { method: 'POST', path: '/api-keys', body: { label } },
      opts
    )) as { id: string }
    try {
      const created = createdApiKeySchema.parse(answer)
      expect(created).toMatchObject({ label, type: 'standard', disabled: false })
      expect(created.token.startsWith('api_')).toBe(true)

      const listed = apiKeySchema
        .array()
        .parse(await keyRequest({ method: 'GET', path: '/api-keys' }, opts))
      const mine = listed.find((k) => k.id === created.id)
      expect(mine).toBeDefined()
      expect(mine).not.toHaveProperty('token')

      const disabled = apiKeySchema.parse(
        await keyRequest(
          { method: 'PATCH', path: `/api-keys/${created.id}`, body: { disabled: true } },
          opts
        )
      )
      expect(disabled.disabled).toBe(true)
    } finally {
      await keyRequest({ method: 'DELETE', path: `/api-keys/${answer.id}` }, opts)
    }

    await expect(
      keyRequest({ method: 'DELETE', path: `/api-keys/${answer.id}` }, opts)
    ).rejects.toMatchObject({ status: 404 })
  })
})
