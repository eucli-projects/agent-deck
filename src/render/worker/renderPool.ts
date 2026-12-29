import {
  WorkerPool,
  createParserWorker,
  type WorkerInputOf,
  type WorkerResultOf,
  type WorkerTask,
} from './pool'
import type {
  WorkerItemResult,
  WorkerMathBatchItem,
  WorkerMathResult,
  WorkerParseBatchItem,
  WorkerParseResult,
  WorkerRequestType,
} from './protocol'

export type RenderWorkerPool = {
  submit<TType extends WorkerRequestType>(
    input: WorkerInputOf<TType>,
  ): WorkerTask<WorkerResultOf<TType>>
}

export type RenderWorkerTask<T> = {
  result: Promise<T>
  cancel: () => boolean
}

export function submitParse(pool: RenderWorkerPool, source: string): RenderWorkerTask<string> {
  const task = pool.submit({ type: 'parse', source })
  return {
    result: task.result.then((result) => result.html),
    cancel: task.cancel,
  }
}

export function submitParseBatch(
  pool: RenderWorkerPool,
  items: readonly WorkerParseBatchItem[],
): RenderWorkerTask<WorkerItemResult<WorkerParseResult>[]> {
  const task = pool.submit({ type: 'parse-batch', items: [...items] })
  return {
    result: task.result.then((result) => result.items),
    cancel: task.cancel,
  }
}

export function submitMath(
  pool: RenderWorkerPool,
  items: readonly WorkerMathBatchItem[],
): RenderWorkerTask<WorkerItemResult<WorkerMathResult>[]> {
  const task = pool.submit({ type: 'math-batch', items: [...items] })
  return {
    result: task.result.then((result) => result.items),
    cancel: task.cancel,
  }
}

const RENDER_WORKER_COUNT = 2
const RENDER_WORKER_TIMEOUT_MS = 5000
const RENDER_WORKER_MAX_PENDING = 16

export function createRenderWorkerPool(): WorkerPool {
  return new WorkerPool({
    workerCount: RENDER_WORKER_COUNT,
    createWorker: createParserWorker,
    requestTimeoutMs: RENDER_WORKER_TIMEOUT_MS,
    maxPendingRequests: RENDER_WORKER_MAX_PENDING,
  })
}
