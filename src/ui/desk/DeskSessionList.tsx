import * as React from 'react'
import { createPortal } from 'react-dom'
import { Box, Tooltip, Typography } from '@mui/material'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useSortableClickGuard } from '../components/useSortableClickGuard'
import { colorMixVar } from '../theme/deckMuiTheme'
import { DESK_GROUP_DEFAULT_COLOR, deskSessionRowId, parseDeskRowId } from './model'
import {
  DESK_ROW_HEIGHT,
  DESK_ROW_RADIUS,
  DeskGroupChildren,
  DeskSessionBody,
  GroupDragOverlay,
  SessionDragOverlay,
  deskGroupTint,
} from './DeskSessionRowParts'
import type { DeskGroupView, DeskRowView, DeskSessionView } from './types'

const LIST_SX = {
  flex: 1,
  minHeight: 0,
  overflow: 'auto',
  scrollbarWidth: 'none',
  msOverflowStyle: 'none',
  '&::-webkit-scrollbar': { width: 0, height: 0 },
  px: 0.5,
  py: 0.75,
  display: 'flex',
  flexDirection: 'column',
  gap: 0.25,
}

const GROUP_HEADER_PREFIX = 'desk-group-header:'
const GROUP_BODY_PREFIX = 'desk-group-body:'

function parsePrefixedId(value: string, prefix: string): string {
  return String(value || '').startsWith(prefix) ? String(value).slice(prefix.length) : ''
}

type SortableSessionRowProps = {
  rowId: string
  session: DeskSessionView
  containerId: string
  active: boolean
  shouldIgnoreClick: () => boolean
  onOpen: () => void
  onRemove: () => void
  onDismissNotice: () => void
  onContextMenu?: (event: React.MouseEvent) => void
}

function SortableSessionRow(props: SortableSessionRowProps) {
  const { rowId, session, containerId, active } = props
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: rowId,
    data: { container: containerId },
  })
  const style = { transform: CSS.Translate.toString(transform), transition }
  const tooltip = session.isDraft
    ? session.subtitle
      ? `${session.subtitle} · 尚未发送`
      : '尚未发送，发送后转为正式条目'
    : session.subtitle || session.title

  return (
    <Tooltip title={tooltip} placement="left">
      <Box
        ref={setNodeRef}
        data-desk-row={rowId}
        data-desk-draft={session.isDraft ? '1' : undefined}
        style={style}
        aria-label={session.title}
        aria-current={active ? 'true' : undefined}
        onContextMenu={props.onContextMenu}
        onClick={() => {
          if (props.shouldIgnoreClick()) return
          props.onOpen()
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          props.onOpen()
        }}
        {...attributes}
        {...listeners}
        sx={{
          position: 'relative',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 0.75,
          py: 0.5,
          minHeight: DESK_ROW_HEIGHT,
          boxSizing: 'border-box',
          borderRadius: DESK_ROW_RADIUS,
          userSelect: 'none',
          outline: 'none',
          cursor: isDragging ? 'grabbing' : 'grab',
          touchAction: 'none',
          opacity: isDragging ? 0 : session.isDraft ? (active ? 0.85 : 0.6) : 1,
          bgcolor: active ? colorMixVar('--deck-accent', 10) : 'transparent',
          '&:hover': { bgcolor: colorMixVar('--deck-accent', active ? 14 : 6) },
          '&:focus-visible': { boxShadow: 'var(--deck-shadow-soft)' },
        }}
      >
        <DeskSessionBody
          session={session}
          active={active}
          onOpen={props.onOpen}
          onRemove={props.onRemove}
          onDismissNotice={props.onDismissNotice}
        />
      </Box>
    </Tooltip>
  )
}

type SortableGroupRowProps = {
  rowId: string
  group: DeskGroupView
  activeSessionId: string
  shouldIgnoreClick: () => boolean
  onToggleCollapsed: (groupId: string) => void
  onGroupContextMenu: (event: React.MouseEvent, group: DeskGroupView) => void
  onOpen: (session: DeskSessionView) => void
  onRemove: (session: DeskSessionView) => void
  onDismissNotice: (session: DeskSessionView) => void
  onSessionContextMenu?: (event: React.MouseEvent, session: DeskSessionView) => void
}

