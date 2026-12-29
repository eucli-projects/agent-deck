// 原始 HTML 块扫描：识别文本中的整块 HTML（含内嵌 SVG），供 HTML 保护阶段整块认领。
// 防止 Markdown 解析器遇到块内空行提前结束该块并破坏 SVG/HTML 结构。
// 纯字符串扫描，不依赖 DOM。

export type HtmlBlock = {
  raw: string
  start: number
  end: number
  closed: boolean
}

export type HtmlPiece = {
  kind: 'tag' | 'text'
  value: string
  container: string | null
  opaque: boolean
}

const BLOCK_TAGS = new Set([
  'div', 'svg', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav',
  'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'blockquote', 'pre', 'details', 'summary',
  'video', 'audio', 'picture', 'canvas', 'form', 'fieldset', 'iframe', 'style',
])

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
])

const RAW_TEXT_CONTAINERS = new Set(['pre', 'code', 'script', 'style', 'textarea'])

const STRUCTURE_TAGS = new Set([...BLOCK_TAGS, 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

const BLANK_LINE_RE = /\r?\n[ \t]*\r?\n/g

type ParsedTag = { name: string; end: number; closing: boolean; selfClosing: boolean }

function findTagClose(html: string, start: number): number {
  let j = start
  let quote = ''
  while (j < html.length) {
    const c = html[j]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '>') {
      return j
    }
    j++
  }
  return -1
}

function readTag(html: string, i: number): ParsedTag | null {
  if (html[i] !== '<') return null
  const next = html[i + 1]
  if (next === '/') {
    const end = html.indexOf('>', i)
    if (end < 0) return null
    const inner = html.slice(i + 2, end).trim()
    const name = (/^([A-Za-z][A-Za-z0-9-]*)/.exec(inner)?.[1] || '').toLowerCase()
    return { name, end: end + 1, closing: true, selfClosing: false }
  }
  if (!/[A-Za-z]/.test(next || '')) return null

  const closeIdx = findTagClose(html, i + 1)
  if (closeIdx < 0) return null
  const inner = html.slice(i + 1, closeIdx)
  const name = (/^([A-Za-z][A-Za-z0-9-]*)/.exec(inner)?.[1] || '').toLowerCase()
  const selfClosing = /\/\s*$/.test(inner) || VOID_TAGS.has(name)
  return { name, end: closeIdx + 1, closing: false, selfClosing }
}

function skipSpecialMarkup(s: string, i: number): number | null {
  if (s.startsWith('<!--', i)) {
    const end = s.indexOf('-->', i + 4)
    return end < 0 ? s.length : end + 3
  }
  if (s.startsWith('<!', i) || s.startsWith('<?', i)) {
    const end = s.indexOf('>', i)
    return end < 0 ? s.length : end + 1
  }
  return null
}

function findBlankLineBoundary(html: string, from: number): number {
  BLANK_LINE_RE.lastIndex = from
  const m = BLANK_LINE_RE.exec(html)
  return m ? m.index : html.length
}

export function scanHtmlBlock(html: string, offset: number): HtmlBlock | null {
  const s = String(html || '')
  if (s[offset] !== '<') return null
  const first = readTag(s, offset)
  if (!first || first.closing || !BLOCK_TAGS.has(first.name)) return null

  if (first.selfClosing) {
    return { raw: s.slice(offset, first.end), start: offset, end: first.end, closed: true }
  }

  let depth = 1
  let i = first.end
  while (i < s.length) {
    if (s[i] !== '<') {
      i++
      continue
    }
    const specialEnd = skipSpecialMarkup(s, i)
    if (specialEnd !== null) {
      i = specialEnd
      continue
    }
    const tag = readTag(s, i)
    if (!tag) {
      i++
      continue
    }
    if (tag.name === first.name) {
      if (tag.closing) depth--
      else if (!tag.selfClosing) depth++
    }
    i = tag.end
    if (depth === 0) return { raw: s.slice(offset, i), start: offset, end: i, closed: true }
  }

  const until = findBlankLineBoundary(s, first.end)
  return { raw: s.slice(offset, until), start: offset, end: until, closed: false }
}

export function findHtmlBlocks(html: string): HtmlBlock[] {
  const s = String(html || '')
  const out: HtmlBlock[] = []
  let i = 0
  while (i < s.length) {
    if (s[i] !== '<') {
      i++
      continue
    }
    const block = scanHtmlBlock(s, i)
    if (!block) {
      i++
      continue
    }
    out.push(block)
    i = block.end
  }
  return out
}

function isLineLeadingWhitespace(s: string, lineStart: number, pos: number): boolean {
  for (let k = lineStart; k < pos; k++) {
    const c = s[k]
    if (c !== ' ' && c !== '\t') return false
  }
  return true
}

function trackTagStack(stack: string[], tagText: string): void {
  const m = /^<(\/?)([A-Za-z][A-Za-z0-9-]*)/.exec(tagText)
  if (!m) return
  const name = m[2].toLowerCase()
  if (m[1] === '/') {
    const at = stack.lastIndexOf(name)
    if (at >= 0) stack.length = at
    return
  }
  if (/\/\s*>$/.test(tagText) || VOID_TAGS.has(name)) return
  stack.push(name)
}

function currentRawContainer(stack: readonly string[]): string | null {
  for (let k = stack.length - 1; k >= 0; k--) {
    if (RAW_TEXT_CONTAINERS.has(stack[k])) return stack[k]
  }
  return null
}

export function splitHtmlStructure(raw: string): HtmlPiece[] {
  const s = String(raw || '')
  const out: HtmlPiece[] = []
  const stack: string[] = []
  let cursor = 0
  let i = 0
  let lineStart = 0
  let sawOpaque = false

  const flushText = (end: number) => {
    if (end <= cursor) return
    const container = currentRawContainer(stack)
    out.push({
      kind: 'text',
      value: s.slice(cursor, end),
      container,
      opaque: sawOpaque || container !== null,
    })
    sawOpaque = false
  }

  const pushStructure = (start: number, end: number) => {
    flushText(start)
    const tagText = s.slice(start, end)
    trackTagStack(stack, tagText)
    out.push({ kind: 'tag', value: tagText, container: null, opaque: false })
    cursor = end
  }

  while (i < s.length) {
    const c = s[i]
    if (c === '\n') {
      lineStart = i + 1
      i++
      continue
    }
    if (c !== '<') {
      i++
      continue
    }
    const specialEnd = skipSpecialMarkup(s, i)
    if (specialEnd !== null) {
      pushStructure(i, specialEnd)
      i = specialEnd
      continue
    }

    const tag = readTag(s, i)
    if (!tag) {
      i++
      continue
    }
    if (STRUCTURE_TAGS.has(tag.name) && isLineLeadingWhitespace(s, lineStart, i)) {
      pushStructure(i, tag.end)
    } else {
      if (!tag.closing && !tag.selfClosing && RAW_TEXT_CONTAINERS.has(tag.name)) sawOpaque = true
      trackTagStack(stack, s.slice(i, tag.end))
    }
    i = tag.end
  }

  flushText(s.length)
  return out
}
