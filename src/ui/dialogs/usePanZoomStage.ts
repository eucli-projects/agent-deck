import * as React from 'react'
import { cancelScheduledAnimationFrame, scheduleAnimationFrame } from '../scheduling/frameSlicedQueue'
import { clampOffset } from '../utils/clampOffset'
import { clampNum, MERMAID_VIEWER_ZOOM_MAX, VIEWER_ZOOM_MIN } from '../utils/numbers'
import { useEvent } from '../utils/useEvent'

export type StageSize = { w: number; h: number }

const FIT_PADDING_RATIO = 0.92
const DRAG_MOVE_THRESHOLD_PX = 3
const WHEEL_ZOOM_STEP = 1.12

function readStageInnerSize(el: HTMLElement): StageSize {
  let w = Number(el.clientWidth || 0)
  let h = Number(el.clientHeight || 0)
  try {
    const cs = window.getComputedStyle(el)
    const px = parseFloat(cs.paddingLeft || '0') + parseFloat(cs.paddingRight || '0')
    const py = parseFloat(cs.paddingTop || '0') + parseFloat(cs.paddingBottom || '0')
    w -= Number.isFinite(px) ? px : 0
    h -= Number.isFinite(py) ? py : 0
  } catch {
    // 样式读取失败时直接使用原始容器尺寸
  }
  return { w: Math.max(0, w), h: Math.max(0, h) }
}

function readStageLocalCoords(el: HTMLElement, clientX: number, clientY: number): { x: number; y: number } {
  try {
    const r = el.getBoundingClientRect()
    let x = Number(clientX || 0) - r.left
    let y = Number(clientY || 0) - r.top
    const cs = window.getComputedStyle(el)
    const pl = parseFloat(cs.paddingLeft || '0')
    const pt = parseFloat(cs.paddingTop || '0')
    x -= Number.isFinite(pl) ? pl : 0
    y -= Number.isFinite(pt) ? pt : 0
    return { x, y }
  } catch {
    return { x: 0, y: 0 }
  }
}

function computeFitScale(stage: StageSize, content: StageSize): number {
  if (!stage.w || !stage.h || !content.w || !content.h) return 1
  let s = Math.min(stage.w / content.w, stage.h / content.h)
  if (s < 1) s *= FIT_PADDING_RATIO
  s = Math.min(s, 1)
  return Number.isFinite(s) && s > 0 ? s : 1
}

export function isPointerInsideContent(params: {
  stageEl: HTMLElement | null
  clientX: number
  clientY: number
  offset: { x: number; y: number }
  contentSize: StageSize
  effectiveScale: number
}): boolean {
  const { stageEl, clientX, clientY, offset, contentSize, effectiveScale } = params
  if (!stageEl) return false
  let localX = 0
  let localY = 0
  try {
    const r = stageEl.getBoundingClientRect()
    localX = Number(clientX || 0) - r.left
    localY = Number(clientY || 0) - r.top
  } catch {
    return false
  }
  const w = Number(contentSize.w || 0) * effectiveScale
  const h = Number(contentSize.h || 0) * effectiveScale
  return w > 0 && h > 0 && localX >= offset.x && localX <= offset.x + w && localY >= offset.y && localY <= offset.y + h
}

