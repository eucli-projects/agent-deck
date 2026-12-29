import type { RenderCapability } from '../contract'
import { ensureImageViewerHandlerOnce, markPreviewImages } from '../refImages'

// 图片能力：负责预览图片标记、受管图片异步解析与点击打开看图弹窗委托。
export function createImageCapability(deps: {
  refImages: { hydrateRefImages: (root: unknown) => void }
}): RenderCapability {
  const { refImages } = deps
  return {
    id: 'image',
    decorate(fragment) {
      markPreviewImages(fragment)
      refImages.hydrateRefImages(fragment)
    },
    bind(host, ctx) {
      ensureImageViewerHandlerOnce(host, ctx.capabilities)
    },
    permissions: ['resolveImageUrl', 'openImageViewer'],
  }
}
