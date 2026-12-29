import { describe, expect, it, vi } from 'vitest'
import { openSessionEventStream, SseFrameParser } from './sseStream'
import type { SchedulerEvent } from './types'

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function makeWireFrame(event: SchedulerEvent): string {
  return `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
}

function streamFromChunks(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk)
      controller.close()
    },
  })
}

describe('scheduler sseStream', () => {
  it('SseFrameParser 正确处理 LF/CRLF、注释保活、多行 data、UTF-8 跨分片与 EOF 冲刷', () => {
    const parser = new SseFrameParser()
    const frames1 = parser.push(
      encode(':keepalive\n\nretry: 3000\n\ndata: first\n\nid: 2\r\nevent: turn.started\r\ndata:  spaced\r\n\r\n'),
    )
    expect(frames1).toEqual([
      { id: null, event: null, data: 'first' },
      { id: '2', event: 'turn.started', data: ' spaced' },
    ])

    // 在多字节中文 UTF-8 字符中间切分
    const wire = 'id: 7\nevent: message.delta\ndata: 你好，世界！\n\ndata: line 1\ndata: line 2'
    const raw = encode(wire)
    const splitPos = encode('id: 7\nevent: message.delta\ndata: ').length + 1
    const partA = parser.push(raw.slice(0, splitPos))
    const partB = parser.push(raw.slice(splitPos))
    const combined = [...partA, ...partB]
    expect(combined).toEqual([{ id: '7', event: 'message.delta', data: '你好，世界！' }])
    expect(parser.finish()).toEqual({ id: null, event: null, data: 'line 1\nline 2' })
  })

  it('通过 Authorization Bearer 头连接 SSE（绝不在 URL 传密钥），支持去重、Last-Event-ID 断点续传与终端事件收敛', async () => {
    const ev1: SchedulerEvent = {
      v: 1,
      seq: 3,
      ts: '2026-12-29T00:00:01.000Z',
      session_id: 's1',
      turn: 1,
      type: 'message.delta',
      text: '你好',
    }
    const ev2: SchedulerEvent = {
      v: 1,
      seq: 4,
      ts: '2026-12-29T00:00:02.000Z',
      session_id: 's1',
      turn: null,
      type: 'session.stopped',
      reason: 'done',
    }

    const requests: Array<{ url: string; headers: Record<string, string> }> = []
    let attempt = 0
    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      attempt += 1
      requests.push({
        url: String(input),
        headers: (init?.headers ?? {}) as Record<string, string>,
      })
      if (attempt === 1) {
        // 首次连接发送 seq=3 并重复发一次 seq=3，随后断开触发重连
        return new Response(
          streamFromChunks([encode(makeWireFrame(ev1)), encode(makeWireFrame(ev1))]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        )
      }
      // 重连时回放 seq=3（应被去重）+ seq=4 终端事件
      return new Response(
        streamFromChunks([encode(makeWireFrame(ev1) + makeWireFrame(ev2))]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      )
    })

    const received: SchedulerEvent[] = []
    let endedResolve = () => {}
    const ended = new Promise<void>((resolve) => {
      endedResolve = resolve
    })

    const handle = openSessionEventStream({
      baseUrl: 'http://127.0.0.1:9380',
      apiKey: 'top-secret-key',
      sessionId: 's1',
      afterSeq: 2,
      initialReconnectMs: 50,
      maxReconnectMs: 100,
      fetchImpl: fetchMock,
      onEvent: (ev) => received.push(ev),
      onEnd: () => endedResolve(),
    })

    await ended
    expect(received).toEqual([ev1, ev2])
    expect(handle.getLastSeq()).toBe(4)
    expect(requests).toHaveLength(2)

    // 首次请求走 after_seq=2，且 Bearer 仅在请求头
    expect(requests[0].url).toBe('http://127.0.0.1:9380/v1/sessions/s1/stream?after_seq=2')
    expect(requests[0].headers.Authorization).toBe('Bearer top-secret-key')
    expect(requests[0].url).not.toContain('top-secret-key')
    expect(requests[0].url).not.toContain('token=')

    // 断线重连携带 Last-Event-ID: 3 与 after_seq=3
    expect(requests[1].url).toBe('http://127.0.0.1:9380/v1/sessions/s1/stream?after_seq=3')
    expect(requests[1].headers['Last-Event-ID']).toBe('3')
    expect(requests[1].headers.Authorization).toBe('Bearer top-secret-key')
    handle.close()
  })

  it('收到 401 鉴权失败立即报错并停止重连', async () => {
    const fetchMock: typeof fetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: { code: 'unauthorized', message: 'bad key' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    const errors: string[] = []
    let endedResolve = () => {}
    const ended = new Promise<void>((resolve) => {
      endedResolve = resolve
    })

    openSessionEventStream({
      baseUrl: 'http://127.0.0.1:9380',
      apiKey: 'bad',
      sessionId: 's1',
      initialReconnectMs: 50,
      fetchImpl: fetchMock,
      onEvent: () => {},
      onError: (err) => errors.push(`${err.status}:${err.code}`),
      onEnd: () => endedResolve(),
    })

    await ended
    expect(errors).toEqual(['401:unauthorized'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
