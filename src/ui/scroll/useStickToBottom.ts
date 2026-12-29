import * as React from 'react'
import { useStickFollow } from './useStickFollow'

// 自滚区域的跟底：首次挂载直接送到最新，并用 ResizeObserver 盯内容高度增长。
export function useStickToBottom(options: {
  scrollRef: React.RefObject<HTMLElement | null>
  contentRef?: React.RefObject<HTMLElement | null>
  enabled: boolean
}) {
  const { scrollRef, contentRef, enabled } = options
  const { following, setFollowing, schedulePin, scrollToBottom } = useStickFollow({ scrollRef, enabled })

  React.useEffect(() => {
    const el = scrollRef.current
    if (!enabled || !el) return

    setFollowing(true)
    scrollToBottom()

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(schedulePin)
    observer.observe(el)
    const content = contentRef?.current
    if (content) observer.observe(content)
    return () => observer.disconnect()
  }, [enabled, scrollRef, contentRef, setFollowing, scrollToBottom, schedulePin])

  return { following, scrollToBottom }
}
