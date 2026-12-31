# Changelog

This file starts at 0.1.10. The changes of earlier versions are in the git history between
the version tags (https://github.com/polydoc-tech/polydoc-mcp/tags). 0.1.0 is on npm without
a tag. Dates are the npm publish date, in UTC.

## 0.3.1 - 2026-12-31

- No change to the tools or their behaviour. The package description, the npm keywords, the
  README introduction and the MCP Registry entry now name HTML, URL and Markdown to PDF,
  screenshots, PDF/A and PDF/UA. The README's setup section for Cursor is now headed
  "Grok Build (formerly Cursor)".

## 0.3.0 - 2026-12-22

- New tool `polydoc_markdown_to_pdf`: Markdown to PDF with the same PDF options as
  `polydoc_html_to_pdf`, including PDF/A, PDF/UA and `verify`. The server turns the Markdown into
  HTML (CommonMark, GitHub tables, task lists, strikethrough and autolinks, footnotes, heading
  links, code highlighting, one theme) and sends that HTML to PolyDoc. `title` and `lang` set the
  document title and language. The README's "Markdown" section lists the cases that fail PDF/A or
  PDF/UA.

## 0.2.1 - 2026-12-14

- When the PolyDoc API rejects a request at validation, the error message now names each
  failing field and the reason. A missing issue date ends in
  `(eInvoice.invoice.issueDate: must have required property 'issueDate')`. Before, the
  message said only "Request validation failed".

## 0.2.0 - 2026-12-12

- API key tools, registered when `POLYDOC_ADMIN_API_KEY` holds an admin key:
  `polydoc_list_api_keys`, `polydoc_create_api_key`, `polydoc_update_api_key` and
  `polydoc_delete_api_key`. They create standard keys and rename, disable, enable or delete
  the standard keys created through the API.
- A new key goes to an owner-only file under `POLYDOC_OUTPUT_DIR/keys` by default, and the
  tool result holds only its path. `POLYDOC_NEW_KEY_DELIVERY=inline` returns the key in the
  result instead.
- `POLYDOC_API_KEY` is no longer required on its own: set it, `POLYDOC_ADMIN_API_KEY`, or
  both. The conversion tools register only with `POLYDOC_API_KEY`. The server refuses to
  start when an admin key is in `POLYDOC_API_KEY` or a standard key in
  `POLYDOC_ADMIN_API_KEY`.
- `polydoc_test_credentials` checks each configured key and lists the results in `checks`.

## 0.1.10 - 2026-11-03

- `polydoc_generate_einvoice` accepts `typeCode` (BT-3), `precedingInvoiceReference`
  (BG-3) and `salesOrderReference` (BT-14), so a credit note or a corrected invoice can name
  the invoice it refers to.
