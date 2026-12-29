import { afterEach, describe, expect, it, vi } from 'vitest'
import type { YieldToMain } from './frameBudget'
import { runFrameSlicedQueue } from './frameSlicedQueue'

function immediateYield(onYield: () => void): YieldToMain {
  return () => {
    onYield()
    return { promise: Promise.resolve(), cancel: () => {} }
  }
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('runFrameSlicedQueue', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('按条数上限与时间预算切片并顺序交付', async () => {
    const batches: number[][] = []
    let yields = 0
    const run = runFrameSlicedQueue<number>({
      items: [1, 2, 3, 4, 5, 6, 7, 8],
      maxItemsPerSlice: 3,
      now: () => 0,
      yieldToMain: immediateYield(() => {
        yields += 1
      }),
      onSlice: (slice) => {
        batches.push([...slice])
      },
    })
    await expect(run.done).resolves.toBe('completed')
    expect(batches).toEqual([[1, 2, 3], [4, 5, 6], [7, 8]])
    expect(yields).toBe(3)
  })

  it('取消会中断进行中的帧等待并清理 rAF', async () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 7))
    const cancelRaf = vi.fn()
    vi.stubGlobal('cancelAnimationFrame', cancelRaf)

    const batches: number[][] = []
    const run = runFrameSlicedQueue<number>({
      items: [1],
      maxItemsPerSlice: 1,
      now: () => 0,
      yieldToMain: immediateYield(() => {}),
      onSlice: async (slice, timing) => {
        batches.push([...slice])
        await timing.nextFrame()
      },
    })

    await flushMicrotasks()
    expect(batches).toEqual([[1]])
    run.cancel()
    await expect(run.done).resolves.toBe('cancelled')
    expect(cancelRaf).toHaveBeenCalledWith(7)
  })
})
