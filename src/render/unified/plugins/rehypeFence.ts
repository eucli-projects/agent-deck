import { visit } from 'unist-util-visit'

const FENCE_RE = /(`{3,})[ \t]*([^\n`]*)\n([\s\S]*?)\n[ \t]*\1[ \t]*(?=\n|$)/g

function buildFenceElement(lang: string, content: string) {
  return {
    type: 'element',
    tagName: 'pre',
    properties: {},
    children: [
      {
        type: 'element',
        tagName: 'code',
        properties: lang ? { className: [`language-${lang}`] } : {},
        children: [{ type: 'text', value: content }],
      },
    ],
  }
}

export function rehypeFence() {
  return (tree: any) => {
    visit(tree, 'text', (node: any, index: any, parent: any) => {
      if (!parent || typeof index !== 'number') return
      if (parent.type === 'element' && (parent.tagName === 'code' || parent.tagName === 'pre')) return

      const value = String(node.value || '')
      if (!value.includes('```')) return

      FENCE_RE.lastIndex = 0
      const out: any[] = []
      let last = 0
      let m: RegExpExecArray | null = null

      while ((m = FENCE_RE.exec(value))) {
        const lang = String(m[2] || '').trim().split(/\s+/)[0] || ''
        const content = String(m[3] || '')
        if (m.index > last) out.push({ type: 'text', value: value.slice(last, m.index) })
        out.push(buildFenceElement(lang, content))
        last = m.index + m[0].length
      }

      if (!out.length) return
      if (last < value.length) out.push({ type: 'text', value: value.slice(last) })
      parent.children.splice(index, 1, ...out)
      return index + out.length
    })
  }
}
