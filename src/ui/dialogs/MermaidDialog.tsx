import * as React from 'react'
import { Box, Chip, IconButton, Tooltip, Typography } from '@mui/material'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import CloseIcon from '@mui/icons-material/Close'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import RestartAltIcon from '@mui/icons-material/RestartAlt'
import ZoomInIcon from '@mui/icons-material/ZoomIn'
import ZoomOutIcon from '@mui/icons-material/ZoomOut'
import { exportSvgElementToPngDataUrl, parseSvgSize } from '../../render/mermaidExport'
import { sanitizeSvg } from '../../render/sanitize'
import { DependableDialog } from '../components/DependableOverlay'
import { MERMAID_VIEWER_ZOOM_MAX } from '../utils/numbers'
import { useEvent } from '../utils/useEvent'
import { isPointerInsideContent, usePanZoomStage } from './usePanZoomStage'

export type MermaidViewerItem = {
  svg: string
  title?: string
}

export type MermaidDialogProps = {
  open: boolean
  items: readonly MermaidViewerItem[]
  index: number
  initialScale?: number
  onClose: () => void
  onIndexChange?: (nextIndex: number) => void
  onCopyImage?: (pngDataUrl: string) => Promise<void> | void
  onNotify?: (message: string, kind: 'success' | 'error') => void
}

const TOOLBAR_BUTTON_SX = {
  bgcolor: 'var(--deck-toast-bg)',
  color: 'var(--deck-toast-text)',
  border: '1px solid var(--deck-toast-border)',
  '&:hover': { bgcolor: 'var(--deck-toast-bg)', filter: 'brightness(1.12)' },
} as const

// Mermaid 图表放大查看与导出弹窗：纯 props 驱动，零外部业务控制器耦合、零额外 useEffect。
export const MermaidDialog = React.memo(
  function MermaidDialog(props: MermaidDialogProps) {
    const { open, items, index, initialScale = 1, onClose, onIndexChange, onCopyImage, onNotify } = props
    const len = items.length
    const safeIdx = len ? Math.max(0, Math.min(len - 1, Math.floor(Number(index) || 0))) : 0
    const rawSvg = len ? String(items[safeIdx]?.svg || '') : ''
    const svg = React.useMemo(() => (rawSvg ? sanitizeSvg(rawSvg, 'original') : ''), [rawSvg])

    const contentElRef = React.useRef<HTMLDivElement | null>(null)
    const parsedSvgSize = React.useMemo(() => (svg ? parseSvgSize(svg) : { w: 0, h: 0 }), [svg])

    const {
      setStageRef,
      stageElRef,
      contentSize,
      offset,
      effectiveScale,
      dragMovedRef,
      onStageMouseDown,
      zoomBy,
      reset,
    } = usePanZoomStage({
      active: open,
      contentKey: svg,
      initialZoom: initialScale,
      maxZoom: MERMAID_VIEWER_ZOOM_MAX,
      externalContentSize: parsedSvgSize,
    })

    const handleCopyImage = useEvent(async () => {
      if (!svg) return
      try {
        const liveSvg = contentElRef.current?.querySelector?.('svg') as SVGSVGElement | null
        if (!liveSvg) throw new Error('未找到已渲染的 Mermaid 图')
        const dataUrl = await exportSvgElementToPngDataUrl(liveSvg)
        if (typeof onCopyImage !== 'function') {
          throw new Error('未提供图像复制回调')
        }
        await onCopyImage(dataUrl)
        onNotify?.('已复制图片到剪贴板', 'success')
      } catch (e) {
        onNotify?.(`复制失败：${String((e as { message?: string })?.message || e || '未知错误')}`, 'error')
      }
    })

    const onStageClick = useEvent((e: React.MouseEvent) => {
      if (!open || !svg) return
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
        slotProps={{
          backdrop: { sx: { bgcolor: 'transparent' } },
          paper: { sx: { bgcolor: 'transparent', boxShadow: 'none' } },
        }}
      >
        <Box sx={{ position: 'relative', width: '100vw', height: '100vh', bgcolor: 'var(--deck-surface)' }}>
          <Box
            ref={setStageRef}
            onMouseDown={onStageMouseDown}
            onClick={onStageClick}
            sx={{
              position: 'absolute',
              inset: 0,
              overflow: 'hidden',
              cursor: svg ? 'grab' : 'default',
              touchAction: 'none',
            }}
          >
            {svg ? (
              <Box sx={{ transform: `translate(${offset.x}px,${offset.y}px)`, display: 'inline-block' }}>
                <Box
                  sx={{
                    transformOrigin: '0 0',
                    transform: `scale(${effectiveScale})`,
                    display: 'inline-block',
                    pointerEvents: 'none',
                    userSelect: 'none',
                  }}
                >
                  <Box ref={contentElRef} sx={{ display: 'block' }} dangerouslySetInnerHTML={{ __html: svg }} />
                </Box>
              </Box>
            ) : (
              <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Typography color="text.secondary">无可预览的 Mermaid</Typography>
              </Box>
            )}
          </Box>

          <Chip
            size="small"
            label={len ? `${safeIdx + 1}/${len}` : '0/0'}
            sx={{ position: 'absolute', left: 12, top: 12, ...TOOLBAR_BUTTON_SX }}
          />

          <Box sx={{ position: 'absolute', right: 12, top: 10, display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <Tooltip title="缩小">
              <IconButton
                aria-label="缩小"
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  zoomBy(1 / 1.12)
                }}
                sx={TOOLBAR_BUTTON_SX}
              >
                <ZoomOutIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title="放大">
              <IconButton
                aria-label="放大"
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  zoomBy(1.12)
                }}
                sx={TOOLBAR_BUTTON_SX}
              >
                <ZoomInIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title="重置">
              <IconButton
                aria-label="重置"
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  reset()
                }}
                sx={TOOLBAR_BUTTON_SX}
              >
                <RestartAltIcon />
              </IconButton>
            </Tooltip>
            <Tooltip title="复制图片">
              <span>
                <IconButton
                  aria-label="复制图片"
                  onClick={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    void handleCopyImage()
                  }}
                  disabled={!svg || !onCopyImage}
                  sx={TOOLBAR_BUTTON_SX}
                >
                  <ContentCopyIcon />
                </IconButton>
              </span>
            </Tooltip>
            <IconButton
              aria-label="关闭"
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                onClose()
              }}
              sx={TOOLBAR_BUTTON_SX}
            >
              <CloseIcon />
            </IconButton>
          </Box>

          <IconButton
            aria-label="上一张"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              step(-1)
            }}
            disabled={len <= 1 || !onIndexChange}
            sx={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', ...TOOLBAR_BUTTON_SX }}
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
            sx={{ position: 'absolute', right: 16, top: '50%', transform: 'translateY(-50%)', ...TOOLBAR_BUTTON_SX }}
          >
            <ChevronRightIcon />
          </IconButton>
        </Box>
      </DependableDialog>
    )
  },
  (prev, next) => !prev.open && !next.open,
)
