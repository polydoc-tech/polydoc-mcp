import MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'
import footnote from 'markdown-it-footnote'
import hljs from 'highlight.js/lib/common'
import { DEFAULT_THEME_CSS } from './theme.js'

export interface MarkdownDocumentOptions {
  /** Written to <title>. Without it, the text of the first level-1 heading is used. */
  title?: string
  /** BCP 47 tag written to <html lang>. Without it the attribute is left out. */
  lang?: string
}

function highlight(md: MarkdownIt) {
  return (code: string, lang: string): string => {
    const name = lang.trim().toLowerCase()
    if (name && hljs.getLanguage(name)) {
      return hljs.highlight(code, { language: name, ignoreIllegals: true }).value
    }
    return md.utils.escapeHtml(code)
  }
}

function plainText(inline: Token | undefined): string {
  if (!inline?.children) return inline?.content ?? ''
  return inline.children
    .filter((t) => t.type === 'text' || t.type === 'code_inline')
    .map((t) => t.content)
    .join('')
}

// The id GitHub gives a heading, so that a link written as [text](#some-heading) in
// Markdown meant for GitHub also works in the PDF.
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

function headingIds(md: MarkdownIt): void {
  md.core.ruler.push('heading_ids', (state) => {
    const suffix = new Map<string, number>()
    const used = new Set<string>()
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].type !== 'heading_open' || tokens[i].attrGet('id')) continue
      const base = slugify(plainText(tokens[i + 1]))
      if (!base) continue
      let n = suffix.get(base) ?? 0
      let id = base
      while (used.has(id)) id = `${base}-${++n}`
      suffix.set(base, n)
      used.add(id)
      tokens[i].attrSet('id', id)
    }
  })
}

// GFM's extended autolink rule: trailing ?, !, ., ,, :, *, _ and ~ are not part of the
// link, and neither is a closing parenthesis without a matching opening one.
function trimAutolink(candidate: string): string {
  let end = candidate
  for (;;) {
    if (/[?!.,:*_~]$/.test(end)) {
      end = end.slice(0, -1)
    } else if (end.endsWith(')') && end.split('(').length < end.split(')').length) {
      end = end.slice(0, -1)
    } else {
      return end
    }
  }
}

const TASK_MARKER = /^\[([ xX])\][ \t]/

// GFM task list items: a list item whose text starts with "[ ] " or "[x] ".
function taskLists(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'task_lists', (state) => {
    const tokens = state.tokens
    for (let i = 2; i < tokens.length; i++) {
      const inline = tokens[i]
      if (
        inline.type !== 'inline' ||
        tokens[i - 1].type !== 'paragraph_open' ||
        tokens[i - 2].type !== 'list_item_open'
      ) {
        continue
      }
      const first = inline.children?.[0]
      const match = first?.type === 'text' ? TASK_MARKER.exec(first.content) : null
      if (!first || !match) continue

      first.content = first.content.slice(match[0].length)
      const box = new state.Token('html_inline', '', 0)
      const checked = match[1] !== ' '
      box.content = `<input type="checkbox" disabled${checked ? ' checked' : ''}> `
      inline.children!.unshift(box)
      tokens[i - 2].attrJoin('class', 'task-list-item')
    }
  })
}

/** A markdown-it instance with CommonMark, GFM tables, strikethrough, autolinks, task lists and footnotes. */
export function createMarkdown(): MarkdownIt {
  const md: MarkdownIt = new MarkdownIt('default', {
    html: true,
    linkify: true,
    typographer: false,
    highlight: (code, lang) => highlight(md)(code, lang),
  })
  // Without a scheme only www. addresses become links, as in GFM: "README.md" stays text.
  md.linkify.set({ fuzzyLink: false })
  md.linkify.add('www.', {
    validate: (text, pos) => {
      const tail = text.slice(pos)
      const m = /^[\w-]+(\.[\w-]+)+[^\s<]*/.exec(tail)
      return m ? trimAutolink(m[0]).length : 0
    },
    normalize: (match) => {
      match.url = `https://${match.url}`
    },
  })
  md.use(footnote)
  headingIds(md)
  taskLists(md)
  return md
}

function firstHeadingText(tokens: Token[]): string | undefined {
  const index = tokens.findIndex((t) => t.type === 'heading_open' && t.tag === 'h1')
  if (index === -1) return undefined
  const text = plainText(tokens[index + 1]).trim()
  return text || undefined
}

/** Render Markdown to a complete HTML document in the `default` theme. */
export function markdownToHtml(markdown: string, options: MarkdownDocumentOptions = {}): string {
  const md = createMarkdown()
  const env = {}
  const tokens = md.parse(markdown, env)
  const body = md.renderer.render(tokens, md.options, env)
  const title = options.title?.trim() || firstHeadingText(tokens)
  const esc = md.utils.escapeHtml
  const lang = options.lang?.trim()

  return [
    '<!doctype html>',
    lang ? `<html lang="${esc(lang)}">` : '<html>',
    '<head>',
    '<meta charset="utf-8">',
    title ? `<title>${esc(title)}</title>` : '',
    `<style>${DEFAULT_THEME_CSS}</style>`,
    '</head>',
    '<body>',
    body,
    '</body>',
    '</html>',
  ]
    .filter(Boolean)
    .join('\n')
}
