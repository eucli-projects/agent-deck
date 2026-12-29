import { visit } from 'unist-util-visit'
import { MATH_PLACEHOLDER_RE, type MathClaim } from '../mathProtect'

function buildMathPlaceholderNodes(value: string, claims: readonly MathClaim[]): any[] {
  MATH_PLACEHOLDER_RE.lastIndex = 0
  const out: any[] = []
  let last = 0
  let m: RegExpExecArray | null = null

  while ((m = MATH_PLACEHOLDER_RE.exec(value))) {
    const claim = claims[Number(m[1])]
    if (!claim) continue
    if (m.index > last) out.push({ type: 'text', value: value.slice(last, m.index) })
    out.push({
      type: 'element',
      tagName: claim.display ? 'div' : 'span',
      properties: {
        className: [claim.display ? 'math-block' : 'math-inline'],
        'data-tex': claim.tex,
      },
      children: [],
    })
    last = m.index + m[0].length
  }

  if (out.length && last < value.length) out.push({ type: 'text', value: value.slice(last) })
  return out
}

export function rehypeMathPlaceholder(options: { getClaims: () => MathClaim[] }) {
  return (tree: any) => {
    const claims = options.getClaims()
    if (!claims.length) return

    visit(tree, 'text', (node: any, index: any, parent: any) => {
      if (!parent || typeof index !== 'number') return
      if (parent.type === 'element' && (parent.tagName === 'code' || parent.tagName === 'pre')) return

      const value = String(node.value || '')
      if (!value.includes('@@FWMATH')) return

      const out = buildMathPlaceholderNodes(value, claims)
      if (!out.length) return
      parent.children.splice(index, 1, ...out)
      return index + out.length
    })
  }
}
