// @vitest-environment happy-dom
// 完整视窗端到端模拟联调测试：挂载真实 AgentDeckApp + DeckStore + createUnifiedAssistantRenderEngine，
// 对接模拟 eucli-agent-scheduler HTTP/SSE 服务端，跑通完整调度视窗闭环。

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentDeckApp } from './App'
import { ToastProvider } from './feedback'
import { createDeckStore, type DeckStore } from './scheduler/deckStore'
import type { PersistedDesksState, PluginSummary, SchedulerConnectionConfig, SchedulerEvent, SessionDetail } from './scheduler/types'
import { defaultColorThemeSettings } from './theme'
import { deskSessionRowId } from './ui/desk/model'
import { defaultWallpaperSettings } from './wallpaper'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

async function flushMicrotasks(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

type MockSchedulerHarness = {
  fetchImpl: typeof fetch
  pushSse: (sessionId: string, event: SchedulerEvent) => void
  closeStreams: () => void
  recorded: {
    authHeaders: string[]
    urls: string[]
    createdSession?: unknown
    sessionPatches: unknown[]
    prompts: unknown[]
    steers: unknown[]
    cancellations: string[]
    permissions: Array<{ reqId: string; body: unknown }>
    elicitations: Array<{ reqId: string; body: unknown }>
    pluginConfigs: Array<{ id: string; body: unknown }>
  }
}

function createMockSchedulerServer(expectedKey: string): MockSchedulerHarness {
  const encoder = new TextEncoder()
  const streamControllers = new Map<string, ReadableStreamDefaultController<Uint8Array>>()
  let seqCounter = 10

  const recorded: MockSchedulerHarness['recorded'] = {
    authHeaders: [],
    urls: [],
    sessionPatches: [],
    prompts: [],
    steers: [],
    cancellations: [],
    permissions: [],
    elicitations: [],
    pluginConfigs: [],
  }

  let installedPlugins: PluginSummary[] = []
  let sessions: SessionDetail[] = []

  const storePluginCapabilities = {
    resume: true,
    multimodalImage: true,
    steering: true,
    elicitation: true,
    configOptions: true,
    commands: false,
    plan: true,
    usage: true,
  }

  const codexPlugin: PluginSummary = {
    id: 'codex-agent',
    name: 'Codex Agent',
    description: 'OpenAI Codex 调度适配器',
    version: '1.2.0',
    enabled: true,
    running: true,
    health: { status: 'ready' },
    capabilities: storePluginCapabilities,
    options: [
      {
        id: 'model',
        name: '模型选择',
        category: 'model',
        option_type: 'select',
        choices: [
          { value: 'gpt-5', label: 'GPT-5' },
          { value: 'o3', label: 'o3' },
        ],
        default_value: 'gpt-5',
      },
    ],
    user_config: { region: 'us-east' },
  }

  const pushSse = (sessionId: string, event: SchedulerEvent) => {
    seqCounter = Math.max(seqCounter, event.seq)
    const ctrl = streamControllers.get(sessionId)
    if (!ctrl) return
    ctrl.enqueue(encoder.encode(`id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`))
  }

  const routes: Array<{
    match: (method: string, pathOnly: string) => boolean
    handle: (pathOnly: string, body: unknown) => Response
  }> = [
    {
      match: (m, p) => m === 'GET' && p === '/v1/plugins',
      handle: () => jsonRes({ plugins: installedPlugins }),
    },
    {
      match: (m, p) => m === 'GET' && p === '/v1/store/plugins',
      handle: () =>
        jsonRes({
          catalog: { schemaVersion: 1, updatedAt: '2026-12-29T00:00:00Z', plugins: [] },
          plugins: [
            {
              id: 'codex-agent',
              name: 'Codex Agent',
              description: 'OpenAI Codex 调度适配器',
              versions: [
                {
                  version: '1.2.0',
                  publishedAt: '2026-12-29T00:00:00Z',
                  schedulerCompatibility: '^0.6',
                  protocolVersion: 1,
                  capabilities: storePluginCapabilities,
                  artifacts: [{ os: 'windows', arch: 'x86_64', url: 'https://example.com/codex.zip', sha256: 'a'.repeat(64), sizeBytes: 2048 }],
                },
              ],
              installed_version: installedPlugins.find((p) => p.id === 'codex-agent')?.version ?? null,
              update_available: false,
              compatible_latest_version: '1.2.0',
            },
          ],
        }),
    },
    {
      match: (m, p) => m === 'POST' && p === '/v1/plugins/codex-agent/install',
      handle: () => {
        installedPlugins = [codexPlugin]
        return jsonRes({
          result: {
            plugin_id: 'codex-agent',
            version: '1.2.0',
            current: { pluginId: 'codex-agent', version: '1.2.0', source: 'store', installedAt: '2026-12-29T00:00:00Z', updatedAt: '2026-12-29T00:00:00Z' },
            manifest: {
              protocolVersion: 1,
              id: 'codex-agent',
              name: 'Codex Agent',
              description: 'OpenAI Codex 调度适配器',
              version: '1.2.0',
              schedulerCompatibility: '^0.6',
              hosting: { resident: true, start: 'lazy', restart: 'on-failure', stopTimeoutMs: 5000 },
              binaries: [],
              capabilities: storePluginCapabilities,
              configSchema: {
                type: 'object',
                properties: {
                  region: { type: 'string', title: '服务区域' },
                },
              },
            },
            state: { pluginId: 'codex-agent', operationId: 'op-1', action: 'install', stage: 'completed', cancellable: false, startedAt: '2026-12-29T00:00:00Z', updatedAt: '2026-12-29T00:00:00Z' },
          },
          plugin: codexPlugin,
        })
      },
    },
    {
      match: (m, p) => m === 'PUT' && p === '/v1/plugins/codex-agent/disable',
      handle: () => {
        installedPlugins = installedPlugins.map((p) => (p.id === 'codex-agent' ? { ...p, enabled: false, health: { status: 'disabled' } } : p))
        return jsonRes({ plugin: installedPlugins[0] })
      },
    },
    {
      match: (m, p) => m === 'PUT' && p === '/v1/plugins/codex-agent/enable',
      handle: () => {
        installedPlugins = installedPlugins.map((p) => (p.id === 'codex-agent' ? { ...p, enabled: true, health: { status: 'ready' } } : p))
        return jsonRes({ plugin: installedPlugins[0] })
      },
    },
    {
      match: (m, p) => m === 'PUT' && p === '/v1/plugins/codex-agent/config',
      handle: (_p, body) => {
        recorded.pluginConfigs.push({ id: 'codex-agent', body })
        const cfg = ((body as { config?: Record<string, unknown> })?.config) ?? {}
        installedPlugins = installedPlugins.map((p) => (p.id === 'codex-agent' ? { ...p, user_config: cfg } : p))
        return jsonRes({ plugin: installedPlugins[0] })
      },
    },
    {
      match: (m, p) => m === 'GET' && p === '/v1/plugins/codex-agent',
      handle: () => jsonRes({ plugin: installedPlugins[0] ?? codexPlugin, options: codexPlugin.options }),
    },
    {
      match: (m, p) => m === 'GET' && p === '/v1/sessions',
      handle: () => jsonRes({ sessions }),
    },
    {
      match: (m, p) => m === 'POST' && p === '/v1/sessions',
      handle: (_p, body) => {
        recorded.createdSession = body
        const req = body as { plugin_id: string; cwd: string; permission_policy?: SessionDetail['record']['permission_policy']; options?: Record<string, unknown> }
        const created: SessionDetail = {
          record: {
            id: 'sess-e2e-1',
            plugin_id: req.plugin_id,
            cwd: req.cwd,
            state: 'idle',
            options: req.options ?? {},
            permission_policy: req.permission_policy ?? 'manual',
            idle_ttl_secs: 600,
            last_seq: 0,
            created_at: '2026-12-29T12:00:00.000Z',
            updated_at: '2026-12-29T12:00:00.000Z',
            last_activity_at: '2026-12-29T12:00:00.000Z',
          },
          snapshot: {
            state: 'idle',
            last_seq: 0,
            assistant_chars: 0,
            assistant_text_preview: '',
            active_tools: [],
            plan: [],
            pending_permissions: [],
            pending_elicitation: null,
            options: codexPlugin.options,
            usage: {},
            last_error: null,
          },
          queued_prompts: 0,
        }
        sessions = [created]
        return jsonRes(created, 201)
      },
    },
    {
      match: (m, p) => m === 'PATCH' && p === '/v1/sessions/sess-e2e-1',
      handle: (_p, body) => {
        recorded.sessionPatches.push(body)
        const req = (body ?? {}) as {
          permission_policy?: SessionDetail['record']['permission_policy']
          options?: Record<string, unknown>
        }
        sessions = sessions.map((s) => {
          if (s.record.id !== 'sess-e2e-1') return s
          const nextOptions = { ...s.record.options, ...(req.options ?? {}) }
          return {
            ...s,
            record: {
              ...s.record,
              permission_policy: req.permission_policy ?? s.record.permission_policy,
              options: nextOptions,
            },
            snapshot: {
              ...s.snapshot,
              options: s.snapshot.options?.map((o) =>
                o.id in nextOptions ? { ...o, current_value: nextOptions[o.id] } : o,
              ),
            },
          }
        })
        return jsonRes(sessions[0])
      },
    },
    {
      match: (m, p) => m === 'GET' && p === '/v1/sessions/sess-e2e-1/events',
      handle: () => jsonRes({ events: [] }),
    },
    {
      match: (m, p) => m === 'GET' && p === '/v1/sessions/sess-e2e-1/stream',
      handle: () => {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            streamControllers.set('sess-e2e-1', controller)
          },
        })
        return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
      },
    },
    {
      match: (m, p) => m === 'POST' && p === '/v1/sessions/sess-e2e-1/prompts',
      handle: (_p, body) => {
        recorded.prompts.push(body)
        return jsonRes({ turn: 1, queued: false, position: 0 }, 202)
      },
    },
    {
      match: (m, p) => m === 'POST' && p === '/v1/sessions/sess-e2e-1/steer',
      handle: (_p, body) => {
        recorded.steers.push(body)
        return jsonRes({ turn: 1, outcome: 'injected' })
      },
    },
    {
      match: (m, p) => m === 'POST' && p === '/v1/sessions/sess-e2e-1/cancel',
      handle: () => {
        recorded.cancellations.push('sess-e2e-1')
        return jsonRes({ cancelled: true })
      },
    },
    {
      match: (m, p) => m === 'POST' && p.startsWith('/v1/sessions/sess-e2e-1/permissions/'),
      handle: (p, body) => {
        const reqId = p.split('/').pop() || ''
        recorded.permissions.push({ reqId, body })
        const b = body as { allow: boolean; option_id?: string }
        seqCounter += 1
        pushSse('sess-e2e-1', {
          v: 1,
          seq: seqCounter,
          ts: '2026-12-29T12:00:05.000Z',
          session_id: 'sess-e2e-1',
          turn: 1,
          type: 'permission.answered',
          request_id: reqId,
          option_id: b.option_id,
          allow: b.allow,
          by: 'operator',
        })
        return jsonRes({ answered: true, request_id: reqId })
      },
    },
    {
      match: (m, p) => m === 'POST' && p.startsWith('/v1/sessions/sess-e2e-1/elicitations/'),
      handle: (p, body) => {
        const reqId = p.split('/').pop() || ''
        recorded.elicitations.push({ reqId, body })
        const b = body as { status: 'submitted' | 'cancelled' }
        seqCounter += 1
        pushSse('sess-e2e-1', {
          v: 1,
          seq: seqCounter,
          ts: '2026-12-29T12:00:08.000Z',
          session_id: 'sess-e2e-1',
          turn: 1,
          type: 'elicitation.resolved',
          request_id: reqId,
          status: b.status,
        })
        return jsonRes({ answered: true, request_id: reqId, status: b.status })
      },
    },
  ]

  const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
    const rawUrl = String(input)
    recorded.urls.push(rawUrl)
    const parsed = new URL(rawUrl)
    const method = init?.method ?? 'GET'
    const headers = (init?.headers ?? {}) as Record<string, string>

    if (parsed.pathname === '/health') {
      return jsonRes({
        status: 'ok',
        service: 'eucli-agent-scheduler',
        version: '0.6.1',
        active_sessions: sessions.length,
        installed_plugins: installedPlugins.length,
      })
    }

    recorded.authHeaders.push(headers.Authorization ?? '')
    if (headers.Authorization !== `Bearer ${expectedKey}`) {
      return jsonRes({ error: { code: 'unauthorized', message: 'invalid bearer token' } }, 401)
    }

    const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : undefined
    const matched = routes.find((r) => r.match(method, parsed.pathname))
    return matched
      ? matched.handle(parsed.pathname, body)
      : jsonRes({ error: { code: 'not_found', message: `${method} ${parsed.pathname}` } }, 404)
  })

  return {
    fetchImpl,
    pushSse,
    closeStreams() {
      for (const ctrl of streamControllers.values()) {
        try {
          ctrl.close()
        } catch {
          // 流已关闭时忽略
        }
      }
      streamControllers.clear()
    },
    recorded,
  }
}

