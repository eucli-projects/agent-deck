// 工作流运行实时 SSE 客户端（GET /v1/workflow-runs/{run_id}/stream）：
// 复用 SseFrameParser 与受控 scheduleTimeoutTask 指数退避，严禁把 Bearer 密钥写入 URL。

import { scheduleTimeoutTask, type ScheduledTimeoutHandle } from '../ui/scheduling/frameBudget'
import { normalizeSchedulerUrl, SchedulerApiError } from './httpClient'
import {
  SSE_INITIAL_RECONNECT_MS,
  SSE_MAX_RECONNECT_MS,
  SseFrameParser,
  type RawSseFrame,
} from './sseStream'
import type { WorkflowRunEvent } from './workflowTypes'

export type WorkflowRunStreamOptions = {
  baseUrl: string
  apiKey: string
  runId: string
  afterSeq?: number
  autoReconnect?: boolean
  initialReconnectMs?: number
  maxReconnectMs?: number
  fetchImpl?: typeof fetch
  onEvent: (event: WorkflowRunEvent) => void
  onOpen?: () => void
  onError?: (error: SchedulerApiError) => void
  onEnd?: () => void
}

export type WorkflowRunStreamHandle = {
  close: () => void
  getLastSeq: () => number
}

export function isTerminalWorkflowRunEvent(event: WorkflowRunEvent): boolean {
  return (
    event.type === 'workflow.run.completed' ||
    event.type === 'workflow.run.failed' ||
    event.type === 'workflow.run.cancelled'
  )
}

export function parseWorkflowRunSseEvent(frame: RawSseFrame): WorkflowRunEvent {
  let parsed: unknown
  try {
    parsed = JSON.parse(frame.data)
  } catch (error) {
    throw new SchedulerApiError({
      status: 0,
      code: 'stream_parse_error',
      message: `工作流事件 JSON 解析失败：${String((error as { message?: string })?.message || error)}`,
    })
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new SchedulerApiError({
      status: 0,
      code: 'stream_parse_error',
      message: '工作流事件载荷必须是 JSON 对象',
    })
  }
  const ev = parsed as Partial<WorkflowRunEvent>
  if (typeof ev.seq !== 'number' || typeof ev.type !== 'string') {
    throw new SchedulerApiError({
      status: 0,
      code: 'stream_parse_error',
      message: '工作流事件缺少 seq 或 type 字段',
    })
  }
  return ev as WorkflowRunEvent
}

function buildWorkflowStreamRequest(args: {
  baseUrl: string
  apiKey: string
  runId: string
  lastSeq: number
  isReconnect: boolean
}): { url: string; headers: Record<string, string> } {
  const qs = args.lastSeq > 0 ? `?after_seq=${args.lastSeq}` : ''
  const url = `${args.baseUrl}/v1/workflow-runs/${encodeURIComponent(args.runId)}/stream${qs}`
  const headers: Record<string, string> = {
    Accept: 'text/event-stream',
    'Cache-Control': 'no-cache',
  }
  const key = args.apiKey.trim()
  if (key) headers.Authorization = `Bearer ${key}`
  if (args.isReconnect && args.lastSeq > 0) headers['Last-Event-ID'] = String(args.lastSeq)
  return { url, headers }
}

function isNonRetryableStatus(status: number): boolean {
  return status === 400 || status === 401 || status === 403 || status === 404
}

async function cancelReaderQuietly(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader.cancel()
  } catch {
    // 远端关闭流后 cancel 抛错可安全忽略
  }
}

function normalizeWorkflowStreamError(error: unknown): SchedulerApiError {
  if (error instanceof SchedulerApiError) return error
  return new SchedulerApiError({
    status: 0,
    code: 'stream_error',
    message: String((error as { message?: string })?.message || error || '工作流事件流中断'),
  })
}

export function openWorkflowRunEventStream(options: WorkflowRunStreamOptions): WorkflowRunStreamHandle {
  const baseUrl = normalizeSchedulerUrl(options.baseUrl)
  const fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const autoReconnect = options.autoReconnect ?? true
  const initialReconnectMs = Math.max(50, options.initialReconnectMs ?? SSE_INITIAL_RECONNECT_MS)
  const maxReconnectMs = Math.max(initialReconnectMs, options.maxReconnectMs ?? SSE_MAX_RECONNECT_MS)

  let closed = false
  let terminalSeen = false
  let lastSeq = Math.max(0, Math.floor(options.afterSeq ?? 0))
  let attempt = 0
  let activeController: AbortController | null = null
  let reconnectTimer: ScheduledTimeoutHandle | null = null

  const emitFrame = (frame: RawSseFrame): void => {
    if (closed) return
    const event = parseWorkflowRunSseEvent(frame)
    if (event.seq <= lastSeq) return
    lastSeq = event.seq
    if (isTerminalWorkflowRunEvent(event)) terminalSeen = true
    options.onEvent(event)
  }

  const consumeBody = async (reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> => {
    const parser = new SseFrameParser()
    try {
      while (!closed && !terminalSeen) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value || value.byteLength === 0) continue
        for (const frame of parser.push(value)) {
          emitFrame(frame)
          if (closed || terminalSeen) return
        }
      }
      if (!closed && !terminalSeen) {
        const tail = parser.finish()
        if (tail) emitFrame(tail)
      }
    } finally {
      await cancelReaderQuietly(reader)
    }
  }

  const scheduleReconnectOrEnd = (): void => {
    if (closed) return
    if (terminalSeen || !autoReconnect) {
      options.onEnd?.()
      return
    }
    const delay = Math.min(maxReconnectMs, initialReconnectMs * 2 ** Math.min(attempt, 5))
    attempt += 1
    reconnectTimer = scheduleTimeoutTask(() => {
      reconnectTimer = null
      if (!closed) void connect(true)
    }, delay)
  }

  const handleResponse = async (response: Response): Promise<void> => {
    if (!response.ok) {
      const err = new SchedulerApiError({
        status: response.status,
        code: response.status === 401 ? 'unauthorized' : 'http_error',
        message: `工作流事件流连接失败（HTTP ${response.status}）`,
      })
      if (!closed) options.onError?.(err)
      if (isNonRetryableStatus(response.status)) {
        if (!closed) options.onEnd?.()
      } else {
        scheduleReconnectOrEnd()
      }
      return
    }
    if (!response.body) {
      throw new SchedulerApiError({
        status: response.status,
        code: 'stream_unavailable',
        message: '服务端未返回可读工作流事件流',
      })
    }
    attempt = 0
    if (!closed) options.onOpen?.()
    await consumeBody(response.body.getReader())
    scheduleReconnectOrEnd()
  }

  const connect = async (isReconnect: boolean): Promise<void> => {
    if (closed || terminalSeen) return
    const controller = new AbortController()
    activeController = controller
    const { url, headers } = buildWorkflowStreamRequest({
      baseUrl,
      apiKey: options.apiKey,
      runId: options.runId,
      lastSeq,
      isReconnect,
    })
    try {
      const response = await fetchFn(url, {
        method: 'GET',
        headers,
        cache: 'no-store',
        signal: controller.signal,
      })
      await handleResponse(response)
    } catch (error) {
      if (closed) return
      options.onError?.(normalizeWorkflowStreamError(error))
      scheduleReconnectOrEnd()
    } finally {
      if (activeController === controller) activeController = null
    }
  }

  void connect(false)

  return {
    close() {
      if (closed) return
      closed = true
      reconnectTimer?.cancel()
      reconnectTimer = null
      activeController?.abort()
      activeController = null
    },
    getLastSeq() {
      return lastSeq
    },
  }
}
