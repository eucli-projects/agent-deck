// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { CustomScrollArea } from '../components/CustomScrollArea'
import {
  canSessionScroll,
  createSessionScrollAnimator,
  decideStickFollow,
  resolveSessionScrollIntent,
  resolveSessionScrollTop,
  useStickFollow,
} from './index'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('吸底跟随与滚动控制内核', () => {
  it('decideStickFollow 准确区分内容长高、内容收缩与用户上滚', () => {
    const base = { scrollTop: 500, scrollHeight: 1000, clientHeight: 500 }

    expect(
      decideStickFollow({
        following: true,
        prev: base,
        next: { scrollTop: 500, scrollHeight: 1200, clientHeight: 500 },
      }),
    ).toEqual({ following: true, repin: true })

    expect(
      decideStickFollow({
        following: true,
        prev: base,
        next: { scrollTop: 300, scrollHeight: 1000, clientHeight: 500 },
      }),
    ).toEqual({ following: false, repin: false })

    expect(
      decideStickFollow({
        following: false,
        prev: { scrollTop: 300, scrollHeight: 1000, clientHeight: 500 },
        next: { scrollTop: 490, scrollHeight: 1000, clientHeight: 500 },
      }),
    ).toEqual({ following: true, repin: false })
  })

  it('sessionScrollNav 翻译 Ctrl 翻页快捷键并夹取目标位置', () => {
    expect(resolveSessionScrollIntent({ ctrlKey: true, key: 'PageUp' })).toBe('page-up')
    expect(resolveSessionScrollIntent({ ctrlKey: true, key: 'PageDown' })).toBe('page-down')
    expect(resolveSessionScrollIntent({ ctrlKey: true, key: 'Home' })).toBe('top')
    expect(resolveSessionScrollIntent({ ctrlKey: true, key: 'End' })).toBe('bottom')
    expect(resolveSessionScrollIntent({ ctrlKey: true, shiftKey: true, key: 'Home' })).toBe('')

    expect(canSessionScroll({ scrollHeight: 1200, clientHeight: 400 })).toBe(true)
    expect(canSessionScroll({ scrollHeight: 400, clientHeight: 400 })).toBe(false)

    const geom = { scrollTop: 200, clientHeight: 400, scrollHeight: 1200 }
    expect(resolveSessionScrollTop(geom, 'top', 0.85)).toBe(0)
    expect(resolveSessionScrollTop(geom, 'bottom', 0.85)).toBe(800)
    expect(resolveSessionScrollTop(geom, 'page-down', 0.5)).toBe(400)
    expect(resolveSessionScrollTop(geom, 'page-up', 0.85)).toBe(0)
  })

  it('createSessionScrollAnimator 平滑收敛并在外部改写 scrollTop 时立即让位', () => {
    const queue: Array<(stamp: number) => void> = []
    let nowMs = 0
    const animator = createSessionScrollAnimator({
      requestFrame: (cb) => queue.push(cb),
      cancelFrame: () => {},
      now: () => nowMs,
    })

    const el = { scrollTop: 0, scrollHeight: 1000, clientHeight: 400 } as HTMLElement
    animator.moveTo(el, 500)
    expect(animator.target()).toBe(500)

    for (let i = 0; i < 120 && queue.length; i++) {
      nowMs += 16
      const cb = queue.shift()!
      cb(nowMs)
    }
    expect(el.scrollTop).toBe(500)
    expect(animator.target()).toBeNull()

    animator.moveTo(el, 0)
    el.scrollTop = 300
    nowMs += 16
    queue.shift()?.(nowMs)
    expect(animator.target()).toBeNull()
  })

  it('useStickFollow 与 CustomScrollArea 正常挂载、滚动更新与卸载清理', () => {
    let api: ReturnType<typeof useStickFollow> | null = null
    function Harness() {
      const ref = React.useRef<HTMLDivElement | null>(null)
      api = useStickFollow({ scrollRef: ref, enabled: true })
      return (
        <CustomScrollArea ref={ref} stickToBottom backToBottom>
          <div>内容行</div>
        </CustomScrollArea>
      )
    }

    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(<Harness />))
    expect(api).not.toBeNull()
    expect(api!.following).toBe(true)
    expect(host.querySelector('[data-deck-scroll-viewport="1"]')).toBeTruthy()
    act(() => root.unmount())
    host.remove()
  })
})
