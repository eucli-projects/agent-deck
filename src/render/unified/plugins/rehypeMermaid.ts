import { visit } from 'unist-util-visit'

const MERMAID_LANGS = new Set(['mermaid', 'flowchart', 'graph'])

export function rehypeMermaid() {
  return (tree: any) => {
    visit(tree, 'element', (node: any) => {
      if (node.tagName !== 'pre') return

      const code = (node.children || []).find((c: any) => c.type === 'element' && c.tagName === 'code')
      if (!code) return

      const cls = Array.isArray(code.properties?.className) ? code.properties.className.map(String) : []
      const lang = (cls.find((c: string) => c.startsWith('language-')) || '').slice('language-'.length)
      if (!MERMAID_LANGS.has(lang.toLowerCase())) return

      code.properties = { ...(code.properties || {}), className: ['language-mermaid'] }
      node.properties = { ...(node.properties || {}), 'data-fw-mermaid-complete': '1' }
    })
  }
}
