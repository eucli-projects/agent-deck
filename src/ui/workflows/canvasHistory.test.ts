import { describe, expect, it } from 'vitest'
import {
  canRedoHistory,
  canUndoHistory,
  commitCanvasSnapshot,
  commitDragSnapshot,
  createCanvasHistory,
  previewCanvasPositions,
  redoCanvasHistory,
  undoCanvasHistory,
} from './canvasHistory'

describe('canvasHistory 撤销与前进历史栈', () => {
  const initial = {
    draft: { name: '任务 1', description: '', literal_placeholder_allowlist: [], nodes: [] },
    positions: { n1: { x: 100, y: 100 } },
  }

  it('支持多步撤销、前进以及新提交自动清空重做分支', () => {
    let h = createCanvasHistory(initial)
    expect(canUndoHistory(h)).toBe(false)
    expect(canRedoHistory(h)).toBe(false)

    h = commitCanvasSnapshot(h, {
      draft: { ...initial.draft, name: '任务 2' },
      positions: initial.positions,
    })
    h = commitCanvasSnapshot(h, {
      draft: { ...initial.draft, name: '任务 3' },
      positions: initial.positions,
    })
    expect(canUndoHistory(h)).toBe(true)
    expect(h.present.draft.name).toBe('任务 3')

    h = undoCanvasHistory(h)
    expect(h.present.draft.name).toBe('任务 2')
    expect(canRedoHistory(h)).toBe(true)

    h = redoCanvasHistory(h)
    expect(h.present.draft.name).toBe('任务 3')
    expect(canRedoHistory(h)).toBe(false)

    h = undoCanvasHistory(h)
    h = commitCanvasSnapshot(h, {
      draft: { ...initial.draft, name: '分支任务' },
      positions: initial.positions,
    })
    expect(canRedoHistory(h)).toBe(false)
    expect(h.present.draft.name).toBe('分支任务')
  })

  it('同字段连续输入自动合并为单条撤销记录，拖拽仅在位移变化时入栈', () => {
    let h = createCanvasHistory(initial)
    h = commitCanvasSnapshot(
      h,
      { draft: { ...initial.draft, name: '测' }, positions: initial.positions },
      'edit-name',
    )
    h = commitCanvasSnapshot(
      h,
      { draft: { ...initial.draft, name: '测试' }, positions: initial.positions },
      'edit-name',
    )
    expect(h.past).toHaveLength(1)
    expect(undoCanvasHistory(h).present.draft.name).toBe('任务 1')

    // 未发生实际移动的拖拽不污染撤销栈
    const before = { n1: { x: 100, y: 100 } }
    h = previewCanvasPositions(h, before)
    h = commitDragSnapshot(h, before, { n1: { x: 100, y: 100 } })
    expect(h.past).toHaveLength(1)

    // 真实拖动后一次性入栈
    const after = { n1: { x: 260, y: 180 } }
    h = previewCanvasPositions(h, after)
    h = commitDragSnapshot(h, before, after)
    expect(h.past).toHaveLength(2)
    expect(undoCanvasHistory(h).present.positions.n1).toEqual({ x: 100, y: 100 })
  })
})
