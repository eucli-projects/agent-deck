import { copyTextToClipboard } from './copy'
import type { RenderCapabilities } from './types'

function extractMathCopyTarget(eventTarget: EventTarget | null): { tex: string; isBlock: boolean } | null {
  if (!(eventTarget instanceof Element)) return null
  const btn = eventTarget.closest('.fw-math-copy')
  if (!(btn instanceof HTMLElement)) return null
  const host = btn.closest('.fw-math-host')
  if (!(host instanceof HTMLElement)) return null
  const tex = String(host.getAttribute('data-tex') || '').trim()
  if (!tex) return null
  return { tex, isBlock: host.classList.contains('math-block') }
}

function ensureMathCopyHandlerOnce(root: unknown, capabilities: RenderCapabilities) {
  if (!(root instanceof HTMLElement)) return
  if (root.dataset.fwMathCopyBound === '1') return
  root.dataset.fwMathCopyBound = '1'

  root.addEventListener('click', (e) => {
    const info = extractMathCopyTarget(e.target)
    if (!info) return

    e.preventDefault()
    e.stopPropagation()

    const copyText = info.isBlock ? `$$\n${info.tex}\n$$` : `$${info.tex}$`
    void copyTextToClipboard(copyText, capabilities.copyText)
      .then((ok) => {
        if (ok) capabilities.showToast?.('已复制公式', 'success')
        else capabilities.showToast?.('复制公式失败', 'error')
      })
      .catch(() => {
        capabilities.showToast?.('复制公式失败', 'error')
      })
  })
}

export function decorateMathHost(node: unknown) {
  if (!(node instanceof HTMLElement)) return
  if (node.getAttribute('data-fw-math') === '1') return
  node.setAttribute('data-fw-math', '1')
  node.classList.add('fw-math-host')

  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'fw-math-copy'
  btn.setAttribute('aria-label', '复制 LaTeX 公式')
  btn.textContent = '⧉'
  node.appendChild(btn)
}

export function ensureMathCopyHandler(root: unknown, capabilities: RenderCapabilities) {
  ensureMathCopyHandlerOnce(root, capabilities)
}

export function enhanceMathCopyButtons(root: unknown, capabilities: RenderCapabilities) {
  if (!(root instanceof HTMLElement)) return
  const nodes = Array.from(root.querySelectorAll?.('.math-block[data-tex], .math-inline[data-tex]') || [])
  for (const n of nodes) decorateMathHost(n)
  ensureMathCopyHandlerOnce(root, capabilities)
}