function SortableGroupRow(props: SortableGroupRowProps) {
  const { rowId, group } = props
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: rowId,
    data: { container: 'root' },
  })
  const { setNodeRef: setHeaderRef } = useDroppable({
    id: `${GROUP_HEADER_PREFIX}${group.id}`,
    disabled: group.collapsed,
    data: { role: 'desk-group-header', groupId: group.id },
  })
  const { setNodeRef: setBodyRef } = useDroppable({
    id: `${GROUP_BODY_PREFIX}${group.id}`,
    disabled: group.collapsed,
    data: { role: 'desk-group-body', groupId: group.id },
  })

  const style = { transform: CSS.Translate.toString(transform), transition }
  const color = String(group.color || '').trim() || DESK_GROUP_DEFAULT_COLOR
  const childRowIds = group.sessions.map((s) => deskSessionRowId(s.sessionId))

  return (
    <Box
      ref={setNodeRef}
      data-desk-group={rowId}
      style={style}
      sx={{ display: 'flex', flexDirection: 'column', opacity: isDragging ? 0 : 1 }}
    >
      <Box
        ref={setHeaderRef}
        data-desk-group-header={rowId}
        aria-label={group.name}
        aria-expanded={!group.collapsed}
        onClick={() => {
          if (isDragging) return
          props.onToggleCollapsed(group.id)
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          props.onGroupContextMenu(event, group)
        }}
        {...attributes}
        {...listeners}
        sx={{
          position: 'relative',
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 0.75,
          py: 0.5,
          minHeight: 29,
          boxSizing: 'border-box',
          borderRadius: DESK_ROW_RADIUS,
          userSelect: 'none',
          outline: 'none',
          cursor: isDragging ? 'grabbing' : 'grab',
          touchAction: 'none',
          bgcolor: deskGroupTint(color),
          '&:hover': { filter: 'brightness(0.985)' },
          '&:focus-visible': { boxShadow: 'var(--deck-shadow-soft)' },
        }}
      >
        <ChevronRightRoundedIcon
          sx={{
            fontSize: 16,
            flex: '0 0 auto',
            color: 'text.secondary',
            transform: group.collapsed ? 'rotate(0deg)' : 'rotate(90deg)',
            transition: 'transform 120ms ease',
          }}
        />
        <Typography
          noWrap
          sx={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: '16px', fontWeight: 900, color: 'text.primary' }}
        >
          {group.name}
        </Typography>
        {group.sessions.length ? (
          <Box
            component="span"
            sx={{
              flex: '0 0 auto',
              fontSize: 10,
              lineHeight: '14px',
              fontWeight: 800,
              bgcolor: `color-mix(in srgb, var(--deck-surface) 78%, ${color} 22%)`,
              px: '5px',
              borderRadius: '5px',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {group.sessions.length}
          </Box>
        ) : null}
      </Box>

      {group.collapsed ? null : (
        <SortableContext items={childRowIds} strategy={verticalListSortingStrategy}>
          <DeskGroupChildren group={group} empty={!group.sessions.length} setBodyRef={setBodyRef}>
            {group.sessions.map((session) => {
              const itemRowId = deskSessionRowId(session.sessionId)
              return (
                <SortableSessionRow
                  key={itemRowId}
                  rowId={itemRowId}
                  session={session}
                  containerId={`grp:${group.id}`}
                  active={Boolean(props.activeSessionId && session.sessionId === props.activeSessionId)}
                  shouldIgnoreClick={props.shouldIgnoreClick}
                  onOpen={() => props.onOpen(session)}
                  onRemove={() => props.onRemove(session)}
                  onDismissNotice={() => props.onDismissNotice(session)}
                  onContextMenu={
                    props.onSessionContextMenu
                      ? (event) => props.onSessionContextMenu?.(event, session)
                      : undefined
                  }
                />
              )
            })}
          </DeskGroupChildren>
        </SortableContext>
      )}
    </Box>
  )
}

