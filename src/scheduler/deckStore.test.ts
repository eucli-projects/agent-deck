import { describe, expect, it, vi } from 'vitest'
import packageJson from '../../package.json'
import { DEFAULT_DESK_ID, deskSessionRowId } from '../ui/desk/model'
import { createDeckStore } from './deckStore'
import { activeSessionDeskItemIds, activeWorkflowDeskItemIds } from './deskActions'
import type { PluginSummary, SchedulerEvent, SessionDetail, WorkflowDefinition } from './types'

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function makePlugin(overrides: Partial<PluginSummary> = {}): PluginSummary {
  return {
    id: 'codex-agent',
    name: 'Codex Agent',
    description: 'Codex 调度插件',
    version: '1.0.0',
    enabled: true,
    running: true,
    health: { status: 'ready' },
    capabilities: {
      resume: true,
      multimodalImage: true,
      steering: true,
      elicitation: true,
      configOptions: true,
      commands: false,
      plan: true,
      usage: true,
    },
    options: [
      {
        id: 'model',
        name: '模型',
        category: 'model',
        option_type: 'select',
        choices: [{ value: 'gpt-5', label: 'GPT-5' }],
        default_value: 'gpt-5',
      },
    ],
    user_config: {},
    ...overrides,
  }
}

function makeSession(id: string, state: SessionDetail['snapshot']['state'] = 'idle'): SessionDetail {
  return {
    record: {
      id,
      plugin_id: 'codex-agent',
      cwd: '/repo/project',
      state,
      options: { model: 'gpt-5' },
      permission_policy: 'manual',
      idle_ttl_secs: 600,
      last_seq: 0,
      created_at: '2026-12-29T10:00:00.000Z',
      updated_at: '2026-12-29T10:00:00.000Z',
      last_activity_at: '2026-12-29T10:00:00.000Z',
    },
    snapshot: {
      state,
      last_seq: 0,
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

function createControllableSseStream() {
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      controller = ctrl
    },
  })
  return {
    stream,
    pushEvent(ev: SchedulerEvent) {
      controller?.enqueue(encoder.encode(`id: ${ev.seq}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`))
    },
    close() {
      controller?.close()
    },
  }
}

