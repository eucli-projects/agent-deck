import * as React from 'react'
import { Box, IconButton, Typography } from '@mui/material'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import CloseIcon from '@mui/icons-material/Close'
import { DependableDialog } from '../components/DependableOverlay'
import { IMAGE_VIEWER_ZOOM_MAX } from '../utils/numbers'
import { useEvent } from '../utils/useEvent'
import { isPointerInsideContent, usePanZoomStage } from './usePanZoomStage'

export type ImageViewerItem = {
  src: string
  alt?: string
}

export type ImageDialogProps = {
  open: boolean
  items: readonly ImageViewerItem[]
  index: number
  initialScale?: number
  onClose: () => void
  onIndexChange?: (nextIndex: number) => void
}

const FLOATING_BUTTON_SX = {
  bgcolor: 'var(--deck-toast-bg)',
  color: 'var(--deck-toast-text)',
  border: '1px solid var(--deck-toast-border)',
  '&:hover': { bgcolor: 'var(--deck-toast-bg)', filter: 'brightness(1.12)' },
} as const

// 自由缩放拖拽看图弹窗：纯 props 驱动，滚轮锚点缩放 + 拖拽平移 + 点击空白关闭 + 多图切换。
export const ImageDialog = React.memo(
  function ImageDialog(props: ImageDialogProps) {
    const { open, items, index, initialScale = 1, onClose, onIndexChange } = props
    const len = items.length
    const safeIdx = len ? Math.max(0, Math.min(len - 1, Math.floor(Number(index) || 0))) : 0
    const current = len ? items[safeIdx] : null
    const src = String(current?.src || '')
    const alt = String(current?.alt || '图片')

    const {
      setStageRef,
      stageElRef,
      contentSize,
      setContentSize,
      offset,
      effectiveScale,
      dragMovedRef,
      onStageMouseDown,
    } = usePanZoomStage({
      active: open,
      contentKey: src,
      initialZoom: initialScale,
      maxZoom: IMAGE_VIEWER_ZOOM_MAX,
    })

    React.useEffect(() => {
      if (!open || !src) {
        setContentSize({ w: 0, h: 0 })
        return
      }
      let alive = true
      const img = new Image()
      img.onload = () => {
        if (!alive) return
        setContentSize({ w: Number(img.naturalWidth || 0), h: Number(img.naturalHeight || 0) })
      }
      img.onerror = () => {
        if (!alive) return
        setContentSize({ w: 0, h: 0 })
      }
      img.src = src
      return () => {
        alive = false
      }
    }, [open, src, setContentSize])

    const onStageClick = useEvent((e: React.MouseEvent) => {
      if (!open || !src) return
      if (!(e.target instanceof Element) || e.target.closest('button,[role="button"]')) return
      if (dragMovedRef.current) return
      const inside = isPointerInsideContent({
        stageEl: stageElRef.current,
        clientX: e.clientX,
        clientY: e.clientY,
        offset,
        contentSize,
        effectiveScale,
      })
      if (!inside) onClose()
    })

    const step = (delta: number) => {
      if (len <= 1 || !onIndexChange) return
      onIndexChange((safeIdx + delta + len) % len)
    }

    return (
      <DependableDialog
        open={open}
        onClose={onClose}
        fullScreen
        slotProps={{ paper: { sx: { bgcolor: 'transparent', boxShadow: 'none' } } }}
      >
        <Box sx={{ position: 'relative', width: '100vw', height: '100vh', bgcolor: 'var(--deck-overlay-backdrop)' }}>
          <Box
            ref={setStageRef}
            onMouseDown={onStageMouseDown}
            onClick={onStageClick}
            sx={{
              position: 'absolute',
              inset: 0,
              overflow: 'hidden',
              cursor: src ? 'grab' : 'default',
              touchAction: 'none',
            }}
          >
            {src ? (
              <Box sx={{ transform: `translate(${offset.x}px,${offset.y}px)`, display: 'inline-block' }}>
                <Box sx={{ transformOrigin: '0 0', transform: `scale(${effectiveScale})`, display: 'inline-block' }}>
                  <Box
                    component="img"
                    src={src}
                    alt={alt}
                    draggable={false}
                    sx={{
                      display: 'block',
                      width: contentSize.w ? `${contentSize.w}px` : 'auto',
                      height: contentSize.h ? `${contentSize.h}px` : 'auto',
                      userSelect: 'none',
                      pointerEvents: 'none',
                    }}
                  />
                </Box>
              </Box>
            ) : (
              <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Typography sx={{ color: 'var(--deck-toast-text)' }}>无可预览的图片</Typography>
              </Box>
            )}
          </Box>

          <IconButton
            aria-label="关闭"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              onClose()
            }}
            sx={{ position: 'absolute', right: 14, top: 12, ...FLOATING_BUTTON_SX }}
          >
            <CloseIcon />
          </IconButton>

          <IconButton
            aria-label="上一张"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              step(-1)
            }}
            disabled={len <= 1 || !onIndexChange}
            sx={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', ...FLOATING_BUTTON_SX }}
          >
            <ChevronLeftIcon />
          </IconButton>

          <IconButton
            aria-label="下一张"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              step(1)
            }}
            disabled={len <= 1 || !onIndexChange}
            sx={{ position: 'absolute', right: 16, top: '50%', transform: 'translateY(-50%)', ...FLOATING_BUTTON_SX }}
          >
            <ChevronRightIcon />
          </IconButton>
        </Box>
      </DependableDialog>
    )
  },
  (prev, next) => !prev.open && !next.open,
)
