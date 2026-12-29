import type { BoolRef, RenderSafetyPolicy } from './types'
import { normalizeRenderSafetyPolicy } from './utils'

const ORIGINAL_ALLOWED_TAGS = new Set([
  'DIV', 'SPAN', 'P', 'BR', 'PRE', 'CODE', 'EM', 'STRONG',
  'UL', 'OL', 'LI', 'BLOCKQUOTE', 'A', 'BUTTON', 'DETAILS', 'SUMMARY',
  'INPUT', 'LABEL', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD',
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR',
])

const BASELINE_ALLOWED_TAGS = new Set([
  ...ORIGINAL_ALLOWED_TAGS,
  'IMG', 'VIDEO', 'AUDIO', 'SOURCE', 'IFRAME', 'OBJECT', 'EMBED', 'STYLE',
])

const ORIGINAL_TAG_ATTRS: Record<string, ReadonlySet<string>> = {
  A: new Set(['href', 'target', 'rel', 'title']),
  BUTTON: new Set(['type', 'disabled', 'title']),
  INPUT: new Set(['type', 'value', 'checked', 'disabled', 'placeholder', 'title']),
  TD: new Set(['colspan', 'rowspan', 'title']),
  TH: new Set(['colspan', 'rowspan', 'title']),
  DETAILS: new Set(['open']),
}

const DOMPURIFY_BASELINE_CONFIG = {
  FORBID_TAGS: ['script'],
  ALLOW_DATA_ATTR: true,
  ADD_TAGS: [
    'button', 'details', 'summary', 'input', 'label', 'table', 'thead', 'tbody', 'tr', 'th', 'td',
    'img', 'video', 'audio', 'source', 'iframe', 'object', 'embed', 'style',
  ],
  ADD_ATTR: [
    'id', 'style', 'class', 'role', 'tabindex', 'colspan', 'rowspan', 'href', 'target', 'rel',
    'title', 'src', 'alt', 'controls', 'autoplay', 'muted', 'loop', 'playsinline', 'poster',
    'download', 'open', 'type', 'value', 'checked', 'disabled', 'placeholder', 'name', 'for',
    'width', 'height',
  ],
}

const DOMPURIFY_ORIGINAL_CONFIG = {
  FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed'],
  ALLOW_DATA_ATTR: true,
  ADD_TAGS: ['button', 'details', 'summary', 'input', 'label', 'table', 'thead', 'tbody', 'tr', 'th', 'td'],
  ADD_ATTR: ['id', 'style', 'class', 'role', 'tabindex', 'colspan', 'rowspan'],
}

function isSafeHref(href: unknown, mode: RenderSafetyPolicy): boolean {
  const s = String(href || '').trim().toLowerCase()
  if (mode === 'unsafe') return true
  if (mode === 'baseline') return !s.startsWith('javascript:')
  return s.startsWith('http://') || s.startsWith('https://') || s.startsWith('mailto:')
}

function isCommonSafeAttr(name: string): boolean {
  return (
    name === 'id' ||
    name === 'class' ||
    name === 'style' ||
    name.startsWith('data-') ||
    name.startsWith('aria-') ||
    name === 'role' ||
    name === 'tabindex'
  )
}

function isAllowedAttr(tag: string, name: string, mode: RenderSafetyPolicy): boolean {
  if (!name || name.startsWith('on')) return false
  if (mode === 'unsafe') return true
  if (mode === 'baseline') return true
  if (isCommonSafeAttr(name)) return true
  const tagAllowed = ORIGINAL_TAG_ATTRS[tag]
  return Boolean(tagAllowed?.has(name))
}

function isBlockedStyleValue(lower: string, raw: string, mode: RenderSafetyPolicy): boolean {
  if (raw.includes('<') || raw.includes('>')) return true
  if (lower.includes('expression(') || lower.includes('javascript:')) return true
  if (mode === 'original' && (lower.includes('@import') || lower.includes('url('))) return true
  return false
}

function sanitizeStyleValue(style: unknown, mode: RenderSafetyPolicy): string {
  const s = String(style || '')
  if (!s.trim()) return ''
  if (mode === 'unsafe') return s

  const out: string[] = []
  for (const part of s.split(';')) {
    const p = part.trim()
    const idx = p.indexOf(':')
    if (idx <= 0) continue
    const key = p.slice(0, idx).trim().toLowerCase()
    const value = p.slice(idx + 1).trim()
    if (!key || !value) continue
    if (isBlockedStyleValue(value.toLowerCase(), value, mode)) continue
    out.push(`${key}:${value}`)
  }
  return out.join(';')
}

function sanitizeAnchorElement(el: Element, mode: RenderSafetyPolicy): void {
  const href = el.getAttribute('href') || ''
  if (href && !isSafeHref(href, mode)) el.removeAttribute('href')
  const target = String(el.getAttribute('target') || '').toLowerCase()
  if (target && target !== '_blank') el.removeAttribute('target')
  if (target === '_blank') el.setAttribute('rel', 'noopener noreferrer')
}

function sanitizeElementAttributes(el: Element, tag: string, mode: RenderSafetyPolicy): void {
  for (const attr of Array.from(el.attributes || [])) {
    const name = String(attr.name || '').toLowerCase()
    if (!isAllowedAttr(tag, name, mode)) {
      el.removeAttribute(attr.name)
      continue
    }
    if (name === 'style') {
      const cleaned = sanitizeStyleValue(el.getAttribute('style') || '', mode)
      if (!cleaned) el.removeAttribute('style')
      else el.setAttribute('style', cleaned)
    }
  }

  if (tag === 'A') sanitizeAnchorElement(el, mode)
}

