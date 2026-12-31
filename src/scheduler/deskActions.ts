// 多桌面布局的纯状态变更操作集：同源复用一套 DeskSpaceCollection 引擎服务「会话桌面」与「调度任务桌面」。

import {
  addDeskSession,
  collapseAllDeskGroups,
  createDeskGroup,
  createDeskSpace,
  deskAllSessionIds,
  dissolveDeskGroup,
  findDeskGroup,
  moveDeskUnit,
  moveDeskUnitToGroupEnd,
  removeDeskGroupWithSessions,
  removeDeskSession,
  removeDeskSpace,
  reorderDeskSpaces,
  toggleDeskGroupCollapsed,
  updateDeskGroup,
  updateDeskSpace,
} from '../ui/desk/model'
import type { DeckDeskBoard, DeckDeskSpace } from '../ui/desk/types'
import { MAX_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH } from './mappers'
import type { DeskSpaceCollection, PersistedDesksState } from './types'

function mapActiveCollectionDesk(
  state: DeskSpaceCollection,
  updater: (board: DeckDeskBoard) => DeckDeskBoard,
): DeskSpaceCollection {
  let changed = false
  const desks = state.spaces.desks.map((desk): DeckDeskSpace => {
    if (desk.id !== state.activeDeskId) return desk
    const nextBoard = updater(desk)
    if (nextBoard === desk || nextBoard.items === desk.items) return desk
    changed = true
    return { ...desk, items: nextBoard.items, updatedAt: Date.now() }
  })
  return changed ? { ...state, spaces: { desks } } : state
}

// ---- 通用多工作桌面集合原语（供会话与调度任务双侧共用） ----

export function collectionSelectDesk(state: DeskSpaceCollection, deskId: string): DeskSpaceCollection {
  if (!state.spaces.desks.some((d) => d.id === deskId) || state.activeDeskId === deskId) return state
  return { ...state, activeDeskId: deskId }
}

export function collectionCreateDesk(state: DeskSpaceCollection): DeskSpaceCollection {
  const { spaces, created } = createDeskSpace(state.spaces)
  return { ...state, spaces, activeDeskId: created.id }
}

export function collectionRenameDesk(state: DeskSpaceCollection, deskId: string, name: string): DeskSpaceCollection {
  const spaces = updateDeskSpace(state.spaces, deskId, { name })
  return spaces === state.spaces ? state : { ...state, spaces }
}

export function collectionSetDeskColor(state: DeskSpaceCollection, deskId: string, color: string): DeskSpaceCollection {
  const spaces = updateDeskSpace(state.spaces, deskId, { color })
  return spaces === state.spaces ? state : { ...state, spaces }
}

export function collectionReorderDesks(
  state: DeskSpaceCollection,
  fromDeskId: string,
  toDeskId: string,
): DeskSpaceCollection {
  const spaces = reorderDeskSpaces(state.spaces, fromDeskId, toDeskId)
  return spaces === state.spaces ? state : { ...state, spaces }
}

export function collectionDeleteDesk(state: DeskSpaceCollection, deskId: string): DeskSpaceCollection {
  const res = removeDeskSpace(state.spaces, deskId)
  if (!res.changed) return state
  const activeDeskId = state.activeDeskId === deskId ? res.nextActiveDeskId : state.activeDeskId
  return { ...state, spaces: res.spaces, activeDeskId }
}

export function collectionCreateGroup(state: DeskSpaceCollection): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => createDeskGroup(board))
}

export function collectionRenameGroup(state: DeskSpaceCollection, groupId: string, name: string): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => updateDeskGroup(board, groupId, { name }))
}

export function collectionSetGroupColor(state: DeskSpaceCollection, groupId: string, color: string): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => updateDeskGroup(board, groupId, { color }))
}

export function collectionToggleGroupCollapsed(state: DeskSpaceCollection, groupId: string): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => toggleDeskGroupCollapsed(board, groupId))
}

export function collectionCollapseAllGroups(state: DeskSpaceCollection): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => collapseAllDeskGroups(board))
}

export function collectionDissolveGroup(state: DeskSpaceCollection, groupId: string): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => dissolveDeskGroup(board, groupId))
}

export function collectionRemoveGroupWithItems(state: DeskSpaceCollection, groupId: string): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => removeDeskGroupWithSessions(board, groupId))
}

