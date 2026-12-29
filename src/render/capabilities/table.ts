import { scheduleTimeoutTask } from '../../ui/scheduling/frameBudget'
import type { RenderCapability } from '../contract'
import { copyTextToClipboard } from '../copy'
import { ICON_COPY, ICON_FAIL, ICON_IMAGE, ICON_OK } from '../icons'
import { mountHorizontalScrollbar } from '../scrollbar'
import type { RenderCapabilities } from '../types'

// ============================================================================
// 表格能力：给 Markdown / HTML 表格挂上「复制图像 / 复制源码」工具条与横向滑块。
// DOM 结构固定为三层：
//   .fw-table-wrap    定位容器：工具条与滑块都挂在这里，不参与滚动
//   .fw-table-scroll  滚动层：唯一产生横向滚动的元素
//   table             内容：内联尺寸在装饰时归一
// ============================================================================

const WRAP_CLASS = 'fw-table-wrap'
const SCROLL_CLASS = 'fw-table-scroll'
const TOOLBAR_CLASS = 'fw-table-toolbar'
const ACTION_CLASS = 'fw-table-action'
const TABLE_BTN_RESET_MS = 1500
const TABLE_EXPORT_PAD_PX = 20
const TABLE_EXPORT_BG = '#ffffff'

const SIZE_STYLE_KEYS = new Set([
  'width',
  'min-width',
  'max-width',
  'table-layout',
  'display',
  'float',
  'margin',
  'margin-left',
  'margin-right',
  'box-sizing',
])

const SIZE_ATTRIBUTES = ['width', 'align']

function stripSizeDeclarations(el: Element) {
  for (const attr of SIZE_ATTRIBUTES) el.removeAttribute(attr)

  const raw = el.getAttribute('style')
  if (!raw) return

  const kept: string[] = []
  for (const part of raw.split(';')) {
    const decl = part.trim()
    const idx = decl.indexOf(':')
    if (idx <= 0) continue
    if (SIZE_STYLE_KEYS.has(decl.slice(0, idx).trim().toLowerCase())) continue
    kept.push(decl)
  }

  if (kept.length) el.setAttribute('style', kept.join('; '))
  else el.removeAttribute('style')
}

function normalizeTableSizing(table: HTMLTableElement) {
  stripSizeDeclarations(table)
  for (const el of Array.from(table.querySelectorAll('col, colgroup, th, td'))) {
    stripSizeDeclarations(el)
  }
}

function setActionState(btn: HTMLButtonElement, state: 'copy' | 'ok' | 'fail', act: 'image' | 'source') {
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
  btn.innerHTML = act === 'image' ? ICON_IMAGE : ICON_COPY
  btn.removeAttribute('data-state')
  const label = act === 'image' ? '复制表格图像' : '复制表格源码'
  btn.setAttribute('title', label)
  btn.setAttribute('aria-label', label)
}

function buildToolbar(): HTMLDivElement {
  const toolbar = document.createElement('div')
  toolbar.className = TOOLBAR_CLASS

  const imageBtn = document.createElement('button')
  imageBtn.type = 'button'
  imageBtn.className = ACTION_CLASS
  imageBtn.setAttribute('data-act', 'copy-table-image')
  setActionState(imageBtn, 'copy', 'image')

  const sourceBtn = document.createElement('button')
  sourceBtn.type = 'button'
  sourceBtn.className = ACTION_CLASS
  sourceBtn.setAttribute('data-act', 'copy-table-source')
  setActionState(sourceBtn, 'copy', 'source')

  toolbar.appendChild(imageBtn)
  toolbar.appendChild(sourceBtn)
  return toolbar
}

export function tableToMarkdown(table: HTMLTableElement): string {
  const rows = Array.from(table.querySelectorAll('tr'))
  if (!rows.length) return ''

  const cellsOf = (tr: Element) =>
    Array.from(tr.querySelectorAll('th,td')).map((cell) =>
      String(cell.textContent || '').trim().replace(/\n+/g, ' '),
    )

  const header = cellsOf(rows[0])
  if (!header.length) return ''

  const lines = [`| ${header.join(' | ')} |`, `|${header.map(() => ' --- ').join('|')}|`]
  for (let i = 1; i < rows.length; i++) {
    lines.push(`| ${cellsOf(rows[i]).join(' | ')} |`)
  }
  return lines.join('\n')
}

function collectDocumentCssText(): string {
  return Array.from(document.styleSheets)
    .map((sheet) => {
      try {
        return Array.from(sheet.cssRules || [])
          .map((rule) => rule.cssText)
          .join('\n')
      } catch {
        return ''
      }
    })
    .join('\n')
}