const FORBID_WITH_CONTENT_ORIGINAL = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED'])
const FORBID_WITH_CONTENT_BASELINE = new Set(['SCRIPT'])

const operationalDomPurifyCache = new WeakMap<object, boolean>()

function isDomPurifyOperational(domPurify: any): boolean {
  if (!domPurify || typeof domPurify !== 'object' || typeof domPurify.sanitize !== 'function') {
    return false
  }
  const cached = operationalDomPurifyCache.get(domPurify)
  if (cached !== undefined) return cached
  let ok = false
  try {
    // 校验当前 DOM 宿主与 DOMPurify 的原型实现兼容（规避轻量 DOM 环境中 Node.prototype.nodeName 差异导致误删正常标签或漏删 script）
    const htmlProbe = String(
      domPurify.sanitize('<div><script>1</script></div>', DOMPURIFY_ORIGINAL_CONFIG),
    )
    const svgProbe = String(
      domPurify.sanitize('<svg><script>1</script><rect/></svg>', {
        USE_PROFILES: { svg: true, svgFilters: true },
      }),
    )
    ok = htmlProbe === '<div></div>' && svgProbe.includes('<svg') && !svgProbe.includes('<script')
  } catch {
    ok = false
  }
  operationalDomPurifyCache.set(domPurify, ok)
  return ok
}

function sanitizeWithTemplate(raw: string, mode: RenderSafetyPolicy): string {
  const tpl = document.createElement('template')
  tpl.innerHTML = raw
  const allowedTags = mode === 'baseline' ? BASELINE_ALLOWED_TAGS : ORIGINAL_ALLOWED_TAGS
  const dropTags = mode === 'baseline' ? FORBID_WITH_CONTENT_BASELINE : FORBID_WITH_CONTENT_ORIGINAL
  const walker = document.createTreeWalker(tpl.content, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT, null)
  const toRemove: Node[] = []
  const toUnwrap: Element[] = []

  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node.nodeType === Node.COMMENT_NODE) {
      toRemove.push(node)
      continue
    }
    const el = node as Element
    const tag = String(el.tagName || '').toUpperCase()
    if (dropTags.has(tag)) {
      toRemove.push(el)
      continue
    }
    if (!allowedTags.has(tag)) {
      toUnwrap.push(el)
      continue
    }
    sanitizeElementAttributes(el, tag, mode)
  }

  for (const n of toRemove) n.parentNode?.removeChild(n)
  for (const el of toUnwrap) {
    if (el.parentNode) el.replaceWith(document.createTextNode(el.textContent || ''))
  }
  return tpl.innerHTML
}

export function createHtmlSanitizer(domPurifyHooked: BoolRef) {
  let activeHookMode: RenderSafetyPolicy = 'original'

  function ensureDomPurifyHook(domPurify: any): void {
    if (domPurifyHooked.value || typeof domPurify.addHook !== 'function') return
    domPurifyHooked.value = true
    domPurify.addHook('uponSanitizeAttribute', (_node: unknown, data: any) => {
      try {
        const name = String(data?.attrName || '').toLowerCase()
        if (name.startsWith('on')) data.keepAttr = false
        if (name === 'href' && data.attrValue && !isSafeHref(data.attrValue, activeHookMode)) {
          data.keepAttr = false
        }
        if (name === 'style') {
          const cleaned = sanitizeStyleValue(String(data.attrValue || ''), activeHookMode)
          if (!cleaned) data.keepAttr = false
          else data.attrValue = cleaned
        }
      } catch {
        // 属性钩子解析异常时不中断 DOMPurify 默认清洗流程
      }
    })
  }

  function sanitizeHtml(html: unknown, policy?: RenderSafetyPolicy): string {
    const raw = String(html || '')
    const mode = normalizeRenderSafetyPolicy(policy)
    if (mode === 'unsafe') return raw

    const domPurify = (window as any).DOMPurify
    if (isDomPurifyOperational(domPurify)) {
      try {
        activeHookMode = mode
        ensureDomPurifyHook(domPurify)
        const config = mode === 'baseline' ? DOMPURIFY_BASELINE_CONFIG : DOMPURIFY_ORIGINAL_CONFIG
        return String(domPurify.sanitize(raw, config))
      } catch {
        // DOMPurify 异常时回落到内置白名单模板清洗器
      }
    }

    return sanitizeWithTemplate(raw, mode)
  }

  return { sanitizeHtml }
}

function stripDangerousSvgMarkup(raw: string): string {
  return raw
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z0-9_-]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*("\s*javascript:[^"]*"|'\s*javascript:[^']*'|\s*javascript:[^\s>]+)/gi, '')
}

export function sanitizeSvg(svg: unknown, policy?: RenderSafetyPolicy): string {
  const raw = String(svg || '')
  if (!raw) return ''
  const mode = normalizeRenderSafetyPolicy(policy)
  if (mode === 'unsafe') return raw
  if (mode === 'baseline') return stripDangerousSvgMarkup(raw)
  const domPurify = (window as any).DOMPurify
  if (isDomPurifyOperational(domPurify)) {
    try {
      return String(domPurify.sanitize(raw, { USE_PROFILES: { svg: true, svgFilters: true } }))
    } catch {
      // DOMPurify SVG 清洗不可用时回退内置危险脚本与事件属性剔除
    }
  }
  return stripDangerousSvgMarkup(raw)
}
