// 贴底跟随的判定内核（纯逻辑，不碰 DOM 生命周期）。
// 同时考察离底距离与 scrollTop 位移方向：内容在下方增长不会让 scrollTop 变小，
// 只有用户主动往上滚才会交还控制权。

export const STICK_TO_BOTTOM_THRESHOLD_PX = 24

export type ScrollGeometry = {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

export type StickFollowDecision = {
  /** 下一步是否继续跟随底部。 */
  following: boolean
  /** 跟随中但视口已经被内容长高顶离底部：立刻补回底部。 */
  repin: boolean
}

const GEOMETRY_EPSILON = 1

export function readGeometry(el: HTMLElement): ScrollGeometry {
  return { scrollTop: el.scrollTop, scrollHeight: el.scrollHeight, clientHeight: el.clientHeight }
}

export function decideStickFollow(input: {
  following: boolean
  prev: ScrollGeometry
  next: ScrollGeometry
  threshold?: number
}): StickFollowDecision {
  const { following, prev, next, threshold = STICK_TO_BOTTOM_THRESHOLD_PX } = input
  const distance = next.scrollHeight - next.scrollTop - next.clientHeight

  if (distance <= threshold) return { following: true, repin: false }

  const topDrop = prev.scrollTop - next.scrollTop
  const heightShrink = prev.scrollHeight - next.scrollHeight
  const movedUpByUser = topDrop > GEOMETRY_EPSILON && heightShrink < topDrop - GEOMETRY_EPSILON

  if (!following) return { following: false, repin: false }
  if (movedUpByUser) return { following: false, repin: false }
  return { following: true, repin: true }
}
