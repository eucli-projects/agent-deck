// 公式渲染备忘录：以（展示模式 + TeX）为键缓存 KaTeX 产出的 HTML。
// 已渲染公式的 DOM 复用由 domCommit 的前缀比对统一负责。
const MATH_HTML_CACHE_LIMIT = 500

function readKatex() {
  const katex = (window as any).katex
  return katex && typeof katex.renderToString === 'function' ? katex : null
}

function cacheKey(displayMode: boolean, tex: string): string {
  return `${displayMode ? 'block' : 'inline'}\n${tex}`
}

export function createMathRenderer() {
  const htmlCache = new Map<string, string>()

  function renderMathInto(host: HTMLElement, tex: string, displayMode: boolean) {
    const key = cacheKey(displayMode, tex)
    const cached = htmlCache.get(key)
    if (typeof cached === 'string') {
      host.innerHTML = cached
      return
    }

    const katex = readKatex()
    if (!katex) return
    try {
      const html = String(katex.renderToString(tex, { displayMode, throwOnError: false }))
      if (htmlCache.size >= MATH_HTML_CACHE_LIMIT) {
        const first = htmlCache.keys().next().value
        if (typeof first === 'string') htmlCache.delete(first)
      }
      htmlCache.set(key, html)
      host.innerHTML = html
    } catch {
      // 单个公式渲染失败时保留原文文本，不阻断整段消息渲染
    }
  }

  return { renderMathInto }
}
