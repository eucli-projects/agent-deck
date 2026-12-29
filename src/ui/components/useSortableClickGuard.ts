import * as React from 'react'
import { scheduleTimeoutTask } from '../scheduling/frameBudget'

export type SortableClickGuard = {
  onDragStart: () => void
  onDragStop: () => void
  shouldIgnoreClick: () => boolean
}

// 整行拖拽与点击共用同一指针区域：拖拽结束后浏览器仍会补发 click，
// 在拖拽收束的当前事件轮次内抑制误触发。
export function useSortableClickGuard(): SortableClickGuard {
  const draggingRef = React.useRef(false)
  const onDragStart = React.useCallback(() => {
    draggingRef.current = true
  }, [])
  const onDragStop = React.useCallback(() => {
    scheduleTimeoutTask(() => {
      draggingRef.current = false
    }, 0)
  }, [])
  const shouldIgnoreClick = React.useCallback(() => draggingRef.current, [])
  return { onDragStart, onDragStop, shouldIgnoreClick }
}
