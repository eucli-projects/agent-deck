// 顶层块切分：把渲染输出（HTML 字符串）切成「顶层块」序列。
// 纯字符串扫描，不依赖 DOM，也不改变任何渲染语义。

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
])

function skipCommentOrDecl(s: string, i: number): number | null {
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

function scanStartTag(s: string, i: number): { tagEnd: number; selfClosing: boolean } {
  const n = s.length
  let j = i + 1
  let quote = ''
  while (j < n) {
    const c = s[j]
    if (quote) {
      if (c === quote) quote = ''
    } else if (c === '"' || c === "'") {
      quote = c
    } else if (c === '>') {
      break
    }
    j++
  }
  const tagEnd = j < n ? j + 1 : n
  const tagText = s.slice(i + 1, j)
  const nameMatch = /^([A-Za-z][A-Za-z0-9-]*)/.exec(tagText)
  const name = nameMatch ? nameMatch[1].toLowerCase() : ''
  const selfClosing = /\/\s*$/.test(tagText) || VOID_TAGS.has(name)
  return { tagEnd, selfClosing }
}

// splitTopLevelBlocks 把 HTML 切成顶层块。拼接所有块可还原原文。
export function splitTopLevelBlocks(html: string): string[] {
  const s = String(html || '')
  const n = s.length
  const blocks: string[] = []
  let depth = 0
  let segStart = 0
  let i = 0

  while (i < n) {
    if (s[i] !== '<') {
      i++
      continue
    }
    const skipped = skipCommentOrDecl(s, i)
    if (skipped !== null) {
      i = skipped
      continue
    }
    if (s[i + 1] === '/') {
      const end = s.indexOf('>', i)
      if (end < 0) break
      if (depth > 0) depth--
      i = end + 1
      if (depth === 0) {
        blocks.push(s.slice(segStart, i))
        segStart = i
      }
      continue
    }

    const { tagEnd, selfClosing } = scanStartTag(s, i)
    if (depth === 0) {
      if (i > segStart) blocks.push(s.slice(segStart, i))
      segStart = i
      if (selfClosing) {
        blocks.push(s.slice(segStart, tagEnd))
        segStart = tagEnd
      } else {
        depth++
      }
    } else if (!selfClosing) {
      depth++
    }
    i = tagEnd
  }

  if (segStart < n) blocks.push(s.slice(segStart, n))
  return blocks
}

export function commonBlockPrefix(a: string[], b: string[]): number {
  const limit = Math.min(a.length, b.length)
  let i = 0
  while (i < limit && a[i] === b[i]) i++
  return i
}
