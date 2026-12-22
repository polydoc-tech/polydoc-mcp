import { z } from 'zod'

export const PAGE_FORMATS = [
  'A3',
  'A4',
  'A5',
  'Ledger',
  'Legal',
  'Letter',
  'Tabloid',
] as const

export const IMAGE_TYPES = ['png', 'jpeg', 'webp'] as const
export const PDFA_LEVELS = ['1b', '2b', '3b'] as const
export const EINVOICE_STANDARDS = ['zugferd', 'facturx'] as const
// `minimum` and `basicwl` were removed from the API in 2026-09: neither carries invoice lines,
// which EN 16931 requires (BR-16), and PolyDoc answers both with 400.
export const EINVOICE_PROFILES = ['basic', 'en16931', 'extended'] as const

/** Source selection plus optional template variables, shared by every tool. */
export const sourceShape = {
  url: z
    .string()
    .optional()
    .describe('Public URL to render. Provide exactly one of url, html, or templateId.'),
  html: z
    .string()
    .optional()
    .describe('Inline HTML to render. Provide exactly one of url, html, or templateId.'),
  templateId: z
    .string()
    .optional()
    .describe(
      'ID of a saved PolyDoc template. Provide exactly one of url, html, or templateId.'
    ),
  templateData: z
    .record(z.string(), z.unknown())
    .optional()
    .describe('Variables for the Liquid template (used with templateId).'),
}

/** Delivery target. Download returns a file; cloud/webhook return a URL or ack. */
export const deliveryShape = {
  delivery: z
    .enum(['download', 'cloudStorage', 'webhook'])
    .default('download')
    .describe(
      'download writes the file locally; cloudStorage uploads to a presigned URL; webhook posts the file to a URL.'
    ),
  presignedUrl: z
    .string()
    .optional()
    .describe('Presigned PUT URL, required when delivery is cloudStorage.'),
  webhook: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      'Webhook config, required when delivery is webhook. Shape: { url, async?, method?, headers?, retries? }.'
    ),
}

/** Fields every tool accepts on top of source and delivery. */
export const commonExtrasShape = {
  filename: z
    .string()
    .optional()
    .describe('Output filename. Written under the configured output directory (basename only).'),
  tag: z.string().optional().describe('Label for logging and analytics (max 30 chars).'),
  timeout: z
    .number()
    .int()
    .positive()
    .optional()
    .describe('Conversion timeout in milliseconds.'),
  sandbox: z
    .boolean()
    .optional()
    .describe(
      'Override the server default for this call. Sandbox output is watermarked and rate-limited (about 5 requests/sec).'
    ),
  advanced: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      'Raw fields deep-merged into the request body for any API option not exposed here (e.g. pdf.watermark, render, request).'
    ),
  returnBase64: z
    .boolean()
    .optional()
    .describe('Also return the file as base64 in structured output (heavy; for clients without a filesystem).'),
}

export const pdfOptionsSchema = z
  .object({
    format: z.enum(PAGE_FORMATS).optional(),
    landscape: z.boolean().optional(),
    printBackground: z.boolean().optional(),
    outline: z.boolean().optional().describe('Generate PDF bookmarks from HTML headings.'),
    tagged: z.boolean().optional().describe('Produce a tagged (accessible) PDF.'),
    scale: z.number().min(0.1).max(2).optional(),
    pageRanges: z.string().optional().describe('e.g. "1-5, 8, 11-13".'),
    marginTop: z.string().optional().describe('e.g. "10mm".'),
    marginRight: z.string().optional(),
    marginBottom: z.string().optional(),
    marginLeft: z.string().optional(),
    pdfa: z
      .object({
        level: z.enum(PDFA_LEVELS).describe('Archival target. Use "3b" unless a downstream system requires "2b" or "1b".'),
        verify: z
          .boolean()
          .optional()
          .describe('Validate the output with veraPDF and fail the request (422) if it does not conform.'),
      })
      .optional()
      .describe('Produce archivable PDF/A output. Best-effort unless verify is set.'),
    pdfua: z
      .object({
        verify: z
          .boolean()
          .optional()
          .describe('Validate the output with veraPDF and fail the request (422) if it does not conform.'),
      })
      .optional()
      .describe(
        'Produce accessible PDF/UA-1 (ISO 14289-1) output; forces a tagged render. Best-effort unless verify is set.'
      ),
  })
  .optional()
  .describe('Page layout and PDF conformance options.')

