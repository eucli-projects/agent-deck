// 运行进程账本与已停止会话无感自动续聊 Store 测试：
// 验证 GET /v1/processes、停止插件/底层 Agent 进程与错误反馈，以及对 stopped 可恢复会话直接发送消息自动续聊并重挂 SSE。

import { describe, expect, it, vi } from 'vitest'
import { createDeckStore } from './deckStore'
import { agentProcessStopKey, hostProcessStopKey } from './processOps'
import type { PluginSummary, ProcessListResponse, SessionDetail } from './types'

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

type MockRoute = {
  match: (method: string, path: string) => boolean
  run: (body?: unknown) => Response
}

function createRouteFetch(
  routes: MockRoute[],
  onCall?: (entry: { method: string; path: string; body?: unknown }) => void,
): typeof fetch {
  return vi.fn(async (input, init) => {
    const parsed = new URL(String(input))
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : undefined
    onCall?.({ method, path: parsed.pathname, body })
    const hit = routes.find((r) => r.match(method, parsed.pathname))
    return hit ? hit.run(body) : jsonRes({ error: { code: 'not_found', message: parsed.pathname } }, 404)
  })
}

function makePlugin(overrides: Partial<PluginSummary> = {}): PluginSummary {
  return {
    id: 'antigravity',
    name: 'Antigravity Native ACP Plugin',
    description: 'Antigravity',
    version: '0.2.0',
    enabled: true,
    running: true,
    health: { status: 'ready' },
    capabilities: {
      resume: true,
      multimodalImage: true,
      steering: false,
      elicitation: false,
      configOptions: true,
      commands: true,
      plan: true,
      usage: true,
    },
    options: [],
    user_config: {},
    ...overrides,
  }
}

function makeSession(id: string, state: SessionDetail['snapshot']['state']): SessionDetail {
  return {
    record: {
      id,
      plugin_id: 'antigravity',
      cwd: '/repo/demo',
      state,
      options: {},
      permission_policy: 'manual',
      idle_ttl_secs: 0,
      last_seq: 4,
      created_at: '2026-12-31T10:00:00.000Z',
      updated_at: '2026-12-31T10:00:00.000Z',
      last_activity_at: '2026-12-31T10:00:00.000Z',
    },
    snapshot: {
      state,
      last_seq: 4,
      assistant_chars: 0,
      assistant_text_preview: '',
      active_tools: [],
      plan: [],
      pending_permissions: [],
      pending_elicitation: null,
      options: [],
      usage: {},
      last_error: null,
    },
    queued_prompts: 0,
  }
}

