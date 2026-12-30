// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowInput } from '../../scheduler/types'
import { WorkflowJsonDialog } from './WorkflowJsonDialog'

const BASE_DRAFT: WorkflowInput = {
  name: '原始任务',
  description: '',
  literal_placeholder_allowlist: [],
  nodes: [
    {
      id: 'n1',
      name: '节点 1',
      kind: 'program',
      depends_on: [],
      command: 'node',
      args: ['-e', 'console.log(1)'],
      cwd: '.',
    },
  ],
}

function setTextareaValue(textarea: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  setter?.call(textarea, value)
  textarea.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('WorkflowJsonDialog 源码导入与强校验', () => {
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

  it('拦截残缺节点定义与重复节点 ID 并显示错误提示，合法 JSON 则应用到画布', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    const onApply = vi.fn()
    const onClose = vi.fn()

    act(() => {
      root!.render(
        <WorkflowJsonDialog
          open={true}
          draft={BASE_DRAFT}
          onClose={onClose}
          onApply={onApply}
          onCopyText={vi.fn()}
        />,
      )
    })

    const dialog = document.querySelector('[data-testid="workflow-json-dialog"]') as HTMLElement
    expect(dialog).not.toBeNull()
    const textarea = dialog.querySelector('textarea') as HTMLTextAreaElement
    const applyBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('应用到画布'),
    ) as HTMLButtonElement

    // 1. 残缺 agent 节点（缺 prompt / plugin_id）必须拦截报错，不调用 onApply
    act(() => {
      setTextareaValue(
        textarea,
        JSON.stringify({ name: '坏任务', nodes: [{ id: 'a', kind: 'agent' }] }),
      )
    })
    act(() => {
      applyBtn.click()
    })
    expect(onApply).not.toHaveBeenCalled()
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('plugin_id')

    // 2. 重复节点 ID 必须拦截报错
    act(() => {
      setTextareaValue(
        textarea,
        JSON.stringify({
          name: '重复 ID',
          nodes: [
            { id: 'dup', kind: 'program', command: 'node', args: [] },
            { id: 'dup', kind: 'program', command: 'node', args: [] },
          ],
        }),
      )
    })
    act(() => {
      applyBtn.click()
    })
    expect(onApply).not.toHaveBeenCalled()
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('重复')

    // 3. 合法 JSON 正常应用并关闭弹窗
    act(() => {
      setTextareaValue(
        textarea,
        JSON.stringify({
          name: '新工作流',
          nodes: [
            { id: 'p1', kind: 'program', command: 'node', args: ['-v'] },
          ],
        }),
      )
    })
    act(() => {
      applyBtn.click()
    })
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(onApply.mock.calls[0][0].name).toBe('新工作流')
    expect(onApply.mock.calls[0][0].nodes[0].depends_on).toEqual([])
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
