// @vitest-environment happy-dom
// 运行进程总览模态窗测试：校验三态分类切换、插件/Agent 独立条目、子进程树统计展示、共享进程隐去默认目录、会话跳转、二次确认关停与零底部栏铁律。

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
      host_memory_bytes: 10 * 1024 * 1024,
      host_started_at: '2026-12-31T10:00:00.000Z',
      processes: [
        {
          process_id: 'shared:default',
          kind: 'shared',
          pid: 4102,
          memory_bytes: 336 * 1024 * 1024,
          child_process_count: 5,
          command: 'agy acp',
          cwd: 'E:/scheduler/package',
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
          child_process_count: 0,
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

describe('ProcessMonitorDialog 运行进程总览与分类切换', () => {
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

  it('支持全部/插件进程/Agent 进程真实分段切换、每类独立条目、子进程树标注与零底部栏', async () => {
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
          totals={{ hostProcesses: 2, agentProcesses: 2, memoryBytes: 548 * 1024 * 1024 }}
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
    expect(document.body.querySelector('.MuiDialogActions-root')).toBeNull()

    // 默认选中「全部」：同时展示 2 条插件进程卡片 + 2 条 Agent 进程卡片 = 4 条独立条目
    const allTab = dialog.querySelector('[data-process-filter="all"]') as HTMLButtonElement
    const hostTab = dialog.querySelector('[data-process-filter="host"]') as HTMLButtonElement
    const agentTab = dialog.querySelector('[data-process-filter="agent"]') as HTMLButtonElement
    expect(allTab.getAttribute('aria-selected')).toBe('true')
    expect(allTab.textContent).toContain('4')
    expect(hostTab.textContent).toContain('2')
    expect(agentTab.textContent).toContain('2')
    expect(dialog.querySelectorAll('[data-process-card-kind="host"]')).toHaveLength(2)
    expect(dialog.querySelectorAll('[data-process-card-kind="agent"]')).toHaveLength(2)

    // 共享单进程显示子进程数且不展示无意义的默认启动目录；独享进程保留工作目录
    const sharedCard = dialog.querySelector('[data-managed-process="antigravity:shared:default"]') as HTMLElement
    expect(sharedCard.textContent).toContain('336 MB')
    expect(sharedCard.textContent).toContain('含 5 个子进程')
    expect(sharedCard.textContent).not.toContain('scheduler/package')
    const sessionCard = dialog.querySelector('[data-managed-process="claude-code:session:sess-3"]') as HTMLElement
    expect(sessionCard.textContent).toContain('目录：')
    expect(sessionCard.textContent).toContain('other')

    // 切换到「插件进程」：仅展示 2 条插件进程卡片，点击停止插件须走 ConfirmDialog
    act(() => {
      hostTab.click()
    })
    expect(hostTab.getAttribute('aria-selected')).toBe('true')
    expect(dialog.querySelectorAll('[data-process-card-kind="host"]')).toHaveLength(2)
    expect(dialog.querySelectorAll('[data-process-card-kind="agent"]')).toHaveLength(0)

    act(() => {
      ;(dialog.querySelector('[data-stop-plugin-host="claude-code"]') as HTMLButtonElement).click()
    })
    expect(onStopPluginHost).not.toHaveBeenCalled()
    act(() => {
      findButtonByText(document.body, '确认停止').click()
    })
    expect(onStopPluginHost).toHaveBeenCalledWith('claude-code')

    // 切换到「Agent 进程」：仅展示 2 条底层 Agent 进程卡片，支持二次确认停止与点击会话跳转
    act(() => {
      agentTab.click()
    })
    expect(agentTab.getAttribute('aria-selected')).toBe('true')
    expect(dialog.querySelectorAll('[data-process-card-kind="host"]')).toHaveLength(0)
    expect(dialog.querySelectorAll('[data-process-card-kind="agent"]')).toHaveLength(2)

    act(() => {
      ;(dialog.querySelector('[data-stop-agent-process="antigravity:shared:default"]') as HTMLButtonElement).click()
    })
    expect(onStopManagedProcess).not.toHaveBeenCalled()
    act(() => {
      findButtonByText(document.body, '确认停止').click()
    })
    expect(onStopManagedProcess).toHaveBeenCalledWith('antigravity', 'shared:default')

    // 刷新按钮与会话跳转
    act(() => {
      ;(dialog.querySelector('button[aria-label="刷新运行进程"]') as HTMLButtonElement).click()
    })
    expect(onRefresh).toHaveBeenCalledTimes(1)

    const sessionLink = dialog.querySelector('[data-process-session-link="sess-1"]') as HTMLButtonElement
    expect(sessionLink.textContent).toContain('修复路由会话')
    act(() => {
      sessionLink.click()
    })
    expect(onOpenSession).toHaveBeenCalledWith('sess-1')
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
