import rehypeStringify from 'rehype-stringify'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { splitHtmlStructure } from '../htmlBlocks'

// HTML 块内子排版：只认带语法记号的文本域，纯文本与原样容器原样保留。

const MARKDOWN_HINT = /(\*\*|~~|`|\]\(|^[ \t]{0,3}(?:#{1,6}[ \t]|[-*+][ \t]|\d+\.[ \t]|\|))/m
const SOLE_PARAGRAPH = /^<p>([\s\S]*)<\/p>\s*$/
const NESTED_PARAGRAPH = /<p[\s>]|<\/p>/

const fragmentProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkBreaks)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeStringify, { allowDangerousHtml: true })

function renderFragment(text: string): string {
  const html = String(fragmentProcessor.processSync(text))
  const sole = SOLE_PARAGRAPH.exec(html)
  if (sole && !NESTED_PARAGRAPH.test(sole[1])) return sole[1]
  return html
}

export function renderHtmlBlockTextMarkdown(raw: string): string {
  const source = String(raw || '')
  if (!source.includes('<')) return source

  let out = ''
  for (const piece of splitHtmlStructure(source)) {
    if (piece.kind === 'tag' || piece.container || piece.opaque) {
      out += piece.value
      continue
    }
    if (!piece.value.trim() || !MARKDOWN_HINT.test(piece.value)) {
      out += piece.value
      continue
    }
    out += renderFragment(piece.value)
  }
  return out
}
