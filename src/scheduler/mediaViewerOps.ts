// 图片与 Mermaid 全屏弹窗状态操作器（从 DeckStore 解耦出的独立视图状态模块）。

import type { ImageViewerItem } from '../ui/dialogs/ImageDialog'
import type { MermaidViewerItem } from '../ui/dialogs/MermaidDialog'
import type { DeckStoreSnapshot } from './storeTypes'

export type MediaViewerController = {
  openImageViewer: (items: readonly ImageViewerItem[], index: number) => void
  closeImageViewer: () => void
  setImageViewerIndex: (index: number) => void
  openMermaidViewer: (items: readonly MermaidViewerItem[], index: number) => void
  openMermaidFromBlock: (block: HTMLElement) => void
  closeMermaidViewer: () => void
  setMermaidViewerIndex: (index: number) => void
}

export function createMediaViewerOps(
  setState: (updater: (prev: DeckStoreSnapshot) => DeckStoreSnapshot) => void,
): MediaViewerController {
  const openMermaidViewer = (items: readonly MermaidViewerItem[], index: number): void => {
    if (items.length === 0) return
    setState((prev) => ({
      ...prev,
      mermaidViewer: {
        open: true,
        items: [...items],
        index: Math.max(0, Math.min(items.length - 1, index)),
      },
    }))
  }

  return {
    openImageViewer(items, index) {
      if (items.length === 0) return
      setState((prev) => ({
        ...prev,
        imageViewer: {
          open: true,
          items: [...items],
          index: Math.max(0, Math.min(items.length - 1, index)),
        },
      }))
    },
    closeImageViewer() {
      setState((prev) => ({ ...prev, imageViewer: { ...prev.imageViewer, open: false } }))
    },
    setImageViewerIndex(index) {
      setState((prev) => ({ ...prev, imageViewer: { ...prev.imageViewer, index } }))
    },
    openMermaidViewer,
    openMermaidFromBlock(block) {
      const svg = block.querySelector('svg')?.outerHTML || ''
      if (svg) openMermaidViewer([{ svg }], 0)
    },
    closeMermaidViewer() {
      setState((prev) => ({ ...prev, mermaidViewer: { ...prev.mermaidViewer, open: false } }))
    },
    setMermaidViewerIndex(index) {
      setState((prev) => ({ ...prev, mermaidViewer: { ...prev.mermaidViewer, index } }))
    },
  }
}
