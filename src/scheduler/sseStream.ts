// 基于 fetch 可取消流的 WHATWG SSE 客户端：
// 1. 严格通过 Authorization: Bearer <key> 请求头鉴权，绝不把密钥放入 URL 查询串；
// 2. 支持 after_seq 与 Last-Event-ID 断点续传、UTF-8 跨分片增量解码与 seq 去重；
// 3. 异常断连时经受控 scheduleTimeoutTask 指数退避重连，终端事件/4xx/主动关闭立即收敛退出。

import { scheduleTimeoutTask, type ScheduledTimeoutHandle } from '../ui/scheduling/frameBudget'
import { normalizeSchedulerUrl, SchedulerApiError } from './httpClient'
import type { SchedulerEvent } from './types'

export const SSE_INITIAL_RECONNECT_MS = 800
export const SSE_MAX_RECONNECT_MS = 10_000

export type RawSseFrame = {
  id: string | null
  event: string | null
  data: string
}

export class SseFrameParser {
  private readonly decoder = new TextDecoder('utf-8')
  private line = ''
  private pendingCr = false
  private frameId: string | null = null
  private frameEvent: string | null = null
  private frameData: string[] = []

  push(chunk: Uint8Array): RawSseFrame[] {
    const text = this.decoder.decode(chunk, { stream: true })
    return this.feedText(text)
  }

  finish(): RawSseFrame | null {
    const tail = this.decoder.decode()
    const frames = tail ? this.feedText(tail) : []
    if (this.line.length > 0) {
      this.handleFieldLine(this.line)
      this.line = ''
    }
    this.pendingCr = false
    const finalFrame = this.takeFrame()
    if (frames.length > 0) {
      return frames[frames.length - 1]
    }
    return finalFrame
  }

  private feedText(text: string): RawSseFrame[] {
    const frames: RawSseFrame[] = []
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i]
      if (ch === '\r') {
        this.finishLine(frames)
        this.pendingCr = true
      } else if (ch === '\n') {
        if (this.pendingCr) {
          this.pendingCr = false
        } else {
          this.finishLine(frames)
        }
      } else {
        this.pendingCr = false
        this.line += ch
      }
    }
    return frames
  }

  private finishLine(frames: RawSseFrame[]): void {
    const current = this.line
    this.line = ''
    if (current.length === 0) {
      const ready = this.takeFrame()
      if (ready) frames.push(ready)
      return
    }
    this.handleFieldLine(current)
  }

  private handleFieldLine(line: string): void {
    if (line.startsWith(':')) return
    const colon = line.indexOf(':')
    const field = colon >= 0 ? line.slice(0, colon) : line
    let value = colon >= 0 ? line.slice(colon + 1) : ''
    if (value.startsWith(' ')) value = value.slice(1)

    if (field === 'data') {
      this.frameData.push(value)
    } else if (field === 'event') {
      this.frameEvent = value
    } else if (field === 'id' && !value.includes('\0')) {
      this.frameId = value
    }
  }

  private takeFrame(): RawSseFrame | null {
    if (this.frameData.length === 0) {
      this.frameId = null
      this.frameEvent = null
      return null
    }
    const frame: RawSseFrame = {
      id: this.frameId,
      event: this.frameEvent,
      data: this.frameData.join('\n'),
    }
    this.frameId = null
    this.frameEvent = null
    this.frameData = []
    return frame
  }
}

export function parseSchedulerSseEvent(frame: RawSseFrame): SchedulerEvent {
  let parsed: unknown
  try {
    parsed = JSON.parse(frame.data)
  } catch (error) {
    throw new SchedulerApiError({
      status: 0,
      code: 'stream_parse_error',
      message: `SSE 事件 JSON 解析失败：${String((error as { message?: string })?.message || error)}`,
    })
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new SchedulerApiError({
      status: 0,
      code: 'stream_parse_error',
      message: 'SSE 事件载荷必须是 JSON 对象',
    })
  }
  const event = parsed as Partial<SchedulerEvent>
  if (typeof event.seq !== 'number' || typeof event.type !== 'string') {
    throw new SchedulerApiError({
      status: 0,
      code: 'stream_parse_error',
      message: 'SSE 事件缺少 seq 或 type 字段',
    })
  }
  return event as SchedulerEvent
}

export function isTerminalSessionEvent(event: SchedulerEvent): boolean {
  return event.type === 'session.stopped' || event.type === 'session.error'
}

