// @vitest-environment happy-dom
// 运行进程总览模态窗测试：校验两层进程账本展示、共享/独享徽章、内存格式化、点击会话跳转、二次确认关停与零底部栏铁律。

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PluginProcessGroup } from '../../scheduler/types'
import { formatMemoryBytes, ProcessMonitorDialog } from './ProcessMonitorDialog'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function makeGroups(): PluginProcessGroup[] {
  return [
    {
      plugin_id: 'antigravity',
      plugin_name: 'Antigravity Native ACP Plugin',
      running: true,
      host_pid: 4100,
      host_memory_bytes: 28 * 1024 * 1024,
      host_started_at: '2026-12-31T10:00:00.000Z',
      processes: [
        {
          process_id: 'shared:default',
          kind: 'shared',
          pid: 4102,
          memory_bytes: 312 * 1024 * 1024,
          command: 'agy acp',
          cwd: 'E:/repo/project',
          session_ids: ['sess-1', 'sess-2'],
          started_at: '2026-12-31T10:00:05.000Z',
        },
      ],
    },
    {
      plugin_id: 'claude-code',
      plugin_name: 'Claude Code Plugin',
      running: true,
      host_pid: 5200,
      host_memory_bytes: 22 * 1024 * 1024,
      host_started_at: '2026-12-31T10:05:00.000Z',
      processes: [
        {
          process_id: 'session:sess-3',
          kind: 'session',
          pid: 5208,
          memory_bytes: 180 * 1024 * 1024,
          command: 'claude',
          cwd: 'E:/repo/other',
          session_ids: ['sess-3'],
          started_at: '2026-12-31T10:05:10.000Z',
        },
      ],
    },
  ]
}

function findButtonByText(container: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    (b.textContent || '').trim().includes(text),
  )
  if (!btn) throw new Error(`Button containing "${text}" not found`)
  return btn
}

describe('ProcessMonitorDialog 运行进程总览与手动关停', () => {
  let host: HTMLDivElement | null = null
  let root: Root | null = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount()
      })
      root = null
    }
    host?.remove()
    host = null
  })

  it('formatMemoryBytes 正确格式化空值、MB 与 GB', () => {
    expect(formatMemoryBytes(undefined)).toBe('—')
    expect(formatMemoryBytes(0)).toBe('—')
    expect(formatMemoryBytes(28.4 * 1024 * 1024)).toBe('28.4 MB')
    expect(formatMemoryBytes(312 * 1024 * 1024)).toBe('312 MB')
    expect(formatMemoryBytes(1.5 * 1024 * 1024 * 1024)).toBe('1.50 GB')
  })

  it('按插件分组展示两层进程账本、共享/独享标识与零底部栏，并支持会话跳转与二次确认关停', async () => {
    const onClose = vi.fn()
    const onRefresh = vi.fn()
    const onStopPluginHost = vi.fn()
    const onStopManagedProcess = vi.fn()
    const onOpenSession = vi.fn()

    act(() => {
      root!.render(
        <ProcessMonitorDialog
          open
          connected
          groups={makeGroups()}
          totals={{ hostProcesses: 2, agentProcesses: 2, memoryBytes: 542 * 1024 * 1024 }}
          loading={false}
          error=""
          stoppingKeys={new Set()}
          sessionTitlesById={{ 'sess-1': '修复路由会话', 'sess-2': '写测试会话', 'sess-3': '文档梳理' }}
          onClose={onClose}
          onRefresh={onRefresh}
          onStopPluginHost={onStopPluginHost}
          onStopManagedProcess={onStopManagedProcess}
          onOpenSession={onOpenSession}
        />,
      )
    })

    const dialog = document.body.querySelector('[data-testid="process-monitor-dialog"]') as HTMLElement
    expect(dialog).toBeTruthy()
    // 严格遵守模态窗单栏视野规范：零底部栏
    expect(document.body.querySelector('.MuiDialogActions-root')).toBeNull()

    expect(dialog.textContent).toContain('插件 2')
    expect(dialog.textContent).toContain('Agent 进程 2')
    expect(dialog.textContent).toContain('542 MB')
    expect(dialog.textContent).toContain('共享单进程')
    expect(dialog.textContent).toContain('会话独享')
    expect(dialog.textContent).toContain('PID 4102')
    expect(dialog.textContent).toContain('PID 5208')
    expect(dialog.textContent).toContain('承载 2 个会话')

    // 刷新按钮触发 onRefresh
    act(() => {
      ;(dialog.querySelector('button[aria-label="刷新运行进程"]') as HTMLButtonElement).click()
    })
    expect(onRefresh).toHaveBeenCalledTimes(1)

    // 点击停止底层 Agent 进程 -> 先走 ConfirmDialog，确认前不得触发回调
    const stopAgentBtn = dialog.querySelector(
      '[data-stop-agent-process="antigravity:shared:default"]',
    ) as HTMLButtonElement
    act(() => {
      stopAgentBtn.click()
    })
    expect(onStopManagedProcess).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('共享单进程')
    act(() => {
      findButtonByText(document.body, '确认停止').click()
    })
    expect(onStopManagedProcess).toHaveBeenCalledWith('antigravity', 'shared:default')

    // 点击停止插件宿主 -> 先走 ConfirmDialog，确认后触发 onStopPluginHost
    const stopHostBtn = dialog.querySelector('[data-stop-plugin-host="claude-code"]') as HTMLButtonElement
    act(() => {
      stopHostBtn.click()
    })
    expect(onStopPluginHost).not.toHaveBeenCalled()
    act(() => {
      findButtonByText(document.body, '确认停止').click()
    })
    expect(onStopPluginHost).toHaveBeenCalledWith('claude-code')

    // 点击承载的会话胶囊 -> 跳转对应会话并关闭运行进程弹窗
    const sessionLink = dialog.querySelector('[data-process-session-link="sess-1"]') as HTMLButtonElement
    expect(sessionLink.textContent).toContain('修复路由会话')
    act(() => {
      sessionLink.click()
    })
    expect(onOpenSession).toHaveBeenCalledWith('sess-1')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
