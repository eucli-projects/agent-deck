import { scheduleTimeoutTask } from '../ui/scheduling/frameBudget'
import { copyTextToClipboard, setCopyBtnState } from './copy'
import { ICON_COPY, ICON_FAIL, ICON_IMAGE, ICON_OK } from './icons'
import { exportSvgElementToPngDataUrl } from './mermaidExport'
import { sanitizeSvg } from './sanitize'
import type { BoolRef, RenderCapabilities, RenderMermaidViewerItem, RenderSafetyPolicy } from './types'
import { createRenderUid, escapeHtml, normalizeRenderSafetyPolicy } from './utils'

const MERMAID_SVG_CACHE_LIMIT = 50
const MERMAID_BTN_RESET_MS = 1200
const MERMAID_FONT_FAMILY =
  'system-ui,-apple-system,"Segoe UI","Microsoft YaHei","PingFang SC","Noto Sans CJK SC",Roboto,Arial,sans-serif'

function setMermaidImageCopyBtnState(btn: HTMLButtonElement, state: 'copy' | 'ok' | 'fail') {
  if (state === 'ok') {
    btn.innerHTML = ICON_OK
    btn.setAttribute('data-state', 'ok')
    btn.setAttribute('title', '已复制图片')
    btn.setAttribute('aria-label', '已复制图片')
    return
  }
  if (state === 'fail') {
    btn.innerHTML = ICON_FAIL
    btn.setAttribute('data-state', 'fail')
    btn.setAttribute('title', '复制图片失败')
    btn.setAttribute('aria-label', '复制图片失败')
    return
  }
  btn.innerHTML = ICON_IMAGE
  btn.removeAttribute('data-state')
  btn.setAttribute('title', '复制 Mermaid 图片')
  btn.setAttribute('aria-label', '复制 Mermaid 图片')
}

function formatMermaidSourceForCopy(src: string): string {
  const text = String(src || '').trim()
  return text ? `\`\`\`mermaid\n${text}\n\`\`\`` : ''
}

function resetCopyButtonLater(btn: HTMLButtonElement, reset: () => void) {
  scheduleTimeoutTask(() => {
    if (!btn.isConnected) return
    reset()
    btn.disabled = false
  }, MERMAID_BTN_RESET_MS)
}

function buildMermaidToolbar(): HTMLDivElement {
  const toolbar = document.createElement('div')
  toolbar.className = 'mermaid-block-toolbar'
  toolbar.setAttribute('aria-label', 'Mermaid 操作')
  toolbar.setAttribute('data-stop', '1')

  const imageBtn = document.createElement('button')
  imageBtn.type = 'button'
  imageBtn.className = 'mermaid-block-action mermaid-block-copy-image'
  imageBtn.setAttribute('data-act', 'copy-mermaid-image')
  setMermaidImageCopyBtnState(imageBtn, 'copy')

  const sourceBtn = document.createElement('button')
  sourceBtn.type = 'button'
  sourceBtn.className = 'mermaid-block-action mermaid-block-copy-source'
  sourceBtn.setAttribute('data-act', 'copy-mermaid-source')
  setCopyBtnState(sourceBtn, 'copy', '复制 Mermaid 源码')

  toolbar.appendChild(imageBtn)
  toolbar.appendChild(sourceBtn)
  return toolbar
}

function renderMermaidErrorBox(holder: HTMLElement, src: string, error: unknown): void {
  const errRaw = String((error as { message?: string })?.message || error || '').trim()
  const msg = escapeHtml(errRaw).trim()
  holder.removeAttribute('data-act')
  holder.removeAttribute('data-mermaid')
  holder.className = 'mermaid-error'
  holder.setAttribute('data-mermaid-error', '1')
  holder.innerHTML = `
    <div class="mermaid-error-box" role="alert">
      <button class="mermaid-error-copy" type="button" data-act="copy-mermaid-src" title="复制 Mermaid 源码" aria-label="复制 Mermaid 源码">${ICON_COPY}</button>
      <div class="mermaid-error-title">Mermaid 渲染失败</div>
      <div class="mermaid-error-msg">${msg || '未知错误'}</div>
      <pre class="mermaid-error-src" aria-hidden="true">${escapeHtml(src)}</pre>
      <pre class="mermaid-error-err" aria-hidden="true">${escapeHtml(errRaw)}</pre>
    </div>
  `
}

function collectPendingMermaidCodes(el: HTMLElement, roots?: Element[] | null): HTMLElement[] {
  const scopes: ParentNode[] =
    Array.isArray(roots) && roots.length
      ? roots.filter((root): root is HTMLElement => root instanceof HTMLElement)
      : [el]

  return scopes.flatMap((scope) =>
    Array.from(scope.querySelectorAll?.('pre[data-fw-mermaid-complete="1"]>code') || []).filter(
      (c): c is HTMLElement => {
        if (!(c instanceof HTMLElement)) return false
        const cls = String(c.className || '')
        return cls.includes('language-mermaid') || cls.includes('lang-mermaid') || cls.includes('mermaid')
      },
    ),
  )
}

