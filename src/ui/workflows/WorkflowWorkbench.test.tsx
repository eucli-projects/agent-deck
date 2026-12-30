// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowDefinition, WorkflowInput } from '../../scheduler/types'
import { WorkflowWorkbench } from './WorkflowWorkbench'

const BASE_WORKFLOW: WorkflowDefinition = {
  id: 'wf-keep-inspector',
  name: '保持侧栏测试',
  description: '',
  literal_placeholder_allowlist: [],
  nodes: [
    {
      id: 'step_1',
      name: '步骤 1',
      kind: 'agent',
      depends_on: [],
      plugin_id: 'antigravity',
      cwd: '.',
      prompt: '初始指令',
    },
  ],
  created_at: '2026-12-31T03:00:00Z',
  updated_at: '2026-12-31T03:00:00Z',
}

describe('WorkflowWorkbench 保存后保持画布与节点详情栏状态', () => {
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

  it('修改节点并点击保存后，服务端更新 updated_at 绝不导致右侧节点详情侧栏消失，且未保存黄点正确消退', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    let currentWorkflow: WorkflowDefinition = BASE_WORKFLOW

    const renderWith = (wf: WorkflowDefinition) => {
      root!.render(
        <WorkflowWorkbench
          connected
          workflow={wf}
          plugins={[]}
          saving={false}
          validationReport={null}
          validating={false}
          startingRun={false}
          runs={[]}
          activeRunId=""
          activeRunDetail={null}
          liveOutputByNode={{}}
          cancellingRunId=""
          draftNonce={0}
          onSaveWorkflow={async (input: WorkflowInput) => {
            currentWorkflow = {
              ...currentWorkflow,
              ...input,
              updated_at: '2026-12-31T03:45:00Z',
            }
            renderWith(currentWorkflow)
            return currentWorkflow
          }}
          onDeleteWorkflow={vi.fn()}
          onValidateWorkflow={vi.fn()}
          onStartRun={vi.fn().mockResolvedValue(null)}
          onSelectRun={vi.fn()}
          onRefreshRuns={vi.fn()}
          onCancelRun={vi.fn()}
          onOpenSession={vi.fn()}
          onCopyText={vi.fn()}
        />,
      )
    }

    act(() => {
      renderWith(currentWorkflow)
    })

    // 1. 初始未修改：无未保存黄点
    expect(host.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    // 2. 点击节点打开右侧详情侧边栏
    const nodeCard = host.querySelector('[data-graph-node-id="step_1"]') as HTMLElement
    act(() => {
      nodeCard.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
    })
    expect(host.querySelector('[data-testid="workflow-node-inspector"]')).not.toBeNull()

    // 3. 修改工作流名称产生未保存改动 -> 出现未保存黄点
    const nameInput = host.querySelector('input[aria-label="调度任务名称"]') as HTMLInputElement
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(nameInput, '保持侧栏测试-已改')
      nameInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    // 4. 点击保存（服务端返回新的 updated_at）
    const saveBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('保存'),
    ) as HTMLButtonElement
    await act(async () => {
      saveBtn.click()
      await Promise.resolve()
    })

    // 5. 断言：右侧节点详情侧栏依然保持打开、撤销按钮依然可用、未保存黄点已消退
    expect(host.querySelector('[data-testid="workflow-node-inspector"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="unsaved-dot"]')).toBeNull()
    const undoBtn = host.querySelector('[data-testid="workflow-undo-btn"]') as HTMLButtonElement
    expect(undoBtn.disabled).toBe(false)
  })

  it('拖动节点改变坐标时立即点亮保存按钮未保存黄点，撤销回原位自动熄灭，点击保存落盘布局并熄灭黄点', async () => {
    window.localStorage.clear()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    const onSaveWorkflow = vi.fn().mockResolvedValue(BASE_WORKFLOW)
    const onNotify = vi.fn()

    act(() => {
      root!.render(
        <WorkflowWorkbench
          connected
          workflow={BASE_WORKFLOW}
          plugins={[]}
          saving={false}
          validationReport={null}
          validating={false}
          startingRun={false}
          runs={[]}
          activeRunId=""
          activeRunDetail={null}
          liveOutputByNode={{}}
          cancellingRunId=""
          draftNonce={0}
          onSaveWorkflow={onSaveWorkflow}
          onDeleteWorkflow={vi.fn()}
          onValidateWorkflow={vi.fn()}
          onStartRun={vi.fn().mockResolvedValue(null)}
          onSelectRun={vi.fn()}
          onRefreshRuns={vi.fn()}
          onCancelRun={vi.fn()}
          onOpenSession={vi.fn()}
          onCopyText={vi.fn()}
          onNotify={onNotify}
        />,
      )
    })

    const canvas = host.querySelector('[data-testid="workflow-node-canvas"]') as HTMLDivElement
    const nodeCard = host.querySelector('[data-graph-node-id="step_1"]') as HTMLElement
    expect(host.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    // 1. 拖动节点到新坐标 -> 立即点亮未保存黄点
    act(() => {
      nodeCard.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 31, clientX: 100, clientY: 100 }))
      canvas.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, button: 0, pointerId: 31, clientX: 220, clientY: 180 }))
      canvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 31, clientX: 220, clientY: 180 }))
    })
    expect(host.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    // 2. 点击撤销回到原始坐标 -> 黄点自动熄灭
    const undoBtn = host.querySelector('[data-testid="workflow-undo-btn"]') as HTMLButtonElement
    act(() => {
      undoBtn.click()
    })
    expect(host.querySelector('[data-testid="unsaved-dot"]')).toBeNull()

    // 3. 点击前进恢复新坐标 -> 黄点重新点亮；点击「保存」仅落盘布局并熄灭黄点且不关闭右侧详情栏
    const redoBtn = host.querySelector('[data-testid="workflow-redo-btn"]') as HTMLButtonElement
    act(() => {
      redoBtn.click()
    })
    expect(host.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    const saveBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('保存'),
    ) as HTMLButtonElement
    await act(async () => {
      saveBtn.click()
      await Promise.resolve()
    })
    expect(host.querySelector('[data-testid="unsaved-dot"]')).toBeNull()
    expect(host.querySelector('[data-testid="workflow-node-inspector"]')).not.toBeNull()
    expect(onSaveWorkflow).not.toHaveBeenCalled()
    expect(onNotify).toHaveBeenCalledWith('已保存节点布局', 'success')
  })

  it('新建空白草稿首次「创建并保存」期间同步更新 workflow.id 时，右侧节点详情栏绝不因 remount 消失', async () => {
    window.localStorage.clear()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    const renderWith = (wf: WorkflowDefinition | null) => {
      root!.render(
        <WorkflowWorkbench
          connected
          workflow={wf}
          plugins={[]}
          saving={false}
          validationReport={null}
          validating={false}
          startingRun={false}
          runs={[]}
          activeRunId=""
          activeRunDetail={null}
          liveOutputByNode={{}}
          cancellingRunId=""
          draftNonce={1}
          onSaveWorkflow={async (input: WorkflowInput) => {
            const created: WorkflowDefinition = {
              id: 'wf-brand-new-1',
              ...input,
              created_at: '2026-12-31T04:00:00Z',
              updated_at: '2026-12-31T04:00:00Z',
            }
            // 模拟真实 DeckStore.createWorkflow：在 Promise 返回前同步触发外部 store 重渲染
            renderWith(created)
            return created
          }}
          onDeleteWorkflow={vi.fn()}
          onValidateWorkflow={vi.fn()}
          onStartRun={vi.fn().mockResolvedValue(null)}
          onSelectRun={vi.fn()}
          onRefreshRuns={vi.fn()}
          onCancelRun={vi.fn()}
          onOpenSession={vi.fn()}
          onCopyText={vi.fn()}
        />,
      )
    }

    act(() => {
      renderWith(null)
    })

    // 右键空白处添加一个节点并打开其右侧属性侧栏
    const canvas = host.querySelector('[data-testid="workflow-node-canvas"]') as HTMLDivElement
    act(() => {
      canvas.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }))
    })
    const addAgent = Array.from(document.querySelectorAll('[data-testid="canvas-context-menu"] [role="menuitem"]')).find(
      (el) => el.textContent?.includes('添加 Agent 节点'),
    ) as HTMLElement
    act(() => {
      addAgent.click()
    })
    expect(host.querySelector('[data-testid="workflow-node-inspector"]')).not.toBeNull()

    // 点击「创建并保存」
    const createSaveBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('创建并保存'),
    ) as HTMLButtonElement
    await act(async () => {
      createSaveBtn.click()
      await Promise.resolve()
    })

    // 首次保存后详情侧栏必须保持打开且黄点熄灭
    expect(host.querySelector('[data-testid="workflow-node-inspector"]')).not.toBeNull()
    expect(host.querySelector('[data-testid="unsaved-dot"]')).toBeNull()
  })

  it('按 Ctrl+S 在画布或输入框内均能直接保存并阻止浏览器另存为弹窗，非激活页签不误触发', async () => {
    window.localStorage.clear()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    let currentWorkflow: WorkflowDefinition = BASE_WORKFLOW
    const onSaveWorkflow = vi.fn(async (input: WorkflowInput) => {
      currentWorkflow = { ...currentWorkflow, ...input, updated_at: '2026-12-31T05:05:00Z' }
      renderWith(currentWorkflow, true)
      return currentWorkflow
    })

    const renderWith = (wf: WorkflowDefinition, active: boolean) => {
      root!.render(
        <WorkflowWorkbench
          connected
          active={active}
          workflow={wf}
          plugins={[]}
          saving={false}
          validationReport={null}
          validating={false}
          startingRun={false}
          runs={[]}
          activeRunId=""
          activeRunDetail={null}
          liveOutputByNode={{}}
          cancellingRunId=""
          draftNonce={0}
          onSaveWorkflow={onSaveWorkflow}
          onDeleteWorkflow={vi.fn()}
          onValidateWorkflow={vi.fn()}
          onStartRun={vi.fn().mockResolvedValue(null)}
          onSelectRun={vi.fn()}
          onRefreshRuns={vi.fn()}
          onCancelRun={vi.fn()}
          onOpenSession={vi.fn()}
          onCopyText={vi.fn()}
        />,
      )
    }

    act(() => {
      renderWith(currentWorkflow, true)
    })

    // 1. 无未保存改动时按 Ctrl+S：阻止浏览器默认另存为，但不发起冗余保存请求
    const cleanKey = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true, bubbles: true })
    await act(async () => {
      window.dispatchEvent(cleanKey)
      await Promise.resolve()
    })
    expect(cleanKey.defaultPrevented).toBe(true)
    expect(onSaveWorkflow).not.toHaveBeenCalled()

    // 2. 在名称输入框内编辑后，焦点仍在 input 内按 Ctrl+S：直接保存并熄灭黄点
    const nameInput = host.querySelector('input[aria-label="调度任务名称"]') as HTMLInputElement
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(nameInput, '快捷键保存名称')
      nameInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(host.querySelector('[data-testid="unsaved-dot"]')).not.toBeNull()

    const saveFromInputKey = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true, bubbles: true })
    await act(async () => {
      nameInput.dispatchEvent(saveFromInputKey)
      await Promise.resolve()
    })
    expect(saveFromInputKey.defaultPrevented).toBe(true)
    expect(onSaveWorkflow).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[data-testid="unsaved-dot"]')).toBeNull()
    onSaveWorkflow.mockClear()

    // 3. 切到非工作流页（active=false）后按 Ctrl+S：不拦截、不误保存
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(nameInput, '隐藏页未保存改动')
      nameInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => {
      renderWith(currentWorkflow, false)
    })
    const inactiveKey = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true, bubbles: true })
    await act(async () => {
      window.dispatchEvent(inactiveKey)
      await Promise.resolve()
    })
    expect(inactiveKey.defaultPrevented).toBe(false)
    expect(onSaveWorkflow).not.toHaveBeenCalled()
  })
})
