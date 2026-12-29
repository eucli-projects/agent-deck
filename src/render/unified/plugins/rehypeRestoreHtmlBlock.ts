import { visit } from 'unist-util-visit'
import { HTML_BLOCK_PLACEHOLDER_RE } from '../htmlProtect'

const WHOLE_PARAGRAPH = /^@@FWHTMLBLOCK(\d+)@@$/

function replaceInlineHtmlPlaceholders(value: string, blocks: readonly string[]): any[] {
  HTML_BLOCK_PLACEHOLDER_RE.lastIndex = 0
  const out: any[] = []
  let last = 0
  let m: RegExpExecArray | null = null

  while ((m = HTML_BLOCK_PLACEHOLDER_RE.exec(value))) {
    const raw = blocks[Number(m[1])]
    if (raw == null) continue
    if (m.index > last) out.push({ type: 'text', value: value.slice(last, m.index) })
    out.push({ type: 'raw', value: raw })
    last = m.index + m[0].length
  }

  if (out.length && last < value.length) out.push({ type: 'text', value: value.slice(last) })
  return out
}

export function rehypeRestoreHtmlBlock(options: { getBlocks: () => string[] }) {
  return (tree: any) => {
    const blocks = options.getBlocks()
    if (!blocks.length) return

    visit(tree, 'element', (node: any, index: any, parent: any) => {
      if (!parent || typeof index !== 'number' || node.tagName !== 'p') return
      const kids = Array.isArray(node.children) ? node.children : []
      if (!kids.length || !kids.every((c: any) => c.type === 'text')) return

      const joined = kids.map((c: any) => String(c.value || '')).join('').trim()
      const m = WHOLE_PARAGRAPH.exec(joined)
      if (!m) return
      const raw = blocks[Number(m[1])]
      if (raw == null) return

      parent.children.splice(index, 1, { type: 'raw', value: raw })
      return index + 1
    })

    visit(tree, 'text', (node: any, index: any, parent: any) => {
      if (!parent || typeof index !== 'number') return
      if (parent.type === 'element' && (parent.tagName === 'code' || parent.tagName === 'pre')) return

      const value = String(node.value || '')
      if (!value.includes('@@FWHTMLBLOCK')) return

      const out = replaceInlineHtmlPlaceholders(value, blocks)
      if (!out.length) return
      parent.children.splice(index, 1, ...out)
      return index + out.length
    })
  }
}
