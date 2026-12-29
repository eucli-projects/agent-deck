import type { ClaimSink, RenderCapability, RenderContext } from '../contract'
import { decorateMathHost, ensureMathCopyHandler } from '../mathCopy'
import type { createMathRenderer } from '../mathRender'
import { escapeHtml } from '../utils'

type MathClaim = { tex: string; display: boolean }

const INLINE_MATH_GUARD = /[A-Za-z\\]|[_^]/

// 公式能力：认领 $...$ / $$...$$ / \(...\) / \[...\] 公式，产出公式宿主并挂复制按钮。
export function createMathCapability(deps: {
  mathRenderer: ReturnType<typeof createMathRenderer>
}): RenderCapability {
  const { mathRenderer } = deps
  return {
    id: 'math',
    claimText(text: string, _ctx: RenderContext, claim: ClaimSink): string {
      let s = String(text || '')
      const stash = (tex: string, display: boolean) => claim.push({ tex: String(tex || ''), display })

      s = s.replace(/\$\$\s*([\s\S]*?)\s*\$\$/g, (_m, tex) => stash(String(tex || '').trim(), true))
      s = s.replace(/\\\[\s*([\s\S]*?)\s*\\\]/g, (_m, tex) => stash(String(tex || '').trim(), true))
      s = s.replace(/\\\(\s*([\s\S]*?)\s*\\\)/g, (_m, tex) => stash(String(tex || '').trim(), false))
      s = s.replace(/\$([^$\n]+?)\$/g, (m, tex) => {
        const t = String(tex || '').trim()
        if (!t || !INLINE_MATH_GUARD.test(t)) return m
        return stash(t, false)
      })
      return s
    },
    placeholder(data: unknown): string {
      const it = data as MathClaim
      const tex = escapeHtml(String(it?.tex || ''))
      if (it?.display) return `<div class="math-block" data-tex="${tex}"></div>`
      return `<span class="math-inline" data-tex="${tex}"></span>`
    },
    decorate(fragment: DocumentFragment) {
      const katex = (window as any).katex
      if (!katex || typeof katex.renderToString !== 'function') return

      for (const b of Array.from(fragment.querySelectorAll?.('.math-block[data-tex]') || [])) {
        if (!(b instanceof HTMLElement)) continue
        mathRenderer.renderMathInto(b, b.getAttribute('data-tex') || '', true)
        decorateMathHost(b)
      }
      for (const s of Array.from(fragment.querySelectorAll?.('.math-inline[data-tex]') || [])) {
        if (!(s instanceof HTMLElement)) continue
        mathRenderer.renderMathInto(s, s.getAttribute('data-tex') || '', false)
        decorateMathHost(s)
      }
    },
    bind(host, ctx) {
      ensureMathCopyHandler(host, ctx.capabilities)
    },
    permissions: ['copyText', 'showToast'],
  }
}