export function collectionMoveGroupToDesk(
  state: DeskSpaceCollection,
  groupId: string,
  toDeskId: string,
): DeskSpaceCollection {
  if (toDeskId === state.activeDeskId) return state
  const sourceDesk = state.spaces.desks.find((d) => d.id === state.activeDeskId)
  const targetDesk = state.spaces.desks.find((d) => d.id === toDeskId)
  if (!sourceDesk || !targetDesk) return state
  const group = findDeskGroup(sourceDesk, groupId)
  if (!group) return state

  const stamp = Date.now()
  const desks = state.spaces.desks.map((desk): DeckDeskSpace => {
    if (desk.id === sourceDesk.id) {
      const removed = removeDeskGroupWithSessions(desk, groupId)
      return { ...desk, items: removed.items, updatedAt: stamp }
    }
    if (desk.id === targetDesk.id) {
      return {
        ...desk,
        items: [...desk.items, { type: 'group', group: { ...group, updatedAt: stamp } }],
        updatedAt: stamp,
      }
    }
    return desk
  })
  return { ...state, spaces: { desks } }
}

export function collectionMoveUnit(
  state: DeskSpaceCollection,
  activeUnitId: string,
  overUnitId: string,
): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => moveDeskUnit(board, activeUnitId, overUnitId))
}

export function collectionMoveUnitToGroupEnd(
  state: DeskSpaceCollection,
  activeUnitId: string,
  groupId: string,
): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => moveDeskUnitToGroupEnd(board, activeUnitId, groupId))
}

export function collectionAddItemToActiveDesk(state: DeskSpaceCollection, itemId: string): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => addDeskSession(board, itemId))
}

export function collectionRemoveItemFromActiveDesk(state: DeskSpaceCollection, itemId: string): DeskSpaceCollection {
  return mapActiveCollectionDesk(state, (board) => removeDeskSession(board, itemId))
}

export function collectionActiveDeskItemIds(state: DeskSpaceCollection): string[] {
  const active =
    state.spaces.desks.find((d) => d.id === state.activeDeskId) ?? state.spaces.desks[0]
  return active ? deskAllSessionIds(active) : []
}

function pruneDeskItemsByValidIds(
  desk: DeckDeskSpace,
  validIds: ReadonlySet<string>,
): DeckDeskSpace {
  let deskChanged = false
  const nextItems = desk.items.reduce<DeckDeskSpace['items']>((acc, item) => {
    if (item.type === 'session') {
      if (validIds.has(item.sessionId)) acc.push(item)
      else deskChanged = true
      return acc
    }
    const kept = item.group.sessionIds.filter((id) => validIds.has(id))
    if (kept.length !== item.group.sessionIds.length) {
      deskChanged = true
      acc.push({ ...item, group: { ...item.group, sessionIds: kept } })
      return acc
    }
    acc.push(item)
    return acc
  }, [])
  return deskChanged ? { ...desk, items: nextItems } : desk
}

/**
 * 同步清理悬空引用：仅移出服务端已不存在的失效条目，绝不将已关掉的历史条目强行塞回工作桌面。
 */
export function collectionPruneDanglingIds(
  state: DeskSpaceCollection,
  validIds: ReadonlySet<string>,
): DeskSpaceCollection {
  let changed = false
  const desks = state.spaces.desks.map((desk) => {
    const nextDesk = pruneDeskItemsByValidIds(desk, validIds)
    if (nextDesk !== desk) changed = true
    return nextDesk
  })
  return changed ? { ...state, spaces: { desks } } : state
}

export function collectionRemoveItemFromAllDesks(state: DeskSpaceCollection, itemId: string): DeskSpaceCollection {
  let changed = false
  const desks = state.spaces.desks.map((desk): DeckDeskSpace => {
    const nextBoard = removeDeskSession(desk, itemId)
    if (nextBoard.items === desk.items) return desk
    changed = true
    return { ...desk, items: nextBoard.items, updatedAt: Date.now() }
  })
  return changed ? { ...state, spaces: { desks } } : state
}

// ---- 会话桌面快捷包装（保持原有导出契约 100% 兼容） ----

export function withSessionCollection(
  state: PersistedDesksState,
  fn: (c: DeskSpaceCollection) => DeskSpaceCollection,
): PersistedDesksState {
  const current: DeskSpaceCollection = { activeDeskId: state.activeDeskId, spaces: state.spaces }
  const next = fn(current)
  if (next === current) return state
  return { ...state, activeDeskId: next.activeDeskId, spaces: next.spaces }
}

export function withWorkflowCollection(
  state: PersistedDesksState,
  fn: (c: DeskSpaceCollection) => DeskSpaceCollection,
): PersistedDesksState {
  const next = fn(state.workflowSpaces)
  if (next === state.workflowSpaces) return state
  return { ...state, workflowSpaces: next }
}

