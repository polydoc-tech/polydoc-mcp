import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { markdownToHtml } from '../markdown/render.js'
import { conversionOutputShape, markdownInputShape, type ConversionInput } from '../schema.js'
import { runConversion, type ConversionDeps } from './shared.js'

// The list of failing cases is the measurement of 2026-12-22 (PolyDoc's converter with
// Chrome 159, veraPDF 1.30.2). Change it only with a new measurement.
const description = [
  'Convert Markdown to a PDF.',
  'The Markdown becomes HTML on this machine and PolyDoc renders that HTML: CommonMark with GitHub tables, task lists, strikethrough and autolinks, footnotes, links to headings (#heading-text), and code highlighting, in one theme.',
  'Raw HTML in the Markdown is kept. Images load only from https URLs or data: URIs; a relative path such as logo.png shows a broken image.',
  'With pdfOptions.pdfa or pdfOptions.pdfua the output is best-effort; set verify to get a 422 with the failed rules instead of a non-conforming file.',
  'These fail: emoji, for PDF/A (1b, 2b and 3b); an image without alt text, or one that cannot load, for PDF/UA; a PNG with transparency, or an image that cannot load, for PDF/A-1b; a first heading that is not "#", or a skipped heading level, for PDF/UA; documents longer than about 38 pages can fail PDF/A-1b, so use 2b or 3b for them.',
  'For PDF/UA set title and lang. Alt text must describe the image as the user means it: ask the user for it rather than making it up.',
  'veraPDF checks only part of PDF/UA; whether alt text and headings make sense needs a person.',
  'By default the PDF is written to the configured output directory and the file path is returned.',
].join(' ')

interface MarkdownInput extends ConversionInput {
  markdown: string
  title?: string
  lang?: string
}

export function registerMarkdownToPdf(server: McpServer, deps: ConversionDeps): void {
  server.registerTool(
    'polydoc_markdown_to_pdf',
    {
      title: 'PolyDoc: Markdown to PDF',
      description,
      inputSchema: markdownInputShape,
      outputSchema: conversionOutputShape,
      annotations: {
        title: 'PolyDoc: Markdown to PDF',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args) => {
      const { markdown, title, lang, ...rest } = args as MarkdownInput
      const html = markdownToHtml(markdown, { title, lang })
      return runConversion('pdf', { ...rest, html }, deps)
    }
  )
}
