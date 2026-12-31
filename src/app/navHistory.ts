// 统一主视窗浏览器式前进/后退导航历史栈（纯函数状态机，零 React 耦合）：
// 将「会话对话 / 调度任务画布 / 新建任务草稿 / 任务资产库 / 设置页」统一纳入单条线性时间轴，
// 支持自动去重、截断未来栈、上限裁剪、原地替换（草稿落库/首屏水合）以及删除记录后安全清扫。

import type { DeckSettingsTab } from './appViewBuilders'

export const MAX_NAV_HISTORY_ENTRIES = 100

export type DeckNavEntry =
  | { kind: 'chat'; sessionId: string }
  | { kind: 'workflow'; workflowId: string }
  | { kind: 'workflow-draft'; draftNonce: number }
  | { kind: 'workflow-gallery' }
  | { kind: 'settings'; tab: DeckSettingsTab }

export type DeckNavHistory = {
  entries: readonly DeckNavEntry[]
  index: number
}

export function navEntriesEqual(a: DeckNavEntry, b: DeckNavEntry): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === 'chat' && b.kind === 'chat') return a.sessionId === b.sessionId
  if (a.kind === 'workflow' && b.kind === 'workflow') return a.workflowId === b.workflowId
  if (a.kind === 'workflow-draft' && b.kind === 'workflow-draft') return a.draftNonce === b.draftNonce
  if (a.kind === 'settings' && b.kind === 'settings') return a.tab === b.tab
  return true
}

export function createNavHistory(
  initial: DeckNavEntry = { kind: 'chat', sessionId: '' },
): DeckNavHistory {
  return { entries: [initial], index: 0 }
}

export function currentNavEntry(history: DeckNavHistory): DeckNavEntry {
  return history.entries[history.index] ?? { kind: 'chat', sessionId: '' }
}

export function canGoBackNav(history: DeckNavHistory): boolean {
  return history.index > 0
}

export function canGoForwardNav(history: DeckNavHistory): boolean {
  return history.index < history.entries.length - 1
}

function clampHistory(entries: DeckNavEntry[], index: number): DeckNavHistory {
  if (entries.length === 0) return createNavHistory()
  const safeIdx = Math.max(0, Math.min(index, entries.length - 1))
  if (entries.length <= MAX_NAV_HISTORY_ENTRIES) {
    return { entries, index: safeIdx }
  }
  const drop = entries.length - MAX_NAV_HISTORY_ENTRIES
  return {
    entries: entries.slice(drop),
    index: Math.max(0, safeIdx - drop),
  }
}

function collapseAdjacentDuplicates(
  entries: readonly DeckNavEntry[],
  index: number,
): DeckNavHistory {
  if (entries.length === 0) return createNavHistory()
  const collapsed: DeckNavEntry[] = []
  let nextIndex = 0
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]
    const prev = collapsed[collapsed.length - 1]
    if (!prev || !navEntriesEqual(prev, entry)) {
      collapsed.push(entry)
    }
    if (i === index) {
      nextIndex = collapsed.length - 1
    }
  }
  return clampHistory(collapsed, nextIndex)
}

export function pushNavEntry(
  history: DeckNavHistory,
  nextEntry: DeckNavEntry,
  anchorCurrent?: DeckNavEntry,
): DeckNavHistory {
  const baseEntries = history.entries.slice(0, history.index + 1)
  if (anchorCurrent && baseEntries.length > 0) {
    baseEntries[baseEntries.length - 1] = anchorCurrent
  }
  const top = baseEntries[baseEntries.length - 1]
  if (top && navEntriesEqual(top, nextEntry)) {
    if (!anchorCurrent) return history
    return collapseAdjacentDuplicates(baseEntries, baseEntries.length - 1)
  }
  baseEntries.push(nextEntry)
  return collapseAdjacentDuplicates(baseEntries, baseEntries.length - 1)
}

export function replaceCurrentNavEntry(
  history: DeckNavHistory,
  replacement: DeckNavEntry,
): DeckNavHistory {
  const current = currentNavEntry(history)
  if (navEntriesEqual(current, replacement)) return history
  const nextEntries = history.entries.map((item, idx) =>
    idx === history.index ? replacement : item,
  )
  return collapseAdjacentDuplicates(nextEntries, history.index)
}

export function goBackNav(history: DeckNavHistory): DeckNavHistory {
  if (!canGoBackNav(history)) return history
  return { entries: history.entries, index: history.index - 1 }
}

export function goForwardNav(history: DeckNavHistory): DeckNavHistory {
  if (!canGoForwardNav(history)) return history
  return { entries: history.entries, index: history.index + 1 }
}

export function pruneNavHistoryById(
  history: DeckNavHistory,
  kind: 'chat' | 'workflow',
  deletedId: string,
): DeckNavHistory {
  if (!deletedId) return history
  const kept: DeckNavEntry[] = []
  let nextIndex = -1
  for (let i = 0; i < history.entries.length; i += 1) {
    const entry = history.entries[i]
    const isMatch =
      (kind === 'chat' && entry.kind === 'chat' && entry.sessionId === deletedId) ||
      (kind === 'workflow' && entry.kind === 'workflow' && entry.workflowId === deletedId)
    if (isMatch) continue
    kept.push(entry)
    if (i <= history.index) nextIndex = kept.length - 1
  }
  if (kept.length === 0) return createNavHistory()
  return collapseAdjacentDuplicates(kept, Math.max(0, nextIndex))
}

export function findLastNonSettingsEntry(history: DeckNavHistory): DeckNavEntry {
  for (let i = history.index - 1; i >= 0; i -= 1) {
    const item = history.entries[i]
    if (item.kind !== 'settings') return item
  }
  return { kind: 'chat', sessionId: '' }
}