function collectMermaidViewerItems(
  root: HTMLElement,
  clickedBlock: HTMLElement,
  policy: RenderSafetyPolicy,
): { items: RenderMermaidViewerItem[]; index: number } {
  const blocks = Array.from(root.querySelectorAll('.mermaid-block[data-mermaid="1"]')).filter(
    (b): b is HTMLElement => b instanceof HTMLElement,
  )
  const items: RenderMermaidViewerItem[] = blocks.map((block) => {
    const svgEl = block.querySelector('svg')
    const svg = svgEl ? sanitizeSvg(svgEl.outerHTML || '', policy) : ''
    return { svg }
  })
  const index = Math.max(0, blocks.indexOf(clickedBlock))
  return { items, index }
}

export function createMermaidSupport(opts: {
  mermaidInited: BoolRef
  mermaidSvgCache: Map<string, string>
  capabilities: RenderCapabilities
}) {
  const { mermaidInited, mermaidSvgCache, capabilities } = opts
  const renderedMermaidSources = new WeakMap<HTMLElement, string>()

  function enhanceRenderedMermaidBlock(holder: HTMLElement, src: string) {
    holder.classList.add('mermaid-block-ready')
    renderedMermaidSources.set(holder, src)
    holder.appendChild(buildMermaidToolbar())
  }

  function handleCopyImageClick(btn: HTMLButtonElement, block: HTMLElement) {
    const svgEl = block.querySelector('svg')
    if (!(svgEl instanceof SVGSVGElement)) return
    const copyImage = capabilities.copyImage
    if (typeof copyImage !== 'function') {
      setMermaidImageCopyBtnState(btn, 'fail')
      capabilities.showToast?.('当前宿主未提供图像复制能力', 'error')
      resetCopyButtonLater(btn, () => setMermaidImageCopyBtnState(btn, 'copy'))
      return
    }

    btn.disabled = true
    void exportSvgElementToPngDataUrl(svgEl)
      .then((dataUrl) => copyImage(dataUrl))
      .then(() => {
        setMermaidImageCopyBtnState(btn, 'ok')
        capabilities.showToast?.('已复制 Mermaid 图片', 'success')
      })
      .catch((err) => {
        setMermaidImageCopyBtnState(btn, 'fail')
        capabilities.showToast?.(`复制图片失败：${String(err?.message || err || '未知错误')}`, 'error')
      })
      .finally(() => {
        resetCopyButtonLater(btn, () => setMermaidImageCopyBtnState(btn, 'copy'))
      })
  }

  function handleCopySourceClick(btn: HTMLButtonElement, text: string) {
    if (!text.trim()) return
    btn.disabled = true
    void copyTextToClipboard(text, capabilities.copyText)
      .then((ok) => {
        setCopyBtnState(btn, ok ? 'ok' : 'fail', '复制 Mermaid 源码')
        if (ok) capabilities.showToast?.('已复制 Mermaid 源码', 'success')
      })
      .catch(() => {
        setCopyBtnState(btn, 'fail', '复制 Mermaid 源码')
      })
      .finally(() => {
        resetCopyButtonLater(btn, () => setCopyBtnState(btn, 'copy', '复制 Mermaid 源码'))
      })
  }

  function ensureMermaidErrorCopyHandlerOnce(root: HTMLElement) {
    if (root.getAttribute('data-fw-mmerr-copy-hook') === '1') return
    root.setAttribute('data-fw-mmerr-copy-hook', '1')

    root.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null
      const btn = target?.closest?.('button[data-act="copy-mermaid-src"]')
      if (!(btn instanceof HTMLButtonElement)) return
      const srcEl = btn.closest('.mermaid-error-box')?.querySelector?.('.mermaid-error-src')
      const text = formatMermaidSourceForCopy(srcEl ? String(srcEl.textContent || '') : '')
      handleCopySourceClick(btn, text)
    })
  }

  function ensureMermaidBlockCopyHandlerOnce(root: HTMLElement, policy: RenderSafetyPolicy = 'original') {
    if (root.getAttribute('data-fw-mm-copy-hook') === '1') return
    root.setAttribute('data-fw-mm-copy-hook', '1')

    root.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null
      if (!target) return

      const imageBtn = target.closest('button[data-act="copy-mermaid-image"]')
      const sourceBtn = target.closest('button[data-act="copy-mermaid-source"]')
      const actionBtn = imageBtn || sourceBtn
      if (actionBtn instanceof HTMLButtonElement) {
        e.preventDefault()
        e.stopPropagation()
        const block = actionBtn.closest('.mermaid-block[data-mermaid="1"]')
        if (!(block instanceof HTMLElement)) return
        if (imageBtn) handleCopyImageClick(actionBtn, block)
        else handleCopySourceClick(actionBtn, formatMermaidSourceForCopy(renderedMermaidSources.get(block) || ''))
        return
      }

      if (target.closest('[data-stop="1"]')) return
      const block = target.closest('.mermaid-block[data-mermaid="1"]')
      if (!(block instanceof HTMLElement) || typeof capabilities.openMermaidViewer !== 'function') return
      const { items, index } = collectMermaidViewerItems(root, block, policy)
      if (items.length) capabilities.openMermaidViewer(items, index)
    })
  }

  function initMermaidOnce() {
    const m = (window as any).mermaid
    if (mermaidInited.value || !m || !m.initialize) return
    try {
      mermaidInited.value = true
      m.initialize({
        startOnLoad: false,
        securityLevel: 'loose',
        theme: 'default',
        themeVariables: { fontFamily: MERMAID_FONT_FAMILY },
        flowchart: { htmlLabels: false },
        state: { htmlLabels: false },
        class: { htmlLabels: false },
      })
    } catch {
      // Mermaid 重复初始化在部分版本可能抛错，忽略并继续渲染
    }
  }

  function storeMermaidSvg(src: string, safeSvg: string): void {
    if (mermaidSvgCache.size >= MERMAID_SVG_CACHE_LIMIT) {
      const first = mermaidSvgCache.keys().next().value
      if (typeof first === 'string' && first) mermaidSvgCache.delete(first)
    }
    mermaidSvgCache.set(src, safeSvg)
  }

  function applyRenderedSvg(holder: HTMLElement, src: string, safeSvg: string): void {
    holder.innerHTML = safeSvg
    holder.setAttribute('data-mermaid', '1')
    holder.setAttribute('data-act', 'open-mermaid')
    enhanceRenderedMermaidBlock(holder, src)
  }

  function mountMermaidHolder(codeEl: HTMLElement): { holder: HTMLElement; src: string } | null {
    const pre = codeEl.closest('pre')
    if (!(pre instanceof HTMLElement)) return null
    if (pre.getAttribute('data-mermaid') === '1') return null
    if (pre.getAttribute('data-fw-mermaid-complete') !== '1') return null

    const src = String(codeEl.textContent || '').trim()
    pre.setAttribute('data-mermaid', '1')
    if (!src) return null

    const holder = document.createElement('div')
    holder.className = 'mermaid-block'
    holder.setAttribute('data-mermaid', '0')
    pre.replaceWith(holder)
    return { holder, src }
  }

  function bindMermaidFunctionsSafe(rendered: any, holder: HTMLElement): void {
    if (!rendered || typeof rendered.bindFunctions !== 'function') return
    try {
      rendered.bindFunctions(holder)
    } catch {
      // Mermaid 事件绑定为可选增强，失败不影响已生成的 SVG 展示
    }
  }

  async function renderSingleBlock(
    m: any,
    codeEl: HTMLElement,
    policy: RenderSafetyPolicy,
  ): Promise<void> {
    const mounted = mountMermaidHolder(codeEl)
    if (!mounted) return
    const { holder, src } = mounted

    const cached = mermaidSvgCache.get(src)
    if (typeof cached === 'string' && cached) {
      applyRenderedSvg(holder, src, cached)
      return
    }

    try {
      const rendered = await m.render(createRenderUid('mm'), src, holder)
      if (!holder.isConnected) return
      const svg = typeof rendered === 'string' ? rendered : String(rendered?.svg || '')
      const safe = sanitizeSvg(svg, policy)
      if (!safe) throw new Error('empty svg')
      storeMermaidSvg(src, safe)
      applyRenderedSvg(holder, src, safe)
      bindMermaidFunctionsSafe(rendered, holder)
    } catch (e) {
      if (!holder.isConnected) return
      renderMermaidErrorBox(holder, src, e)
    }
  }

  async function renderMermaidInto(el: unknown, policy?: RenderSafetyPolicy, roots?: Element[] | null) {
    if (!(el instanceof HTMLElement)) return
    const m = (window as any).mermaid
    if (!m || !m.render) return

    const codes = collectPendingMermaidCodes(el, roots)
    if (!codes.length) return

    initMermaidOnce()
    const renderPolicy = normalizeRenderSafetyPolicy(policy)
    for (const codeEl of codes) {
      await renderSingleBlock(m, codeEl, renderPolicy)
    }
  }

  return {
    initMermaidOnce,
    renderMermaidInto,
    ensureMermaidErrorCopyHandlerOnce,
    ensureMermaidBlockCopyHandlerOnce,
  }
}
