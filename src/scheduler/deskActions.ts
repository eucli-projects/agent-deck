// 多桌面布局的纯状态变更操作集：封装 Wave 2 src/ui/desk/model.ts，提供不可变更新与跨桌面转移分组。

import {
  addDeskSession,
  collapseAllDeskGroups,
  createDeskGroup,
  createDeskSpace,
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
import type { PersistedDesksState } from './types'

function mapActiveDesk(
  state: PersistedDesksState,
  updater: (board: DeckDeskBoard) => DeckDeskBoard,
): PersistedDesksState {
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

export function applySelectDesk(state: PersistedDesksState, deskId: string): PersistedDesksState {
  if (!state.spaces.desks.some((d) => d.id === deskId) || state.activeDeskId === deskId) {
    return state
  }
  return { ...state, activeDeskId: deskId }
}

export function applyCreateDesk(state: PersistedDesksState): PersistedDesksState {
  const { spaces, created } = createDeskSpace(state.spaces)
  return { ...state, spaces, activeDeskId: created.id }
}

export function applyRenameDesk(state: PersistedDesksState, deskId: string, name: string): PersistedDesksState {
  const spaces = updateDeskSpace(state.spaces, deskId, { name })
  return spaces === state.spaces ? state : { ...state, spaces }
}

export function applySetDeskColor(state: PersistedDesksState, deskId: string, color: string): PersistedDesksState {
  const spaces = updateDeskSpace(state.spaces, deskId, { color })
  return spaces === state.spaces ? state : { ...state, spaces }
}

export function applyReorderDesks(
  state: PersistedDesksState,
  fromDeskId: string,
  toDeskId: string,
): PersistedDesksState {
  const spaces = reorderDeskSpaces(state.spaces, fromDeskId, toDeskId)
  return spaces === state.spaces ? state : { ...state, spaces }
}

export function applyDeleteDesk(state: PersistedDesksState, deskId: string): PersistedDesksState {
  const res = removeDeskSpace(state.spaces, deskId)
  if (!res.changed) return state
  const activeDeskId = state.activeDeskId === deskId ? res.nextActiveDeskId : state.activeDeskId
  return { ...state, spaces: res.spaces, activeDeskId }
}

export function applyCreateGroup(state: PersistedDesksState): PersistedDesksState {
  return mapActiveDesk(state, (board) => createDeskGroup(board))
}

export function applyRenameGroup(state: PersistedDesksState, groupId: string, name: string): PersistedDesksState {
  return mapActiveDesk(state, (board) => updateDeskGroup(board, groupId, { name }))
}

export function applySetGroupColor(state: PersistedDesksState, groupId: string, color: string): PersistedDesksState {
  return mapActiveDesk(state, (board) => updateDeskGroup(board, groupId, { color }))
}

export function applyToggleGroupCollapsed(state: PersistedDesksState, groupId: string): PersistedDesksState {
  return mapActiveDesk(state, (board) => toggleDeskGroupCollapsed(board, groupId))
}

export function applyCollapseAllGroups(state: PersistedDesksState): PersistedDesksState {
  return mapActiveDesk(state, (board) => collapseAllDeskGroups(board))
}

export function applyDissolveGroup(state: PersistedDesksState, groupId: string): PersistedDesksState {
  return mapActiveDesk(state, (board) => dissolveDeskGroup(board, groupId))
}

export function applyRemoveGroupWithSessions(state: PersistedDesksState, groupId: string): PersistedDesksState {
  return mapActiveDesk(state, (board) => removeDeskGroupWithSessions(board, groupId))
}

export function applyMoveGroupToDesk(
  state: PersistedDesksState,
  groupId: string,
  toDeskId: string,
): PersistedDesksState {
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

export function applyMoveUnit(
  state: PersistedDesksState,
  activeUnitId: string,
  overUnitId: string,
): PersistedDesksState {
  return mapActiveDesk(state, (board) => moveDeskUnit(board, activeUnitId, overUnitId))
}

export function applyMoveUnitToGroupEnd(
  state: PersistedDesksState,
  activeUnitId: string,
  groupId: string,
): PersistedDesksState {
  return mapActiveDesk(state, (board) => moveDeskUnitToGroupEnd(board, activeUnitId, groupId))
}

export function applyAddSessionToActiveDesk(
  state: PersistedDesksState,
  sessionId: string,
): PersistedDesksState {
  return mapActiveDesk(state, (board) => addDeskSession(board, sessionId))
}

export function applyRemoveSessionFromAllDesks(
  state: PersistedDesksState,
  sessionId: string,
): PersistedDesksState {
  let changed = false
  const desks = state.spaces.desks.map((desk): DeckDeskSpace => {
    const nextBoard = removeDeskSession(desk, sessionId)
    if (nextBoard.items === desk.items) return desk
    changed = true
    return { ...desk, items: nextBoard.items, updatedAt: Date.now() }
  })
  return changed ? { ...state, spaces: { desks } } : state
}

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
