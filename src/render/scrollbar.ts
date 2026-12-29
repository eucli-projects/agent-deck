import {
  computeThumbDragScroll,
  measureScrollMetrics,
  thumbTravelSize,
} from '../scrollbar/metrics'
import {
  cancelScheduledAnimationFrame,
  scheduleAnimationFrame,
} from '../ui/scheduling/frameSlicedQueue'

// ============================================================================
// 渲染管道用的横向滑块（Markdown 表格裸 DOM）。
// 几何度量、拖拽换算全部复用 src/scrollbar/metrics.ts 单一事实源；
// 帧合并通过受控帧调度原语执行，零裸定时器。
// ============================================================================

const THUMB_CLASS = 'fw-dom-scroll-thumb'
const THUMB_ATTR = 'data-deck-scroll-thumb'
const SCROLLABLE_ATTR = 'data-fw-scrollable'
const DRAGGING_ATTR = 'data-dragging'
const VISIBLE_ATTR = 'data-visible'

export type DomScrollbarHandle = {
  refresh: () => void
  destroy: () => void
}

export function mountHorizontalScrollbar(options: {
  hostEl: HTMLElement
  scrollEl: HTMLElement
}): DomScrollbarHandle {
  const { hostEl, scrollEl } = options

  const thumb = document.createElement('div')
  thumb.className = THUMB_CLASS
  thumb.setAttribute(THUMB_ATTR, '1')
  thumb.setAttribute('role', 'scrollbar')
  thumb.setAttribute('aria-orientation', 'horizontal')
  hostEl.appendChild(thumb)

  let frame = 0

  const update = () => {
    const metrics = measureScrollMetrics({
      clientWidth: scrollEl.clientWidth,
      clientHeight: scrollEl.clientHeight,
      scrollWidth: scrollEl.scrollWidth,
      scrollHeight: scrollEl.scrollHeight,
      scrollLeft: scrollEl.scrollLeft,
      scrollTop: scrollEl.scrollTop,
      allowX: true,
      allowY: false,
    })
    hostEl.toggleAttribute(SCROLLABLE_ATTR, metrics.canX)
    thumb.toggleAttribute(VISIBLE_ATTR, metrics.canX)
    thumb.setAttribute('aria-hidden', metrics.canX ? 'false' : 'true')
    if (!metrics.canX) return
    thumb.style.width = `${Math.round(metrics.xWidth)}px`
    thumb.style.left = `${Math.round(metrics.xLeft)}px`
  }

  const refresh = () => {
    if (frame) return
    frame = scheduleAnimationFrame(() => {
      frame = 0
      if (!scrollEl.isConnected) {
        handle.destroy()
        return
      }
      update()
    })
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    const maxScroll = scrollEl.scrollWidth - scrollEl.clientWidth
    if (maxScroll <= 0) return

    event.preventDefault()
    event.stopPropagation()

    const startPointer = event.clientX
    const startScroll = scrollEl.scrollLeft
    const maxThumbTravel = thumbTravelSize({
      trackSize: scrollEl.clientWidth,
      thumbSize: thumb.offsetWidth,
    })

    thumb.setAttribute(DRAGGING_ATTR, '1')
    thumb.setPointerCapture(event.pointerId)

    const onMove = (move: PointerEvent) => {
      if (move.pointerId !== event.pointerId) return
      scrollEl.scrollLeft = computeThumbDragScroll({
        startScroll,
        pointerDelta: move.clientX - startPointer,
        maxScroll,
        maxThumbTravel,
      })
      refresh()
    }

    const finish = (up: PointerEvent) => {
      if (up.pointerId !== event.pointerId) return
      thumb.removeAttribute(DRAGGING_ATTR)
      thumb.removeEventListener('pointermove', onMove)
      thumb.removeEventListener('pointerup', finish)
      thumb.removeEventListener('pointercancel', finish)
      if (thumb.hasPointerCapture(event.pointerId)) thumb.releasePointerCapture(event.pointerId)
    }

    thumb.addEventListener('pointermove', onMove)
    thumb.addEventListener('pointerup', finish)
    thumb.addEventListener('pointercancel', finish)
  }

  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(refresh) : null
  observer?.observe(scrollEl)
  observer?.observe(hostEl)
  if (scrollEl.firstElementChild) observer?.observe(scrollEl.firstElementChild)

  const handle: DomScrollbarHandle = {
    refresh,
    destroy() {
      if (frame) cancelScheduledAnimationFrame(frame)
      frame = 0
      observer?.disconnect()
      scrollEl.removeEventListener('scroll', refresh)
      thumb.removeEventListener('pointerdown', onPointerDown)
      hostEl.removeAttribute(SCROLLABLE_ATTR)
      thumb.remove()
    },
  }

  scrollEl.addEventListener('scroll', refresh, { passive: true })
  thumb.addEventListener('pointerdown', onPointerDown)
  update()

  return handle
}