export const screenshotOptionsSchema = z
  .object({
    imageType: z.enum(IMAGE_TYPES).optional().describe('Image format (default png).'),
    fullPage: z.boolean().optional().describe('Capture the full scrollable page.'),
    quality: z.number().min(0).max(100).optional().describe('JPEG/WebP compression quality.'),
    viewportWidth: z.number().int().positive().optional(),
    viewportHeight: z.number().int().positive().optional(),
    devicePixelRatio: z.number().min(0).max(10).optional().describe('Retina / hi-DPI factor.'),
  })
  .optional()
  .describe('Screenshot capture options.')

const addressSchema = z.object({
  line1: z.string(),
  line2: z.string().optional(),
  city: z.string(),
  postalCode: z.string(),
  countryCode: z.string().describe('ISO 3166-1 alpha-2, e.g. DE.'),
})

const electronicAddressSchema = z.object({
  schemeId: z
    .string()
    .describe('CEF EAS code list value, e.g. "0088" (GLN), "0204" (Leitweg-ID), "EM" (email). An unlisted value is rejected with 422 (BR-CL-25).'),
  id: z.string().describe('The address itself, e.g. a GLN or an email address.'),
})

const partySchema = z.object({
  name: z.string(),
  address: addressSchema,
  taxId: z
    .string()
    .optional()
    .describe('VAT ID. Required for the seller when a line uses VAT category S.'),
  email: z.string().optional().describe('Contact email (BT-43 seller, BT-58 buyer). Profile en16931 or extended only.'),
  phone: z.string().optional().describe('Contact phone (BT-42 seller, BT-57 buyer). Profile en16931 or extended only.'),
  contactName: z
    .string()
    .optional()
    .describe('Contact person (BT-41 seller, BT-56 buyer). Profile en16931 or extended only.'),
  electronicAddress: electronicAddressSchema
    .optional()
    .describe(
      'Electronic address the party receives invoices at (BT-34 seller, BT-49 buyer). Reaches the XML at every profile.',
    ),
})

// Unlike the party address, only the country is required: BR-57 makes BT-80 mandatory whenever a
// deliver-to address is present, and EN 16931 leaves the rest optional.
const deliveryAddressSchema = z.object({
  line1: z.string().optional().describe('Street and house number (BT-75).'),
  line2: z.string().optional().describe('Additional address line (BT-76).'),
  city: z.string().optional().describe('City (BT-77).'),
  postalCode: z.string().optional().describe('Post code (BT-78).'),
  countryCode: z.string().describe('ISO 3166-1 alpha-2, e.g. DE (BT-80). Required whenever address is sent (BR-57).'),
})

const deliverToSchema = z.object({
  name: z.string().optional().describe('Deliver-to party name (BT-70).'),
  address: deliveryAddressSchema.optional().describe('Deliver-to address (BG-15).'),
})

// BG-3. id is required here because BR-55 requires BT-25 in every BG-3; the API answers a date
// without an id with 400.
const precedingInvoiceReferenceSchema = z.object({
  id: z.string().min(1).describe('Number of the invoice this document credits or corrects (BT-25).'),
  issueDate: z.string().optional().describe('Issue date of that invoice (BT-26), ISO date YYYY-MM-DD.'),
})

// BG-27 (line allowance) / BG-28 (line charge). The line's own VAT category and rate apply.
const lineAllowanceChargeSchema = z.object({
  amount: z
    .number()
    .nonnegative()
    .describe('BT-136 (allowance) / BT-141 (charge). Never negative: the list it sits in gives the sign.'),
  baseAmount: z
    .number()
    .nonnegative()
    .optional()
    .describe('Amount the percentage applies to (BT-137 / BT-142). Profile en16931 or extended only.'),
  percentage: z
    .number()
    .nonnegative()
    .optional()
    .describe('e.g. 10 for 10 % (BT-138 / BT-143). Profile en16931 or extended only. amount is not computed from it.'),
  reason: z
    .string()
    .optional()
    .describe('Reason in words (BT-139 / BT-144). Send reason, reasonCode or both (BR-42, BR-44).'),
  reasonCode: z
    .string()
    .optional()
    .describe('UNTDID 5189 code for an allowance, e.g. "95" (discount); UNTDID 7161 for a charge, e.g. "FC" (freight). BT-140 / BT-145.'),
})

