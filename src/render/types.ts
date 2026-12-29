export type BoolRef = { value: boolean }

export type RenderSafetyPolicy = 'original' | 'baseline' | 'unsafe'

export type RenderToastKind = 'info' | 'success' | 'warning' | 'error'

export type RenderImageViewerItem = {
  src: string
  alt?: string
}

export type RenderMermaidViewerItem = {
  svg: string
}

/**
 * agent-deck 富文本渲染引擎的自包含宿主能力契约。
 * 渲染层不直接耦合任何后端客户端或全局控制器，所有外部动作一律通过此接口单向注入。
 */
export type RenderCapabilities = {
  /** 复制纯文本到剪贴板；缺省时由渲染层自动回退浏览器剪贴板 API。 */
  copyText?: (text: string) => Promise<boolean> | boolean
  /** 复制 PNG dataUrl 图像到剪贴板（供 Mermaid / 表格图像复制使用）。 */
  copyImage?: (pngDataUrl: string) => Promise<void> | void
  /** 打开外部链接（缺省时保持浏览器默认行为）。 */
  openExternalLink?: (url: string) => Promise<void> | void
  /** 打开图片预览弹窗。 */
  openImageViewer?: (items: readonly RenderImageViewerItem[], index: number) => void
  /** 打开 Mermaid 图表预览弹窗。 */
  openMermaidViewer?: (items: readonly RenderMermaidViewerItem[], index: number) => void
  /** 将受管图片路径异步解析为可展示的 URL 或 dataUrl。 */
  resolveImageUrl?: (path: string) => Promise<string> | string
  /** 轻量状态提示。 */
  showToast?: (message: string, kind?: RenderToastKind) => void
}

export type DeckRenderHost = RenderCapabilities

export function createDefaultRenderCapabilities(
  overrides: Partial<RenderCapabilities> = {},
): RenderCapabilities {
  return { ...overrides }
}
