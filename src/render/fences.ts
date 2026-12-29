// 围栏与行内代码切分：渲染内容形态层的基础扫描。
// 纯字符串处理，不依赖 DOM，也不改变任何渲染语义。

export type FenceToken =
  | { kind: 'text'; text: string }
  | { kind: 'fence'; raw: string; lang: string; content: string; closed: boolean }

const OPEN_FENCE_RE = /^(\s*)(`{3,})(.*)$/
const CLOSE_FENCE_RE = /^(\s*)(`{3,})\s*$/

type OpenFenceState = {
  indent: string
  marker: string
  info: string
  openLineRaw: string
  lines: string[]
}

function extractLang(info: string): string {
  return info.split(/\s+/g)[0] || ''
}

function isMatchingCloseLine(line: string, state: OpenFenceState): boolean {
  const match = CLOSE_FENCE_RE.exec(line)
  return Boolean(match && (match[1] || '') === state.indent && (match[2] || '') === state.marker)
}

function finalizeFence(state: OpenFenceState, closeLineRaw: string | null): FenceToken {
  const content = state.lines.join('')
  const raw = closeLineRaw !== null ? `${state.openLineRaw}${content}${closeLineRaw}` : `${state.openLineRaw}${content}`
  return {
    kind: 'fence',
    raw,
    lang: extractLang(state.info),
    content,
    closed: closeLineRaw !== null,
  }
}

export function tokenizeFences(input: string): FenceToken[] {
  const lines = String(input || '').split('\n')
  const out: FenceToken[] = []
  const textBuf: string[] = []
  let active: OpenFenceState | null = null

  const flushText = () => {
    if (!textBuf.length) return
    out.push({ kind: 'text', text: textBuf.join('') })
    textBuf.length = 0
  }

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]
    const withNl = idx < lines.length - 1 ? `${line}\n` : line

    if (!active) {
      const openMatch = OPEN_FENCE_RE.exec(line)
      if (!openMatch) {
        textBuf.push(withNl)
        continue
      }
      flushText()
      active = {
        indent: openMatch[1] || '',
        marker: openMatch[2] || '```',
        info: (openMatch[3] || '').trim(),
        openLineRaw: withNl,
        lines: [],
      }
      continue
    }

    if (isMatchingCloseLine(line, active)) {
      out.push(finalizeFence(active, withNl))
      active = null
      continue
    }

    active.lines.push(withNl)
  }

  if (active) out.push(finalizeFence(active, null))
  flushText()
  return out
}

export function splitInlineCodeSpans(input: string): Array<{ kind: 'text' | 'code'; value: string }> {
  const s = String(input || '')
  const out: Array<{ kind: 'text' | 'code'; value: string }> = []
  let i = 0
  let last = 0

  while (i < s.length) {
    if (s[i] !== '`') {
      i++
      continue
    }

    let n = 1
    while (i + n < s.length && s[i + n] === '`') n++
    const marker = '`'.repeat(n)
    const start = i
    const end = s.indexOf(marker, i + n)
    if (end < 0) break

    if (start > last) out.push({ kind: 'text', value: s.slice(last, start) })
    out.push({ kind: 'code', value: s.slice(start, end + n) })
    i = end + n
    last = i
  }

  if (last < s.length) out.push({ kind: 'text', value: s.slice(last) })
  return out
}