// BG-20 (document allowance) / BG-21 (document charge). Unlike a line group it names its own VAT
// category (BR-32, BR-37).
const documentAllowanceChargeSchema = z.object({
  amount: z
    .number()
    .nonnegative()
    .describe('BT-92 (allowance) / BT-99 (charge). Never negative: the list it sits in gives the sign.'),
  baseAmount: z.number().nonnegative().optional().describe('Amount the percentage applies to (BT-93 / BT-100).'),
  percentage: z
    .number()
    .nonnegative()
    .optional()
    .describe('e.g. 2 for 2 % (BT-94 / BT-101). amount is not computed from it.'),
  reason: z
    .string()
    .optional()
    .describe('Reason in words (BT-97 / BT-104). Send reason, reasonCode or both (BR-33, BR-38).'),
  reasonCode: z
    .string()
    .optional()
    .describe('UNTDID 5189 code for an allowance, e.g. "95" (discount); UNTDID 7161 for a charge, e.g. "FC" (freight). BT-98 / BT-105.'),
  vatCategoryCode: z.string().min(1).describe('VAT category, e.g. "S" (BT-95 / BT-102).'),
  vatRate: z
    .number()
    .optional()
    .describe('VAT rate in percent (BT-96 / BT-103). Required unless vatCategoryCode is "O", which must not carry one (BR-O-06, BR-O-07).'),
})

const invoiceLineSchema = z.object({
  description: z.string().describe('Item name (BT-153).'),
  buyerItemId: z
    .string()
    .optional()
    .describe("The buyer's own article number for this item (BT-156). Profile en16931 or extended only."),
  quantity: z.number(),
  unitCode: z.string().optional(),
  unitPrice: z.number(),
  lineTotal: z
    .number()
    .describe("quantity x unitPrice, minus this line's allowances, plus its charges (BT-131). On a line with either, more than 0.02 off is rejected with 400."),
  vatRate: z.number().optional(),
  vatCategoryCode: z.string().optional().describe('e.g. "S" for standard rate.'),
  allowances: z
    .array(lineAllowanceChargeSchema)
    .optional()
    .describe('Line allowances (BG-27), e.g. a volume discount. Subtract them in lineTotal.'),
  charges: z
    .array(lineAllowanceChargeSchema)
    .optional()
    .describe('Line charges (BG-28), e.g. packaging. Add them in lineTotal.'),
})

const taxSummarySchema = z.object({
  categoryCode: z.string(),
  rate: z.number(),
  taxableAmount: z.number(),
  taxAmount: z.number(),
})

const paymentMeansSchema = z.object({
  typeCode: z.string(),
  iban: z.string().optional(),
  bic: z.string().optional(),
  accountName: z.string().optional(),
  paymentReference: z.string().optional(),
})

export const invoiceSchema = z
  .object({
    number: z.string(),
    typeCode: z
      .string()
      .min(1)
      .optional()
      .describe(
        'Document type code (BT-3, UNTDID 1001): "381" for a credit note, "384" for a corrected invoice. "380" (commercial invoice) when omitted. A code outside the EN 16931 list is rejected with 422 (BR-CL-01). Not the same field as paymentMeans.typeCode. unitPrice must not be negative on a credit note either (BR-27).',
      ),
    issueDate: z.string().describe('ISO date, YYYY-MM-DD.'),
    dueDate: z
      .string()
      .optional()
      .describe('ISO date. EN 16931 needs dueDate or paymentTerms (rule BR-CO-25).'),
    deliveryDate: z
      .string()
      .optional()
      .describe('Actual delivery date (BT-72), ISO date YYYY-MM-DD. When omitted, issueDate is written as the delivery date.'),
    currencyCode: z.string().describe('ISO 4217, 3 letters, e.g. EUR.'),
    seller: partySchema,
    buyer: partySchema,
    deliverTo: deliverToSchema
      .optional()
      .describe('Where the goods or services are delivered, when that differs from the buyer (BG-13). Reaches the XML at every profile. An empty object writes nothing.'),
    lines: z.array(invoiceLineSchema).min(1),
    taxSummary: z
      .array(taxSummarySchema)
      .optional()
      .describe(
        'Recommended: VAT breakdown so totals validate. Required with document-level allowances or charges, and each taxableAmount must include them.',
      ),
    paymentTerms: z.string().optional(),
    paymentMeans: paymentMeansSchema.optional(),
    allowances: z
      .array(documentAllowanceChargeSchema)
      .optional()
      .describe('Document-level allowances (BG-20), e.g. an early-order discount. Subtract them in totalNetAmount. Requires taxSummary.'),
    charges: z
      .array(documentAllowanceChargeSchema)
      .optional()
      .describe('Document-level charges (BG-21), e.g. freight. Add them in totalNetAmount. Requires taxSummary.'),
    totalNetAmount: z
      .number()
      .describe('Sum of lineTotal, minus the document-level allowances, plus the document-level charges (BT-109).'),
    totalTaxAmount: z.number(),
    totalGrossAmount: z.number().describe('Must equal totalNetAmount + totalTaxAmount.'),
    note: z.string().optional(),
    buyerReference: z
      .string()
      .optional()
      .describe('Buyer reference (BT-10), e.g. the Leitweg-ID for German public-sector invoices.'),
    orderReference: z.string().optional().describe('Purchase order number (BT-13).'),
    salesOrderReference: z
      .string()
      .optional()
      .describe("The seller's own sales order number (BT-14). Reaches the XML only with profile en16931 or extended."),
    precedingInvoiceReference: precedingInvoiceReferenceSchema
      .optional()
      .describe('The invoice that a credit note or corrected invoice refers to (BG-3). Reaches the XML at every profile.'),
  })
  .describe('Structured invoice data embedded as ZUGFeRD / Factur-X XML.')

