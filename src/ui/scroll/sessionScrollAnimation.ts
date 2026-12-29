import { cancelScheduledAnimationFrame, scheduleAnimationFrame } from '../scheduling/frameSlicedQueue'

// 会话消息区的临界阻尼（SmoothDamp）滚动推进器：
// 允许目标边跑边改且速度连续；若检测到用户滚轮或外部改写 scrollTop 则立即让位。

const SMOOTH_TIME_S = 0.22
const SETTLE_PX = 0.8
const SETTLE_SPEED = 30
const EXTERNAL_DRIFT_PX = 2
const MAX_SPEED_SCREENS_PER_SECOND = 8

export type SessionScrollAnimator = {
  moveTo: (el: HTMLElement, top: number) => void
  target: () => number | null
  cancel: () => void
}

export function createSessionScrollAnimator(deps?: {
  requestFrame?: (callback: (stamp: number) => void) => number
  cancelFrame?: (handle: number) => void
  now?: () => number
}): SessionScrollAnimator {
  const requestFrame = deps?.requestFrame ?? scheduleAnimationFrame
  const cancelFrame = deps?.cancelFrame ?? cancelScheduledAnimationFrame
  const now = deps?.now ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()))

  let handle = 0
  let node: HTMLElement | null = null
  let goal = 0
  let written = 0
  let lastTick = 0
  let velocity = 0
  let running = false

  function stop() {
    if (handle) cancelFrame(handle)
    handle = 0
    running = false
    node = null
    lastTick = 0
    velocity = 0
  }

  function advance(current: number, target: number, dt: number, maxSpeed: number): number {
    const smoothTime = Math.max(0.0001, SMOOTH_TIME_S)
    const omega = 2 / smoothTime
    const x = omega * dt
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)

    const originalTo = target
    let change = current - target
    const maxChange = maxSpeed * smoothTime
    change = Math.max(-maxChange, Math.min(maxChange, change))

    const anchored = current - change
    const temp = (velocity + omega * change) * dt
    velocity = (velocity - omega * temp) * decay
    let output = anchored + (change + temp) * decay

    if (originalTo - current > 0 === output > originalTo) {
      output = originalTo
      velocity = (output - originalTo) / dt
    }
    return output
  }

  function tick() {
    handle = 0
    if (!running || !node) return

    const current = node.scrollTop
    if (Math.abs(current - written) > EXTERNAL_DRIFT_PX) {
      stop()
      return
    }

    const gap = goal - current
    if (Math.abs(gap) <= SETTLE_PX && Math.abs(velocity) <= SETTLE_SPEED) {
      node.scrollTop = goal
      stop()
      return
    }

    const stamp = now()
    const dtMs = lastTick ? Math.min(64, Math.max(1, stamp - lastTick)) : 1000 / 60
    lastTick = stamp

    const maxSpeed = node.clientHeight * MAX_SPEED_SCREENS_PER_SECOND
    node.scrollTop = advance(current, goal, dtMs / 1000, maxSpeed)
    written = node.scrollTop
    handle = requestFrame(tick)
  }

  return {
    moveTo(el, top) {
      const maxTop = Math.max(0, el.scrollHeight - el.clientHeight)
      if (node !== el) {
        node = el
        written = el.scrollTop
        lastTick = 0
        velocity = 0
      }
      goal = Math.min(maxTop, Math.max(0, top))
      running = true
      if (handle) return
      handle = requestFrame(tick)
    },
    target() {
      return running ? goal : null
    },
    cancel() {
      stop()
    },
  }
}
