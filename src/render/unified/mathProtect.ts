import { splitInlineCodeSpans, tokenizeFences } from '../fences'

// 公式解析前保护：防止 Markdown 转义吃掉 TeX 里的反斜杠命令（\, \\ \| \_ 等）。
// 代码围栏与行内代码内的内容不参与保护。

export type MathClaim = { tex: string; display: boolean }

type Segment = { start: number; end: number; tex: string; display: boolean }

const INLINE_MATH_GUARD = /[A-Za-z\\]|[_^]/

const PATTERNS: Array<{ re: RegExp; display: boolean; guard?: RegExp }> = [
  { re: /\$\$([\s\S]*?)\$\$/g, display: true },
  { re: /\\\[([\s\S]*?)\\\]/g, display: true },
  { re: /\\\(([\s\S]*?)\\\)/g, display: false },
  { re: /\$([^$\n]+?)\$/g, display: false, guard: INLINE_MATH_GUARD },
]

export const MATH_PLACEHOLDER_RE = /@@FWMATH(\d+)@@/g

function scan(text: string): Segment[] {
  const found: Segment[] = []

  for (const pattern of PATTERNS) {
    pattern.re.lastIndex = 0
    let m: RegExpExecArray | null = null
    while ((m = pattern.re.exec(text))) {
      const tex = String(m[1] || '').trim()
      if (!tex) continue
      if (pattern.guard && !pattern.guard.test(tex)) continue
      found.push({ start: m.index, end: m.index + m[0].length, tex, display: pattern.display })
    }
  }

  found.sort((a, b) => a.start - b.start)

  const result: Segment[] = []
  let cursor = -1
  for (const seg of found) {
    if (seg.start < cursor) continue
    result.push(seg)
    cursor = seg.end
  }
  return result
}

function replaceInText(text: string, claims: MathClaim[]): string {
  if (!text.includes('$') && !text.includes('\\[') && !text.includes('\\(')) return text

  const segments = scan(text)
  if (!segments.length) return text

  let out = ''
  let last = 0
  for (const seg of segments) {
    out += text.slice(last, seg.start)
    const index = claims.length
    claims.push({ tex: seg.tex, display: seg.display })
    out += `@@FWMATH${index}@@`
    last = seg.end
  }
  out += text.slice(last)
  return out
}

export function protectMath(source: string): { text: string; claims: MathClaim[] } {
  const claims: MathClaim[] = []
  const src = String(source || '')
  if (!src.includes('$') && !src.includes('\\[') && !src.includes('\\(')) {
    return { text: src, claims }
  }

  const out = tokenizeFences(src)
    .map((token) => {
      if (token.kind === 'fence') return token.raw
      return splitInlineCodeSpans(token.text)
        .map((part) => (part.kind === 'code' ? part.value : replaceInText(part.value, claims)))
        .join('')
    })
    .join('')

  return { text: out, claims }
}
