import * as React from 'react'
import { DeskGroupTagMenu, DeskGroupTagRemoveDialog, DeskGroupTagRenameDialog, type DeskGroupTagMenuState } from './DeskGroupTagMenus'
import { DeskSessionList } from './DeskSessionList'
import { DeskSpaceDeleteDialog } from './DeskSwitcherMenus'
import { DeskToolbar } from './DeskToolbar'
import type {
  DeskGroupDisbandPlan,
  DeskGroupView,
  DeskRowView,
  DeskSessionView,
  DeskSpaceDeletePlan,
  DeskSpaceSummary,
} from './types'

export type DeskSidebarPanelProps = {
  desks: readonly DeskSpaceSummary[]
  activeDeskId: string
  rows: readonly DeskRowView[]
  activeSessionId: string
  itemLabel?: string
  emptyText?: string
  emptyAction?: React.ReactNode
  onSelectDesk: (deskId: string) => void
  onCreateDesk: () => void
  onRenameDesk: (deskId: string, name: string) => void
  onSetDeskColor: (deskId: string, color: string) => void
  onReorderDesks: (fromDeskId: string, toDeskId: string) => void
  onDeleteDesk: (deskId: string) => void
  onCollapseAllGroups: () => void
  onCreateGroup: () => void
  onRenameGroup: (groupId: string, name: string) => void
  onSetGroupColor: (groupId: string, color: string) => void
  onMoveGroupToDesk?: (groupId: string, toDeskId: string) => void
  onDissolveGroup: (groupId: string) => void
  onRemoveGroupWithSessions: (groupId: string) => void
  onToggleGroupCollapsed: (groupId: string) => void
  onMoveUnit: (activeUnitId: string, overUnitId: string) => void
  onMoveUnitToGroupEnd: (activeUnitId: string, groupId: string) => void
  onOpenSession: (session: DeskSessionView) => void
  onRemoveSession: (session: DeskSessionView) => void
  onDismissNotice: (session: DeskSessionView) => void
  onSessionContextMenu?: (event: React.MouseEvent, session: DeskSessionView) => void
}

// 多桌面侧边栏系统装配面板：零外部业务控制器依赖，全部动作由纯 props 回调驱动。
export const DeskSidebarPanel = React.memo(function DeskSidebarPanel(props: DeskSidebarPanelProps) {
  const {
    desks,
    activeDeskId,
    rows,
    activeSessionId,
    itemLabel = '会话',
    emptyText,
    emptyAction,
    onSelectDesk,
    onCreateDesk,
    onRenameDesk,
    onSetDeskColor,
    onReorderDesks,
    onDeleteDesk,
    onCollapseAllGroups,
    onCreateGroup,
    onRenameGroup,
    onSetGroupColor,
    onMoveGroupToDesk,
    onDissolveGroup,
    onRemoveGroupWithSessions,
    onToggleGroupCollapsed,
    onMoveUnit,
    onMoveUnitToGroupEnd,
    onOpenSession,
    onRemoveSession,
    onDismissNotice,
    onSessionContextMenu,
  } = props

  const [groupMenu, setGroupMenu] = React.useState<DeskGroupTagMenuState>(null)
  const [renameTarget, setRenameTarget] = React.useState<DeskGroupView | null>(null)
  const [removePlan, setRemovePlan] = React.useState<DeskGroupDisbandPlan | null>(null)
  const [deleteDeskPlan, setDeleteDeskPlan] = React.useState<DeskSpaceDeletePlan | null>(null)

  const otherDesks = React.useMemo(
    () => desks.filter((desk) => desk.id !== activeDeskId),
    [desks, activeDeskId],
  )
  const hasExpandedGroups = React.useMemo(
    () => rows.some((row) => row.kind === 'group' && !row.group.collapsed),
    [rows],
  )

  const handleRequestDeleteDesk = React.useCallback(
    (desk: DeskSpaceSummary) => {
      if (desks.length <= 1) return
      if (desk.itemCount === 0) {
        onDeleteDesk(desk.id)
        return
      }
      const index = desks.findIndex((item) => item.id === desk.id)
      const fallback = desks[index - 1] || desks[index + 1] || desk
      setDeleteDeskPlan({
        deskId: desk.id,
        deskName: desk.name,
        leavingSessions: desk.itemCount,
        canDelete: true,
        nextActiveDeskId: fallback.id,
      })
    },
    [desks, onDeleteDesk],
  )

  const handleGroupContextMenu = React.useCallback((event: React.MouseEvent, group: DeskGroupView) => {
    setGroupMenu({ mouseX: event.clientX, mouseY: event.clientY, group })
  }, [])

  return (
    <>
      <DeskToolbar
        desks={desks}
        activeDeskId={activeDeskId}
        onSelectDesk={onSelectDesk}
        onCreateDesk={onCreateDesk}
        onRenameDesk={onRenameDesk}
        onSetDeskColor={onSetDeskColor}
        onReorderDesks={onReorderDesks}
        onRequestDeleteDesk={handleRequestDeleteDesk}
        hasExpandedGroups={hasExpandedGroups}
        onCollapseAll={onCollapseAllGroups}
        onCreateGroup={onCreateGroup}
      />

      <DeskSessionList
        rows={rows}
        activeSessionId={activeSessionId}
        emptyText={emptyText}
        emptyAction={emptyAction}
        onOpenSession={onOpenSession}
        onRemoveSession={onRemoveSession}
        onDismissNotice={onDismissNotice}
        onSessionContextMenu={onSessionContextMenu}
        onMoveUnit={onMoveUnit}
        onMoveUnitToGroupEnd={onMoveUnitToGroupEnd}
        onToggleGroupCollapsed={onToggleGroupCollapsed}
        onGroupContextMenu={handleGroupContextMenu}
      />

      <DeskGroupTagMenu
        state={groupMenu}
        itemLabel={itemLabel}
        otherDesks={otherDesks}
        onClose={() => setGroupMenu(null)}
        onRename={(group) => setRenameTarget(group)}
        onSetColor={onSetGroupColor}
        onMoveToDesk={onMoveGroupToDesk ? (group, toDeskId) => onMoveGroupToDesk(group.id, toDeskId) : undefined}
        onDissolve={(group) => onDissolveGroup(group.id)}
        onRemoveWithSessions={(group) =>
          setRemovePlan({
            mode: 'remove-with-sessions',
            groupId: group.id,
            groupName: group.name,
            leavingSessions: group.sessions.length,
            keepingSessions: 0,
          })
        }
      />

      <DeskGroupTagRenameDialog
        group={renameTarget}
        onClose={() => setRenameTarget(null)}
        onSubmit={onRenameGroup}
      />

      <DeskGroupTagRemoveDialog
        plan={removePlan}
        itemLabel={itemLabel}
        onClose={() => setRemovePlan(null)}
        onConfirm={onRemoveGroupWithSessions}
      />

      <DeskSpaceDeleteDialog
        plan={deleteDeskPlan}
        itemLabel={itemLabel}
        onClose={() => setDeleteDeskPlan(null)}
        onConfirm={onDeleteDesk}
      />
    </>
  )
})
