import { tokenizeFences } from './fences'
import type { BoolRef } from './types'
import { escapeHtml } from './utils'

function dedentHtmlLines(source: unknown): string {
  const t = String(source || '')
  // Markdown 中 4 空格缩进会被当作代码块；仅在非代码围栏区域把以 >=4 列缩进且紧跟 < 或 <!-- 的行压到 <4 列。
  return t.replace(/^([ \t]+)(?=<|<!--)/gm, (_m, ws) => {
    const w = String(ws || '')
    let cols = 0
    for (let i = 0; i < w.length; i++) {
      cols += w[i] === '\t' ? 4 - (cols % 4) : 1
    }
    if (cols < 4) return w
    return ' '.repeat(cols % 4)
  })
}

export function preprocessHtmlIndentation(source: unknown): string {
  const src = String(source || '').replace(/\r\n/g, '\n')
  const tokens = tokenizeFences(src)
  return tokens
    .map((t) => (t.kind === 'text' ? dedentHtmlLines(t.text) : t.raw))
    .join('')
}

export function createMarkdownRenderer(markedConfigured: BoolRef) {
  function renderMarkdownSource(source: unknown): string {
    const src = String(source || '')
    const w = window as any
    if (!w.marked || typeof w.marked.parse !== 'function') {
      return `<pre>${escapeHtml(src)}</pre>`
    }

    try {
      if (!markedConfigured.value) {
        markedConfigured.value = true
        w.marked.setOptions?.({ gfm: true, breaks: true })
      }
      return String(w.marked.parse(src))
    } catch {
      return `<pre>${escapeHtml(src)}</pre>`
    }
  }

  return { renderMarkdownSource }
}