export type SessionEventStreamOptions = {
  baseUrl: string
  apiKey: string
  sessionId: string
  afterSeq?: number
  autoReconnect?: boolean
  initialReconnectMs?: number
  maxReconnectMs?: number
  fetchImpl?: typeof fetch
  onEvent: (event: SchedulerEvent) => void
  onOpen?: () => void
  onError?: (error: SchedulerApiError) => void
  onEnd?: () => void
}

export type SessionEventStreamHandle = {
  close: () => void
  getLastSeq: () => number
}

function buildStreamRequest(args: {
  baseUrl: string
  apiKey: string
  sessionId: string
  lastSeq: number
  isReconnect: boolean
}): { url: string; headers: Record<string, string> } {
  const qs = args.lastSeq > 0 ? `?after_seq=${args.lastSeq}` : ''
  const url = `${args.baseUrl}/v1/sessions/${encodeURIComponent(args.sessionId)}/stream${qs}`
  const headers: Record<string, string> = {
    Accept: 'text/event-stream',
    'Cache-Control': 'no-cache',
  }
  const key = args.apiKey.trim()
  if (key) {
    headers.Authorization = `Bearer ${key}`
  }
  if (args.isReconnect && args.lastSeq > 0) {
    headers['Last-Event-ID'] = String(args.lastSeq)
  }
  return { url, headers }
}

function isNonRetryableStatus(status: number): boolean {
  return status === 400 || status === 401 || status === 403 || status === 404
}

async function readHttpFailure(response: Response): Promise<SchedulerApiError> {
  let detail = ''
  try {
    detail = await response.text()
  } catch {
    detail = ''
  }
  try {
    const parsed = JSON.parse(detail) as { error?: { code?: string; message?: string } }
    if (parsed?.error?.message) {
      return new SchedulerApiError({
        status: response.status,
        code: parsed.error.code || 'http_error',
        message: parsed.error.message,
      })
    }
  } catch {
    // 非 JSON 响应体走常规文本错误
  }
  return new SchedulerApiError({
    status: response.status,
    code: response.status === 401 ? 'unauthorized' : 'http_error',
    message: detail.trim() || `SSE 连接失败（HTTP ${response.status}）`,
  })
}

function normalizeStreamError(error: unknown): SchedulerApiError {
  if (error instanceof SchedulerApiError) return error
  return new SchedulerApiError({
    status: 0,
    code: 'stream_error',
    message: String((error as { message?: string })?.message || error || 'SSE 连接中断'),
  })
}

async function cancelReaderQuietly(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader.cancel()
  } catch {
    // 读取器已在远端关闭时 cancel 可能报错，忽略清理异常
  }
}

export function openSessionEventStream(options: SessionEventStreamOptions): SessionEventStreamHandle {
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
    const event = parseSchedulerSseEvent(frame)
    if (event.seq <= lastSeq) return
    lastSeq = event.seq
    if (isTerminalSessionEvent(event)) terminalSeen = true
    options.onEvent(event)
  }

  const processChunk = (parser: SseFrameParser, chunk: Uint8Array): boolean => {
    for (const frame of parser.push(chunk)) {
      emitFrame(frame)
      if (closed || terminalSeen) return false
    }
    return true
  }

  const consumeBody = async (reader: ReadableStreamDefaultReader<Uint8Array>): Promise<void> => {
    const parser = new SseFrameParser()
    try {
      while (!closed && !terminalSeen) {
        const { done, value } = await reader.read()
        if (done) break
        if (value && value.byteLength > 0 && !processChunk(parser, value)) return
      }
      if (!closed && !terminalSeen) {
        const tailFrame = parser.finish()
        if (tailFrame) emitFrame(tailFrame)
      }
    } finally {
      await cancelReaderQuietly(reader)
    }
  }

  const finishOrReconnect = (): void => {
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
      const apiError = await readHttpFailure(response)
      if (!closed) options.onError?.(apiError)
      if (isNonRetryableStatus(response.status)) {
        if (!closed) options.onEnd?.()
        return
      }
      finishOrReconnect()
      return
    }
    if (!response.body) {
      throw new SchedulerApiError({
        status: response.status,
        code: 'stream_unavailable',
        message: '服务端未返回可读 SSE 流体',
      })
    }
    attempt = 0
    if (!closed) options.onOpen?.()
    await consumeBody(response.body.getReader())
    finishOrReconnect()
  }

  const connect = async (isReconnect: boolean): Promise<void> => {
    if (closed || terminalSeen) return
    const controller = new AbortController()
    activeController = controller
    const { url, headers } = buildStreamRequest({
      baseUrl,
      apiKey: options.apiKey,
      sessionId: options.sessionId,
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
      options.onError?.(normalizeStreamError(error))
      finishOrReconnect()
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
