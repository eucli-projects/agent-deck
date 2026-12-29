import { visit } from 'unist-util-visit'
import { renderHtmlBlockTextMarkdown } from '../htmlBlockMarkdown'

export function rehypeHtmlBlockMarkdown() {
  return (tree: any) => {
    visit(tree, 'raw', (node: any) => {
      node.value = renderHtmlBlockTextMarkdown(String(node.value || ''))
    })
  }
}
