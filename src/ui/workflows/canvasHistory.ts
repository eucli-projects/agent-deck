// 工作流画布纯不可变撤销 / 重做（Undo / Redo）历史栈：
// 零定时器、零副作用，支持同字段连续输入自动合并为单条历史记录，以及节点拖拽结束原子入栈。

import type { WorkflowInput } from '../../scheduler/types'
import type { NodePosition } from './canvasLayout'

const MAX_HISTORY_DEPTH = 60

export type CanvasSnapshot = {
  draft: WorkflowInput
  positions: Record<string, NodePosition>
}

export type CanvasHistoryState = {
  past: CanvasSnapshot[]
  present: CanvasSnapshot
  future: CanvasSnapshot[]
  lastCoalesceKey: string | null
}

function cloneSnapshot(snap: CanvasSnapshot): CanvasSnapshot {
  return {
    draft: {
      name: snap.draft.name,
      description: snap.draft.description,
      literal_placeholder_allowlist: [...snap.draft.literal_placeholder_allowlist],
      nodes: snap.draft.nodes.map((node) => ({
        ...node,
        depends_on: [...node.depends_on],
        ...(node.literal_placeholder_allowlist
          ? { literal_placeholder_allowlist: [...node.literal_placeholder_allowlist] }
          : {}),
        ...(node.kind === 'program' ? { args: [...node.args] } : {}),
      })),
    },
    positions: Object.fromEntries(
      Object.entries(snap.positions).map(([id, pos]) => [id, { x: pos.x, y: pos.y }]),
    ),
  }
}

export function createCanvasHistory(initial: CanvasSnapshot): CanvasHistoryState {
  return {
    past: [],
    present: cloneSnapshot(initial),
    future: [],
    lastCoalesceKey: null,
  }
}

export function canUndoHistory(state: CanvasHistoryState): boolean {
  return state.past.length > 0
}

export function canRedoHistory(state: CanvasHistoryState): boolean {
  return state.future.length > 0
}

/**
 * 提交一次画布变更到历史栈。
 * 若提供 `coalesceKey` 且与上一次提交的 `coalesceKey` 相同，则原地更新 present 而不新增历史条（避免打字逐字刷屏）。
 */
export function commitCanvasSnapshot(
  state: CanvasHistoryState,
  next: CanvasSnapshot,
  coalesceKey?: string,
): CanvasHistoryState {
  const clonedNext = cloneSnapshot(next)
  if (coalesceKey && state.lastCoalesceKey === coalesceKey) {
    return {
      ...state,
      present: clonedNext,
      future: [],
    }
  }
  const nextPast = [...state.past, cloneSnapshot(state.present)]
  if (nextPast.length > MAX_HISTORY_DEPTH) {
    nextPast.splice(0, nextPast.length - MAX_HISTORY_DEPTH)
  }
  return {
    past: nextPast,
    present: clonedNext,
    future: [],
    lastCoalesceKey: coalesceKey ?? null,
  }
}

/**
 * 在拖拽过程中仅更新实时坐标而不入栈；拖拽松手时若位置发生变化再由 commitDragSnapshot 一次性入栈。
 */
export function previewCanvasPositions(
  state: CanvasHistoryState,
  positions: Record<string, NodePosition>,
): CanvasHistoryState {
  return {
    ...state,
    present: {
      ...state.present,
      positions,
    },
  }
}

export function commitDragSnapshot(
  state: CanvasHistoryState,
  beforeDragPositions: Record<string, NodePosition>,
  afterDragPositions: Record<string, NodePosition>,
): CanvasHistoryState {
  const changed = Object.keys(afterDragPositions).some((id) => {
    const a = beforeDragPositions[id]
    const b = afterDragPositions[id]
    return !a || !b || a.x !== b.x || a.y !== b.y
  })
  if (!changed) return state
  const prevSnap = cloneSnapshot({ draft: state.present.draft, positions: beforeDragPositions })
  const nextPast = [...state.past, prevSnap]
  if (nextPast.length > MAX_HISTORY_DEPTH) {
    nextPast.splice(0, nextPast.length - MAX_HISTORY_DEPTH)
  }
  return {
    past: nextPast,
    present: cloneSnapshot({ draft: state.present.draft, positions: afterDragPositions }),
    future: [],
    lastCoalesceKey: null,
  }
}

export function undoCanvasHistory(state: CanvasHistoryState): CanvasHistoryState {
  if (state.past.length === 0) return state
  const previous = state.past[state.past.length - 1]
  return {
    past: state.past.slice(0, -1),
    present: cloneSnapshot(previous),
    future: [cloneSnapshot(state.present), ...state.future],
    lastCoalesceKey: null,
  }
}

export function redoCanvasHistory(state: CanvasHistoryState): CanvasHistoryState {
  if (state.future.length === 0) return state
  const next = state.future[0]
  return {
    past: [...state.past, cloneSnapshot(state.present)],
    present: cloneSnapshot(next),
    future: state.future.slice(1),
    lastCoalesceKey: null,
  }
}