function findButtonByText(container: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent || '').trim().includes(text),
  )
  if (!btn) throw new Error(`Button containing "${text}" not found`)
  return btn
}

describe('AgentDeckApp 完整调度视窗模拟联调集成测试', () => {
  let host: HTMLDivElement | null = null
  let root: Root | null = null
  let store: DeckStore | null = null
  let mockServer: MockSchedulerHarness | null = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    mockServer?.closeStreams()
    store?.dispose()
    if (root) {
      await act(async () => {
        root?.unmount()
      })
      root = null
    }
    host?.remove()
    host = null
    store = null
    mockServer = null
  })

  it('跑通连接配置探活 → 插件商店安装/启停/配置 → 新建会话 → 流式富文本/思考/工具 → 权限审批 → 五类提问表单 → 插话与停止 → 多桌面分组持久化', async () => {
    const BEARER_KEY = 'e2e-scheduler-secret-key'
    mockServer = createMockSchedulerServer(BEARER_KEY)
    const persistedSchedulers: SchedulerConnectionConfig[] = []
    const persistedDesksList: PersistedDesksState[] = []

    store = createDeckStore({
      fetchImpl: mockServer.fetchImpl,
      persistScheduler: (cfg) => {
        persistedSchedulers.push(cfg)
      },
      persistDesks: (desks) => {
        persistedDesksList.push(desks)
      },
    })

    act(() => {
      root!.render(
        <ToastProvider>
          <AgentDeckApp
            store={store!}
            launchInfo={{
              launched: true,
              standalone: false,
              mode: 'managed',
              overrides: [
                { key: 'instance', label: '实例后缀', value: 'w3-e2e', source: 'cli' },
                { key: 'backendPort', label: '侧车端口', value: '21444', source: 'env' },
              ],
            }}
            initialCommand={null}
            runtimeCommand={null}
            status={{
              dataDir: 'E:/tmp/w3-data',
              defaultDataDir: 'E:/tmp/default-data',
              dataDirOverride: 'E:/tmp/w3-data',
              dataDirOverrideSource: 'cli',
              writable: true,
              error: null,
            }}
            sidecarHealth={{ ok: true, dataVersion: 1 }}
            sidecarClient={null}
            phase="ready"
            busy={false}
            connectionError={null}
            tauriRuntime={false}
            themeSettings={defaultColorThemeSettings()}
            themeDraft={null}
            wallpaperSettings={defaultWallpaperSettings()}
            onThemeDraftChange={vi.fn()}
            onCommitThemeSettings={vi.fn()}
            onPreviewWallpaperSettings={vi.fn()}
            onCommitWallpaperSettings={vi.fn()}
            onPickDataDir={vi.fn()}
            onRestartBackend={vi.fn()}
            onDismissConnectionError={vi.fn()}
          />
        </ToastProvider>,
      )
    })

    // 1. 验证非默认启动覆写徽章在顶栏可见，并点击跳转至「运行概览与数据」核验详情
    const overrideBadge = host!.querySelector('[data-launch-overrides-badge="true"]') as HTMLButtonElement
    expect(overrideBadge).toBeTruthy()
    expect(overrideBadge.getAttribute('data-launch-overrides-count')).toBe('3')
    act(() => {
      overrideBadge.click()
    })
    expect(host!.querySelector('[data-launch-overrides-panel="true"]')?.textContent).toContain('w3-e2e')
    expect(host!.querySelector('[data-data-dir-locked-hint="true"]')).toBeTruthy()

    // 2. 切至「调度连接」：填写地址与密钥 → 测试连接 → 保存配置
    act(() => {
      ;(host!.querySelector('[data-settings-nav="connection"]') as HTMLButtonElement).click()
    })
    const urlInput = host!.querySelector('input[aria-label="调度服务端地址"]') as HTMLInputElement
    const keyInput = host!.querySelector('input[aria-label="访问密钥"]') as HTMLInputElement
    act(() => {
      setInputValue(urlInput, 'http://127.0.0.1:9380')
      setInputValue(keyInput, BEARER_KEY)
    })
    act(() => {
      findButtonByText(host!, '测试连接').click()
    })
    await flushMicrotasks()
    expect(host!.textContent).toContain('0.6.1')

    act(() => {
      findButtonByText(host!, '保存配置').click()
    })
    await flushMicrotasks()
    expect(persistedSchedulers).toEqual([{ url: 'http://127.0.0.1:9380', apiKey: BEARER_KEY }])
    expect(host!.querySelector('[data-connection-status="connected"]')).toBeTruthy()

    // 3. 切至「Agent 插件与商店」：打开商店 → 安装插件 → 启停切换 → 编辑保存动态配置
    act(() => {
      ;(host!.querySelector('[data-settings-nav="plugins"]') as HTMLButtonElement).click()
    })
    act(() => {
      findButtonByText(host!, '插件商店').click()
    })
    await flushMicrotasks()

    const storeCard = document.body.querySelector('[data-store-plugin-id="codex-agent"]') as HTMLElement
    expect(storeCard).toBeTruthy()
    act(() => {
      findButtonByText(storeCard, '安装').click()
    })
    await flushMicrotasks()
    act(() => {
      ;(document.body.querySelector('button[aria-label="关闭商店"]') as HTMLButtonElement).click()
    })
    await flushMicrotasks()

    const enableSwitch = host!.querySelector('input[aria-label="Codex Agent 启用开关"]') as HTMLInputElement
    expect(enableSwitch.checked).toBe(true)
    act(() => {
      enableSwitch.click()
    })
    await flushMicrotasks()
    expect((host!.querySelector('input[aria-label="Codex Agent 启用开关"]') as HTMLInputElement).checked).toBe(false)
    act(() => {
      ;(host!.querySelector('input[aria-label="Codex Agent 启用开关"]') as HTMLInputElement).click()
    })
    await flushMicrotasks()

    const regionInput = host!.querySelector('input[aria-label="服务区域"]') as HTMLInputElement
    act(() => {
      setInputValue(regionInput, 'ap-northeast')
    })
    const pluginsPanel = host!.querySelector('[data-testid="installed-plugins-panel"]') as HTMLElement
    act(() => {
      findButtonByText(pluginsPanel, '保存配置').click()
    })
    await flushMicrotasks()
    expect(mockServer.recorded.pluginConfigs).toEqual([
      { id: 'codex-agent', body: { config: { region: 'ap-northeast' } } },
    ])

    // 4. 返回对话视图 → 新建会话（含工作目录与动态选项）
    act(() => {
      ;(host!.querySelector('button[aria-label="返回对话"]') as HTMLButtonElement).click()
    })
    act(() => {
      findButtonByText(host!, '新建会话').click()
    })
    await flushMicrotasks()
    const cwdInput = document.body.querySelector('input[aria-label="工作目录"]') as HTMLInputElement
    act(() => {
      setInputValue(cwdInput, '/workspace/agent-deck')
    })
    const newDialog = document.body.querySelector('[data-testid="new-session-dialog"]') as HTMLElement
    act(() => {
      findButtonByText(newDialog, '创建会话').click()
    })
    await flushMicrotasks()
    expect(mockServer.recorded.createdSession).toMatchObject({
      plugin_id: 'codex-agent',
      cwd: '/workspace/agent-deck',
      options: { model: 'gpt-5' },
    })

    // 4.5 在对话底栏热切换权限策略与模型选项，校验 PATCH 请求与胶囊实时更新
    const policyHotBtn = host!.querySelector('[data-hot-control="permission-policy"]') as HTMLButtonElement
    expect(policyHotBtn.textContent).toContain('手动审批')
    act(() => {
      policyHotBtn.click()
    })
    act(() => {
      ;(document.body.querySelector('[data-policy-option="auto_approve_reads"]') as HTMLElement).click()
    })
    await flushMicrotasks()
    expect(host!.querySelector('[data-hot-control="permission-policy"]')?.textContent).toContain('放行只读')

    const modelHotBtn = host!.querySelector('[data-hot-option-id="model"]') as HTMLButtonElement
    expect(modelHotBtn.textContent).toContain('GPT-5')
    act(() => {
      modelHotBtn.click()
    })
    act(() => {
      ;(document.body.querySelector('[data-option-id="model"][data-option-choice-value="o3"]') as HTMLElement).click()
    })
    await flushMicrotasks()
    expect(host!.querySelector('[data-hot-option-id="model"]')?.textContent).toContain('o3')
    expect(mockServer.recorded.sessionPatches).toEqual([
      { permission_policy: 'auto_approve_reads' },
      { options: { model: 'o3' } },
    ])

    // 5. 发送消息并推送真实流式 SSE 事件（思考 + Markdown 富文本 + 工具调用）
    const composerTextarea = host!.querySelector('[data-area="chat-composer"] textarea') as HTMLTextAreaElement
    act(() => {
      setInputValue(composerTextarea, '执行健康检查并生成报告')
    })
    act(() => {
      ;(host!.querySelector('[data-send-mode="send"]') as HTMLButtonElement).click()
    })
    await flushMicrotasks()
    expect(mockServer.recorded.prompts).toHaveLength(1)

    act(() => {
      mockServer!.pushSse('sess-e2e-1', {
        v: 1,
        seq: 1,
        ts: '2026-12-29T12:00:01.000Z',
        session_id: 'sess-e2e-1',
        turn: 1,
        type: 'turn.started',
        prompt: '执行健康检查并生成报告',
      })
      mockServer!.pushSse('sess-e2e-1', {
        v: 1,
        seq: 2,
        ts: '2026-12-29T12:00:01.500Z',
        session_id: 'sess-e2e-1',
        turn: 1,
        type: 'thought.delta',
        text: '先扫描工程目录结构',
      })
      mockServer!.pushSse('sess-e2e-1', {
        v: 1,
        seq: 3,
        ts: '2026-12-29T12:00:02.000Z',
        session_id: 'sess-e2e-1',
        turn: 1,
        type: 'message.delta',
        text: '## 检查报告\n\n核心调度链路 **运行正常**。',
      })
      mockServer!.pushSse('sess-e2e-1', {
        v: 1,
        seq: 4,
        ts: '2026-12-29T12:00:02.500Z',
        session_id: 'sess-e2e-1',
        turn: 1,
        type: 'tool.started',
        id: 'tool-check',
        title: 'Run verify',
        kind: 'execute',
      })
      mockServer!.pushSse('sess-e2e-1', {
        v: 1,
        seq: 5,
        ts: '2026-12-29T12:00:03.200Z',
        session_id: 'sess-e2e-1',
        turn: 1,
        type: 'tool.finished',
        id: 'tool-check',
        status: 'completed',
        output: 'all checks passed',
      })
    })
    await flushMicrotasks()

    expect(host!.querySelector('.prose h2')?.textContent).toContain('检查报告')
    expect(host!.querySelector('.prose strong')?.textContent).toBe('运行正常')
    expect(host!.textContent).toContain('Run verify')

    // 6. 权限审批流：推送 permission.requested → 点击允许一次 → 收到 permission.answered
    act(() => {
      mockServer!.pushSse('sess-e2e-1', {
        v: 1,
        seq: 6,
        ts: '2026-12-29T12:00:04.000Z',
        session_id: 'sess-e2e-1',
        turn: 1,
        type: 'permission.requested',
        request_id: 'perm-e2e',
        title: '写入发布清单',
        kind: 'edit',
        options: [
          { id: 'allow_once', name: '允许一次', kind: 'allow_once' },
          { id: 'reject_once', name: '拒绝', kind: 'reject_once' },
        ],
      })
    })
    await flushMicrotasks()
    const permCard = host!.querySelector('[data-permission-request-id="perm-e2e"]') as HTMLElement
    expect(permCard.getAttribute('data-permission-status')).toBe('pending')
    act(() => {
      ;(permCard.querySelector('[data-permission-option-id="allow_once"]') as HTMLButtonElement).click()
    })
    await flushMicrotasks()
    expect(mockServer.recorded.permissions).toEqual([
      { reqId: 'perm-e2e', body: { allow: true, option_id: 'allow_once' } },
    ])
    expect(
      host!.querySelector('[data-permission-request-id="perm-e2e"]')?.getAttribute('data-permission-status'),
    ).toBe('approved')

    // 7. 五类结构化提问表单（text / select / multi_select / boolean / number）填写与提交
    act(() => {
      mockServer!.pushSse('sess-e2e-1', {
        v: 1,
        seq: 12,
        ts: '2026-12-29T12:00:06.000Z',
        session_id: 'sess-e2e-1',
        turn: 1,
        type: 'elicitation.pending',
        request_id: 'elic-e2e',
        title: '确认部署参数',
        fields: [
          { id: 'branch', label: '目标分支', kind: 'text', required: true },
          {
            id: 'env',
            label: '发布环境',
            kind: 'select',
            required: true,
            default_value: 'prod',
            options: [
              { value: 'staging', label: '预发' },
              { value: 'prod', label: '生产' },
            ],
          },
          {
            id: 'checks',
            label: '必跑门禁',
            kind: 'multi_select',
            required: true,
            options: [
              { value: 'lint', label: '静态检查' },
              { value: 'unit', label: '单元测试' },
            ],
          },
          { id: 'confirm', label: '确认上线', kind: 'boolean', required: true },
          { id: 'retries', label: '重试次数', kind: 'number', required: true },
        ],
        expires_at: '2026-12-29T13:00:00.000Z',
      })
    })
    await flushMicrotasks()

    const elicCard = host!.querySelector('[data-elicitation-request-id="elic-e2e"]') as HTMLElement
    expect(elicCard.getAttribute('data-elicitation-status')).toBe('pending')
    act(() => {
      setInputValue(elicCard.querySelector('input[aria-label="目标分支"]') as HTMLInputElement, 'feat/w3')
      ;(elicCard.querySelector('input[aria-label="必跑门禁 静态检查"]') as HTMLInputElement).click()
      ;(elicCard.querySelector('input[aria-label="必跑门禁 单元测试"]') as HTMLInputElement).click()
      ;(elicCard.querySelector('input[aria-label="确认上线"]') as HTMLInputElement).click()
      setInputValue(elicCard.querySelector('input[aria-label="重试次数"]') as HTMLInputElement, '3')
    })
    act(() => {
      findButtonByText(elicCard, '提交').click()
    })
    await flushMicrotasks()
    expect(mockServer.recorded.elicitations).toEqual([
      {
        reqId: 'elic-e2e',
        body: {
          status: 'submitted',
          answers: {
            branch: 'feat/w3',
            env: 'prod',
            checks: ['lint', 'unit'],
            confirm: true,
            retries: 3,
          },
        },
      },
    ])
    expect(
      host!.querySelector('[data-elicitation-request-id="elic-e2e"]')?.getAttribute('data-elicitation-status'),
    ).toBe('submitted')

    // 8. 运行中插话与停止按钮
    const interjectBtn = host!.querySelector('[data-send-mode="interject"]') as HTMLButtonElement
    expect(interjectBtn).toBeTruthy()
    act(() => {
      setInputValue(composerTextarea, '补充检查构建产物')
    })
    act(() => {
      interjectBtn.click()
    })
    await flushMicrotasks()
    expect(mockServer.recorded.steers).toHaveLength(1)

    act(() => {
      findButtonByText(host!, '停止').click()
    })
    await flushMicrotasks()
    expect(mockServer.recorded.cancellations).toEqual(['sess-e2e-1'])

    // 9. 多桌面分组拖拽与持久化回环校验
    act(() => {
      ;(host!.querySelector('button[aria-label="新建分组"]') as HTMLButtonElement).click()
    })
    const createdGroup = store!
      .getSnapshot()
      .desks.spaces.desks[0].items.find((item) => item.type === 'group')
    expect(createdGroup?.type).toBe('group')
    if (createdGroup?.type === 'group') {
      act(() => {
        store!.moveUnitToGroupEnd(deskSessionRowId('sess-e2e-1'), createdGroup.group.id)
      })
    }
    const lastPersistedDesks = persistedDesksList[persistedDesksList.length - 1]
    expect(lastPersistedDesks).toBeTruthy()

    // 重新构造 DeckStore 从持久化数据水合，验证分组与会话布局完整复原
    const rehydrated = createDeckStore({ initialDesks: lastPersistedDesks })
    const rehydratedGroup = rehydrated
      .getSnapshot()
      .desks.spaces.desks[0].items.find((item) => item.type === 'group')
    expect(rehydratedGroup?.type === 'group' && rehydratedGroup.group.sessionIds).toEqual(['sess-e2e-1'])
    rehydrated.dispose()

    // 10. 安全红线断言：所有请求 URL 绝不含 Bearer 密钥
    for (const url of mockServer.recorded.urls) {
      expect(url).not.toContain(BEARER_KEY)
      expect(url).not.toContain('token=')
    }
  }, 20_000)

  it('切到插件页自动拉取最新插件，新建会话等待插件同步时不误报无可用插件并在返回后直接可选', async () => {
    let pluginFetchCount = 0
    let releaseSecondFetch: (() => void) | null = null
    const readyPlugin: PluginSummary = {
      id: 'antigravity',
      name: 'Antigravity Native ACP Plugin',
      description: 'AGY 插件',
      version: '0.1.0',
      enabled: true,
      running: false,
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
    }

    const fetchImpl: typeof fetch = vi.fn(async (input) => {
      const parsed = new URL(String(input))
      if (parsed.pathname === '/health') {
        return jsonRes({
          status: 'ok',
          service: 'eucli-agent-scheduler',
          version: '0.3.1',
          active_sessions: 0,
          installed_plugins: 1,
        })
      }
      if (parsed.pathname === '/v1/sessions') return jsonRes({ sessions: [] })
      if (parsed.pathname === '/v1/plugins') {
        pluginFetchCount += 1
        if (pluginFetchCount === 1) return jsonRes({ plugins: [] })
        if (pluginFetchCount === 2) {
          await new Promise<void>((resolve) => {
            releaseSecondFetch = resolve
          })
        }
        return jsonRes({ plugins: [readyPlugin] })
      }
      if (parsed.pathname === '/v1/plugins/antigravity') {
        return jsonRes({ plugin: readyPlugin, options: [] })
      }
      return jsonRes({ error: { code: 'not_found', message: parsed.pathname } }, 404)
    })

    store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      fetchImpl,
    })
    await store.connectAndSync({ silent: true })

    act(() => {
      root!.render(
        <ToastProvider>
          <AgentDeckApp
            store={store!}
            launchInfo={{ launched: false, standalone: true, mode: 'standalone', overrides: [] }}
            initialCommand={null}
            runtimeCommand={null}
            status={null}
            sidecarHealth={{ ok: true, dataVersion: 1 }}
            sidecarClient={null}
            phase="ready"
            busy={false}
            connectionError={null}
            tauriRuntime={false}
            themeSettings={defaultColorThemeSettings()}
            themeDraft={null}
            wallpaperSettings={defaultWallpaperSettings()}
            onThemeDraftChange={vi.fn()}
            onCommitThemeSettings={vi.fn()}
            onPreviewWallpaperSettings={vi.fn()}
            onCommitWallpaperSettings={vi.fn()}
            onPickDataDir={vi.fn()}
            onRestartBackend={vi.fn()}
            onDismissConnectionError={vi.fn()}
          />
        </ToastProvider>,
      )
    })

    // 打开新建会话 -> 触发后台拉取插件，加载中期间不得误报“当前没有可用的已启用 Agent 插件”
    act(() => {
      findButtonByText(host!, '新建会话').click()
    })
    await flushMicrotasks(2)
    const dialogDuringLoad = document.body.querySelector('[data-testid="new-session-dialog"]') as HTMLElement
    expect(dialogDuringLoad.textContent).toContain('正在同步已安装插件')
    expect(dialogDuringLoad.textContent).not.toContain('当前没有可用的已启用 Agent 插件')

    // 放行插件响应 -> 立即自动预选 antigravity 且允许创建会话
    expect(releaseSecondFetch).toBeTruthy()
    act(() => {
      releaseSecondFetch?.()
    })
    await flushMicrotasks()
    expect(store.getSnapshot().newSessionDialog.pluginId).toBe('antigravity')
    const createBtn = findButtonByText(dialogDuringLoad, '创建会话')
    expect(createBtn.disabled).toBe(false)

    // 关闭弹窗，切换到设置 -> 插件页，确认自动触发一次刷新而无需手点刷新按钮
    act(() => {
      ;(dialogDuringLoad.querySelector('button[aria-label="关闭新建会话"]') as HTMLButtonElement).click()
    })
    await flushMicrotasks()
    const countBeforeTab = pluginFetchCount
    act(() => {
      ;(host!.querySelector('button[aria-label="打开设置"]') as HTMLButtonElement).click()
    })
    act(() => {
      ;(host!.querySelector('[data-settings-nav="plugins"]') as HTMLButtonElement).click()
    })
    await flushMicrotasks()
    expect(pluginFetchCount).toBeGreaterThan(countBeforeTab)
  })

  it('会话工作桌面点击关闭仅移除标签且不删服务端记录，历史记录弹窗支持检索挂回与二次确认彻底删除', async () => {
    const deleteCalls: string[] = []
    let serverSessions: SessionDetail[] = [
      {
        record: {
          id: 'sess-keep',
          plugin_id: 'codex-agent',
          cwd: '/repo/demo',
          state: 'idle',
          options: {},
          permission_policy: 'manual',
          idle_ttl_secs: 600,
          last_seq: 0,
          created_at: '2026-12-31T08:00:00Z',
          updated_at: '2026-12-31T08:00:00Z',
          last_activity_at: '2026-12-31T08:00:00Z',
        },
        snapshot: {
          state: 'idle',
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
      },
    ]

    const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
      const parsed = new URL(String(input))
      const method = init?.method ?? 'GET'
      if (parsed.pathname === '/health') {
        return jsonRes({
          status: 'ok',
          service: 'eucli-agent-scheduler',
          version: '0.6.1',
          active_sessions: serverSessions.length,
          installed_plugins: 0,
        })
      }
      if (method === 'GET' && parsed.pathname === '/v1/plugins') return jsonRes({ plugins: [] })
      if (method === 'GET' && parsed.pathname === '/v1/sessions') return jsonRes({ sessions: serverSessions })
      if (method === 'GET' && parsed.pathname === '/v1/workflows') return jsonRes({ workflows: [] })
      if (method === 'GET' && parsed.pathname.endsWith('/events')) return jsonRes({ events: [] })
      if (parsed.pathname.endsWith('/stream')) {
        return new Response(new ReadableStream(), { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
      }
      if (method === 'DELETE' && parsed.pathname === '/v1/sessions/sess-keep') {
        deleteCalls.push(parsed.pathname)
        serverSessions = []
        return jsonRes({ deleted: true })
      }
      return jsonRes({ error: { code: 'not_found', message: parsed.pathname } }, 404)
    })

    store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      initialDesks: {
        activeDeskId: 'desk-default',
        spaces: {
          desks: [
            {
              id: 'desk-default',
              name: '默认桌面',
              color: '#5b8def',
              items: [{ type: 'session', sessionId: 'sess-keep' }],
            },
          ],
        },
      },
      fetchImpl,
    })
    await store.connectAndSync({ silent: true })

    act(() => {
      root!.render(
        <ToastProvider>
          <AgentDeckApp
            store={store!}
            launchInfo={{ launched: false, standalone: true, mode: 'standalone', overrides: [] }}
            initialCommand={null}
            runtimeCommand={null}
            status={null}
            sidecarHealth={{ ok: true, dataVersion: 1 }}
            sidecarClient={null}
            phase="ready"
            busy={false}
            connectionError={null}
            tauriRuntime={false}
            themeSettings={defaultColorThemeSettings()}
            themeDraft={null}
            wallpaperSettings={defaultWallpaperSettings()}
            onThemeDraftChange={vi.fn()}
            onCommitThemeSettings={vi.fn()}
            onPreviewWallpaperSettings={vi.fn()}
            onCommitWallpaperSettings={vi.fn()}
            onPickDataDir={vi.fn()}
            onRestartBackend={vi.fn()}
            onDismissConnectionError={vi.fn()}
          />
        </ToastProvider>,
      )
    })

    // 1. 点击工作桌面条目的 × 按钮：零确认弹窗、零 DELETE 请求、立刻从桌面关闭
    const removeBtn = host!.querySelector('button[aria-label^="从工作桌面移除"]') as HTMLButtonElement
    expect(removeBtn).toBeTruthy()
    act(() => {
      removeBtn.click()
    })
    await flushMicrotasks()
    expect(deleteCalls).toEqual([])
    expect(host!.querySelector('button[aria-label^="从工作桌面移除"]')).toBeNull()

    // 2. 打开「会话历史记录」弹窗：按钮不挂常驻小红点，弹窗能在「未在当前桌面」中找到 sess-keep，点图钉挂回桌面
    const historyBtn = host!.querySelector('[data-testid="open-session-history-btn"]') as HTMLButtonElement
    expect(historyBtn).toBeTruthy()
    expect(historyBtn.querySelector('.MuiBadge-dot')).toBeNull()
    act(() => {
      historyBtn.click()
    })
    await flushMicrotasks()
    const historyDialog = document.body.querySelector('[data-testid="session-history-dialog"]') as HTMLElement
    expect(historyDialog).toBeTruthy()
    act(() => {
      ;(historyDialog.querySelector('[data-library-filter="off_desk"]') as HTMLButtonElement).click()
    })
    expect(historyDialog.querySelector('[data-library-item="sess-keep"]')).toBeTruthy()
    act(() => {
      ;(historyDialog.querySelector('[data-library-pin="sess-keep"]') as HTMLButtonElement).click()
    })
    await flushMicrotasks()
    expect(host!.querySelector('button[aria-label^="从工作桌面移除"]')).toBeTruthy()

    // 3. 在历史记录中点彻底删除并二次确认：发送真实 DELETE 并同步从桌面与历史库移除
    act(() => {
      ;(historyDialog.querySelector('[data-library-filter="all"]') as HTMLButtonElement).click()
    })
    act(() => {
      ;(historyDialog.querySelector('[data-library-delete="sess-keep"]') as HTMLButtonElement).click()
    })
    expect(deleteCalls).toEqual([])
    const confirmBtn = findButtonByText(document.body, '确认彻底删除')
    act(() => {
      confirmBtn.click()
    })
    await flushMicrotasks()
    expect(deleteCalls).toEqual(['/v1/sessions/sess-keep'])
    expect(host!.querySelector('button[aria-label^="从工作桌面移除"]')).toBeNull()
  })

  it('任务资产库常驻顶栏右侧且与左侧快捷桌面栏解耦：从对话切入资产库不强改侧栏，翻动侧栏也不抢占主界面', async () => {
    const fetchImpl: typeof fetch = vi.fn(async (input) => {
      const parsed = new URL(String(input))
      if (parsed.pathname === '/health') {
        return jsonRes({
          status: 'ok',
          service: 'eucli-agent-scheduler',
          version: '0.6.1',
          active_sessions: 0,
          installed_plugins: 0,
        })
      }
      if (parsed.pathname === '/v1/plugins') return jsonRes({ plugins: [] })
      if (parsed.pathname === '/v1/sessions') return jsonRes({ sessions: [] })
      if (parsed.pathname === '/v1/workflows') {
        return jsonRes({
          workflows: [
            {
              id: 'wf-asset-1',
              name: '每日构建流水线',
              description: '独立资产卡片测试',
              literal_placeholder_allowlist: [],
              nodes: [],
              created_at: '2026-12-31T08:00:00Z',
              updated_at: '2026-12-31T08:00:00Z',
            },
          ],
        })
      }
      if (parsed.pathname.endsWith('/runs')) return jsonRes({ runs: [] })
      return jsonRes({ error: { code: 'not_found', message: parsed.pathname } }, 404)
    })

    store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      fetchImpl,
    })
    await store.connectAndSync({ silent: true })

    act(() => {
      root!.render(
        <ToastProvider>
          <AgentDeckApp
            store={store!}
            launchInfo={{ launched: false, standalone: true, mode: 'standalone', overrides: [] }}
            initialCommand={null}
            runtimeCommand={null}
            status={null}
            sidecarHealth={{ ok: true, dataVersion: 1 }}
            sidecarClient={null}
            phase="ready"
            busy={false}
            connectionError={null}
            tauriRuntime={false}
            themeSettings={defaultColorThemeSettings()}
            themeDraft={null}
            wallpaperSettings={defaultWallpaperSettings()}
            onThemeDraftChange={vi.fn()}
            onCommitThemeSettings={vi.fn()}
            onPreviewWallpaperSettings={vi.fn()}
            onCommitWallpaperSettings={vi.fn()}
            onPickDataDir={vi.fn()}
            onRestartBackend={vi.fn()}
            onDismissConnectionError={vi.fn()}
          />
        </ToastProvider>,
      )
    })
    await flushMicrotasks()

    // 1. 处于默认对话主视窗时，顶栏右侧即常驻「前进/后退 + 任务资产库」，且顶栏不含已连接胶囊
    const topbar = host!.querySelector('[data-area="deck-topbar"]') as HTMLElement
    expect(topbar.textContent).not.toContain('已连接')
    const backBtn = host!.querySelector('[data-testid="nav-back-btn"]') as HTMLButtonElement
    const forwardBtn = host!.querySelector('[data-testid="nav-forward-btn"]') as HTMLButtonElement
    const galleryBtn = host!.querySelector('[data-testid="open-workflow-gallery-btn"]') as HTMLButtonElement
    expect(backBtn.disabled).toBe(true)
    expect(forwardBtn.disabled).toBe(true)
    expect(galleryBtn).toBeTruthy()
    const sidebarTabs = host!.querySelector('[data-testid="workspace-mode-tabs"]') as HTMLElement
    const sessionTab = Array.from(sidebarTabs.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes('会话'),
    ) as HTMLElement
    const wfTab = Array.from(sidebarTabs.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes('调度任务'),
    ) as HTMLElement
    expect(sessionTab.getAttribute('aria-selected')).toBe('true')

    // 2. 点击顶栏「任务资产库」：右侧进入资产卡片页，左侧侧边栏纹丝不动仍停在「会话」，后退按钮启用
    act(() => {
      galleryBtn.click()
    })
    await flushMicrotasks()
    expect(host!.querySelector('[data-testid="workflow-asset-gallery-page"]')).toBeTruthy()
    expect(host!.querySelector('[data-workflow-asset-card="wf-asset-1"]')).toBeTruthy()
    expect(sessionTab.getAttribute('aria-selected')).toBe('true')
    expect(backBtn.disabled).toBe(false)

    // 3. 在资产库页点击卡片进入工作流画布，再打开设置：三类页面位于同一条前进/后退时间轴
    act(() => {
      ;(host!.querySelector('[data-workflow-asset-card="wf-asset-1"]') as HTMLElement).click()
    })
    await flushMicrotasks()
    expect(host!.querySelector('[data-testid="workflow-asset-gallery-page"]')).toBeNull()
    expect(host!.querySelector('[data-area="workflow-main-host"]')?.getAttribute('aria-hidden')).toBeNull()
    expect(sessionTab.getAttribute('aria-selected')).toBe('true')

    act(() => {
      ;(host!.querySelector('button[aria-label="打开设置"]') as HTMLButtonElement).click()
    })
    await flushMicrotasks()
    expect(host!.querySelector('[data-workspace-view="settings"]')?.getAttribute('aria-hidden')).toBeNull()

    // 4. 在设置页点后退 -> 回到工作流画布 -> 再点后退 -> 回到任务资产库 -> 再点后退 -> 回到对话！
    act(() => {
      backBtn.click()
    })
    await flushMicrotasks()
    expect(host!.querySelector('[data-workspace-view="settings"]')?.getAttribute('aria-hidden')).toBe('true')
    expect(host!.querySelector('[data-area="workflow-main-host"]')?.getAttribute('aria-hidden')).toBeNull()

    act(() => {
      backBtn.click()
    })
    await flushMicrotasks()
    expect(host!.querySelector('[data-testid="workflow-asset-gallery-page"]')).toBeTruthy()

    // 翻动左侧侧边栏到「调度任务」，右侧依然停留在资产库不被抢占
    act(() => {
      wfTab.click()
    })
    await flushMicrotasks()
    expect(wfTab.getAttribute('aria-selected')).toBe('true')
    expect(host!.querySelector('[data-testid="workflow-asset-gallery-page"]')).toBeTruthy()

    // 再点后退回到对话，再点前进回到资产库：侧边栏全程保持「调度任务」不被强切
    act(() => {
      backBtn.click()
    })
    await flushMicrotasks()
    expect(host!.querySelector('[data-area="chat-main"]')?.getAttribute('aria-hidden')).toBeNull()
    expect(forwardBtn.disabled).toBe(false)
    expect(wfTab.getAttribute('aria-selected')).toBe('true')

    act(() => {
      forwardBtn.click()
    })
    await flushMicrotasks()
    expect(host!.querySelector('[data-testid="workflow-asset-gallery-page"]')).toBeTruthy()
    expect(wfTab.getAttribute('aria-selected')).toBe('true')
  })

  it('已停止的可恢复会话不展示手动恢复横幅并允许直接发消息续聊，顶栏运行进程弹窗可查看共享单进程并经二次确认关停', async () => {
    const promptCalls: unknown[] = []
    const stopProcessCalls: unknown[] = []
    let processesOpen = true

    const antigravityPlugin: PluginSummary = {
      id: 'antigravity',
      name: 'Antigravity Native ACP Plugin',
      description: 'AGY',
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
    }

    const stoppedSession: SessionDetail = {
      record: {
        id: 'sess-stopped-agy',
        plugin_id: 'antigravity',
        cwd: '/repo/agy',
        state: 'stopped',
        options: {},
        permission_policy: 'manual',
        idle_ttl_secs: 0,
        last_seq: 2,
        created_at: '2026-12-31T08:00:00Z',
        updated_at: '2026-12-31T08:05:00Z',
        last_activity_at: '2026-12-31T08:05:00Z',
      },
      snapshot: {
        state: 'stopped',
        last_seq: 2,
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

    const processPayload = () => ({
      plugins: processesOpen
        ? [
            {
              plugin_id: 'antigravity',
              plugin_name: 'Antigravity Native ACP Plugin',
              running: true,
              host_pid: 7001,
              host_memory_bytes: 24 * 1024 * 1024,
              host_started_at: '2026-12-31T08:00:00Z',
              processes: [
                {
                  process_id: 'shared:default',
                  kind: 'shared',
                  pid: 7002,
                  memory_bytes: 280 * 1024 * 1024,
                  command: 'agy acp',
                  cwd: '/repo/agy',
                  session_ids: ['sess-stopped-agy'],
                  started_at: '2026-12-31T08:00:05Z',
                },
              ],
            },
          ]
        : [],
      total_host_processes: processesOpen ? 1 : 0,
      total_agent_processes: processesOpen ? 1 : 0,
      total_memory_bytes: processesOpen ? 304 * 1024 * 1024 : 0,
    })

    const routes: Array<{
      match: (m: string, p: string) => boolean
      run: (body?: unknown) => Response
    }> = [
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
      { match: (m, p) => m === 'GET' && p === '/v1/plugins', run: () => jsonRes({ plugins: [antigravityPlugin] }) },
      { match: (m, p) => m === 'GET' && p === '/v1/sessions', run: () => jsonRes({ sessions: [stoppedSession] }) },
      { match: (m, p) => m === 'GET' && p === '/v1/workflows', run: () => jsonRes({ workflows: [] }) },
      { match: (m, p) => m === 'GET' && p === '/v1/processes', run: () => jsonRes(processPayload()) },
      { match: (_m, p) => p === '/v1/sessions/sess-stopped-agy/events', run: () => jsonRes({ events: [] }) },
      {
        match: (_m, p) => p === '/v1/sessions/sess-stopped-agy/prompts',
        run: (body) => {
          promptCalls.push(body)
          return jsonRes({ turn: 2, queued: false, position: 0 }, 202)
        },
      },
      {
        match: (_m, p) => p === '/v1/sessions/sess-stopped-agy/stream',
        run: () => new Response(new ReadableStream(), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
      },
      {
        match: (m, p) => m === 'POST' && p === '/v1/plugins/antigravity/processes/stop',
        run: (body) => {
          stopProcessCalls.push(body)
          processesOpen = false
          return jsonRes({ stopped: true, plugin_id: 'antigravity', process_id: 'shared:default' })
        },
      },
    ]

    const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
      const parsed = new URL(String(input))
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' && init.body ? JSON.parse(init.body) : undefined
      const hit = routes.find((r) => r.match(method, parsed.pathname))
      return hit ? hit.run(body) : jsonRes({ error: { code: 'not_found', message: parsed.pathname } }, 404)
    })

    store = createDeckStore({
      initialConnection: { url: 'http://127.0.0.1:9380', apiKey: 'k' },
      initialDesks: {
        activeDeskId: 'desk-default',
        spaces: {
          desks: [
            {
              id: 'desk-default',
              name: '默认桌面',
              color: '#5b8def',
              items: [{ type: 'session', sessionId: 'sess-stopped-agy' }],
            },
          ],
        },
      },
      fetchImpl,
    })
    await store.connectAndSync({ silent: true })

    act(() => {
      root!.render(
        <ToastProvider>
          <AgentDeckApp
            store={store!}
            launchInfo={{ launched: false, standalone: true, mode: 'standalone', overrides: [] }}
            initialCommand={null}
            runtimeCommand={null}
            status={null}
            sidecarHealth={{ ok: true, dataVersion: 1 }}
            sidecarClient={null}
            phase="ready"
            busy={false}
            connectionError={null}
            tauriRuntime={false}
            themeSettings={defaultColorThemeSettings()}
            themeDraft={null}
            wallpaperSettings={defaultWallpaperSettings()}
            onThemeDraftChange={vi.fn()}
            onCommitThemeSettings={vi.fn()}
            onPreviewWallpaperSettings={vi.fn()}
            onCommitWallpaperSettings={vi.fn()}
            onPickDataDir={vi.fn()}
            onRestartBackend={vi.fn()}
            onDismissConnectionError={vi.fn()}
          />
        </ToastProvider>,
      )
    })
    await flushMicrotasks()

    // 1. 已停止但支持恢复的会话：对话区绝不出现「恢复会话」锁死横幅，输入框可直接发消息直达 /prompts
    const chatMain = host!.querySelector('[data-area="chat-main"]') as HTMLElement
    expect(chatMain.textContent).not.toContain('恢复会话')
    const composer = host!.querySelector('[data-area="chat-composer"] textarea') as HTMLTextAreaElement
    expect(composer.disabled).toBe(false)
    act(() => {
      setInputValue(composer, '直接无感续聊')
    })
    act(() => {
      ;(host!.querySelector('[data-send-mode="send"]') as HTMLButtonElement).click()
    })
    await flushMicrotasks()
    expect(promptCalls).toHaveLength(1)

    // 2. 点击顶栏「运行进程」打开单栏定高弹窗 -> 零底部栏 -> 查看共享单进程 -> 二次确认停止
    const procBtn = host!.querySelector('[data-testid="open-process-monitor-btn"]') as HTMLButtonElement
    expect(procBtn).toBeTruthy()
    act(() => {
      procBtn.click()
    })
    await flushMicrotasks()

    const procDialog = document.body.querySelector('[data-testid="process-monitor-dialog"]') as HTMLElement
    expect(procDialog).toBeTruthy()
    expect(document.body.querySelector('.MuiDialogActions-root')).toBeNull()
    expect(procDialog.textContent).toContain('共享单进程')
    expect(procDialog.textContent).toContain('PID 7002')
    expect(procDialog.textContent).toContain('280 MB')

    act(() => {
      ;(procDialog.querySelector('[data-stop-agent-process="antigravity:shared:default"]') as HTMLButtonElement).click()
    })
    expect(stopProcessCalls).toHaveLength(0)
    act(() => {
      findButtonByText(document.body, '确认停止').click()
    })
    await flushMicrotasks()
    expect(stopProcessCalls).toEqual([{ process_id: 'shared:default' }])
  })
})
