// 可复用的多工作桌面与收纳夹控制器工厂：统一绑定到 PersistedDesksState 的任意 DeskSpaceCollection 槽位。

import {
  collectionCollapseAllGroups,
  collectionCreateDesk,
  collectionCreateGroup,
  collectionDeleteDesk,
  collectionDissolveGroup,
  collectionMoveGroupToDesk,
  collectionMoveUnit,
  collectionMoveUnitToGroupEnd,
  collectionRemoveGroupWithItems,
  collectionRenameDesk,
  collectionRenameGroup,
  collectionReorderDesks,
  collectionSetDeskColor,
  collectionSetGroupColor,
  collectionToggleGroupCollapsed,
  collectionSelectDesk,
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
}

export function createWorkflowDeskController(
  mutateDesks: (updater: (desks: PersistedDesksState) => PersistedDesksState) => void,
): DeskSpaceController {
  const apply = (fn: (c: DeskSpaceCollection) => DeskSpaceCollection) =>
    mutateDesks((d) => withWorkflowCollection(d, fn))

  return {
    selectDesk: (deskId) => apply((c) => collectionSelectDesk(c, deskId)),
    createDesk: () => apply(collectionCreateDesk),
    renameDesk: (deskId, name) => apply((c) => collectionRenameDesk(c, deskId, name)),
    setDeskColor: (deskId, color) => apply((c) => collectionSetDeskColor(c, deskId, color)),
    reorderDesks: (fromId, toId) => apply((c) => collectionReorderDesks(c, fromId, toId)),
    deleteDesk: (deskId) => apply((c) => collectionDeleteDesk(c, deskId)),
    createGroup: () => apply(collectionCreateGroup),
    renameGroup: (groupId, name) => apply((c) => collectionRenameGroup(c, groupId, name)),
    setGroupColor: (groupId, color) => apply((c) => collectionSetGroupColor(c, groupId, color)),
    toggleGroupCollapsed: (groupId) => apply((c) => collectionToggleGroupCollapsed(c, groupId)),
    collapseAllGroups: () => apply(collectionCollapseAllGroups),
    dissolveGroup: (groupId) => apply((c) => collectionDissolveGroup(c, groupId)),
    removeGroupWithItems: (groupId) => apply((c) => collectionRemoveGroupWithItems(c, groupId)),
    moveGroupToDesk: (groupId, toDeskId) => apply((c) => collectionMoveGroupToDesk(c, groupId, toDeskId)),
    moveUnit: (activeUnitId, overUnitId) => apply((c) => collectionMoveUnit(c, activeUnitId, overUnitId)),
    moveUnitToGroupEnd: (activeUnitId, groupId) => apply((c) => collectionMoveUnitToGroupEnd(c, activeUnitId, groupId)),
  }
}
