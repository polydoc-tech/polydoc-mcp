// markdown-it-footnote ships no types, and @types/markdown-it-footnote imports markdown-it's
// CommonJS types, which do not match the ESM types this package compiles against.
declare module 'markdown-it-footnote' {
  import type { PluginSimple } from 'markdown-it'
  const footnote: PluginSimple
  export default footnote
}
