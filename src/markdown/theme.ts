// The `default` theme. Its rules keep a document able to pass PDF/A-1b and PDF/UA-1 when
// PolyDoc's converter renders it:
// - Liberation Sans and Liberation Mono ship in the converter image as static TrueType
//   fonts with regular, bold, italic and bold italic. A missing weight is faked by Chrome
//   and written as a Type3 font, which fails PDF/A.
// - Every colour is opaque. PDF/A-1b fails on any transparency: rgba(), opacity, blurred
//   shadows. Chrome draws a disabled checkbox with transparency, so task list boxes are
//   drawn with appearance: none.
// - Nothing is loaded from the network.
export const DEFAULT_THEME_CSS = `
html { font-family: "Liberation Sans", Arial, sans-serif; font-size: 15px; line-height: 22px; color: #1f2328; }
body { margin: 0; }
h1, h2, h3, h4, h5, h6 { margin: 24px 0 12px; break-after: avoid; }
h1 { font-size: 28px; line-height: 36px; border-bottom: 1px solid #d0d7de; padding-bottom: 6px; }
h2 { font-size: 22px; line-height: 28px; border-bottom: 1px solid #d0d7de; padding-bottom: 4px; }
h3 { font-size: 18px; line-height: 24px; }
h4, h5, h6 { font-size: 15px; line-height: 22px; }
body > :first-child { margin-top: 0; }
p, ul, ol, blockquote, pre, table, dl { margin: 0 0 14px; }
a { color: #0550ae; }
ul, ol { padding-left: 24px; }
li + li { margin-top: 4px; }
li.task-list-item { list-style: none; }
li.task-list-item input { appearance: none; width: 12px; height: 12px; margin: 0 6px 0 -20px; vertical-align: -1px; border: 1px solid #59636e; background: #ffffff; }
li.task-list-item input:checked { background: #59636e; box-shadow: inset 0 0 0 2px #ffffff; }
blockquote { margin-left: 0; padding: 0 14px; color: #59636e; border-left: 4px solid #d0d7de; }
code, pre { font-family: "Liberation Mono", "Courier New", monospace; font-size: 13px; }
code { background: #eff1f3; padding: 1px 4px; }
pre { background: #f6f8fa; padding: 12px 14px; line-height: 20px; white-space: pre-wrap; overflow-wrap: anywhere; }
pre code { background: none; padding: 0; }
table { border-collapse: collapse; }
th, td { border: 1px solid #d0d7de; padding: 4px 10px; text-align: left; vertical-align: top; }
th { background: #f6f8fa; }
tr { break-inside: avoid; }
img { max-width: 100%; }
hr { border: 0; border-top: 1px solid #d0d7de; margin: 22px 0; }
.footnotes { font-size: 13px; line-height: 20px; }
.hljs-comment, .hljs-quote { color: #59636e; font-style: italic; }
.hljs-keyword, .hljs-selector-tag, .hljs-built_in, .hljs-type, .hljs-literal { color: #cf222e; }
.hljs-string, .hljs-regexp, .hljs-addition { color: #0a3069; }
.hljs-number, .hljs-symbol, .hljs-variable, .hljs-template-variable, .hljs-attr, .hljs-attribute { color: #0550ae; }
.hljs-title, .hljs-section, .hljs-name, .hljs-selector-id, .hljs-selector-class { color: #6639ba; }
.hljs-meta, .hljs-deletion { color: #953800; }
.hljs-emphasis { font-style: italic; }
.hljs-strong { font-weight: bold; }
`