describe('DeckStore 调度状态与交互编排', () => {
  it('连接测试验证 Bearer 鉴权，保存配置后同步插件/会话并支持新建会话、流式事件、插话与审批', async () => {
    const sse = createControllableSseStream()
    const persistedSchedulers: unknown[] = []
    const persistedDesks: unknown[] = []
    const sentBodies: Record<string, unknown> = {}

    const handlers: Array<{
      match: (method: string, url: string) => boolean
      run: (body?: unknown) => Response
    }> = [
      { match: (m, u) => m === 'GET' && u.endsWith('/v1/plugins'), run: () => jsonRes({ plugins: [makePlugin()] }) },
      { match: (_, u) => u.includes('/v1/plugins/codex-agent?probe_options=true'), run: () => jsonRes({ plugin: makePlugin(), options: makePlugin().options }) },
      { match: (m, u) => m === 'GET' && u.endsWith('/v1/sessions'), run: () => jsonRes({ sessions: [] }) },
      { match: (m, u) => m === 'POST' && u.endsWith('/v1/sessions'), run: (b) => { sentBodies.createSession = b; return jsonRes(makeSession('sess-new'), 201) } },
      { match: (_, u) => u.includes('/v1/sessions/sess-new/stream'), run: () => new Response(sse.stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }) },
      { match: (_, u) => u.endsWith('/v1/sessions/sess-new/prompts'), run: (b) => { sentBodies.prompt = b; return jsonRes({ turn: 1, queued: false, position: 0 }, 202) } },
      { match: (_, u) => u.endsWith('/v1/sessions/sess-new/steer'), run: (b) => { sentBodies.steer = b; return jsonRes({ turn: 1, outcome: 'injected' }) } },
      { match: (_, u) => u.endsWith('/v1/sessions/sess-new/permissions/perm-9'), run: (b) => { sentBodies.permission = b; return jsonRes({ answered: true, request_id: 'perm-9' }) } },
      { match: (_, u) => u.endsWith('/v1/sessions/sess-new/cancel'), run: () => { sentBodies.cancel = true; return jsonRes({ cancelled: true }) } },
    ]

    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const headers = (init?.headers ?? {}) as Record<string, string>
      if (url.endsWith('/health')) {
        return jsonRes({ status: 'ok', service: 'eucli-agent-scheduler', version: '0.6.0', active_sessions: 0, installed_plugins: 1 })
      }
      if (headers.Authorization !== 'Bearer valid-key') {
        return jsonRes({ error: { code: 'unauthorized', message: 'invalid bearer token' } }, 401)
      }
      const parsedBody = init?.body ? JSON.parse(String(init.body)) : undefined
      const route = handlers.find((h) => h.match(method, url))
      return route ? route.run(parsedBody) : jsonRes({ error: { code: 'not_found', message: `unhandled ${method} ${url}` } }, 404)
    })

    const store = createDeckStore({
      fetchImpl: fetchMock,
      persistScheduler: (cfg) => {
        persistedSchedulers.push(cfg)
      },
      persistDesks: (desks) => {
        persistedDesks.push(desks)
      },
    })

    // 错误密钥测试应暴露 401 异常
    const badOk = await store.testConnection({ url: 'http://127.0.0.1:9380', apiKey: 'bad-key' })
    expect(badOk).toBe(false)
    expect(store.getSnapshot().health.status).toBe('error')

    // 正确密钥保存并自动连通
    const savedOk = await store.saveConnection({ url: 'http://127.0.0.1:9380', apiKey: 'valid-key' })
    expect(savedOk).toBe(true)
    expect(persistedSchedulers).toEqual([{ url: 'http://127.0.0.1:9380', apiKey: 'valid-key' }])
    expect(store.getSnapshot().plugins).toHaveLength(1)

    // 打开新建会话并创建
    store.openNewSessionDialog()
    store.updateNewSessionDraft({ cwd: '/repo/project', permissionPolicy: 'auto_approve_reads' })
    const created = await store.createNewSession()
    expect(created?.record.id).toBe('sess-new')
    expect(sentBodies.createSession).toMatchObject({
      plugin_id: 'codex-agent',
      cwd: '/repo/project',
      permission_policy: 'auto_approve_reads',
    })
    expect(store.getSnapshot().activeSessionId).toBe('sess-new')

    // 发送首条消息
    store.setComposerDraft('sess-new', '分析代码结构')
    await store.sendMessage('sess-new')
    expect(sentBodies.prompt).toMatchObject({
      blocks: [{ type: 'text', text: '分析代码结构' }],
      queue: true,
    })

    // 推入运行中 SSE 事件并触发运行中插话
    sse.pushEvent({
      v: 1,
      seq: 1,
      ts: '2026-12-29T10:00:01.000Z',
      session_id: 'sess-new',
      turn: 1,
      type: 'turn.started',
      prompt: '分析代码结构',
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.getSnapshot().sessionsById['sess-new'].snapshot.state).toBe('running')

    store.setComposerDraft('sess-new', '顺便检查单测')
    await store.sendMessage('sess-new')
    expect(sentBodies.steer).toMatchObject({
      blocks: [{ type: 'text', text: '顺便检查单测' }],
    })

    // 推入权限请求并点击拒绝选项 -> allow: false
    sse.pushEvent({
      v: 1,
      seq: 2,
      ts: '2026-12-29T10:00:02.000Z',
      session_id: 'sess-new',
      turn: 1,
      type: 'permission.requested',
      request_id: 'perm-9',
      title: '删除临时目录',
      options: [
        { id: 'allow-1', name: '允许', kind: 'allow_once' },
        { id: 'deny-1', name: '拒绝', kind: 'reject_once' },
      ],
    })
    await Promise.resolve()
    await Promise.resolve()
    await store.respondPermission('perm-9', 'deny-1', 'sess-new')
    expect(sentBodies.permission).toEqual({ allow: false, option_id: 'deny-1' })

    // 停止会话
    await store.cancelActiveTurn('sess-new')
    expect(sentBodies.cancel).toBe(true)

    // 多桌面分组与拖拽持久化
    store.createGroup()
    const groupItem = store
      .getSnapshot()
      .desks.spaces.desks[0].items.find((item) => item.type === 'group')
    expect(groupItem?.type).toBe('group')
    if (groupItem?.type === 'group') {
      store.moveUnitToGroupEnd(deskSessionRowId('sess-new'), groupItem.group.id)
      const movedGroup = store
        .getSnapshot()
        .desks.spaces.desks[0].items.find((item) => item.type === 'group')
      expect(movedGroup?.type === 'group' && movedGroup.group.sessionIds).toEqual(['sess-new'])
    }
    expect(persistedDesks.length).toBeGreaterThan(0)

    store.disconnect()
    expect(store.getSnapshot().health.status).toBe('disconnected')
    expect(store.getSnapshot().connection.apiKey).toBe('valid-key')
    sse.close()
    store.dispose()
  })

  it('支持商店安装、离线 ZIP Schema 缓存、插件启停配置、五类提问提交与后台完成红点清理', async () => {
    const sseBg = createControllableSseStream()
    const captured: Record<string, unknown> = {}
    const installedPlugin = makePlugin({ id: 'claude-agent', name: 'Claude Agent', version: '1.1.0' })

    const routes: Array<{ match: (m: string, u: string) => boolean; run: (b?: unknown) => Response }> = [
      { match: (_, u) => u.endsWith('/health'), run: () => jsonRes({ status: 'ok', service: 'eucli-agent-scheduler', version: '0.6.0', active_sessions: 2, installed_plugins: 1 }) },
      { match: (m, u) => m === 'GET' && u.endsWith('/v1/plugins'), run: () => jsonRes({ plugins: [makePlugin()] }) },
      { match: (_, u) => u.endsWith('/v1/store/plugins'), run: () => jsonRes({ catalog: { schemaVersion: 1, updatedAt: '2026-12-29T00:00:00Z', plugins: [] }, plugins: [{ id: 'claude-agent', name: 'Claude Agent', description: 'Anthropic', versions: [{ version: '1.1.0', publishedAt: '2026-12-29T00:00:00Z', schedulerCompatibility: '^0.6', protocolVersion: 1, capabilities: installedPlugin.capabilities, artifacts: [{ os: 'windows', arch: 'x86_64', url: 'https://example.com/p.zip', sha256: 'a'.repeat(64), sizeBytes: 1024 }] }], update_available: false, compatible_latest_version: '1.1.0' }] }) },
      { match: (_, u) => u.endsWith('/v1/plugins/claude-agent/install'), run: () => jsonRes({ result: { plugin_id: 'claude-agent', version: '1.1.0', current: { pluginId: 'claude-agent', version: '1.1.0', source: 'store', installedAt: '2026-12-29T00:00:00Z', updatedAt: '2026-12-29T00:00:00Z' }, manifest: { protocolVersion: 1, id: 'claude-agent', name: 'Claude Agent', description: '', version: '1.1.0', schedulerCompatibility: '^0.6', hosting: { resident: true, start: 'lazy', restart: 'on-failure', stopTimeoutMs: 5000 }, binaries: [], capabilities: installedPlugin.capabilities, configSchema: { type: 'object', properties: { region: { type: 'string', title: '区域' } } } }, state: { pluginId: 'claude-agent', operationId: 'op1', action: 'install', stage: 'completed', cancellable: false, startedAt: '2026-12-29T00:00:00Z', updatedAt: '2026-12-29T00:00:00Z' } }, plugin: installedPlugin }) },
      { match: (_, u) => u.endsWith('/v1/plugins/claude-agent/disable'), run: () => jsonRes({ plugin: { ...installedPlugin, enabled: false, health: { status: 'disabled' } } }) },
      { match: (_, u) => u.endsWith('/v1/plugins/claude-agent/config'), run: (b) => { captured.config = b; return jsonRes({ plugin: { ...installedPlugin, user_config: { region: 'us' } } }) } },
      { match: (m, u) => m === 'GET' && u.endsWith('/v1/sessions'), run: () => jsonRes({ sessions: [makeSession('s-fg'), makeSession('s-bg', 'running')] }) },
      { match: (_, u) => u.includes('/v1/sessions/s-fg/events'), run: () => jsonRes({ events: [] }) },
      { match: (_, u) => u.includes('/v1/sessions/s-bg/events'), run: () => jsonRes({ events: [] }) },
      { match: (_, u) => u.includes('/v1/sessions/s-fg/stream'), run: () => new Response(createControllableSseStream().stream, { status: 200 }) },
      { match: (_, u) => u.includes('/v1/sessions/s-bg/stream'), run: () => new Response(sseBg.stream, { status: 200 }) },
      { match: (_, u) => u.endsWith('/v1/sessions/s-bg/elicitations/elic-5'), run: (b) => { captured.elicitation = b; return jsonRes({ answered: true, request_id: 'elic-5', status: 'submitted' }) } },
    ]

    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : undefined
      const hit = routes.find((r) => r.match(method, url))
      return hit ? hit.run(body) : jsonRes({ error: { code: 'not_found', message: url } }, 404)
    })

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      fetchImpl: fetchMock,
    })

    await store.connectAndSync()
    await store.refreshStore()
    expect(store.getSnapshot().storePlugins[0]?.id).toBe('claude-agent')

    await store.installStorePlugin('claude-agent', '1.1.0')
    expect(store.getSnapshot().pluginSchemasById['claude-agent']).toBeTruthy()
    await store.togglePluginEnabled('claude-agent', false)
    expect(store.getSnapshot().plugins.find((p) => p.id === 'claude-agent')?.enabled).toBe(false)
    await store.savePluginConfig('claude-agent', { region: 'us' })
    expect(captured.config).toEqual({ config: { region: 'us' } })

    // 切到 s-bg 挂载 SSE，再切回 s-fg，让 s-bg 在后台收到 turn.finished 点亮完成红点
    await store.selectSession('s-bg')
    await store.selectSession('s-fg')
    sseBg.pushEvent({
      v: 1,
      seq: 1,
      ts: '2026-12-29T10:01:00.000Z',
      session_id: 's-bg',
      turn: 1,
      type: 'turn.finished',
      stop_reason: 'end_turn',
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(store.getSnapshot().unreadCompletedIds.has('s-bg')).toBe(true)

    await store.selectSession('s-bg')
    expect(store.getSnapshot().unreadCompletedIds.has('s-bg')).toBe(false)

    // 提交结构化提问答案
    await store.submitElicitation('elic-5', {
      branch: 'main',
      env: 'prod',
      checks: ['lint', 'unit'],
      confirm: true,
      retries: 3,
    }, 's-bg')
    expect(captured.elicitation).toEqual({
      status: 'submitted',
      answers: { branch: 'main', env: 'prod', checks: ['lint', 'unit'], confirm: true, retries: 3 },
    })

    sseBg.close()
    store.dispose()
  })

  it('运行中插话请求失败或被拒绝时保留草稿与附件且不残留僵尸队列项，仅 queued 入队', async () => {
    const sse = createControllableSseStream()
    let steerMode: 'fail' | 'rejected' | 'queued' | 'injected' = 'fail'
    const notices: Array<{ msg: string; kind?: string }> = []

    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url.endsWith('/health')) {
        return jsonRes({
          status: 'ok',
          service: 'eucli-agent-scheduler',
          version: '0.6.0',
          active_sessions: 1,
          installed_plugins: 1,
        })
      }
      if (method === 'GET' && url.endsWith('/v1/plugins')) return jsonRes({ plugins: [makePlugin()] })
      if (method === 'GET' && url.endsWith('/v1/sessions')) return jsonRes({ sessions: [makeSession('s-run', 'running')] })
      if (url.includes('/v1/sessions/s-run/events')) return jsonRes({ events: [] })
      if (url.includes('/v1/sessions/s-run/stream')) return new Response(sse.stream, { status: 200 })
      if (method === 'POST' && url.endsWith('/v1/sessions/s-run/steer')) {
        if (steerMode === 'fail') {
          return jsonRes({ error: { code: 'internal_error', message: '网络异常' } }, 500)
        }
        if (steerMode === 'rejected') {
          return jsonRes({ outcome: 'rejected', reason: '工具执行中暂不可插话' })
        }
        if (steerMode === 'queued') {
          return jsonRes({ outcome: 'queued' })
        }
        return jsonRes({ outcome: 'injected' })
      }
      return jsonRes({ error: { code: 'not_found', message: url } }, 404)
    })

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      fetchImpl: fetchMock,
      notify: (msg, kind) => notices.push({ msg, kind }),
    })

    await store.connectAndSync()
    await store.selectSession('s-run')

    // 1. 插话接口 500 失败：保留草稿，队列必须为空
    store.setComposerDraft('s-run', '重要插话不能丢')
    await store.sendMessage('s-run')
    expect(store.getSnapshot().draftBySessionId['s-run']).toBe('重要插话不能丢')
    expect(store.getSnapshot().interjectionsBySessionId['s-run'] ?? []).toHaveLength(0)

    // 2. 插话返回 rejected：保留草稿并给出提示，队列必须为空
    steerMode = 'rejected'
    await store.sendMessage('s-run')
    expect(store.getSnapshot().draftBySessionId['s-run']).toBe('重要插话不能丢')
    expect(store.getSnapshot().interjectionsBySessionId['s-run'] ?? []).toHaveLength(0)
    expect(notices.some((n) => n.msg.includes('工具执行中暂不可插话'))).toBe(true)

    // 3. 插话返回 injected：清空草稿且不残留待发送队列项
    steerMode = 'injected'
    await store.sendMessage('s-run')
    expect(store.getSnapshot().draftBySessionId['s-run']).toBe('')
    expect(store.getSnapshot().interjectionsBySessionId['s-run'] ?? []).toHaveLength(0)

    // 4. 插话返回 queued：清空草稿并进入待发送队列
    steerMode = 'queued'
    store.setComposerDraft('s-run', '排入下回合')
    await store.sendMessage('s-run')
    expect(store.getSnapshot().draftBySessionId['s-run']).toBe('')
    expect(store.getSnapshot().interjectionsBySessionId['s-run']).toHaveLength(1)
    expect(store.getSnapshot().interjectionsBySessionId['s-run']?.[0]?.text).toBe('排入下回合')

    sse.close()
    store.dispose()
  })

  it('启动探活失败后点击测试连接（同已保存配置）应立即同步插件与会话，无需先去插件页手动刷新', async () => {
    let online = false
    const antigravity = makePlugin({ id: 'antigravity', name: 'Antigravity Native ACP Plugin' })
    const codex = makePlugin({ id: 'codex', name: 'Codex Native App-Server Plugin' })
    const existingSession = makeSession('sess-existing', 'idle')

    const fetchMock: typeof fetch = vi.fn(async (input) => {
      if (!online) throw new TypeError('Failed to fetch')
      const url = String(input)
      if (url.endsWith('/health')) {
        return jsonRes({
          status: 'ok',
          service: 'eucli-agent-scheduler',
          version: '0.3.1',
          active_sessions: 1,
          installed_plugins: 2,
        })
      }
      if (url.endsWith('/v1/plugins')) return jsonRes({ plugins: [antigravity, codex] })
      if (url.endsWith('/v1/sessions')) return jsonRes({ sessions: [existingSession] })
      if (url.includes('/v1/sessions/sess-existing/events')) return jsonRes({ events: [] })
      if (url.includes('/v1/sessions/sess-existing/stream')) {
        return new Response(createControllableSseStream().stream, { status: 200 })
      }
      if (url.includes('/v1/plugins/antigravity?probe_options=true')) {
        return jsonRes({ plugin: antigravity, options: antigravity.options })
      }
      return jsonRes({ error: { code: 'not_found', message: url } }, 404)
    })

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'saved-key' },
      fetchImpl: fetchMock,
    })

    // 1. 启动时调度服务未连通 -> error 且插件为空
    const firstOk = await store.connectAndSync({ silent: true })
    expect(firstOk).toBe(false)
    expect(store.getSnapshot().health.status).toBe('error')
    expect(store.getSnapshot().plugins).toHaveLength(0)

    // 2. 服务端恢复后用户点击「测试连接」（URL 与密钥与已保存一致，保存按钮禁用）
    online = true
    const testedOk = await store.testConnection({ url: 'http://127.0.0.1:9380', apiKey: 'saved-key' })
    expect(testedOk).toBe(true)
    expect(store.getSnapshot().health.status).toBe('connected')
    expect(store.getSnapshot().plugins.map((p) => p.id)).toEqual(['antigravity', 'codex'])
    expect(store.getSnapshot().sessionOrder).toEqual(['sess-existing'])

    // 3. 直接打开「新建会话」立即预选已启用插件，无需进插件页刷新
    store.openNewSessionDialog()
    expect(store.getSnapshot().newSessionDialog.pluginId).toBe('antigravity')
    store.dispose()
  })

  it('测试尚未保存的新连接参数通过时仅反馈探活信息，不伪造已连接状态', async () => {
    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = String(input)
      if (url.endsWith('/health')) {
        return jsonRes({
          status: 'ok',
          service: 'eucli-agent-scheduler',
          version: '0.3.1',
          active_sessions: 0,
          installed_plugins: 1,
        })
      }
      if (url.endsWith('/v1/plugins')) return jsonRes({ plugins: [makePlugin()] })
      return jsonRes({ error: { code: 'not_found', message: url } }, 404)
    })

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: '' },
      fetchImpl: fetchMock,
    })

    const ok = await store.testConnection({ url: 'http://127.0.0.1:9380', apiKey: 'unsaved-new-key' })
    expect(ok).toBe(true)
    expect(store.getSnapshot().health.serverVersion).toBe('0.3.1')
    expect(store.getSnapshot().health.status).toBe('disconnected')
    store.dispose()
  })

  it('打开新建会话弹窗时自动向服务端同步最新插件，并在到达后自动预选且探测运行选项', async () => {
    let remotePlugins: PluginSummary[] = []
    const codex = makePlugin({ id: 'codex', name: 'Codex Plugin' })

    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = String(input)
      if (url.endsWith('/health')) {
        return jsonRes({
          status: 'ok',
          service: 'eucli-agent-scheduler',
          version: '0.3.1',
          active_sessions: 0,
          installed_plugins: remotePlugins.length,
        })
      }
      if (url.endsWith('/v1/plugins')) return jsonRes({ plugins: remotePlugins })
      if (url.endsWith('/v1/sessions')) return jsonRes({ sessions: [] })
      if (url.includes('/v1/plugins/codex?probe_options=true')) {
        return jsonRes({ plugin: codex, options: codex.options })
      }
      return jsonRes({ error: { code: 'not_found', message: url } }, 404)
    })

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      fetchImpl: fetchMock,
    })

    // 首次连通时远端尚无插件
    await store.connectAndSync()
    expect(store.getSnapshot().plugins).toHaveLength(0)

    // 外部（如 CLI）安装了新插件，用户直接点「新建会话」
    remotePlugins = [codex]
    store.openNewSessionDialog()
    await vi.waitFor(() => {
      expect(store.getSnapshot().plugins.map((p) => p.id)).toEqual(['codex'])
      expect(store.getSnapshot().newSessionDialog.pluginId).toBe('codex')
      expect(store.getSnapshot().newSessionDialog.options).toMatchObject({ model: 'gpt-5' })
    })
    store.dispose()
  })

  it('首启同步尚在进行中就打开新建会话弹窗，同步落地后应自动补选已启用插件', async () => {
    let releasePlugins!: () => void
    const pluginsGate = new Promise<void>((resolve) => {
      releasePlugins = resolve
    })
    const codex = makePlugin({ id: 'codex', name: 'Codex Plugin' })

    const fetchMock: typeof fetch = vi.fn(async (input) => {
      const url = String(input)
      if (url.endsWith('/health')) {
        return jsonRes({
          status: 'ok',
          service: 'eucli-agent-scheduler',
          version: '0.3.1',
          active_sessions: 0,
          installed_plugins: 1,
        })
      }
      if (url.endsWith('/v1/plugins')) {
        await pluginsGate
        return jsonRes({ plugins: [codex] })
      }
      if (url.endsWith('/v1/sessions')) return jsonRes({ sessions: [] })
      if (url.includes('/v1/plugins/codex?probe_options=true')) {
        return jsonRes({ plugin: codex, options: codex.options })
      }
      return jsonRes({ error: { code: 'not_found', message: url } }, 404)
    })

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      fetchImpl: fetchMock,
    })

    const syncPromise = store.connectAndSync({ silent: true })
    store.openNewSessionDialog()
    expect(store.getSnapshot().newSessionDialog.pluginId).toBe('')

    releasePlugins()
    await syncPromise
    await Promise.resolve()
    expect(store.getSnapshot().newSessionDialog.pluginId).toBe('codex')
    store.dispose()
  })

  it('视窗客户端默认版本号直接取自 package.json 单一事实源', () => {
    const store = createDeckStore()
    expect(store.getSnapshot().health.clientVersion).toBe(packageJson.version)
    store.dispose()
  })

  it('updateSessionConfig 支持会话中热切换权限策略与动态选项，并遵循失败绝不伪造状态原则', async () => {
    const sse = createControllableSseStream()
    const patches: unknown[] = []
    const notices: Array<{ msg: string; kind?: string }> = []
    let failNextPatch = false
    let currentDetail: SessionDetail = {
      ...makeSession('sess-live', 'idle'),
      record: {
        ...makeSession('sess-live', 'idle').record,
        options: { model: 'gpt-5', effort: 'high' },
        permission_policy: 'manual',
      },
      snapshot: {
        ...makeSession('sess-live', 'idle').snapshot,
        options: [
          {
            id: 'effort',
            name: 'Effort',
            category: 'effort',
            option_type: 'select',
            choices: [
              { value: 'medium', label: 'Medium' },
              { value: 'high', label: 'High' },
            ],
            default_value: 'high',
            current_value: 'high',
          },
        ],
      },
    }

    const applyPatch = (rawBody: unknown): Response => {
      const body = JSON.parse(String(rawBody || '{}')) as {
        permission_policy?: SessionDetail['record']['permission_policy']
        options?: Record<string, unknown>
      }
      patches.push(body)
      if (failNextPatch) {
        return jsonRes({ error: { code: 'invalid_input', message: '不支持该选项取值' } }, 400)
      }
      const nextOptions = { ...currentDetail.record.options, ...(body.options ?? {}) }
      currentDetail = {
        ...currentDetail,
        record: {
          ...currentDetail.record,
          permission_policy: body.permission_policy ?? currentDetail.record.permission_policy,
          options: nextOptions,
        },
        snapshot: {
          ...currentDetail.snapshot,
          options: currentDetail.snapshot.options?.map((o) =>
            o.id in nextOptions ? { ...o, current_value: nextOptions[o.id] } : o,
          ),
        },
      }
      return jsonRes(currentDetail)
    }

    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url.endsWith('/health')) {
        return jsonRes({
          status: 'ok',
          service: 'eucli-agent-scheduler',
          version: '0.6.0',
          active_sessions: 1,
          installed_plugins: 1,
        })
      }
      if (method === 'GET' && url.endsWith('/v1/plugins')) return jsonRes({ plugins: [makePlugin()] })
      if (method === 'GET' && url.endsWith('/v1/sessions')) return jsonRes({ sessions: [currentDetail] })
      if (url.includes('/v1/sessions/sess-live/events')) {
        return jsonRes({
          events: [
            {
              v: 1,
              seq: 1,
              ts: '2026-12-29T10:00:01.000Z',
              session_id: 'sess-live',
              turn: 1,
              type: 'prompt.received',
              text: '历史消息应保留',
            },
          ],
        })
      }
      if (url.includes('/v1/sessions/sess-live/stream')) return new Response(sse.stream, { status: 200 })
      if (method === 'PATCH' && url.endsWith('/v1/sessions/sess-live')) return applyPatch(init?.body)
      return jsonRes({ error: { code: 'not_found', message: url } }, 404)
    })

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      fetchImpl: fetchMock,
      notify: (msg, kind) => notices.push({ msg, kind }),
    })

    await store.connectAndSync()
    await store.selectSession('sess-live')
    expect(store.getSnapshot().sessionsById['sess-live'].messages).toHaveLength(1)

    const ok = await store.updateSessionConfig('sess-live', {
      permission_policy: 'auto_approve_reads',
      options: { effort: 'medium' },
    })
    expect(ok).toBe(true)
    expect(patches).toEqual([{ permission_policy: 'auto_approve_reads', options: { effort: 'medium' } }])
    expect(store.getSnapshot().updatingSessionIds.has('sess-live')).toBe(false)
    expect(store.getSnapshot().sessionsById['sess-live'].record.permission_policy).toBe('auto_approve_reads')
    expect(store.getSnapshot().sessionsById['sess-live'].record.options.effort).toBe('medium')
    expect(store.getSnapshot().sessionsById['sess-live'].messages).toHaveLength(1)
    // 输入区底栏热切换操作成功不弹 Toast，避免遮挡输入区
    expect(notices).toEqual([])

    // 失败场景：严禁伪造更新后的状态
    failNextPatch = true
    const failed = await store.updateSessionConfig('sess-live', { permission_policy: 'auto_deny' })
    expect(failed).toBe(false)
    expect(store.getSnapshot().updatingSessionIds.has('sess-live')).toBe(false)
    expect(store.getSnapshot().sessionsById['sess-live'].record.permission_policy).toBe('auto_approve_reads')
    expect(notices.some((n) => n.kind === 'error' && n.msg.includes('不支持该选项取值'))).toBe(true)

    sse.close()
    store.dispose()
  })

  it('会话工作桌面仅为标签页索引：关闭不删服务端、刷新绝不复活已关项、悬空项自动清理、历史库可挂回与彻底删除', async () => {
    const deleteCalls: string[] = []
    const eventFetchIds: string[] = []
    const persistedDesks: unknown[] = []
    let serverSessions: SessionDetail[] = [makeSession('s-1'), makeSession('s-2')]

    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const routes: Array<{ hit: boolean; run: () => Response }> = [
        {
          hit: url.endsWith('/health'),
          run: () =>
            jsonRes({
              status: 'ok',
              service: 'eucli-agent-scheduler',
              version: '0.6.0',
              active_sessions: serverSessions.length,
              installed_plugins: 1,
            }),
        },
        { hit: method === 'GET' && url.endsWith('/v1/plugins'), run: () => jsonRes({ plugins: [makePlugin()] }) },
        { hit: method === 'GET' && url.endsWith('/v1/sessions'), run: () => jsonRes({ sessions: serverSessions }) },
        { hit: method === 'GET' && url.endsWith('/v1/workflows'), run: () => jsonRes({ workflows: [] }) },
        {
          hit: method === 'GET' && url.includes('/events'),
          run: () => {
            const m = /\/v1\/sessions\/([^/]+)\/events/.exec(url)
            if (m) eventFetchIds.push(m[1])
            return jsonRes({ events: [] })
          },
        },
        { hit: url.includes('/stream'), run: () => new Response(createControllableSseStream().stream, { status: 200 }) },
        {
          hit: method === 'DELETE' && url.includes('/v1/sessions/'),
          run: () => {
            deleteCalls.push(url)
            const m = /\/v1\/sessions\/([^/?]+)/.exec(url)
            if (m) serverSessions = serverSessions.filter((s) => s.record.id !== m[1])
            return jsonRes({ deleted: true })
          },
        },
      ]
      const matched = routes.find((r) => r.hit)
      return matched ? matched.run() : jsonRes({ error: { code: 'not_found', message: url } }, 404)
    })

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      initialDesks: {
        activeDeskId: DEFAULT_DESK_ID,
        spaces: {
          desks: [
            {
              id: DEFAULT_DESK_ID,
              name: '默认桌面',
              color: '#5b8def',
              items: [
                { type: 'session', sessionId: 's-1' },
                { type: 'session', sessionId: 's-2' },
              ],
            },
            {
              id: 'desk-second',
              name: '工作区二',
              color: '#22c55e',
              items: [{ type: 'session', sessionId: 's-1' }],
            },
          ],
        },
      },
      fetchImpl: fetchMock,
      persistDesks: (desks) => {
        persistedDesks.push(desks)
      },
    })

    await store.connectAndSync()
    expect(store.getSnapshot().activeSessionId).toBe('s-1')
    expect(activeSessionDeskItemIds(store.getSnapshot().desks)).toEqual(['s-1', 's-2'])

    // 1. 点击桌面 × 关闭 s-1：零 DELETE 请求、持久化新桌面、只移除当前桌面、工作区二保留、自动切到 s-2 并加载其历史
    persistedDesks.length = 0
    store.closeSessionFromActiveDesk('s-1')
    await Promise.resolve()
    expect(deleteCalls).toEqual([])
    expect(persistedDesks.length).toBe(1)
    expect(activeSessionDeskItemIds(store.getSnapshot().desks)).toEqual(['s-2'])
    expect(store.getSnapshot().desks.spaces.desks[1].items).toEqual([{ type: 'session', sessionId: 's-1' }])
    expect(store.getSnapshot().sessionsById['s-1']).toBeTruthy()
    expect(store.getSnapshot().sessionOrder).toEqual(['s-1', 's-2'])
    expect(store.getSnapshot().activeSessionId).toBe('s-2')
    expect(eventFetchIds).toContain('s-2')

    // 2. 服务端新增 s-3 且 s-1 仍在，刷新列表绝不把已关的 s-1 或外部 s-3 强行塞回当前桌面
    serverSessions = [makeSession('s-1'), makeSession('s-2'), makeSession('s-3')]
    await store.refreshSessions()
    expect(activeSessionDeskItemIds(store.getSnapshot().desks)).toEqual(['s-2'])
    expect(store.getSnapshot().sessionOrder).toEqual(['s-1', 's-2', 's-3'])

    // 3. 服务端删掉 s-2 后刷新：仅自动清理悬空 ID s-2，并持久化
    persistedDesks.length = 0
    serverSessions = [makeSession('s-1'), makeSession('s-3')]
    await store.refreshSessions()
    expect(activeSessionDeskItemIds(store.getSnapshot().desks)).toEqual([])
    expect(persistedDesks.length).toBe(1)

    // 4. 从历史库图钉挂回 s-1（不切换当前选中）与打开 s-3（挂回并选中）
    store.pinSessionToActiveDesk('s-1')
    expect(activeSessionDeskItemIds(store.getSnapshot().desks)).toEqual(['s-1'])
    expect(store.getSnapshot().activeSessionId).toBe('')
    await store.openSessionFromHistory('s-3')
    expect(activeSessionDeskItemIds(store.getSnapshot().desks)).toEqual(['s-1', 's-3'])
    expect(store.getSnapshot().activeSessionId).toBe('s-3')

    // 5. 彻底删除 s-1：发真实 DELETE 并同步清扫所有桌面引用
    await store.deleteSession('s-1', { purge: true })
    expect(deleteCalls.some((u) => u.includes('/v1/sessions/s-1'))).toBe(true)
    expect(store.getSnapshot().sessionsById['s-1']).toBeUndefined()
    expect(activeSessionDeskItemIds(store.getSnapshot().desks)).toEqual(['s-3'])
    expect(store.getSnapshot().desks.spaces.desks[1].items).toEqual([])
    store.dispose()
  })

  it('调度任务工作桌面与会话同构：关闭标签不删定义、刷新不复活已关项、总库可挂回与彻底删除', async () => {
    const makeWf = (id: string, name: string): WorkflowDefinition => ({
      id,
      name,
      description: '',
      literal_placeholder_allowlist: [],
      nodes: [],
      created_at: '2026-12-31T00:00:00Z',
      updated_at: '2026-12-31T00:00:00Z',
    })
    const deleteCalls: string[] = []
    const persistedDesks: unknown[] = []
    let serverWorkflows: WorkflowDefinition[] = [makeWf('wf-1', '任务一'), makeWf('wf-2', '任务二')]

    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url.endsWith('/health')) {
        return jsonRes({ status: 'ok', service: 'eucli-agent-scheduler', version: '0.6.0', active_sessions: 0, installed_plugins: 1 })
      }
      if (method === 'GET' && url.endsWith('/v1/plugins')) return jsonRes({ plugins: [makePlugin()] })
      if (method === 'GET' && url.endsWith('/v1/sessions')) return jsonRes({ sessions: [] })
      if (method === 'GET' && url.endsWith('/v1/workflows')) return jsonRes({ workflows: serverWorkflows })
      if (method === 'GET' && url.endsWith('/runs')) return jsonRes({ runs: [] })
      if (method === 'DELETE' && url.includes('/v1/workflows/')) {
        deleteCalls.push(url)
        const m = /\/v1\/workflows\/([^/?]+)/.exec(url)
        if (m) serverWorkflows = serverWorkflows.filter((w) => w.id !== m[1])
        return jsonRes({ deleted: true })
      }
      return jsonRes({ error: { code: 'not_found', message: url } }, 404)
    })

    const store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      initialDesks: {
        workflowSpaces: {
          activeDeskId: DEFAULT_DESK_ID,
          spaces: {
            desks: [
              {
                id: DEFAULT_DESK_ID,
                name: '默认桌面',
                color: '#5b8def',
                items: [
                  { type: 'session', sessionId: 'wf-1' },
                  { type: 'session', sessionId: 'wf-2' },
                ],
              },
              {
                id: 'wf-desk-2',
                name: '发布任务区',
                color: '#f59e0b',
                items: [{ type: 'session', sessionId: 'wf-1' }],
              },
            ],
          },
        },
      },
      fetchImpl: fetchMock,
      persistDesks: (desks) => {
        persistedDesks.push(desks)
      },
    })

    await store.connectAndSync()
    await store.refreshWorkflows()
    expect(store.getSnapshot().selectedWorkflowId).toBe('wf-1')
    expect(activeWorkflowDeskItemIds(store.getSnapshot().desks)).toEqual(['wf-1', 'wf-2'])

    // 1. 关闭当前桌面中的 wf-1：零 DELETE、只移出当前桌面、工作区二保留、选中切到 wf-2、总库仍保留 wf-1
    persistedDesks.length = 0
    store.closeWorkflowFromActiveDesk('wf-1')
    expect(deleteCalls).toEqual([])
    expect(persistedDesks.length).toBe(1)
    expect(activeWorkflowDeskItemIds(store.getSnapshot().desks)).toEqual(['wf-2'])
    expect(store.getSnapshot().desks.workflowSpaces.spaces.desks[1].items).toEqual([
      { type: 'session', sessionId: 'wf-1' },
    ])
    expect(store.getSnapshot().workflows.map((w) => w.id)).toEqual(['wf-1', 'wf-2'])
    expect(store.getSnapshot().selectedWorkflowId).toBe('wf-2')

    // 2. 服务端新增 wf-3 后刷新：绝不复活已关的 wf-1，也不把外部 wf-3 塞进当前桌面
    serverWorkflows = [makeWf('wf-1', '任务一'), makeWf('wf-2', '任务二'), makeWf('wf-3', '任务三')]
    await store.refreshWorkflows()
    expect(activeWorkflowDeskItemIds(store.getSnapshot().desks)).toEqual(['wf-2'])
    expect(store.getSnapshot().workflows.map((w) => w.id)).toEqual(['wf-1', 'wf-2', 'wf-3'])

    // 3. 服务端删除 wf-2 后刷新：自动清理悬空引用
    serverWorkflows = [makeWf('wf-1', '任务一'), makeWf('wf-3', '任务三')]
    await store.refreshWorkflows()
    expect(activeWorkflowDeskItemIds(store.getSnapshot().desks)).toEqual([])
    expect(store.getSnapshot().selectedWorkflowId).toBe('')

    // 4. 从总库挂回 wf-1（不切换选中）与打开 wf-3（挂回并选中）
    store.pinWorkflowToActiveDesk('wf-1')
    expect(activeWorkflowDeskItemIds(store.getSnapshot().desks)).toEqual(['wf-1'])
    expect(store.getSnapshot().selectedWorkflowId).toBe('')
    await store.openWorkflowFromLibrary('wf-3')
    expect(activeWorkflowDeskItemIds(store.getSnapshot().desks)).toEqual(['wf-1', 'wf-3'])
    expect(store.getSnapshot().selectedWorkflowId).toBe('wf-3')

    // 5. 彻底删除 wf-1：发真实 DELETE 并清扫所有工作流桌面引用
    const deleted = await store.deleteWorkflow('wf-1')
    expect(deleted).toBe(true)
    expect(deleteCalls.some((u) => u.includes('/v1/workflows/wf-1'))).toBe(true)
    expect(activeWorkflowDeskItemIds(store.getSnapshot().desks)).toEqual(['wf-3'])
    expect(store.getSnapshot().desks.workflowSpaces.spaces.desks[1].items).toEqual([])
    store.dispose()
  })
})
