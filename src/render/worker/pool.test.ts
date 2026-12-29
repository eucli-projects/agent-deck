import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  WorkerPool,
  WorkerPoolError,
  type PoolErrorEvent,
  type PoolMessageEvent,
  type WorkerPoolOptions,
  type WorkerPort,
} from './pool'
import {
  WORKER_PROTOCOL_VERSION,
  type WorkerParseBatchRequest,
  type WorkerParseRequest,
  type WorkerRequest,
  type WorkerResponse,
  type WorkerSuccessResponse,
} from './protocol'

type FakeMode = 'auto' | 'manual' | 'silent'

function createParseResponse(request: WorkerParseRequest): WorkerSuccessResponse {
  return { id: request.id, type: 'parse', ok: true, result: { html: `<p>${request.source}</p>` } }
}

function createParseBatchResponse(request: WorkerParseBatchRequest): WorkerSuccessResponse {
  return {
    id: request.id,
    type: 'parse-batch',
    ok: true,
    result: {
      items: request.items.map((item) => ({ key: item.key, ok: true, value: { html: `<p>${item.source}</p>` } })),
    },
  }
}

class FakeWorkerPort implements WorkerPort {
  readonly messages: WorkerRequest[] = []
  terminated = false
  private readonly messageListeners = new Set<(event: PoolMessageEvent) => void>()
  private readonly messageErrorListeners = new Set<(event: PoolMessageEvent) => void>()
  private readonly errorListeners = new Set<(event: PoolErrorEvent) => void>()

  constructor(private readonly mode: FakeMode) {}

  get requests(): Exclude<WorkerRequest, { type: 'ping' }>[] {
    return this.messages.filter(
      (m): m is Exclude<WorkerRequest, { type: 'ping' }> => m.type !== 'ping',
    )
  }

  postMessage(message: WorkerRequest): void {
    this.messages.push(message)
    if (message.type === 'ping') {
      this.emitResponse({ id: message.id, type: 'ping', ok: true, result: { protocolVersion: WORKER_PROTOCOL_VERSION } })
      return
    }
    if (this.mode !== 'auto') return
    if (message.type === 'parse') this.emitResponse(createParseResponse(message))
    else if (message.type === 'parse-batch') this.emitResponse(createParseBatchResponse(message))
    else {
      this.emitResponse({
        id: message.id,
        type: 'math-batch',
        ok: true,
        result: { items: message.items.map((item) => ({ key: item.key, ok: true, value: { html: `math:${item.tex}` } })) },
      })
    }
  }

  addEventListener(type: 'message' | 'messageerror', listener: (event: PoolMessageEvent) => void): void
  addEventListener(type: 'error', listener: (event: PoolErrorEvent) => void): void
  addEventListener(
    type: 'message' | 'messageerror' | 'error',
    listener: ((event: PoolMessageEvent) => void) | ((event: PoolErrorEvent) => void),
  ): void {
    if (type === 'error') this.errorListeners.add(listener as (event: PoolErrorEvent) => void)
    else if (type === 'messageerror') this.messageErrorListeners.add(listener as (event: PoolMessageEvent) => void)
    else this.messageListeners.add(listener as (event: PoolMessageEvent) => void)
  }

  removeEventListener(type: 'message' | 'messageerror', listener: (event: PoolMessageEvent) => void): void
  removeEventListener(type: 'error', listener: (event: PoolErrorEvent) => void): void
  removeEventListener(
    type: 'message' | 'messageerror' | 'error',
    listener: ((event: PoolMessageEvent) => void) | ((event: PoolErrorEvent) => void),
  ): void {
    if (type === 'error') this.errorListeners.delete(listener as (event: PoolErrorEvent) => void)
    else if (type === 'messageerror') this.messageErrorListeners.delete(listener as (event: PoolMessageEvent) => void)
    else this.messageListeners.delete(listener as (event: PoolMessageEvent) => void)
  }

  terminate(): void {
    this.terminated = true
  }

  respond(response: WorkerResponse): void {
    this.emitResponse(response)
  }

