// 可复用的多工作桌面与收纳夹控制器工厂：统一绑定到 PersistedDesksState 的任意 DeskSpaceCollection 槽位。

import {
  collectionAddItemToActiveDesk,
  collectionCollapseAllGroups,
  collectionCreateDesk,
  collectionCreateGroup,
  collectionDeleteDesk,
  collectionDissolveGroup,
  collectionMoveGroupToDesk,
  collectionMoveUnit,
  collectionMoveUnitToGroupEnd,
  collectionRemoveGroupWithItems,
  collectionRemoveItemFromActiveDesk,
  collectionRenameDesk,
  collectionRenameGroup,
  collectionReorderDesks,
  collectionSetDeskColor,
  collectionSetGroupColor,
  collectionToggleGroupCollapsed,
  collectionSelectDesk,
  withSessionCollection,
  withWorkflowCollection,
} from './deskActions'
import type { DeskSpaceCollection, PersistedDesksState } from './types'

export type DeskSpaceController = {
  selectDesk: (deskId: string) => void
  createDesk: () => void
  renameDesk: (deskId: string, name: string) => void
  setDeskColor: (deskId: string, color: string) => void
  reorderDesks: (fromId: string, toId: string) => void
  deleteDesk: (deskId: string) => void
  createGroup: () => void
  renameGroup: (groupId: string, name: string) => void
  setGroupColor: (groupId: string, color: string) => void
  toggleGroupCollapsed: (groupId: string) => void
  collapseAllGroups: () => void
  dissolveGroup: (groupId: string) => void
  removeGroupWithItems: (groupId: string) => void
  moveGroupToDesk: (groupId: string, toDeskId: string) => void
  moveUnit: (activeUnitId: string, overUnitId: string) => void
  moveUnitToGroupEnd: (activeUnitId: string, groupId: string) => void
  addItemToActiveDesk: (itemId: string) => void
  removeItemFromActiveDesk: (itemId: string) => void
}

function createDeskSpaceControllerFor(
  mutateDesks: (updater: (desks: PersistedDesksState) => PersistedDesksState) => void,
  wrap: (
    desks: PersistedDesksState,
    fn: (c: DeskSpaceCollection) => DeskSpaceCollection,
  ) => PersistedDesksState,
  onAfterStructureMutated?: () => void,
): DeskSpaceController {
  const apply = (fn: (c: DeskSpaceCollection) => DeskSpaceCollection) =>
    mutateDesks((d) => wrap(d, fn))
  const applyAndReconcile = (fn: (c: DeskSpaceCollection) => DeskSpaceCollection) => {
    apply(fn)
    onAfterStructureMutated?.()
  }

  return {
    selectDesk: (deskId) => apply((c) => collectionSelectDesk(c, deskId)),
    createDesk: () => apply(collectionCreateDesk),
    renameDesk: (deskId, name) => apply((c) => collectionRenameDesk(c, deskId, name)),
    setDeskColor: (deskId, color) => apply((c) => collectionSetDeskColor(c, deskId, color)),
    reorderDesks: (fromId, toId) => apply((c) => collectionReorderDesks(c, fromId, toId)),
    deleteDesk: (deskId) => applyAndReconcile((c) => collectionDeleteDesk(c, deskId)),
    createGroup: () => apply(collectionCreateGroup),
    renameGroup: (groupId, name) => apply((c) => collectionRenameGroup(c, groupId, name)),
    setGroupColor: (groupId, color) => apply((c) => collectionSetGroupColor(c, groupId, color)),
    toggleGroupCollapsed: (groupId) => apply((c) => collectionToggleGroupCollapsed(c, groupId)),
    collapseAllGroups: () => apply(collectionCollapseAllGroups),
    dissolveGroup: (groupId) => apply((c) => collectionDissolveGroup(c, groupId)),
    removeGroupWithItems: (groupId) => applyAndReconcile((c) => collectionRemoveGroupWithItems(c, groupId)),
    moveGroupToDesk: (groupId, toDeskId) => apply((c) => collectionMoveGroupToDesk(c, groupId, toDeskId)),
    moveUnit: (activeUnitId, overUnitId) => apply((c) => collectionMoveUnit(c, activeUnitId, overUnitId)),
    moveUnitToGroupEnd: (activeUnitId, groupId) => apply((c) => collectionMoveUnitToGroupEnd(c, activeUnitId, groupId)),
    addItemToActiveDesk: (itemId) => apply((c) => collectionAddItemToActiveDesk(c, itemId)),
    removeItemFromActiveDesk: (itemId) => applyAndReconcile((c) => collectionRemoveItemFromActiveDesk(c, itemId)),
  }
}

export function createSessionDeskController(
  mutateDesks: (updater: (desks: PersistedDesksState) => PersistedDesksState) => void,
  onAfterStructureMutated?: () => void,
): DeskSpaceController {
  return createDeskSpaceControllerFor(mutateDesks, withSessionCollection, onAfterStructureMutated)
}

export function createWorkflowDeskController(
  mutateDesks: (updater: (desks: PersistedDesksState) => PersistedDesksState) => void,
  onAfterStructureMutated?: () => void,
): DeskSpaceController {
  return createDeskSpaceControllerFor(mutateDesks, withWorkflowCollection, onAfterStructureMutated)
}
