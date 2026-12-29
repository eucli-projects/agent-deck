import { splitInlineCodeSpans, tokenizeFences } from '../fences'
import { findHtmlBlocks } from '../htmlBlocks'

// HTML 块解析前保护：防止 Markdown 遇块内空行提前结束 HTML/SVG 块。
// 未闭合围栏降级为无语言草稿态，避免流式半成品触发专用渲染器。

export const HTML_BLOCK_PLACEHOLDER_RE = /@@FWHTMLBLOCK(\d+)@@/g

function replaceHtmlBlocks(text: string, blocks: string[]): string {
  const found = findHtmlBlocks(text)
  if (!found.length) return text

  let out = ''
  let last = 0
  for (const block of found) {
    out += text.slice(last, block.start)
    const index = blocks.length
    blocks.push(block.raw)
    out += `\n\n@@FWHTMLBLOCK${index}@@\n\n`
    last = block.end
  }
  out += text.slice(last)
  return out
}

export function protectHtmlBlocks(source: string): { text: string; blocks: string[] } {
  const blocks: string[] = []
  const src = String(source || '')
  if (!src.includes('<')) return { text: src, blocks }

  const out = tokenizeFences(src)
    .map((token) => {
      if (token.kind === 'fence') return token.raw
      return splitInlineCodeSpans(token.text)
        .map((part) => (part.kind === 'code' ? part.value : replaceHtmlBlocks(part.value, blocks)))
        .join('')
    })
    .join('')

  return { text: out, blocks }
}

export function demoteOpenFences(source: string): string {
  const src = String(source || '')
  if (!src.includes('```')) return src

  return tokenizeFences(src)
    .map((token) => {
      if (token.kind === 'text') return token.text
      if (token.closed) return token.raw

      const nl = token.raw.indexOf('\n')
      const firstLine = nl >= 0 ? token.raw.slice(0, nl) : token.raw
      const rest = nl >= 0 ? token.raw.slice(nl) : ''
      return firstLine.replace(/^(\s*`{3,})[\s\S]*$/, '$1') + rest
    })
    .join('')
}