export const applySelectDesk = (s: PersistedDesksState, id: string) =>
  withSessionCollection(s, (c) => collectionSelectDesk(c, id))
export const applyCreateDesk = (s: PersistedDesksState) =>
  withSessionCollection(s, collectionCreateDesk)
export const applyRenameDesk = (s: PersistedDesksState, id: string, name: string) =>
  withSessionCollection(s, (c) => collectionRenameDesk(c, id, name))
export const applySetDeskColor = (s: PersistedDesksState, id: string, color: string) =>
  withSessionCollection(s, (c) => collectionSetDeskColor(c, id, color))
export const applyReorderDesks = (s: PersistedDesksState, fromId: string, toId: string) =>
  withSessionCollection(s, (c) => collectionReorderDesks(c, fromId, toId))
export const applyDeleteDesk = (s: PersistedDesksState, id: string) =>
  withSessionCollection(s, (c) => collectionDeleteDesk(c, id))
export const applyCreateGroup = (s: PersistedDesksState) =>
  withSessionCollection(s, collectionCreateGroup)
export const applyRenameGroup = (s: PersistedDesksState, id: string, name: string) =>
  withSessionCollection(s, (c) => collectionRenameGroup(c, id, name))
export const applySetGroupColor = (s: PersistedDesksState, id: string, color: string) =>
  withSessionCollection(s, (c) => collectionSetGroupColor(c, id, color))
export const applyToggleGroupCollapsed = (s: PersistedDesksState, id: string) =>
  withSessionCollection(s, (c) => collectionToggleGroupCollapsed(c, id))
export const applyCollapseAllGroups = (s: PersistedDesksState) =>
  withSessionCollection(s, collectionCollapseAllGroups)
export const applyDissolveGroup = (s: PersistedDesksState, id: string) =>
  withSessionCollection(s, (c) => collectionDissolveGroup(c, id))
export const applyRemoveGroupWithSessions = (s: PersistedDesksState, id: string) =>
  withSessionCollection(s, (c) => collectionRemoveGroupWithItems(c, id))
export const applyMoveGroupToDesk = (s: PersistedDesksState, id: string, toDeskId: string) =>
  withSessionCollection(s, (c) => collectionMoveGroupToDesk(c, id, toDeskId))
export const applyMoveUnit = (s: PersistedDesksState, activeId: string, overId: string) =>
  withSessionCollection(s, (c) => collectionMoveUnit(c, activeId, overId))
export const applyMoveUnitToGroupEnd = (s: PersistedDesksState, activeId: string, groupId: string) =>
  withSessionCollection(s, (c) => collectionMoveUnitToGroupEnd(c, activeId, groupId))
export const applyAddSessionToActiveDesk = (s: PersistedDesksState, sid: string) =>
  withSessionCollection(s, (c) => collectionAddItemToActiveDesk(c, sid))
export const applyRemoveSessionFromActiveDesk = (s: PersistedDesksState, sid: string) =>
  withSessionCollection(s, (c) => collectionRemoveItemFromActiveDesk(c, sid))
export const applyRemoveSessionFromAllDesks = (s: PersistedDesksState, sid: string) =>
  withSessionCollection(s, (c) => collectionRemoveItemFromAllDesks(c, sid))
export const applyPruneSessionDesks = (s: PersistedDesksState, validIds: ReadonlySet<string>) =>
  withSessionCollection(s, (c) => collectionPruneDanglingIds(c, validIds))
export const applyPruneWorkflowDesks = (s: PersistedDesksState, validIds: ReadonlySet<string>) =>
  withWorkflowCollection(s, (c) => collectionPruneDanglingIds(c, validIds))
export const activeSessionDeskItemIds = (s: PersistedDesksState): string[] =>
  collectionActiveDeskItemIds({ activeDeskId: s.activeDeskId, spaces: s.spaces })
export const activeWorkflowDeskItemIds = (s: PersistedDesksState): string[] =>
  collectionActiveDeskItemIds(s.workflowSpaces)

export function applyToggleSidebar(state: PersistedDesksState): PersistedDesksState {
  return { ...state, sidebarOpen: !state.sidebarOpen }
}

export function applySetSidebarWidth(state: PersistedDesksState, width: number): PersistedDesksState {
  const clamped = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(width)))
  if (clamped === state.sidebarWidth) return state
  return { ...state, sidebarWidth: clamped }
}

export function applySetSettingsNavOrder(
  state: PersistedDesksState,
  order: readonly string[],
): PersistedDesksState {
  return { ...state, settingsNavOrder: [...order] }
}
