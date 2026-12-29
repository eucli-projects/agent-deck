import { afterEach, describe, expect, it, vi } from 'vitest'
import { createFrameLengthEstimator, runFrameBudgetTasks, yieldToMain } from './frameBudget'

function createClock() {
  let current = 0
  return {
    now: () => current,
    advance: (delta: number) => {
      current += delta
    },
  }
}

function immediateYield(onYield: () => void) {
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

async function collectSlices(options: { perTaskMs: number; maxTasksPerSlice: number; taskCount?: number }) {
  const clock = createClock()
  const processed: number[] = []
  const slices: number[] = []
  const tasks = Array.from({ length: options.taskCount ?? 5 }, (_, index) => index + 1)
  const run = runFrameBudgetTasks(
    tasks,
    (task) => {
      processed.push(task)
      clock.advance(options.perTaskMs)
    },
    {
      now: clock.now,
      frameLengthMs: 20,
      ratio: 0.5,
      maxTasksPerSlice: options.maxTasksPerSlice,
      yieldToMain: immediateYield(() => slices.push(processed.length)),
    },
  )
  await run.done
  return { processed, slices }
}

describe('runFrameBudgetTasks', () => {
  it('超过时间预算或条数上限即让出并保持输入顺序', async () => {
    const budget = await collectSlices({ perTaskMs: 6, maxTasksPerSlice: 100 })
    expect(budget.processed).toEqual([1, 2, 3, 4, 5])
    expect(budget.slices).toEqual([2, 4])

    const count = await collectSlices({ perTaskMs: 0, maxTasksPerSlice: 3, taskCount: 8 })
    expect(count.processed).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(count.slices).toEqual([3, 6])
  })

  it('取消后立即停止且取消进行中的让出句柄', async () => {
    const processed: number[] = []
    let resume: (() => void) | null = null
    const cancelYield = vi.fn(() => resume?.())
    const run = runFrameBudgetTasks(
      [1, 2, 3, 4, 5],
      (task) => processed.push(task),
      {
        now: () => 0,
        frameLengthMs: 20,
        ratio: 0.5,
        maxTasksPerSlice: 2,
        yieldToMain: () => ({
          promise: new Promise<void>((resolve) => {
            resume = resolve
          }),
          cancel: cancelYield,
        }),
      },
    )

    expect(processed).toEqual([1, 2])
    run.cancel()
    expect(cancelYield).toHaveBeenCalledTimes(1)
    await expect(run.done).resolves.toBe('cancelled')
    await flushMicrotasks()
    expect(processed).toEqual([1, 2])
  })

  it('空列表直接完成且不触发让出', async () => {
    const yieldSpy = vi.fn(immediateYield(() => {}))
    const run = runFrameBudgetTasks([], () => {}, { yieldToMain: yieldSpy })
    await expect(run.done).resolves.toBe('completed')
    expect(yieldSpy).not.toHaveBeenCalled()
  })
})

describe('createFrameLengthEstimator & yieldToMain', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('样本不足用默认值，超过窗口淘汰旧样本并夹取上下限', () => {
    const est = createFrameLengthEstimator({
      defaultFrameMs: 10,
      minFrameMs: 4,
      maxFrameMs: 100,
      minSamples: 1,
      sampleWindow: 2,
    })
    expect(est.estimate()).toBe(10)
    est.sample(0)
    est.sample(20)
    est.sample(60)
    expect(est.estimate()).toBe(30)
  })

  it('无原生 scheduler.yield 时回退定时原语且取消清零定时器', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('scheduler', {})
    const first = yieldToMain()
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(0)
    await first.promise
    expect(vi.getTimerCount()).toBe(0)

    const second = yieldToMain()
    expect(vi.getTimerCount()).toBe(1)
    second.cancel()
    expect(vi.getTimerCount()).toBe(0)
  })
})