function findBestPointerContainer<T extends { id: string | number }>(
  candidates: readonly T[],
  droppableRects: Map<string | number, { left: number; right: number; top: number; bottom: number; width: number; height: number }>,
  pointer: { x: number; y: number },
): T | null {
  let inside: T | null = null
  let insideArea = Infinity
  let nearest: T | null = null
  let nearestDistance = Infinity

  for (const container of candidates) {
    const rect = droppableRects.get(container.id)
    if (!rect) continue
    const inX = pointer.x >= rect.left && pointer.x <= rect.right
    const inY = pointer.y >= rect.top && pointer.y <= rect.bottom
    if (inX && inY) {
      const area = rect.width * rect.height
      if (area < insideArea) {
        insideArea = area
        inside = container
      }
      continue
    }
    const dx = pointer.x < rect.left ? rect.left - pointer.x : pointer.x > rect.right ? pointer.x - rect.right : 0
    const dy = pointer.y < rect.top ? rect.top - pointer.y : pointer.y > rect.bottom ? pointer.y - rect.bottom : 0
    const dist = dx * dx + dy * dy
    if (dist < nearestDistance) {
      nearestDistance = dist
      nearest = container
    }
  }
  return inside ?? nearest
}

function findOverlayForUnit(rows: readonly DeskRowView[], unitId: string | null): React.ReactNode {
  if (!unitId) return null
  for (const row of rows) {
    if (row.kind === 'session') {
      if (row.rowId === unitId) return <SessionDragOverlay session={row.session} />
      continue
    }
    if (row.rowId === unitId) return <GroupDragOverlay group={row.group} />
    const child = row.group.sessions.find((s) => deskSessionRowId(s.sessionId) === unitId)
    if (child) return <SessionDragOverlay session={child} />
  }
  return null
}

export type DeskSessionListProps = {
  rows: readonly DeskRowView[]
  activeSessionId: string
  emptyText?: string
  emptyAction?: React.ReactNode
  onOpenSession: (session: DeskSessionView) => void
  onRemoveSession: (session: DeskSessionView) => void
  onDismissNotice: (session: DeskSessionView) => void
  onSessionContextMenu?: (event: React.MouseEvent, session: DeskSessionView) => void
  onMoveUnit: (activeUnitId: string, overUnitId: string) => void
  onMoveUnitToGroupEnd: (activeUnitId: string, groupId: string) => void
  onToggleGroupCollapsed: (groupId: string) => void
  onGroupContextMenu: (event: React.MouseEvent, group: DeskGroupView) => void
}

