import * as React from 'react'
import { Box, IconButton, type SxProps, type Theme } from '@mui/material'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import { CustomScrollbarThumbs, useCustomScrollbar } from '../scroll/CustomScrollbar'
import { customScrollbarHiddenSx, customScrollbarRevealSx } from '../scroll/customScrollbars'
import { useStickToBottom } from '../scroll/useStickToBottom'
import { colorMixVar } from '../theme/deckMuiTheme'

export type CustomScrollAreaProps = {
  children: React.ReactNode
  axis?: 'both' | 'y'
  showThumbs?: boolean
  stickToBottom?: boolean
  backToBottom?: boolean
  backToBottomOffsetPx?: number
  scrollEnabled?: boolean
  hostSx?: SxProps<Theme>
  scrollSx?: SxProps<Theme>
  contentSx?: SxProps<Theme>
  className?: string
  onClick?: React.MouseEventHandler<HTMLDivElement>
  onScrollPositionChange?: (el: HTMLDivElement) => void
}

function sxList(value?: SxProps<Theme>) {
  if (!value) return []
  return Array.isArray(value) ? value : [value]
}

function buildHostSx(scrollEnabled: boolean, showThumbs: boolean, hostSx?: SxProps<Theme>): SxProps<Theme> {
  if (!scrollEnabled) return { minWidth: 0 }
  return [
    {
      position: 'relative',
      minWidth: 0,
      minHeight: 0,
      ...(showThumbs ? customScrollbarRevealSx : null),
    },
    ...sxList(hostSx),
  ]
}

function buildScrollSx(
  scrollEnabled: boolean,
  axis: 'both' | 'y',
  stickToBottom: boolean,
  scrollSx?: SxProps<Theme>,
): SxProps<Theme> {
  if (!scrollEnabled) return { minWidth: 0 }
  return [
    {
      minWidth: 0,
      minHeight: 0,
      overflowY: 'auto',
      overflowX: axis === 'y' ? 'hidden' : 'auto',
      ...(stickToBottom ? { overflowAnchor: 'none' } : null),
      ...customScrollbarHiddenSx,
    },
    ...sxList(scrollSx),
  ]
}

export const CustomScrollArea = React.forwardRef<HTMLDivElement, CustomScrollAreaProps>(
  function CustomScrollArea(props, forwardedRef) {
    const {
      children,
      axis = 'both',
      showThumbs = true,
      stickToBottom = false,
      backToBottom,
      backToBottomOffsetPx = 12,
      scrollEnabled = true,
      hostSx,
      scrollSx,
      contentSx,
      className,
      onClick,
      onScrollPositionChange,
    } = props
    const scrollRef = React.useRef<HTMLDivElement | null>(null)
    const contentRef = React.useRef<HTMLDivElement | null>(null)

    const { metrics, dragging, beginDrag } = useCustomScrollbar({
      scrollRef,
      contentRef,
      axis,
      enabled: scrollEnabled,
      onScrollPositionChange,
    })
    const { following, scrollToBottom } = useStickToBottom({
      scrollRef,
      contentRef,
      enabled: scrollEnabled && stickToBottom,
    })
    const showBackToBottom = scrollEnabled && Boolean(backToBottom) && stickToBottom && !following

    React.useImperativeHandle(forwardedRef, () => scrollRef.current as HTMLDivElement, [])

    return (
      <Box className={className} sx={buildHostSx(scrollEnabled, showThumbs, hostSx)}>
        <Box
          ref={scrollRef}
          onClick={onClick}
          data-deck-scroll-viewport={scrollEnabled ? '1' : undefined}
          data-scrollbar="managed"
          sx={buildScrollSx(scrollEnabled, axis, stickToBottom, scrollSx)}
        >
          <Box ref={contentRef} sx={[{ minWidth: 0 }, ...sxList(contentSx)]}>
            {children}
          </Box>
        </Box>

        {scrollEnabled && showThumbs ? (
          <CustomScrollbarThumbs metrics={metrics} dragging={dragging} onBeginDrag={beginDrag} />
        ) : null}

        {showBackToBottom ? (
          <IconButton
            size="small"
            aria-label="回到最新"
            onClick={scrollToBottom}
            sx={{
              position: 'absolute',
              right: 14,
              bottom: `${Math.max(12, backToBottomOffsetPx)}px`,
              zIndex: 13,
              width: 32,
              height: 32,
              bgcolor: 'var(--deck-accent)',
              color: 'var(--deck-text-on-accent)',
              opacity: 0.42,
              transition: 'opacity 140ms ease, box-shadow 140ms ease',
              boxShadow: `0 4px 12px ${colorMixVar('--deck-text', 12)}`,
              '&:hover, &:focus-visible': {
                opacity: 1,
                bgcolor: 'var(--deck-accent)',
                boxShadow: `0 8px 20px ${colorMixVar('--deck-text', 26)}`,
              },
            }}
          >
            <ArrowDownwardIcon sx={{ fontSize: 18 }} />
          </IconButton>
        ) : null}
      </Box>
    )
  },
)
