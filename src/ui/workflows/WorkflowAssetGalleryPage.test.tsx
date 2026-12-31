// @vitest-environment happy-dom
// 卡片式调度任务资产库全页视图单元测试：覆盖迷你节点缩略图渲染、关键词/桌面/运行态筛选、
// 卡片点击打开编排、Ctrl+Click 与图钉仅挂到桌面、快捷运行以及 ConfirmDialog 二次确认永久删除。

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowDefinition, WorkflowRunRecord } from '../../scheduler/types'
import { WorkflowAssetGalleryPage } from './WorkflowAssetGalleryPage'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function setInputValue(el: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function makeSampleWorkflows(): WorkflowDefinition[] {
  return [
    {
      id: 'wf-code-review',
      name: '自动代码审查流水线',
      description: '先跑静态扫描再由双 Agent 交叉评审',
      literal_placeholder_allowlist: [],
      nodes: [
        {
          id: 'scan',
          name: '静态扫描',
          kind: 'program',
          depends_on: [],
          register_output_as: 'lint_report',
          command: 'pnpm',
          args: ['lint'],
          cwd: '.',
        },
        {
          id: 'review',
          name: '代码评审',
          kind: 'agent',
          depends_on: ['scan'],
          plugin_id: 'codex',
          cwd: '.',
          prompt: '审查：{{lint_report}}',
          permission_policy: 'auto_approve_reads',
        },
      ],
      created_at: '2026-12-31T08:00:00Z',
      updated_at: '2026-12-31T10:00:00Z',
    },
    {
      id: 'wf-release-check',
      name: '发版前巡检',
      description: '',
      literal_placeholder_allowlist: [],
      nodes: [
        {
          id: 'build',
          name: '打包校验',
          kind: 'program',
          depends_on: [],
          command: 'pnpm',
          args: ['build'],
          cwd: '.',
        },
      ],
      created_at: '2026-12-31T07:00:00Z',
      updated_at: '2026-12-31T09:00:00Z',
    },
    {
      id: 'wf-blank',
      name: '空白实验草图',
      description: '',
      literal_placeholder_allowlist: [],
      nodes: [],
      created_at: '2026-12-31T06:00:00Z',
      updated_at: '2026-12-31T06:30:00Z',
    },
  ]
}

const SAMPLE_RUNS: Record<string, WorkflowRunRecord[]> = {
  'wf-release-check': [
    {
      id: 'run-running',
      workflow_id: 'wf-release-check',
      status: 'running',
      placeholders: {},
      last_seq: 3,
      created_at: '2026-12-31T09:10:00Z',
      updated_at: '2026-12-31T09:11:00Z',
    },
  ],
}

describe('WorkflowAssetGalleryPage 卡片式调度任务资产库页面', () => {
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

  it('渲染迷你 DAG 预览、占位符标签与四态筛选，并支持按任务名/节点名/占位符搜索', () => {
    act(() => {
      root!.render(
        <WorkflowAssetGalleryPage
          connected
          workflows={makeSampleWorkflows()}
          runsByWorkflowId={SAMPLE_RUNS}
          onDeskWorkflowIds={new Set(['wf-code-review'])}
          canReturnToCanvas
          onBackToCanvas={vi.fn()}
          onNewWorkflow={vi.fn()}
          onRefresh={vi.fn()}
          onOpenWorkflow={vi.fn()}
          onPinWorkflow={vi.fn()}
          onDeleteWorkflow={vi.fn()}
        />,
      )
    })

    const page = host!.querySelector('[data-testid="workflow-asset-gallery-page"]') as HTMLElement
    expect(page.querySelectorAll('[data-workflow-asset-card]')).toHaveLength(3)
    expect(page.querySelector('[data-testid="workflow-mini-preview-wf-code-review"] svg')).toBeTruthy()
    expect(page.textContent).toContain('{{lint_report}}')
    expect(page.textContent).toContain('空白工作流画布')

    // 筛选「未在桌面」
    act(() => {
      ;(page.querySelector('[data-asset-filter="off_desk"]') as HTMLButtonElement).click()
    })
    expect(
      Array.from(page.querySelectorAll('[data-workflow-asset-card]')).map((el) =>
        el.getAttribute('data-workflow-asset-card'),
      ),
    ).toEqual(['wf-release-check', 'wf-blank'])

    // 筛选「运行中」
    act(() => {
      ;(page.querySelector('[data-asset-filter="running"]') as HTMLButtonElement).click()
    })
    expect(
      Array.from(page.querySelectorAll('[data-workflow-asset-card]')).map((el) =>
        el.getAttribute('data-workflow-asset-card'),
      ),
    ).toEqual(['wf-release-check'])

    // 切回「全部资产」并按占位符关键词搜索
    act(() => {
      ;(page.querySelector('[data-asset-filter="all"]') as HTMLButtonElement).click()
    })
    const search = page.querySelector('input[aria-label="搜索任务资产"]') as HTMLInputElement
    act(() => {
      setInputValue(search, 'lint_report')
    })
    expect(
      Array.from(page.querySelectorAll('[data-workflow-asset-card]')).map((el) =>
        el.getAttribute('data-workflow-asset-card'),
      ),
    ).toEqual(['wf-code-review'])
  })

  it('点击卡片打开编排、Ctrl+Click 与图钉仅挂到桌面、快捷运行不冒泡、彻底删除必须经二次确认', () => {
    const onOpen = vi.fn()
    const onPin = vi.fn()
    const onQuickRun = vi.fn()
    const onDelete = vi.fn()

    act(() => {
      root!.render(
        <WorkflowAssetGalleryPage
          connected
          workflows={makeSampleWorkflows()}
          runsByWorkflowId={SAMPLE_RUNS}
          onDeskWorkflowIds={new Set(['wf-code-review'])}
          canReturnToCanvas
          onBackToCanvas={vi.fn()}
          onNewWorkflow={vi.fn()}
          onRefresh={vi.fn()}
          onOpenWorkflow={onOpen}
          onPinWorkflow={onPin}
          onQuickRunWorkflow={onQuickRun}
          onDeleteWorkflow={onDelete}
        />,
      )
    })

    // 已在桌面卡片图钉禁用
    expect((host!.querySelector('[data-asset-pin="wf-code-review"]') as HTMLButtonElement).disabled).toBe(true)

    // 点击未在桌面卡片的图钉 -> 仅挂到桌面，不触发打开
    act(() => {
      ;(host!.querySelector('[data-asset-pin="wf-release-check"]') as HTMLButtonElement).click()
    })
    expect(onPin).toHaveBeenCalledWith('wf-release-check')
    expect(onOpen).not.toHaveBeenCalled()

    // Ctrl+Click 卡片 -> 仅挂到桌面
    const blankCard = host!.querySelector('[data-workflow-asset-card="wf-blank"]') as HTMLElement
    act(() => {
      blankCard.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    })
    expect(onPin).toHaveBeenCalledWith('wf-blank')
    expect(onOpen).not.toHaveBeenCalled()

    // 点击快捷运行按钮 -> 仅触发 onQuickRun，不冒泡触发 onOpen
    act(() => {
      ;(host!.querySelector('[data-asset-run="wf-release-check"]') as HTMLButtonElement).click()
    })
    expect(onQuickRun).toHaveBeenCalledWith('wf-release-check')
    expect(onOpen).not.toHaveBeenCalled()

    // 普通点击卡片 -> 打开编排
    act(() => {
      blankCard.click()
    })
    expect(onOpen).toHaveBeenCalledWith('wf-blank')

    // 点击彻底删除 -> 先弹确认框，取消不删，确认才调用 onDelete
    act(() => {
      ;(host!.querySelector('[data-asset-delete="wf-blank"]') as HTMLButtonElement).click()
    })
    expect(onDelete).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('彻底删除调度任务「空白实验草图」')
    const confirmBtn = Array.from(document.body.querySelectorAll('button')).find(
      (b) => (b.textContent || '').trim() === '确认彻底删除',
    ) as HTMLButtonElement
    act(() => {
      confirmBtn.click()
    })
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(onDelete).toHaveBeenCalledWith('wf-blank')
  })
})