export function DeskSessionList(props: DeskSessionListProps) {
  const {
    rows,
    activeSessionId,
    emptyText = '桌面上还没有会话',
    emptyAction,
    onOpenSession,
    onRemoveSession,
    onDismissNotice,
    onSessionContextMenu,
    onMoveUnit,
    onMoveUnitToGroupEnd,
    onToggleGroupCollapsed,
    onGroupContextMenu,
  } = props

  const clickGuard = useSortableClickGuard()
  const [activeUnitId, setActiveUnitId] = React.useState<string | null>(null)
  const lastOverRef = React.useRef<string | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const rootUnitIds = React.useMemo(() => rows.map((row) => row.rowId), [rows])

  const layout = React.useMemo(() => {
    const expandedShells = new Set<string>()
    const memberIds = new Set<string>()
    for (const row of rows) {
      if (row.kind !== 'group') continue
      if (!row.group.collapsed) expandedShells.add(row.rowId)
      for (const s of row.group.sessions) memberIds.add(deskSessionRowId(s.sessionId))
    }
    return { expandedShells, memberIds }
  }, [rows])

  const collisionDetection = React.useCallback<CollisionDetection>(
    (args) => {
      const activeId = String(args.active.id)
      const activeKind = parseDeskRowId(activeId)?.kind
      const candidates = args.droppableContainers.filter((container) => {
        const id = String(container.id)
        if (id === activeId) return false
        if (activeKind === 'group') return !layout.memberIds.has(id)
        return !layout.expandedShells.has(id)
      })
      if (!args.pointerCoordinates) return closestCenter({ ...args, droppableContainers: candidates })
      const hit = findBestPointerContainer(candidates, args.droppableRects, args.pointerCoordinates)
      if (hit) return [{ id: hit.id, data: { droppableContainer: hit, value: 1 } }]
      return closestCenter({ ...args, droppableContainers: candidates })
    },
    [layout],
  )

  const handleDragStart = React.useCallback(
    (event: DragStartEvent) => {
      clickGuard.onDragStart()
      lastOverRef.current = null
      setActiveUnitId(String(event.active.id))
    },
    [clickGuard],
  )

  const handleDragOver = React.useCallback((event: DragOverEvent) => {
    if (!event.over) return
    const overId = String(event.over.id)
    if (!overId || overId === String(event.active.id)) return
    lastOverRef.current = overId
  }, [])

  const handleDragEnd = React.useCallback(
    (event: DragEndEvent) => {
      clickGuard.onDragStop()
      const activeId = String(event.active.id)
      const overId = event.over ? String(event.over.id) : lastOverRef.current
      lastOverRef.current = null
      setActiveUnitId(null)
      if (!overId || overId === activeId) return

      const bodyGroupId = parsePrefixedId(overId, GROUP_BODY_PREFIX)
      if (bodyGroupId) {
        onMoveUnitToGroupEnd(activeId, bodyGroupId)
        return
      }
      const headerGroupId = parsePrefixedId(overId, GROUP_HEADER_PREFIX)
      const target = headerGroupId ? `desk-group:${headerGroupId}` : overId
      if (target !== activeId) onMoveUnit(activeId, target)
    },
    [clickGuard, onMoveUnit, onMoveUnitToGroupEnd],
  )

  const overlay = React.useMemo(() => findOverlayForUnit(rows, activeUnitId), [activeUnitId, rows])

  if (!rows.length) {
    return (
      <Box sx={LIST_SX}>
        <Typography sx={{ px: 0.75, py: 0.5, fontSize: 12, color: 'text.disabled' }}>{emptyText}</Typography>
        {emptyAction ? <Box sx={{ px: 0.75, pt: 0.75 }}>{emptyAction}</Box> : null}
      </Box>
    )
  }

  return (
    <Box sx={LIST_SX}>
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={() => {
          clickGuard.onDragStop()
          lastOverRef.current = null
          setActiveUnitId(null)
        }}
      >
        <SortableContext items={rootUnitIds} strategy={verticalListSortingStrategy}>
          {rows.map((row) =>
            row.kind === 'group' ? (
              <SortableGroupRow
                key={row.rowId}
                rowId={row.rowId}
                group={row.group}
                activeSessionId={activeSessionId}
                shouldIgnoreClick={clickGuard.shouldIgnoreClick}
                onToggleCollapsed={onToggleGroupCollapsed}
                onGroupContextMenu={onGroupContextMenu}
                onOpen={onOpenSession}
                onRemove={onRemoveSession}
                onDismissNotice={onDismissNotice}
                onSessionContextMenu={onSessionContextMenu}
              />
            ) : (
              <SortableSessionRow
                key={row.rowId}
                rowId={row.rowId}
                session={row.session}
                containerId="root"
                active={Boolean(activeSessionId && row.session.sessionId === activeSessionId)}
                shouldIgnoreClick={clickGuard.shouldIgnoreClick}
                onOpen={() => onOpenSession(row.session)}
                onRemove={() => onRemoveSession(row.session)}
                onDismissNotice={() => onDismissNotice(row.session)}
                onContextMenu={
                  onSessionContextMenu
                    ? (event) => onSessionContextMenu(event, row.session)
                    : undefined
                }
              />
            ),
          )}
        </SortableContext>

        {typeof document !== 'undefined' ? createPortal(<DragOverlay>{overlay}</DragOverlay>, document.body) : null}
      </DndContext>
    </Box>
  )
}
