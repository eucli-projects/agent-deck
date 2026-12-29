import * as React from 'react'
import { Box } from '@mui/material'
import {
  EMPTY_SCROLL_METRICS,
  SCROLL_EDGE_GAP,
  SCROLL_THUMB_THICKNESS,
  computeThumbDragScroll,
  measureScrollMetrics,
  sameScrollMetrics,
  thumbTravelSize,
  type ScrollAxis,
  type ScrollMetrics,
} from '../../scrollbar/metrics'
import { cancelScheduledAnimationFrame, scheduleAnimationFrame } from '../scheduling/frameSlicedQueue'
import { colorMixVar } from '../theme/deckMuiTheme'
import { DECK_SCROLL_THUMB_ATTR } from './customScrollbars'

type DragState = {
  axis: ScrollAxis
  pointerId: number
  startPointer: number
  startScroll: number
  maxScroll: number
  maxThumbTravel: number
}

export type ScrollViewportBox = { top: number; left: number; width: number; height: number }

function sameViewport(a: ScrollViewportBox | null, b: ScrollViewportBox | null): boolean {
  if (!a || !b) return a === b
  return (
    Math.round(a.top) === Math.round(b.top) &&
    Math.round(a.left) === Math.round(b.left) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height)
  )
}

export function useCustomScrollbar(options: {
  scrollRef: React.RefObject<HTMLElement | null>
  contentRef?: React.RefObject<HTMLElement | null>
  containerRef?: React.RefObject<HTMLElement | null>
  axis?: 'both' | 'y'
  enabled?: boolean
  onScrollPositionChange?: (el: HTMLDivElement) => void
}) {
  const { scrollRef, contentRef, containerRef, axis = 'both', enabled = true, onScrollPositionChange } = options
  const dragRef = React.useRef<DragState | null>(null)
  const [dragging, setDragging] = React.useState(false)
  const [metrics, setMetrics] = React.useState<ScrollMetrics>(EMPTY_SCROLL_METRICS)
  const [viewport, setViewport] = React.useState<ScrollViewportBox | null>(null)

  const updateMetrics = React.useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const next = measureScrollMetrics({
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
      scrollWidth: el.scrollWidth,
      scrollHeight: el.scrollHeight,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
      allowX: axis === 'both',
      allowY: true,
    })
    setMetrics((current) => (sameScrollMetrics(current, next) ? current : next))

    const container = containerRef?.current
    if (container) {
      const containerRect = container.getBoundingClientRect()
      const elRect = el.getBoundingClientRect()
      const nextViewport: ScrollViewportBox = {
        top: elRect.top - containerRect.top,
        left: elRect.left - containerRect.left,
        width: elRect.width,
        height: elRect.height,
      }
      setViewport((current) => (sameViewport(current, nextViewport) ? current : nextViewport))
    }

    onScrollPositionChange?.(el as HTMLDivElement)
  }, [axis, onScrollPositionChange, scrollRef, containerRef])

  const measureFrameRef = React.useRef(0)
  const scheduleMeasure = React.useCallback(() => {
    if (measureFrameRef.current) return
    measureFrameRef.current = scheduleAnimationFrame(() => {
      measureFrameRef.current = 0
      updateMetrics()
    })
  }, [updateMetrics])

  React.useLayoutEffect(() => {
    if (!enabled) return
    const el = scrollRef.current
    if (!el) return
    const content = contentRef?.current

    updateMetrics()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleMeasure) : null
    observer?.observe(el)
    if (content) observer?.observe(content)
    el.addEventListener('scroll', scheduleMeasure, { passive: true })
    return () => {
      observer?.disconnect()
      el.removeEventListener('scroll', scheduleMeasure)
      if (measureFrameRef.current) {
        cancelScheduledAnimationFrame(measureFrameRef.current)
        measureFrameRef.current = 0
      }
    }
  }, [enabled, scheduleMeasure, updateMetrics, scrollRef, contentRef])

  const onPointerMove = React.useCallback(
    (event: PointerEvent) => {
      const drag = dragRef.current
      const el = scrollRef.current
      if (!drag || !el || event.pointerId !== drag.pointerId) return
      event.preventDefault()
      event.stopPropagation()
      const pointer = drag.axis === 'y' ? event.clientY : event.clientX
      const next = computeThumbDragScroll({
        startScroll: drag.startScroll,
        pointerDelta: pointer - drag.startPointer,
        maxScroll: drag.maxScroll,
        maxThumbTravel: drag.maxThumbTravel,
      })
      if (drag.axis === 'y') el.scrollTop = next
      else el.scrollLeft = next
      updateMetrics()
    },
    [scrollRef, updateMetrics],
  )

  const endDrag = React.useCallback(
    (event?: PointerEvent) => {
      const drag = dragRef.current
      if (!drag) return
      dragRef.current = null
      setDragging(false)
      if (event) {
        event.preventDefault()
        event.stopPropagation()
      }
      window.removeEventListener('pointermove', onPointerMove)
    },
    [onPointerMove],
  )

  const beginDrag = React.useCallback(
    (dragAxis: ScrollAxis, event: React.PointerEvent<HTMLDivElement>) => {
      const el = scrollRef.current
      if (!el) return
      event.preventDefault()
      event.stopPropagation()
      const maxScroll =
        dragAxis === 'y' ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth
      const maxThumbTravel = thumbTravelSize({
        trackSize: dragAxis === 'y' ? el.clientHeight : el.clientWidth,
        thumbSize: dragAxis === 'y' ? metrics.yHeight : metrics.xWidth,
        cornerReserve: metrics.cornerReserve,
      })
      dragRef.current = {
        axis: dragAxis,
        pointerId: event.pointerId,
        startPointer: dragAxis === 'y' ? event.clientY : event.clientX,
        startScroll: dragAxis === 'y' ? el.scrollTop : el.scrollLeft,
        maxScroll: Math.max(0, maxScroll),
        maxThumbTravel,
      }
      setDragging(true)
      window.addEventListener('pointermove', onPointerMove)
    },
    [scrollRef, metrics.cornerReserve, metrics.xWidth, metrics.yHeight, onPointerMove],
  )

  React.useEffect(() => {
    if (!dragging) return
    window.addEventListener('pointerup', endDrag)
    window.addEventListener('pointercancel', endDrag)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', endDrag)
      window.removeEventListener('pointercancel', endDrag)
    }
  }, [dragging, endDrag, onPointerMove])

  return { metrics, viewport, dragging, beginDrag, updateMetrics }
}

