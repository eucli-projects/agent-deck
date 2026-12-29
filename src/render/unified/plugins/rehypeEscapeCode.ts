import { visit } from 'unist-util-visit'

function escapeCodeEntities(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function rehypeEscapeCode() {
  return (tree: any) => {
    visit(tree, 'element', (node: any) => {
      if (node.tagName !== 'code') return

      const children = Array.isArray(node.children) ? node.children : []
      if (!children.length) return
      if (!children.every((child: any) => child.type === 'text')) return

      const text = children.map((child: any) => String(child.value || '')).join('')
      if (!text || !/[&<>]/.test(text)) return

      node.children = [{ type: 'raw', value: escapeCodeEntities(text) }]
    })
  }
}