  crash(message = '线程异常终止'): void {
    queueMicrotask(() => {
      for (const listener of [...this.errorListeners]) listener({ message })
    })
  }

  private emitResponse(response: WorkerResponse): void {
    queueMicrotask(() => {
      for (const listener of [...this.messageListeners]) listener({ data: response })
    })
  }
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) await Promise.resolve()
}

const openPools: WorkerPool[] = []

function createPool(
  mode: FakeMode,
  overrides: Partial<Omit<WorkerPoolOptions, 'createWorker'>> = {},
) {
  const workers: FakeWorkerPort[] = []
  const pool = new WorkerPool({
    workerCount: 2,
    requestTimeoutMs: 1000,
    maxPendingRequests: 10,
    ...overrides,
    createWorker: () => {
      const worker = new FakeWorkerPort(mode)
      workers.push(worker)
      return worker
    },
  })
  openPools.push(pool)
  return { pool, workers }
}

afterEach(() => {
  for (const pool of openPools.splice(0)) pool.dispose()
  vi.useRealTimers()
})

describe('WorkerPool 核心协议与生命周期', () => {
  it('按需创建线程、背压限流、保序批量并行', async () => {
    const { pool, workers } = createPool('auto', { workerCount: 3, maxPendingRequests: 10 })
    expect(workers).toHaveLength(0)

    await expect(pool.request({ type: 'parse', source: '甲' })).resolves.toEqual({ html: '<p>甲</p>' })
    expect(workers).toHaveLength(1)

    const items = Array.from({ length: 10 }, (_, idx) => `item-${idx}`)
    const out = await pool.runBatch(
      items,
      (chunk) => ({ type: 'parse-batch', items: chunk.map((s) => ({ key: s, source: s })) }),
      (res) => res.items.map((it) => it.key),
    )
    expect(out).toEqual(items)
  })

  it('超过 maxPendingRequests 立即抛出 overloaded', async () => {
    const { pool } = createPool('manual', { workerCount: 1, maxPendingRequests: 1 })
    const first = pool.submit({ type: 'parse', source: '一' })
    await flushMicrotasks()
    expect(() => pool.submit({ type: 'parse', source: '二' })).toThrowError(WorkerPoolError)
    await expect(pool.request({ type: 'parse', source: '三' })).rejects.toMatchObject({ code: 'overloaded' })
    first.cancel()
    await expect(first.result).rejects.toMatchObject({ code: 'cancelled' })
  })

  it('超时、崩溃重建与 dispose 均彻底清理定时器与线程', async () => {
    vi.useFakeTimers()
    const { pool, workers } = createPool('silent', { workerCount: 1, requestTimeoutMs: 50, maxPendingRequests: 2 })
    const task = pool.submit({ type: 'parse', source: '慢' })
    await vi.advanceTimersByTimeAsync(0)

    const rejection = expect(task.result).rejects.toMatchObject({ code: 'timeout' })
    await vi.advanceTimersByTimeAsync(50)
    await rejection
    expect(workers[0].terminated).toBe(true)
    expect(workers).toHaveLength(2)

    pool.dispose()
    expect(pool.workerCount).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('单线程崩溃隔离并自动重建继续服务', async () => {
    const { pool, workers } = createPool('manual', { workerCount: 1 })
    const first = pool.submit({ type: 'parse', source: '会崩' })
    await flushMicrotasks()
    const rej = expect(first.result).rejects.toMatchObject({ code: 'worker-crashed' })
    workers[0].crash('boom')
    await rej
    await flushMicrotasks()
    expect(workers[0].terminated).toBe(true)
    expect(workers).toHaveLength(2)

    const next = pool.submit({ type: 'parse', source: '恢复' })
    await flushMicrotasks()
    const req = workers[1].requests[0]
    if (req.type !== 'parse') throw new Error('预期 parse')
    workers[1].respond(createParseResponse(req))
    await expect(next.result).resolves.toEqual({ html: '<p>恢复</p>' })
  })
})