/** Structured output returned by the three conversion tools. */
export const conversionOutputShape = {
  delivery: z.enum(['download', 'cloudStorage', 'webhook']),
  sandbox: z.boolean(),
  filePath: z.string().optional().describe('Absolute path of the written file (download).'),
  url: z.string().optional().describe('Delivery URL (cloudStorage / webhook).'),
  sizeBytes: z.number().optional(),
  contentType: z.string().optional(),
  conversionId: z.string().optional(),
  creditUsed: z.string().optional(),
  base64: z.string().optional(),
}

export const pdfInputShape = {
  ...sourceShape,
  pdfOptions: pdfOptionsSchema,
  ...deliveryShape,
  ...commonExtrasShape,
}

// A BCP 47 tag as RFC 5646 section 2.1 shapes it: a 2 to 8 letter primary subtag, then
// subtags of 1 to 8 letters or digits.
const LANGUAGE_TAG = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/

export const markdownInputShape = {
  markdown: z.string().min(1).describe('The Markdown text to render.'),
  title: z
    .string()
    .optional()
    .describe('Document title, written to the PDF. Without it, the first "#" heading is used. PDF/UA needs one.'),
  lang: z
    .string()
    .regex(LANGUAGE_TAG, 'must be a BCP 47 language tag, e.g. "en" or "de-CH"')
    .optional()
    .describe('Language of the text as a BCP 47 tag, e.g. "en" or "de-CH". Set it for PDF/UA; without it, PDF/UA output is marked "en".'),
  pdfOptions: pdfOptionsSchema,
  ...deliveryShape,
  ...commonExtrasShape,
}

export const screenshotInputShape = {
  ...sourceShape,
  screenshotOptions: screenshotOptionsSchema,
  ...deliveryShape,
  ...commonExtrasShape,
}

export const einvoiceInputShape = {
  ...sourceShape,
  standard: z.enum(EINVOICE_STANDARDS).default('zugferd'),
  profile: z.enum(EINVOICE_PROFILES).default('en16931'),
  verify: z
    .boolean()
    .optional()
    .describe('Verify PDF/A-3 and e-invoice compliance; fails the request if invalid.'),
  invoice: invoiceSchema,
  ...deliveryShape,
  ...commonExtrasShape,
}

/** Flattened union of every field the three conversion tools may pass. */
export interface ConversionInput {
  url?: string
  html?: string
  templateId?: string
  templateData?: Record<string, unknown>
  filename?: string
  tag?: string
  timeout?: number
  sandbox?: boolean
  advanced?: Record<string, unknown>
  returnBase64?: boolean
  delivery?: 'download' | 'cloudStorage' | 'webhook'
  presignedUrl?: string
  webhook?: Record<string, unknown>
  pdfOptions?: Record<string, unknown>
  screenshotOptions?: Record<string, unknown>
  standard?: 'zugferd' | 'facturx'
  profile?: string
  verify?: boolean
  invoice?: Record<string, unknown>
}