const thumbBaseSx = {
  position: 'absolute',
  zIndex: 3,
  borderRadius: 999,
  bgcolor: 'var(--deck-scrollbar-thumb)',
  boxShadow: `0 8px 18px ${colorMixVar('--deck-text', 16)}`,
  cursor: 'grab',
  touchAction: 'none',
  transition: 'background-color 120ms ease, opacity 120ms ease',
  '&:hover': { opacity: 0.85 },
  '&:active': { cursor: 'grabbing' },
} as const

export function CustomScrollbarThumbs(props: {
  metrics: ScrollMetrics
  dragging: boolean
  onBeginDrag: (axis: ScrollAxis, event: React.PointerEvent<HTMLDivElement>) => void
  viewport?: ScrollViewportBox | null
}) {
  const { metrics, dragging, onBeginDrag, viewport } = props
  if (!metrics.canY && !metrics.canX) return null
  const trackTop = viewport ? viewport.top : 0
  const trackLeft = viewport ? viewport.left : 0

  return (
    <Box sx={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 3 }}>
      {metrics.canY ? (
        <Box
          {...{ [DECK_SCROLL_THUMB_ATTR]: '1' }}
          role="scrollbar"
          aria-orientation="vertical"
          onPointerDown={(event) => onBeginDrag('y', event)}
          sx={{
            ...thumbBaseSx,
            pointerEvents: 'auto',
            top: trackTop + metrics.yTop,
            right: SCROLL_EDGE_GAP,
            width: SCROLL_THUMB_THICKNESS,
            height: metrics.yHeight,
            opacity: dragging ? 1 : 0.68,
          }}
        />
      ) : null}

      {metrics.canX ? (
        <Box
          {...{ [DECK_SCROLL_THUMB_ATTR]: '1' }}
          role="scrollbar"
          aria-orientation="horizontal"
          onPointerDown={(event) => onBeginDrag('x', event)}
          sx={{
            ...thumbBaseSx,
            pointerEvents: 'auto',
            left: trackLeft + metrics.xLeft,
            bottom: SCROLL_EDGE_GAP,
            width: metrics.xWidth,
            height: SCROLL_THUMB_THICKNESS,
            opacity: dragging ? 1 : 0.68,
          }}
        />
      ) : null}
    </Box>
  )
}
