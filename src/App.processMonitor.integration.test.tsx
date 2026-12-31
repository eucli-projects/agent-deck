// @vitest-environment happy-dom
// 进程监控与已停止会话无感续聊集成测试：独立拆模块控制单测文件体量，完整验证顶栏运行进程弹窗与无感续聊输入体验。

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentDeckApp } from './App'
import { ToastProvider } from './feedback'
import { createDeckStore, type DeckStore } from './scheduler/deckStore'
import type { PluginSummary, SessionDetail } from './scheduler/types'
import { defaultColorThemeSettings } from './theme'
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

function findButtonByText(container: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent || '').trim().includes(text),
  )
  if (!btn) throw new Error(`Button containing "${text}" not found`)
  return btn
}

describe('AgentDeckApp 运行进程弹窗与无感自动续聊集成测试', () => {
  let host: HTMLDivElement | null = null
  let root: Root | null = null
  let store: DeckStore | null = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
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
