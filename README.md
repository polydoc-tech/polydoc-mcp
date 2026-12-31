# polydoc-mcp

[![polydoc-mcp MCP server](https://glama.ai/mcp/servers/polydoc-tech/polydoc-mcp/badges/score.svg)](https://glama.ai/mcp/servers/polydoc-tech/polydoc-mcp)

An [MCP](https://modelcontextprotocol.io) server for [PolyDoc](https://polydoc.tech), a REST API that converts HTML or URLs to **PDF**, captures **screenshots**, and generates **e-invoices** (Factur-X / ZUGFeRD hybrid PDF/A-3). It lets MCP clients (Claude Desktop, Claude Code, Grok Build (formerly Cursor), and others) drive PolyDoc directly.

PDF output can target **PDF/A** (archival) and **PDF/UA-1** (accessible, ISO 14289-1). Both are best-effort by default; set `verify` on either to validate the result with veraPDF and fail the request instead of returning a non-conforming file.

## Tools

- **`polydoc_html_to_pdf`** - HTML, URL, or saved template to PDF (layout, margins, page format, page ranges, bookmarks, tagged PDFs, PDF/A and PDF/UA conformance).
- **`polydoc_markdown_to_pdf`** - Markdown to PDF, with the same PDF options. See [Markdown](#markdown).
- **`polydoc_screenshot`** - HTML, URL, or template to PNG / JPEG / WebP, with viewport and device-pixel-ratio control. Returns an inline image preview when small enough.
- **`polydoc_generate_einvoice`** - Factur-X or ZUGFeRD hybrid PDF/A-3 from structured invoice data, profiles `basic`, `en16931` and `extended`.
- **`polydoc_test_credentials`** - verify each configured key: the API key with a minimal sandbox render (never draws production quota), the admin key by listing the keys.

With an admin key, four more tools manage the account's API keys, for example one key per client project:

- **`polydoc_list_api_keys`** - every key of the account with its metadata, never its secret.
- **`polydoc_create_api_key`** - create a standard key. See [New keys](#new-keys) for where the key goes.
- **`polydoc_update_api_key`** - rename, disable or enable a standard key created through the API.
- **`polydoc_delete_api_key`** - delete a standard key created through the API. It stops working at once.

An admin key cannot convert, and it cannot change keys made in the dashboard or other admin keys. Key types, limits and errors: [API keys guide](https://docs.polydoc.tech/guides/api-keys/).

Content can come from a **URL**, an inline **HTML** string, a saved **template** (with Liquid `templateData`), or **Markdown** for `polydoc_markdown_to_pdf`. Downloads are written to a local directory and the file path is returned; you can also deliver to your **cloud storage** (presigned URL) or a **webhook**.

## Installation

Requires Node.js >= 20.15. Published to npm, so clients can run it with `npx`:

```
npx -y polydoc-mcp
```

The server is configured entirely through environment variables (see below). It refuses to start without a key, with an admin key in `POLYDOC_API_KEY`, or with a standard key in `POLYDOC_ADMIN_API_KEY`.

## Configuration

| Variable | Required | Default | Description |
|---|---|---|---|
| `POLYDOC_API_KEY` | one of the two | - | Standard API key (starts with `api_`) from [dashboard.polydoc.tech](https://dashboard.polydoc.tech). Enables the conversion tools. |
| `POLYDOC_ADMIN_API_KEY` | one of the two | - | Admin key (starts with `pd_admin_`) from the dashboard. Enables the API key tools. |
| `POLYDOC_NEW_KEY_DELIVERY` | no | `file` | Where `polydoc_create_api_key` puts a new key: `file` or `inline`. See [New keys](#new-keys). |
| `POLYDOC_SANDBOX` | no | `false` | Default sandbox mode (watermarked, rate-limited). A tool call can override per request. |
| `POLYDOC_BASE_URL` | no | `https://api.polydoc.tech` | Override for self-hosted or staging. |
| `POLYDOC_OUTPUT_DIR` | no | OS temp dir + `/polydoc` | Where downloads are written. Output never escapes this folder. |

## Client setup

### Claude Desktop

Add to `claude_desktop_config.json` (Settings > Developer > Edit Config):

```json
{
  "mcpServers": {
    "polydoc": {
      "command": "npx",
      "args": ["-y", "polydoc-mcp"],
      "env": {
        "POLYDOC_API_KEY": "your-key",
        "POLYDOC_OUTPUT_DIR": "/Users/you/Documents/polydoc"
      }
    }
  }
}
```

### Claude Code

```
claude mcp add polydoc -e POLYDOC_API_KEY=your-key -- npx -y polydoc-mcp
```

### Grok Build (formerly Cursor)

Add to `~/.cursor/mcp.json` (or a project `.cursor/mcp.json`) using the same `mcpServers` block shown for Claude Desktop. The folder kept its old name.

## Output and delivery

- **Download** (default): the file is written under `POLYDOC_OUTPUT_DIR` and the absolute path is returned with metadata (size, conversion id, credits). Screenshots also return an inline image block. Pass `returnBase64: true` to also receive the bytes as base64 (heavy; for clients without a filesystem).
- **Cloud storage**: set `delivery: "cloudStorage"` and `presignedUrl`. The upload URL is returned.
- **Webhook**: set `delivery: "webhook"` and a `webhook` object (`{ url, async?, method?, headers? }`).

## New keys

PolyDoc shows a new key only once, in the answer that creates it. `POLYDOC_NEW_KEY_DELIVERY` decides where the server puts it. A tool argument cannot change it, so a prompt cannot ask for the key.

- **`file`** (default): the key is written to a new file in `POLYDOC_OUTPUT_DIR/keys/`, named after the label and the key id. On Linux and macOS the folder is readable only by the user running the server (`0700`), the file too (`0600`). The folder holds a `.gitignore` that ignores everything in it. An existing file is never overwritten, and no key is created when the output folder is writable by other users or `keys` is a link. The tool result holds the file's path, not the key, so the key does not enter the model's context. Move the key to a secret manager and delete the file: the default output folder is under the OS temp directory, which the system may clear.
- **`inline`**: the key is in the tool result, for agents without a filesystem you can reach. The model then sees the key, and a prompt injection in a page or document it reads could tell it to send the key elsewhere. Use it only where nothing untrusted reaches the model. If the MCP client stops waiting before PolyDoc answers (some clients stop after 60 seconds), an inline key is lost, while a `file` key still reaches its file.

Keep the admin key out of client projects and shared configs: anyone holding it can list your keys and create, disable or delete the keys made through the API.

## PDF/A and PDF/UA

`polydoc_html_to_pdf` and `polydoc_markdown_to_pdf` take two conformance targets inside `pdfOptions`:

```json
{
  "pdfOptions": {
    "pdfa": { "level": "3b", "verify": true },
    "pdfua": { "verify": true }
  }
}
```

`pdfa.level` is `1b`, `2b`, or `3b`. Setting `pdfua` forces a tagged render, so you do not need `tagged` as well.

Without `verify`, output is best-effort: it targets the standard but the request still succeeds if the toolchain cannot satisfy every machine-checkable rule. With `verify: true`, veraPDF validates the result and a non-conforming file fails with **422** instead of being returned. Use it when a downstream system will reject a bad file anyway.

## Markdown

`polydoc_markdown_to_pdf` turns Markdown into an HTML document on your machine and sends that HTML to PolyDoc, so PolyDoc receives HTML, as with `polydoc_html_to_pdf`. It supports CommonMark with GitHub tables, task lists, strikethrough and autolinks, footnotes, links to headings (`[see below](#heading-text)`, with GitHub's heading ids), and code highlighting, in one theme. Raw HTML in the Markdown is kept, for example `<div style="break-after: page"></div>` for a page break. `title` sets the document title (default: the first `#` heading) and `lang` the language (a BCP 47 tag such as `de-CH`).

The theme passes PDF/A-1b, 2b, 3b and PDF/UA-1 with `verify` for headings, lists, task lists, tables, code, footnotes, links and images with alt text (measured 2026-12-22 with PolyDoc's converter). These cases fail:

| In the Markdown | Fails |
|---|---|
| Emoji | PDF/A 1b, 2b and 3b |
| An image without alt text, `![](...)` | PDF/UA |
| An image that cannot load, such as a relative path `![Logo](logo.png)` | PDF/UA and PDF/A-1b |
| A PNG with transparency | PDF/A-1b |
| A first heading that is not `#`, or a skipped heading level | PDF/UA |
| A document longer than about 38 pages | can fail PDF/A-1b; use 2b or 3b |

Images load only from `https://` URLs or `data:` URIs. For PDF/UA, set `title` and `lang`. veraPDF checks only part of PDF/UA: whether alt text and headings make sense needs a person.

The HTML is larger than the Markdown, about 3 times for prose and 5 times for code-heavy text. On the Free plan the size limit applies to the HTML.

## Anything not in a tool's schema?

Every conversion tool has an `advanced` object that is deep-merged into the request body, so any API capability not surfaced as a typed field (for example `pdf.watermark`, `pdf.encryption`, `render`, `request`) is still reachable. See the field reference at [docs.polydoc.tech](https://docs.polydoc.tech).

## Examples

Worked tool inputs for each angle live in [`examples/`](./examples): a branded PDF from a template, a Markdown report as PDF/A-3b and PDF/UA-1, a URL screenshot, and a ZUGFeRD / EN 16931 e-invoice.

## Development

- `yarn install`
- `yarn build` - compile to `dist/`
- `yarn lint`
- `yarn typecheck` - tsc over `src/` and `test/`
- `yarn test` - unit tests (request builder, Markdown renderer, output jail, tool handlers) and an in-memory MCP round-trip
- `POLYDOC_API_KEY=your-key yarn test:integration` - live smoke tests against the sandbox
- `POLYDOC_ADMIN_API_KEY=your-admin-key yarn test:integration` - also a live key round trip: it creates, disables and deletes one standard key, and the account gets at most one notice email

Run the built server directly for a quick check:

```
POLYDOC_API_KEY=your-key node dist/index.js
```

## License

[MIT](./LICENSE)
