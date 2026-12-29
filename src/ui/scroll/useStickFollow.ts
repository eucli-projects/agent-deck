import * as React from 'react'
import { cancelScheduledAnimationFrame, scheduleAnimationFrame } from '../scheduling/frameSlicedQueue'
import { decideStickFollow, readGeometry, type ScrollGeometry } from './stickFollow'

export type StickFollow = {
  following: boolean
  followingRef: React.MutableRefObject<boolean>
  setFollowing: (next: boolean) => void
  schedulePin: () => void
  cancelPin: () => void
  scrollToBottom: () => void
}

export function useStickFollow(options: {
  scrollRef: React.RefObject<HTMLElement | null>
  enabled: boolean
  viewportKey?: unknown
  trackFollowingState?: boolean
}): StickFollow {
  const { scrollRef, enabled, viewportKey, trackFollowingState = true } = options
  const followingRef = React.useRef(true)
  const geometryRef = React.useRef<ScrollGeometry | null>(null)
  const pinnedTopRef = React.useRef<number | null>(null)
  const frameRef = React.useRef(0)
  const enabledRef = React.useRef(enabled)
  enabledRef.current = enabled
  const trackStateRef = React.useRef(trackFollowingState)
  trackStateRef.current = trackFollowingState
  const [following, setFollowingState] = React.useState(true)

  const pinToBottom = React.useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const scrollHeight = el.scrollHeight
    const clientHeight = el.clientHeight
    const targetTop = Math.max(0, scrollHeight - clientHeight)
    el.scrollTop = targetTop
    geometryRef.current = { scrollTop: targetTop, scrollHeight, clientHeight }
    pinnedTopRef.current = targetTop
  }, [scrollRef])

  const setFollowing = React.useCallback((next: boolean) => {
    if (followingRef.current === next) return
    followingRef.current = next
    if (trackStateRef.current) setFollowingState(next)
  }, [])

  const cancelPin = React.useCallback(() => {
    if (!frameRef.current) return
    cancelScheduledAnimationFrame(frameRef.current)
    frameRef.current = 0
  }, [])

  const schedulePin = React.useCallback(() => {
    if (!enabledRef.current || !followingRef.current || frameRef.current) return
    if (!scrollRef.current) return
    const expectedTop = geometryRef.current?.scrollTop ?? null
    frameRef.current = scheduleAnimationFrame(() => {
      frameRef.current = 0
      if (!enabledRef.current || !followingRef.current) return
      const node = scrollRef.current
      if (!node) return
      if (expectedTop !== null && node.scrollTop < expectedTop - 1) return
      pinToBottom()
    })
  }, [pinToBottom, scrollRef])

  const scrollToBottom = React.useCallback(() => {
    if (!enabledRef.current) return
    followingRef.current = true
    if (trackStateRef.current) setFollowingState(true)
    pinToBottom()
  }, [pinToBottom])

  React.useEffect(() => {
    const el = scrollRef.current
    if (!enabled || !el) return cancelPin

    geometryRef.current = readGeometry(el)

    const onScroll = () => {
      const prev = geometryRef.current ?? readGeometry(el)
      const next = readGeometry(el)
      const decision = decideStickFollow({ following: followingRef.current, prev, next })
      geometryRef.current = next
      setFollowing(decision.following)
      const untouched =
        pinnedTopRef.current !== null && Math.abs(next.scrollTop - pinnedTopRef.current) <= 1
      if (decision.repin && untouched) schedulePin()
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
      cancelPin()
    }
  }, [enabled, scrollRef, viewportKey, setFollowing, schedulePin, cancelPin])

  return { following, followingRef, setFollowing, schedulePin, cancelPin, scrollToBottom }
}