function buildTableExportSvg(table: HTMLTableElement, width: number, height: number): string {
  const clone = table.cloneNode(true) as HTMLTableElement
  clone.style.margin = '0'

  const holder = document.createElement('div')
  holder.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml')
  holder.style.cssText = `display:inline-block;background:${TABLE_EXPORT_BG};padding:${TABLE_EXPORT_PAD_PX}px;font-family:system-ui,"Microsoft YaHei",sans-serif`
  holder.appendChild(clone)

  const cssText = collectDocumentCssText()
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<foreignObject width="100%" height="100%">` +
    `<div xmlns="http://www.w3.org/1999/xhtml"><style>${cssText}</style>${new XMLSerializer().serializeToString(holder)}</div>` +
    `</foreignObject></svg>`
  )
}

function rasterizeTableSvg(svg: string, width: number, height: number): Promise<{ blob: Blob; dataUrl: string }> {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)

  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = width * 2
      canvas.height = height * 2
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        URL.revokeObjectURL(url)
        reject(new Error('no canvas context'))
        return
      }
      ctx.scale(2, 2)
      ctx.fillStyle = TABLE_EXPORT_BG
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(img, 0, 0)
      const dataUrl = canvas.toDataURL('image/png')
      canvas.toBlob((out) => {
        URL.revokeObjectURL(url)
        if (out) resolve({ blob: out, dataUrl })
        else reject(new Error('toBlob failed'))
      }, 'image/png')
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('svg load failed'))
    }
    img.src = url
  })
}

async function copyTableImage(
  table: HTMLTableElement,
  capabilities: RenderCapabilities,
): Promise<boolean> {
  try {
    const rect = table.getBoundingClientRect()
    if (!rect.width || !rect.height) return false

    const w = Math.ceil(rect.width) + TABLE_EXPORT_PAD_PX * 2
    const h = Math.ceil(rect.height) + TABLE_EXPORT_PAD_PX * 2
    const svg = buildTableExportSvg(table, w, h)
    const { blob, dataUrl } = await rasterizeTableSvg(svg, w, h)

    if (typeof capabilities.copyImage === 'function') {
      await capabilities.copyImage(dataUrl)
      return true
    }
    if (!navigator?.clipboard?.write) return false
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return true
  } catch {
    return false
  }
}

function ensureTableHandlerOnce(host: HTMLElement, capabilities: RenderCapabilities) {
  if (host.getAttribute('data-fw-table-hook') === '1') return
  host.setAttribute('data-fw-table-hook', '1')

  host.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null
    const btn = target?.closest?.(`button.${ACTION_CLASS}`)
    if (!(btn instanceof HTMLButtonElement)) return

    const wrap = btn.closest(`.${WRAP_CLASS}`)
    const table = wrap?.querySelector('table')
    if (!(table instanceof HTMLTableElement)) return

    event.preventDefault()
    event.stopPropagation()

    const act = btn.getAttribute('data-act') === 'copy-table-image' ? 'image' : 'source'
    btn.disabled = true

    const task =
      act === 'image'
        ? copyTableImage(table, capabilities)
        : copyTextToClipboard(tableToMarkdown(table), capabilities.copyText)

    void Promise.resolve(task)
      .then((ok) => {
        setActionState(btn, ok ? 'ok' : 'fail', act)
        if (ok) capabilities.showToast?.(act === 'image' ? '已复制表格图像' : '已复制表格源码', 'success')
      })
      .catch(() => setActionState(btn, 'fail', act))
      .finally(() => {
        scheduleTimeoutTask(() => {
          if (!btn.isConnected) return
          setActionState(btn, 'copy', act)
          btn.disabled = false
        }, TABLE_BTN_RESET_MS)
      })
  })
}

export function createTableCapability(): RenderCapability {
  return {
    id: 'table',
    decorate(fragment) {
      for (const table of Array.from(fragment.querySelectorAll?.('table') || [])) {
        if (!(table instanceof HTMLTableElement)) continue
        if (table.closest(`.${WRAP_CLASS}`)) continue

        const wrap = document.createElement('div')
        wrap.className = WRAP_CLASS

        const scroller = document.createElement('div')
        scroller.className = SCROLL_CLASS

        normalizeTableSizing(table)
        table.replaceWith(wrap)
        scroller.appendChild(table)
        wrap.appendChild(scroller)
        wrap.appendChild(buildToolbar())
        mountHorizontalScrollbar({ hostEl: wrap, scrollEl: scroller })
      }
    },
    bind(host, ctx) {
      ensureTableHandlerOnce(host, ctx.capabilities)
    },
    permissions: ['copyText', 'copyImage', 'showToast'],
  }
}
