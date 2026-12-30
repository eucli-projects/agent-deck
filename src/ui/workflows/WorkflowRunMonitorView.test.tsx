// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowRunDetail, WorkflowRunRecord } from '../../scheduler/types'
import { WorkflowRunMonitorView } from './WorkflowRunMonitorView'

const RUN_1: WorkflowRunRecord = {
  id: 'run-alpha-1111',
  workflow_id: 'wf-1',
  status: 'completed',
  placeholders: {
    '123': '第一份占位符产出文本',
    summary: '第二份汇总输出文本',
  },
  last_seq: 6,
  created_at: '2026-12-31T03:20:00Z',
  started_at: '2026-12-31T03:20:00Z',
  finished_at: '2026-12-31T03:20:05Z',
  updated_at: '2026-12-31T03:20:05Z',
}

const RUN_2: WorkflowRunRecord = {
  ...RUN_1,
  id: 'run-beta-2222',
  status: 'running',
  placeholders: {},
  finished_at: null,
}

const DETAIL_1: WorkflowRunDetail = {
  run: RUN_1,
  nodes: [
    {
      run_id: RUN_1.id,
      node_id: 'step_1',
      node_name: '步骤 1',
      node_kind: 'agent',
      status: 'completed',
      session_id: 'sess-1',
      output_text: '第一份占位符产出文本',
      registered_placeholder: '123',
      updated_at: '2026-12-31T03:20:03Z',
    },
  ],
}

describe('WorkflowRunMonitorView 左右分栏与全局占位符快照模态窗', () => {
  let host: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  afterEach(() => {
    if (root) {
      act(() => root!.unmount())
      root = null
    }
    host?.remove()
    host = null
  })

  it('左侧展示运行记录侧边栏，右侧顶部栏点击按钮弹出左右分栏占位符快照模态窗', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    const onSelectRun = vi.fn()
    const onCopyText = vi.fn()

    act(() => {
      root!.render(
        <WorkflowRunMonitorView
          runs={[RUN_1, RUN_2]}
          activeRunId={RUN_1.id}
          activeDetail={DETAIL_1}
          liveOutputByNode={{}}
          unreadRunIds={new Set([RUN_1.id, RUN_2.id])}
          cancellingRunId=""
          onSelectRun={onSelectRun}
          onRefreshRuns={vi.fn()}
          onCancelRun={vi.fn()}
          onOpenSession={vi.fn()}
          onCopyText={onCopyText}
        />,
      )
    })

    // 左侧运行记录侧边栏：当前已点选的条目不显示未读小点，仅未读且未点选的条目显示小点
    const sidebar = host.querySelector('[data-testid="run-history-sidebar"]')
    expect(sidebar).not.toBeNull()
    const firstRow = host.querySelector(`[data-run-history-row="${RUN_1.id}"]`) as HTMLElement
    const secondRow = host.querySelector(`[data-run-history-row="${RUN_2.id}"]`) as HTMLElement
    expect(firstRow.querySelector('[data-run-unread-dot="1"]')).toBeNull()
    expect(secondRow.querySelector('[data-run-unread-dot="1"]')).not.toBeNull()
    expect(secondRow).not.toBeNull()
    act(() => {
      secondRow.click()
    })
    expect(onSelectRun).toHaveBeenCalledWith(RUN_2.id)

    // 占位符快照默认不平铺在主区域，点击右侧顶部栏按钮后打开模态窗
    expect(document.querySelector('[data-testid="placeholder-snapshot-dialog"]')).toBeNull()
    const snapBtn = host.querySelector('[data-testid="open-placeholder-snapshot-btn"]') as HTMLButtonElement
    expect(snapBtn.textContent).toContain('2')
    act(() => {
      snapBtn.click()
    })

    // 模态窗左侧切换占位符条目，右侧联动显示对应值
    const dialog = document.querySelector('[data-testid="placeholder-snapshot-dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog!.querySelector('[data-testid="placeholder-snapshot-value"]')?.textContent).toContain(
      '第一份占位符产出文本',
    )

    const secondPlaceholder = dialog!.querySelector('[data-placeholder-item="summary"]') as HTMLElement
    expect(getComputedStyle(secondPlaceholder).boxSizing).toBe('border-box')
    act(() => {
      secondPlaceholder.click()
    })
    expect(dialog!.querySelector('[data-testid="placeholder-snapshot-value"]')?.textContent).toContain(
      '第二份汇总输出文本',
    )

    // 防回归检查：全局基础样式必须为 * 声明 border-box，确保挂在 body 的弹层不会退回 content-box 导致右侧裁切
    const baseCss = readFileSync(resolve(process.cwd(), 'src/styles/base.css'), 'utf8')
    expect(baseCss).toMatch(/\*,\s*\*::before,\s*\*::after\s*\{[^}]*box-sizing:\s*border-box/s)
  })
})
