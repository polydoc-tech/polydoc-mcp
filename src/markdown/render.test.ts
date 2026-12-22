import { describe, expect, it } from 'vitest'
import { markdownToHtml, slugify } from './render.js'

const body = (md: string): string => {
  const html = markdownToHtml(md)
  return html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).trim()
}

describe('markdownToHtml', () => {
  it('wraps the body in a document with the theme, and takes the title from the first # heading', () => {
    const html = markdownToHtml('intro\n\n## Sub\n\n# Main *title*\n')
    expect(html.startsWith('<!doctype html>\n<html>\n')).toBe(true)
    expect(html).toContain('<meta charset="utf-8">')
    expect(html).toContain('<title>Main title</title>')
    expect(html).toContain('"Liberation Sans"')
  })

  it('prefers the given title, escapes it, and writes no <title> when there is none', () => {
    expect(markdownToHtml('# Heading', { title: 'A <b> & "c"' })).toContain(
      '<title>A &lt;b&gt; &amp; &quot;c&quot;</title>'
    )
    expect(markdownToHtml('no heading')).not.toContain('<title>')
  })

  it('writes lang only when given', () => {
    expect(markdownToHtml('x', { lang: 'fr' })).toContain('<html lang="fr">')
    expect(markdownToHtml('x')).toContain('<html>')
  })

  it('renders GFM tables, strikethrough and footnotes', () => {
    const html = body('| a | b |\n|---|--:|\n| 1 | ~~2~~ |\n\nText[^n]\n\n[^n]: Note.\n')
    expect(html).toContain('<th style="text-align:right">b</th>')
    expect(html).toContain('<s>2</s>')
    expect(html).toContain('<a href="#fn1" id="fnref1">[1]</a>')
    expect(html).toContain('<li id="fn1" class="footnote-item"><p>Note.')
  })

  it('links scheme and www. addresses but not bare file names', () => {
    const html = body('See https://a.example/x, www.example.com and README.md.')
    expect(html).toContain('<a href="https://a.example/x">https://a.example/x</a>')
    expect(html).toContain('<a href="https://www.example.com">www.example.com</a>')
    expect(html).not.toContain('href="http://README.md"')
  })

  it('leaves trailing punctuation and an unbalanced ) out of a www. link, as GFM does', () => {
    const html = body('Visit www.example.com. (docs at www.example.com/a_(b)) or www.example.org/x?')
    expect(html).toContain('<a href="https://www.example.com">www.example.com</a>.')
    expect(html).toContain('<a href="https://www.example.com/a_(b)">www.example.com/a_(b)</a>)')
    expect(html).toContain('<a href="https://www.example.org/x">www.example.org/x</a>?')
  })

  it('turns "[ ]" and "[x]" list items into checkboxes, and leaves other brackets alone', () => {
    const html = body('- [ ] open\n- [X] done\n- [link] text\n\n[ ] not in a list\n')
    expect(html).toContain('<li class="task-list-item"><input type="checkbox" disabled> open</li>')
    expect(html).toContain('<li class="task-list-item"><input type="checkbox" disabled checked> done</li>')
    expect(html).toContain('<li>[link] text</li>')
    expect(html).toContain('<p>[ ] not in a list</p>')
  })

  it('gives headings GitHub ids, numbered when repeated, so in-document links resolve', () => {
    const html = body('# Über uns!\n\n## Same\n\n## Same\n\n[go](#same-1)')
    expect(html).toContain('<h1 id="über-uns">')
    expect(html).toContain('<h2 id="same">')
    expect(html).toContain('<h2 id="same-1">')
    expect(html).toContain('<a href="#same-1">go</a>')
  })

  it('never gives two headings the same id, and no heading an empty one', () => {
    const html = body('## Same\n\n## Same\n\n## Same 1\n\n## !!!\n')
    expect(html).toContain('<h2 id="same">Same</h2>')
    expect(html).toContain('<h2 id="same-1">Same</h2>')
    expect(html).toContain('<h2 id="same-1-1">Same 1</h2>')
    expect(html).toContain('<h2>!!!</h2>')
  })

  it('highlights known languages and escapes code in unknown ones', () => {
    expect(body('```js\nconst a = 1\n```')).toContain('<span class="hljs-keyword">const</span>')
    const unknown = body('```nolang\n<script>alert(1)</script>\n```')
    expect(unknown).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(unknown).not.toContain('<script>')
  })

  it('keeps raw HTML, as CommonMark does, and refuses javascript: link targets', () => {
    expect(body('<div style="break-after: page"></div>')).toBe('<div style="break-after: page"></div>')
    expect(body('[x](javascript:alert(1))')).not.toContain('href="javascript:')
  })
})

describe('slugify', () => {
  it('lowercases, drops punctuation and turns spaces into hyphens', () => {
    expect(slugify('  Hello, World: v2.0  ')).toBe('hello-world-v20')
    expect(slugify('snake_case and-dash')).toBe('snake_case-and-dash')
  })
})