// 通用内容舞台平移缩放钩子：滚轮以指针为锚点缩放，左键拖拽平移，切换内容自动居中适配。
export function usePanZoomStage(options: {
  active: boolean
  contentKey?: unknown
  initialZoom?: number
  minZoom?: number
  maxZoom?: number
  externalContentSize?: StageSize
}) {
  const { active, contentKey, externalContentSize } = options
  const minZoom = Number.isFinite(Number(options.minZoom)) ? Number(options.minZoom) : VIEWER_ZOOM_MIN
  const maxZoom = Number.isFinite(Number(options.maxZoom)) ? Number(options.maxZoom) : MERMAID_VIEWER_ZOOM_MAX
  const initialZoom = clampNum(Number(options.initialZoom ?? 1), minZoom, maxZoom)

  const stageElRef = React.useRef<HTMLDivElement | null>(null)
  const [stageEl, setStageEl] = React.useState<HTMLDivElement | null>(null)
  const setStageRef = React.useCallback((node: HTMLDivElement | null) => {
    stageElRef.current = node
    setStageEl(node)
  }, [])

  const dragRef = React.useRef<null | { x: number; y: number; sl: number; st: number }>(null)
  const dragMovedRef = React.useRef(false)
  const userInteractedRef = React.useRef(false)

  const [internalContentSize, setInternalContentSize] = React.useState<StageSize>({ w: 0, h: 0 })
  const contentSize = externalContentSize ?? internalContentSize
  const [fitScale, setFitScale] = React.useState(1)
  const [stageSize, setStageSize] = React.useState<StageSize>({ w: 0, h: 0 })
  const [offset, setOffset] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const offsetRef = React.useRef(offset)
  offsetRef.current = offset

  const [zoom, setZoom] = React.useState(initialZoom)
  const zoomRef = React.useRef(zoom)
  zoomRef.current = zoom

  const setZoomValue = useEvent((value: unknown) => {
    const z = clampNum(Number(value), minZoom, maxZoom)
    setZoom(z)
    zoomRef.current = z
  })

  React.useLayoutEffect(() => {
    if (!active) return
    userInteractedRef.current = false
    dragRef.current = null
    dragMovedRef.current = false
    setZoom(initialZoom)
    zoomRef.current = initialZoom
  }, [active, contentKey, initialZoom])

  React.useLayoutEffect(() => {
    if (!active || !stageEl) return

    const calcFit = () => {
      const nextStage = readStageInnerSize(stageEl)
      setStageSize(nextStage)
      setFitScale(computeFitScale(nextStage, contentSize))
    }

    calcFit()

    if (typeof ResizeObserver === 'undefined') {
      let cancelled = false
      let raf = 0
      let tries = 0
      const tick = () => {
        if (cancelled) return
        tries += 1
        calcFit()
        if (tries < 10) raf = scheduleAnimationFrame(tick)
      }
      raf = scheduleAnimationFrame(tick)
      return () => {
        cancelled = true
        cancelScheduledAnimationFrame(raf)
      }
    }

    const ro = new ResizeObserver(calcFit)
    ro.observe(stageEl)
    return () => ro.disconnect()
  }, [active, stageEl, contentSize.w, contentSize.h])

  React.useEffect(() => {
    if (!active) return

    const onMove = (e: MouseEvent) => {
      const d = dragRef.current
      if (!d) return
      e.preventDefault()
      const dx = Number(e.clientX || 0) - d.x
      const dy = Number(e.clientY || 0) - d.y
      if (!dragMovedRef.current && Math.abs(dx) + Math.abs(dy) > DRAG_MOVE_THRESHOLD_PX) {
        dragMovedRef.current = true
        userInteractedRef.current = true
      }
      setOffset(clampOffset({ x: d.sl + dx, y: d.st + dy }, stageSize, contentSize, fitScale, zoomRef.current))
    }
    const onUp = () => {
      dragRef.current = null
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', onUp)
    }
  }, [active, stageSize, contentSize, fitScale])

  const onStageMouseDown = useEvent((e: React.MouseEvent) => {
    if (e.button !== 0 || !stageElRef.current) return
    e.preventDefault()
    dragMovedRef.current = false
    dragRef.current = {
      x: Number(e.clientX || 0),
      y: Number(e.clientY || 0),
      sl: offsetRef.current.x,
      st: offsetRef.current.y,
    }
  })

  const safeFit = Number.isFinite(fitScale) && fitScale > 0 ? fitScale : 1
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
  const effectiveScale = safeFit * safeZoom

  const zoomAt = useEvent((localX: number, localY: number, nextZoom: number) => {
    const nz = clampNum(nextZoom, minZoom, maxZoom)
    const z0 = Number.isFinite(zoomRef.current) && zoomRef.current > 0 ? zoomRef.current : 1
    if (nz === z0) return
    userInteractedRef.current = true
    const ratio = nz / z0
    const cur = offsetRef.current
    const next = {
      x: Number(localX || 0) - ratio * (Number(localX || 0) - cur.x),
      y: Number(localY || 0) - ratio * (Number(localY || 0) - cur.y),
    }
    setOffset(clampOffset(next, stageSize, contentSize, safeFit, nz))
    setZoom(nz)
    zoomRef.current = nz
  })

  const zoomBy = useEvent((factor: number) => {
    zoomAt(stageSize.w / 2, stageSize.h / 2, zoomRef.current * factor)
  })

  const reset = useEvent(() => {
    userInteractedRef.current = false
    setZoom(1)
    zoomRef.current = 1
    if (!contentSize.w || !contentSize.h || !stageSize.w || !stageSize.h) {
      setOffset({ x: 0, y: 0 })
      return
    }
    const cx = Math.floor((stageSize.w - contentSize.w * safeFit) / 2)
    const cy = Math.floor((stageSize.h - contentSize.h * safeFit) / 2)
    setOffset(clampOffset({ x: cx, y: cy }, stageSize, contentSize, safeFit, 1))
  })

  React.useLayoutEffect(() => {
    if (!active || userInteractedRef.current) return
    if (!contentSize.w || !contentSize.h || !stageSize.w || !stageSize.h) return
    const cx = Math.floor((stageSize.w - contentSize.w * effectiveScale) / 2)
    const cy = Math.floor((stageSize.h - contentSize.h * effectiveScale) / 2)
    const next = clampOffset({ x: cx, y: cy }, stageSize, contentSize, safeFit, safeZoom)
    if (next.x === offsetRef.current.x && next.y === offsetRef.current.y) return
    setOffset(next)
  }, [active, stageSize, contentSize, effectiveScale, safeFit, safeZoom])

  React.useEffect(() => {
    if (!active || !stageEl) return

    const onWheel = (e: WheelEvent) => {
      if (!contentSize.w || !contentSize.h) return
      const dy = Number(e.deltaY || 0)
      if (!Number.isFinite(dy) || dy === 0) return

      e.preventDefault()
      e.stopPropagation()
      userInteractedRef.current = true

      const local = readStageLocalCoords(stageEl, e.clientX, e.clientY)
      const factor = dy < 0 ? WHEEL_ZOOM_STEP : 1 / WHEEL_ZOOM_STEP
      zoomAt(local.x, local.y, zoomRef.current * factor)
    }

    stageEl.addEventListener('wheel', onWheel, { passive: false })
    return () => stageEl.removeEventListener('wheel', onWheel)
  }, [active, stageEl, contentSize.w, contentSize.h, zoomAt])

  return {
    setStageRef,
    stageElRef,
    contentSize,
    setContentSize: setInternalContentSize,
    offset,
    effectiveScale,
    dragMovedRef,
    onStageMouseDown,
    zoomBy,
    reset,
    setZoomValue,
  }
}