describe('DeckStore 运行进程账本与无感自动续聊', () => {
  it('connectAndSync 自动同步运行进程账本，支持手动停止底层 Agent 进程与插件宿主并自动回刷状态', async () => {
    const calls: Array<{ method: string; path: string; body?: unknown }> = []
    const notices: Array<{ msg: string; kind?: string }> = []
    let processesState: ProcessListResponse = {
      plugins: [
        {
          plugin_id: 'antigravity',
          plugin_name: 'Antigravity Native ACP Plugin',
          running: true,
          host_pid: 9001,
          host_memory_bytes: 20 * 1024 * 1024,
          host_started_at: '2026-12-31T10:00:00.000Z',
          processes: [
            {
              process_id: 'shared:default',
              kind: 'shared',
              pid: 9002,
              memory_bytes: 256 * 1024 * 1024,
              command: 'agy acp',
              cwd: '/repo/demo',
              session_ids: ['s-1'],
              started_at: '2026-12-31T10:00:02.000Z',
            },
          ],
        },
      ],
      total_host_processes: 1,
      total_agent_processes: 1,
      total_memory_bytes: 276 * 1024 * 1024,
    }
    let failNextStop = false

    const fetchMock = createRouteFetch(
      [
        {
          match: (_m, p) => p === '/health',
          run: () =>
            jsonRes({
              status: 'ok',
              service: 'eucli-agent-scheduler',
              version: '0.7.0',
              active_sessions: 1,
              installed_plugins: 1,
            }),
        },
        { match: (m, p) => m === 'GET' && p === '/v1/plugins', run: () => jsonRes({ plugins: [makePlugin()] }) },
        {
          match: (m, p) => m === 'GET' && p === '/v1/sessions',
          run: () => jsonRes({ sessions: [makeSession('s-1', 'idle')] }),
        },
        { match: (m, p) => m === 'GET' && p === '/v1/workflows', run: () => jsonRes({ workflows: [] }) },
        { match: (m, p) => m === 'GET' && p === '/v1/processes', run: () => jsonRes(processesState) },
        {
          match: (m, p) => m === 'POST' && p === '/v1/plugins/antigravity/processes/stop',
          run: () => {
            if (failNextStop) {
              return jsonRes({ error: { code: 'internal_error', message: '停止超时' } }, 500)
            }
            processesState = {
              plugins: [{ ...processesState.plugins[0], processes: [] }],
              total_host_processes: 1,
              total_agent_processes: 0,
              total_memory_bytes: 20 * 1024 * 1024,
            }
            return jsonRes({ stopped: true, plugin_id: 'antigravity', process_id: 'shared:default' })
          },
        },
        {
          match: (m, p) => m === 'POST' && p === '/v1/plugins/antigravity/stop',
          run: () => {
            processesState = { plugins: [], total_host_processes: 0, total_agent_processes: 0, total_memory_bytes: 0 }
            return jsonRes({ stopped: true, plugin_id: 'antigravity', closed_session_ids: ['s-1'] })
          },
        },
        { match: (_m, p) => p.endsWith('/events'), run: () => jsonRes({ events: [] }) },
        { match: (_m, p) => p.endsWith('/stream'), run: () => new Response(new ReadableStream(), { status: 200 }) },
      ],
      (entry) => calls.push(entry),
    )

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      fetchImpl: fetchMock,
      notify: (msg, kind) => notices.push({ msg, kind }),
    })

    await store.connectAndSync()
    await vi.waitFor(() => {
      expect(store.getSnapshot().processTotals).toEqual({
        hostProcesses: 1,
        agentProcesses: 1,
        memoryBytes: 276 * 1024 * 1024,
      })
    })

    // 停止失败场景：必须明确暴露错误并清空 stopping key
    failNextStop = true
    const failed = await store.stopManagedProcess('antigravity', 'shared:default')
    expect(failed).toBe(false)
    expect(store.getSnapshot().stoppingProcessKeys.has(agentProcessStopKey('antigravity', 'shared:default'))).toBe(false)
    expect(notices.some((n) => n.kind === 'error' && n.msg.includes('停止超时'))).toBe(true)

    // 停止底层共享进程成功：清空子进程列表
    failNextStop = false
    const stoppedAgent = await store.stopManagedProcess('antigravity', 'shared:default')
    expect(stoppedAgent).toBe(true)
    expect(
      calls.some(
        (c) =>
          c.method === 'POST' &&
          c.path === '/v1/plugins/antigravity/processes/stop' &&
          (c.body as { process_id?: string })?.process_id === 'shared:default',
      ),
    ).toBe(true)
    expect(store.getSnapshot().processTotals.agentProcesses).toBe(0)

    // 停止插件宿主成功：清空插件进程组
    const stoppedHost = await store.stopPluginHost('antigravity')
    expect(stoppedHost).toBe(true)
    expect(store.getSnapshot().stoppingProcessKeys.has(hostProcessStopKey('antigravity'))).toBe(false)
    expect(store.getSnapshot().processGroups).toEqual([])
    expect(store.getSnapshot().processTotals.hostProcesses).toBe(0)
    store.dispose()
  })

  it('已停止会话直接发消息时跳过手动 /resume，直接投递 /prompts 并在接受后重挂 SSE 与刷新进程计数', async () => {
    const timelineOrder: string[] = []
    const fetchMock = createRouteFetch([
      {
        match: (_m, p) => p === '/health',
        run: () =>
          jsonRes({
            status: 'ok',
            service: 'eucli-agent-scheduler',
            version: '0.7.0',
            active_sessions: 1,
            installed_plugins: 1,
          }),
      },
      { match: (m, p) => m === 'GET' && p === '/v1/plugins', run: () => jsonRes({ plugins: [makePlugin()] }) },
      {
        match: (m, p) => m === 'GET' && p === '/v1/sessions',
        run: () => jsonRes({ sessions: [makeSession('s-stopped', 'stopped')] }),
      },
      { match: (m, p) => m === 'GET' && p === '/v1/workflows', run: () => jsonRes({ workflows: [] }) },
      {
        match: (m, p) => m === 'GET' && p === '/v1/processes',
        run: () => {
          timelineOrder.push('GET /v1/processes')
          return jsonRes({ plugins: [], total_host_processes: 0, total_agent_processes: 0, total_memory_bytes: 0 })
        },
      },
      { match: (_m, p) => p === '/v1/sessions/s-stopped/events', run: () => jsonRes({ events: [] }) },
      {
        match: (_m, p) => p === '/v1/sessions/s-stopped/resume',
        run: () => {
          timelineOrder.push('POST /resume')
          return jsonRes(makeSession('s-stopped', 'idle'))
        },
      },
      {
        match: (_m, p) => p === '/v1/sessions/s-stopped/prompts',
        run: () => {
          timelineOrder.push('POST /prompts')
          return jsonRes({ turn: 2, queued: false, position: 0 }, 202)
        },
      },
      {
        match: (_m, p) => p === '/v1/sessions/s-stopped/stream',
        run: () => {
          timelineOrder.push('GET /stream')
          return new Response(new ReadableStream(), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
        },
      },
    ])

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      fetchImpl: fetchMock,
    })

    await store.connectAndSync()
    timelineOrder.length = 0

    store.setComposerDraft('s-stopped', '直接继续上文任务')
    await store.sendMessage('s-stopped')

    // 严禁再走老的手动 /resume；先投递 /prompts 让服务端透明唤醒，再重挂 SSE 并静默刷新进程账本
    expect(timelineOrder).not.toContain('POST /resume')
    const promptIdx = timelineOrder.indexOf('POST /prompts')
    const streamIdx = timelineOrder.indexOf('GET /stream')
    const procIdx = timelineOrder.indexOf('GET /v1/processes')
    expect(promptIdx).toBeGreaterThanOrEqual(0)
    expect(streamIdx).toBeGreaterThan(promptIdx)
    expect(procIdx).toBeGreaterThan(promptIdx)
    expect(store.getSnapshot().draftBySessionId['s-stopped']).toBe('')
    store.dispose()
  })
})
