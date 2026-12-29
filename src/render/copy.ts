import { scheduleTimeoutTask } from '../ui/scheduling/frameBudget'
import { ICON_COPY, ICON_FAIL, ICON_OK } from './icons'
import type { RenderCapabilities } from './types'

const COPY_FEEDBACK_RESET_MS = 1200

export function setCopyBtnState(btn: HTMLButtonElement, state: 'copy' | 'ok' | 'fail', label = '复制代码') {
  if (state === 'ok') {
    btn.innerHTML = ICON_OK
    btn.setAttribute('data-state', 'ok')
    btn.setAttribute('title', '已复制')
    btn.setAttribute('aria-label', '已复制')
    return
  }
  if (state === 'fail') {
    btn.innerHTML = ICON_FAIL
    btn.setAttribute('data-state', 'fail')
    btn.setAttribute('title', '复制失败')
    btn.setAttribute('aria-label', '复制失败')
    return
  }
  btn.innerHTML = ICON_COPY
  btn.removeAttribute('data-state')
  btn.setAttribute('title', label)
  btn.setAttribute('aria-label', label)
}

export async function copyTextToClipboard(
  text: string,
  copyTextOverride?: RenderCapabilities['copyText'],
): Promise<boolean> {
  const t = String(text || '')
  if (!t) return false

  if (typeof copyTextOverride === 'function') {
    try {
      return Boolean(await copyTextOverride(t))
    } catch {
      // 宿主复制失败时继续回退到浏览器剪贴板 API
    }
  }

  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(t)
      return true
    }
  } catch {
    // 剪贴板 API 不可用时回退到 execCommand 复制
  }

  try {
    const ta = document.createElement('textarea')
    ta.value = t
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    ta.style.top = '0'
    document.body.appendChild(ta)
    ta.select()
    ta.setSelectionRange(0, ta.value.length)
    const ok = document.execCommand('copy')
    ta.remove()
    return Boolean(ok)
  } catch {
    return false
  }
}

export function ensureCodeCopyHandlerOnce(root: HTMLElement, capabilities?: RenderCapabilities) {
  if (root.getAttribute('data-fw-copy-hook') === '1') return
  root.setAttribute('data-fw-copy-hook', '1')

  root.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null
    const btn = target?.closest?.('button[data-act="copy-code"]')
    if (!(btn instanceof HTMLButtonElement)) return

    const pre = btn.closest('pre')
    const code = pre?.querySelector?.('code')
    const text = code ? String(code.textContent || '') : ''
    if (!text) return

    btn.disabled = true
    void copyTextToClipboard(text, capabilities?.copyText)
      .then((ok) => {
        setCopyBtnState(btn, ok ? 'ok' : 'fail')
        if (ok) capabilities?.showToast?.('已复制代码', 'success')
      })
      .catch(() => {
        setCopyBtnState(btn, 'fail')
      })
      .finally(() => {
        scheduleTimeoutTask(() => {
          if (!btn.isConnected) return
          setCopyBtnState(btn, 'copy')
          btn.disabled = false
        }, COPY_FEEDBACK_RESET_MS)
      })
  })
}

export function decorateCodeBlocks(root: ParentNode) {
  const pres = Array.from(root.querySelectorAll?.('pre') || [])
  for (const pre of pres) {
    if (!(pre instanceof HTMLElement)) continue
    if (pre.getAttribute('data-fw-code') === '1') continue
    const code = pre.querySelector?.('code')
    if (!(code instanceof HTMLElement)) continue

    const cls = String(code.className || '')
    const isMermaid = cls.includes('language-mermaid') || cls.includes('lang-mermaid') || cls.includes('mermaid')
    if (isMermaid) continue

    pre.setAttribute('data-fw-code', '1')
    pre.classList.add('fw-code-block')

    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'fw-code-copy'
    btn.setAttribute('data-act', 'copy-code')
    setCopyBtnState(btn, 'copy')
    pre.appendChild(btn)
  }
}

export function enhanceCodeBlocks(root: unknown, capabilities?: RenderCapabilities) {
  if (!(root instanceof HTMLElement)) return
  ensureCodeCopyHandlerOnce(root, capabilities)
  decorateCodeBlocks(root)
}
