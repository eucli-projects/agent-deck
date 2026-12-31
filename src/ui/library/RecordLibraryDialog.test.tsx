// @vitest-environment happy-dom
// 通用全量记录总库弹窗单元测试：覆盖搜索、桌面/运行态筛选、图钉与 Ctrl+Click 仅挂回桌面、
// 点击打开并关闭、以及彻底删除必须经 ConfirmDialog 二次确认后才触发服务端删除。

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RecordLibraryDialog, type LibraryRecordItem } from './RecordLibraryDialog'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function setInputValue(el: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function makeSampleItems(): LibraryRecordItem[] {
  return [
    {
      id: 'sess-alpha',
      title: '重构调度桌面架构',
      subtitle: 'Antigravity',
      metaText: 'agent-deck',
      timeText: '12-31 15:00',
      statusLabel: '空闲',
      statusTone: 'selected',
      iconKind: 'session',
      onActiveDesk: true,
      running: false,
      searchText: '重构调度桌面架构 Antigravity agent-deck 空闲 sess-alpha',
    },
    {
      id: 'sess-beta',
      title: '排查工作流连线故障',
      subtitle: 'Codex',
      metaText: 'scheduler',
      timeText: '12-31 14:20',
      statusLabel: '运行中',
      statusTone: 'info',
      iconKind: 'session',
      onActiveDesk: false,
      running: true,
      searchText: '排查工作流连线故障 Codex scheduler 运行中 sess-beta',
    },
    {
      id: 'sess-gamma',
      title: '归档发布脚本检查',
      subtitle: 'Claude Code',
      metaText: 'release-tools',
      timeText: '12-30 19:10',
      statusLabel: '已停止',
      statusTone: 'muted',
      iconKind: 'session',
      onActiveDesk: false,
      running: false,
      searchText: '归档发布脚本检查 Claude Code release-tools 已停止 sess-gamma',
    },
  ]
}

describe('RecordLibraryDialog 通用全量记录总库弹窗', () => {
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

  it('支持按关键词检索与全部/未在当前桌面/运行中三态筛选', () => {
    act(() => {
      root!.render(
        <RecordLibraryDialog
          open
          kind="session"
          testId="session-history-dialog"
          title="会话历史记录"
          subtitle="服务端全量记录"
          searchPlaceholder="搜索会话标题…"
          emptyText="暂无记录"
          deleteTitlePrefix="彻底删除会话"
          deleteDescription="删除后不可恢复"
          items={makeSampleItems()}
          onClose={vi.fn()}
          onRefresh={vi.fn()}
          onOpenItem={vi.fn()}
          onPinToActiveDesk={vi.fn()}
          onDeletePermanently={vi.fn()}
        />,
      )
    })

    const dialog = document.body.querySelector('[data-testid="session-history-dialog"]') as HTMLElement
    expect(dialog).toBeTruthy()
    expect(dialog.querySelectorAll('[data-library-item]')).toHaveLength(3)

    // 切到「未在当前桌面」：仅剩 beta 与 gamma
    act(() => {
      ;(dialog.querySelector('[data-library-filter="off_desk"]') as HTMLButtonElement).click()
    })
    expect(
      Array.from(dialog.querySelectorAll('[data-library-item]')).map((el) =>
        el.getAttribute('data-library-item'),
      ),
    ).toEqual(['sess-beta', 'sess-gamma'])

    // 切到「运行中」：仅剩 beta
    act(() => {
      ;(dialog.querySelector('[data-library-filter="running"]') as HTMLButtonElement).click()
    })
    expect(
      Array.from(dialog.querySelectorAll('[data-library-item]')).map((el) =>
        el.getAttribute('data-library-item'),
      ),
    ).toEqual(['sess-beta'])

    // 切回「全部」并按关键词检索
    act(() => {
      ;(dialog.querySelector('[data-library-filter="all"]') as HTMLButtonElement).click()
    })
    const searchInput = dialog.querySelector('input[aria-label="搜索会话标题…"]') as HTMLInputElement
    act(() => {
      setInputValue(searchInput, 'Claude')
    })
    expect(
      Array.from(dialog.querySelectorAll('[data-library-item]')).map((el) =>
        el.getAttribute('data-library-item'),
      ),
    ).toEqual(['sess-gamma'])
  })

  it('图钉按钮与 Ctrl+Click 仅挂回桌面不关闭弹窗，普通点击条目打开并关闭弹窗', () => {
    const onClose = vi.fn()
    const onOpenItem = vi.fn()
    const onPinToActiveDesk = vi.fn()

    act(() => {
      root!.render(
        <RecordLibraryDialog
          open
          kind="workflow"
          testId="workflow-library-dialog"
          title="全部调度任务"
          subtitle="服务端全量任务"
          searchPlaceholder="搜索调度任务…"
          emptyText="暂无任务"
          deleteTitlePrefix="彻底删除调度任务"
          deleteDescription="永久删除工作流"
          items={makeSampleItems()}
          onClose={onClose}
          onRefresh={vi.fn()}
          onOpenItem={onOpenItem}
          onPinToActiveDesk={onPinToActiveDesk}
          onDeletePermanently={vi.fn()}
        />,
      )
    })

    const dialog = document.body.querySelector('[data-testid="workflow-library-dialog"]') as HTMLElement
    // 已在当前桌面的条目图钉禁用
    const alphaPin = dialog.querySelector('[data-library-pin="sess-alpha"]') as HTMLButtonElement
    expect(alphaPin.disabled).toBe(true)

    // 点击未在桌面条目的图钉：仅挂回桌面，不关闭弹窗也不触发打开
    const betaPin = dialog.querySelector('[data-library-pin="sess-beta"]') as HTMLButtonElement
    act(() => {
      betaPin.click()
    })
    expect(onPinToActiveDesk).toHaveBeenCalledWith('sess-beta')
    expect(onOpenItem).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    // Ctrl+Click 整行：同样仅挂回桌面，不关闭弹窗
    const gammaRow = dialog.querySelector('[data-library-item="sess-gamma"]') as HTMLElement
    act(() => {
      gammaRow.dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
    })
    expect(onPinToActiveDesk).toHaveBeenCalledWith('sess-gamma')
    expect(onOpenItem).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()

    // 普通左键点击整行：触发打开并关闭弹窗
    act(() => {
      gammaRow.click()
    })
    expect(onOpenItem).toHaveBeenCalledWith('sess-gamma')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('点击彻底删除必须先经 ConfirmDialog 二次确认，取消不删、确认后才调用删除回调', () => {
    const onDeletePermanently = vi.fn()
    const onOpenItem = vi.fn()

    act(() => {
      root!.render(
        <RecordLibraryDialog
          open
          kind="session"
          testId="session-history-dialog"
          title="会话历史记录"
          subtitle="服务端全量记录"
          searchPlaceholder="搜索会话标题…"
          emptyText="暂无记录"
          deleteTitlePrefix="彻底删除会话"
          deleteDescription="删除后不可恢复"
          items={makeSampleItems()}
          onClose={vi.fn()}
          onRefresh={vi.fn()}
          onOpenItem={onOpenItem}
          onPinToActiveDesk={vi.fn()}
          onDeletePermanently={onDeletePermanently}
        />,
      )
    })

    const dialog = document.body.querySelector('[data-testid="session-history-dialog"]') as HTMLElement
    const delBtn = dialog.querySelector('[data-library-delete="sess-beta"]') as HTMLButtonElement

    // 点删除图标：不直接删除也不打开条目，而是弹出确认窗
    act(() => {
      delBtn.click()
    })
    expect(onDeletePermanently).not.toHaveBeenCalled()
    expect(onOpenItem).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('彻底删除会话「排查工作流连线故障」')

    // 点取消：依然不删除
    const cancelBtn = Array.from(document.body.querySelectorAll('button')).find(
      (b) => (b.textContent || '').trim() === '取消',
    ) as HTMLButtonElement
    act(() => {
      cancelBtn.click()
    })
    expect(onDeletePermanently).not.toHaveBeenCalled()

    // 再次点删除并确认：触发真正服务端删除
    act(() => {
      delBtn.click()
    })
    const confirmBtn = Array.from(document.body.querySelectorAll('button')).find(
      (b) => (b.textContent || '').trim() === '确认彻底删除',
    ) as HTMLButtonElement
    act(() => {
      confirmBtn.click()
    })
    expect(onDeletePermanently).toHaveBeenCalledTimes(1)
    expect(onDeletePermanently).toHaveBeenCalledWith('sess-beta')
  })
})
