import type { RenderCapabilities, RenderImageViewerItem } from './types'

export const REF_IMG_PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA='

export function markPreviewImages(root: unknown) {
  if (!(root instanceof HTMLElement) && !(root instanceof DocumentFragment)) return
  const imgs = Array.from(root.querySelectorAll?.('img') || [])
  for (const img of imgs) {
    if (!(img instanceof HTMLImageElement)) continue
    const src = String(img.getAttribute('src') || '').trim()
    if (!src) continue
    if (img.getAttribute('data-fw-img') === '1') continue
    img.setAttribute('data-fw-img', '1')
    try {
      img.style.cursor = 'zoom-in'
    } catch {
      // 兼容只读样式对象或轻量 DOM 实现
    }
  }
}

export function ensureImageViewerHandlerOnce(root: HTMLElement, capabilities: RenderCapabilities) {
  if (root.getAttribute('data-fw-img-viewer-hook') === '1') return
  root.setAttribute('data-fw-img-viewer-hook', '1')

  root.addEventListener('click', (event) => {
    if (typeof capabilities.openImageViewer !== 'function') return
    const target = event.target instanceof Element ? event.target : null
    const img = target?.closest?.('img[data-fw-img="1"]')
    if (!(img instanceof HTMLImageElement)) return
    const clickedSrc = String(img.getAttribute('src') || img.src || '').trim()
    if (!clickedSrc) return

    const allImgs = Array.from(root.querySelectorAll('img[data-fw-img="1"]')).filter(
      (node): node is HTMLImageElement => node instanceof HTMLImageElement && Boolean(node.getAttribute('src')),
    )
    const items: RenderImageViewerItem[] = allImgs.map((node) => ({
      src: String(node.getAttribute('src') || node.src || ''),
      alt: String(node.getAttribute('alt') || '图片'),
    }))
    const index = Math.max(0, allImgs.indexOf(img))
    capabilities.openImageViewer(items, index)
  })
}

export function createRefImageHydrator(
  refImgCache: Map<string, string>,
  refImgPending: Set<string>,
  capabilities: RenderCapabilities,
) {
  function hydrateRefImages(root: unknown) {
    if (!(root instanceof HTMLElement) && !(root instanceof DocumentFragment)) return
    const resolveImageUrl = capabilities.resolveImageUrl
    if (typeof resolveImageUrl !== 'function') return

    const els = Array.from(root.querySelectorAll?.('img[data-ref-img]') || [])
    const byPath = new Map<string, HTMLImageElement[]>()

    for (const el of els) {
      if (!(el instanceof HTMLImageElement)) continue
      const path = String(el.getAttribute('data-ref-img') || '').trim()
      if (!path) continue

      const cached = refImgCache.get(path)
      if (typeof cached === 'string' && cached) {
        el.src = cached
        continue
      }

      const list = byPath.get(path) || []
      list.push(el)
      byPath.set(path, list)
    }

    for (const [path, list] of byPath) {
      if (refImgPending.has(path)) continue
      refImgPending.add(path)
      void Promise.resolve()
        .then(() => resolveImageUrl(path))
        .then((resolved: unknown) => {
          const src = typeof resolved === 'string' ? resolved.trim() : ''
          if (src) refImgCache.set(path, src)
          for (const img of list) {
            if (!img.isConnected || !src) continue
            img.src = src
          }
        })
        .catch(() => {
          // 单张受管图片加载失败不阻断正文与其余图片
        })
        .finally(() => {
          refImgPending.delete(path)
        })
    }
  }

  return { hydrateRefImages }
}
