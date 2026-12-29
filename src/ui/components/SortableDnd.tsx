import * as React from 'react'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  rectIntersection,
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
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
  type SortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { scheduleTimeoutTask, type ScheduledTimeoutHandle } from '../scheduling/frameBudget'

export type SortMovePosition = 'before' | 'after'

export type SortableDragMode = 'sort' | 'drop'

export type SortableDragState = {
  activeId: string
  overId: string | null
  overTargetId: string | null
  mode: SortableDragMode
}

export type SortableDropConfig = {
  canDrop: (activeId: string, targetId: string) => boolean
  onDrop: (activeId: string, targetId: string) => void
}

export type SortableItemRenderArgs = {
  setNodeRef: (node: HTMLElement | null) => void
  setHandleRef: (node: HTMLElement | null) => void
  handleProps: Record<string, any>
  isDragging: boolean
  style: React.CSSProperties
  dragMode: SortableDragMode | null
  overId: string | null
  isDropCandidate: boolean
  isDropTarget: boolean
  shouldSuppressClick: () => boolean
}

export type SortableDropTargetRenderArgs = {
  setNodeRef: (node: HTMLElement | null) => void
  dragMode: SortableDragMode | null
  overId: string | null
  isDropCandidate: boolean
  isDropTarget: boolean
  shouldSuppressClick: () => boolean
}

export type SortableDragStatusRenderArgs = {
  dragMode: SortableDragMode | null
  activeId: string
  overId: string | null
  overTargetId: string | null
  isDragging: boolean
  isDropMode: boolean
}

export type SortableSettleSnapshot = {
  activeId: string
  transforms: ReadonlyMap<string, string>
  sections: ReadonlyMap<string, string>
}

function itemsSignature(items: readonly string[]): string {
  return items.join('\u0000')
}

export function settleHasLanded(
  settle: SortableSettleSnapshot,
  sectionItems: ReadonlyMap<string, readonly string[]>,
): boolean {
  for (const [id, signature] of settle.sections) {
    if (itemsSignature(sectionItems.get(id) ?? []) !== signature) return true
  }
  return false
}

export function resolveSortableItemStyle(args: {
  id: string
  isDragging: boolean
  isDropMode: boolean
  transform: string
  transition?: string
  settle: SortableSettleSnapshot | null
}): React.CSSProperties {
  const { id, isDragging, isDropMode, transform, transition, settle } = args
  const settleTransform = settle?.transforms.get(id)
  const settling = !isDragging && settleTransform !== undefined
  const resting = isDropMode && !isDragging
  return {
    transform: settling ? settleTransform : resting ? undefined : transform || undefined,
    transition: settling || resting ? undefined : transition,
    zIndex: isDragging || (settling && settle?.activeId === id) ? 2 : undefined,
  }
}

export type SortableRootProps = {
  children: React.ReactNode
  onMove: (activeId: string, overId: string) => void
  onDragStart?: () => void
  onDragStop?: () => void
  drop?: SortableDropConfig | null
  collisionDetection?: CollisionDetection
}

export type SortableSectionProps = {
  items: string[]
  strategy?: SortingStrategy
  children: React.ReactNode
}

export type SortableItemProps = {
  id: string
  disabled?: boolean
  dropTargetId?: string
  children: (args: SortableItemRenderArgs) => React.ReactNode
}

export type SortableDropTargetProps = {
  id: string
  targetId?: string
  disabled?: boolean
  dropPriority?: number
  children: (args: SortableDropTargetRenderArgs) => React.ReactNode
}

export type SortableDragStatusProps = {
  children: (args: SortableDragStatusRenderArgs) => React.ReactNode
}

type SortableRootContextValue = {
  dragState: SortableDragState | null
  drop: SortableDropConfig | null
  settle: SortableSettleSnapshot | null
  shouldSuppressClick: (id: string) => boolean
  trackItemTransform: (id: string, transform: string) => void
  trackSectionItems: (id: string, items: readonly string[] | null) => void
}

const SORTABLE_ITEM_ROLE = 'sortable-item'
const DROP_TARGET_ROLE = 'drop-target'
const CLICK_SUPPRESSION_MS = 260
const SETTLE_TIMEOUT_MS = 600

const SortableRootContext = React.createContext<SortableRootContextValue>({
  dragState: null,
  drop: null,
  settle: null,
  shouldSuppressClick: () => false,
  trackItemTransform: () => {},
  trackSectionItems: () => {},
})

function hasCtrlKey(event: Event | undefined | null): boolean {
  return Boolean(event && 'ctrlKey' in event && (event as { ctrlKey?: boolean }).ctrlKey)
}

export function resolveSortableDragMode(ctrlKey: boolean): SortableDragMode {
  return ctrlKey ? 'drop' : 'sort'
}

function droppableData(value: unknown): Record<string, unknown> | null {
  const data = (value as { current?: unknown } | null | undefined)?.current
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : null
}

function containerTargetId(container: { id: unknown; data?: unknown }): string {
  const targetId = droppableData(container.data)?.targetId
  return typeof targetId === 'string' ? targetId : String(container.id ?? '')
}

function containerDropPriority(container: { id: unknown; data?: unknown }): number {
  const value = droppableData(container.data)?.dropPriority
  return typeof value === 'number' ? value : 0
}

function readOverTargetId(over: DragOverEvent['over'] | DragEndEvent['over']): string | null {
  if (!over) return null
  return containerTargetId(over as unknown as { id: unknown; data?: unknown })
}

function readOverContainerId(over: DragOverEvent['over'] | DragEndEvent['over']): string | null {
  if (!over) return null
  return String(over.id ?? '')
}

export function resolveSortMovePosition(
  items: string[],
  activeId: string,
  overId: string,
): SortMovePosition | null {
  const fromIndex = items.indexOf(activeId)
  const toIndex = items.indexOf(overId)
  if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return null
  return fromIndex < toIndex ? 'after' : 'before'
}

export function useSortableDragState(): SortableDragState | null {
  return React.useContext(SortableRootContext).dragState
}

function resolveCollisionForMode(
  args: Parameters<CollisionDetection>[0],
  mode: SortableDragMode | undefined,
  drop: SortableDropConfig | null,
  fallbackDetection: CollisionDetection,
) {
  const activeId = String(args.active.id ?? '').trim()
  if (!drop || mode !== 'drop') {
    const sortableContainers = args.droppableContainers.filter(
      (container) => droppableData(container.data)?.role !== DROP_TARGET_ROLE,
    )
    return fallbackDetection({ ...args, droppableContainers: sortableContainers })
  }
  const droppableContainers = args.droppableContainers.filter((container) =>
    drop.canDrop(activeId, containerTargetId(container)),
  )
  if (!droppableContainers.length) return []
  const topPriority = Math.max(...droppableContainers.map(containerDropPriority))
  const prioritized = droppableContainers.filter(
    (container) => containerDropPriority(container) === topPriority,
  )
  const pointerCollisions = pointerWithin({ ...args, droppableContainers: prioritized })
  if (pointerCollisions.length) return pointerCollisions
  return rectIntersection({ ...args, droppableContainers })
}

export function SortableRoot(props: SortableRootProps) {
  const { children, onMove, onDragStart, onDragStop, drop = null, collisionDetection = closestCenter } = props
  const [dragState, setDragState] = React.useState<SortableDragState | null>(null)
  const dragStateRef = React.useRef<SortableDragState | null>(null)
  const clickSuppressionRef = React.useRef<{ ids: string[]; until: number }>({ ids: [], until: 0 })
  const suppressTaskRef = React.useRef<ScheduledTimeoutHandle | null>(null)
  const [settle, setSettle] = React.useState<SortableSettleSnapshot | null>(null)
  const itemTransformsRef = React.useRef(new Map<string, string>())
  const sectionItemsRef = React.useRef(new Map<string, readonly string[]>())
  const settleTaskRef = React.useRef<ScheduledTimeoutHandle | null>(null)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const setCurrentDragState = React.useCallback((next: SortableDragState | null) => {
    dragStateRef.current = next
    setDragState(next)
  }, [])

  const patchDragState = React.useCallback(
    (patch: Partial<SortableDragState>) => {
      const current = dragStateRef.current
      if (!current) return
      const next = { ...current, ...patch }
      if (
        next.overId === current.overId &&
        next.overTargetId === current.overTargetId &&
        next.mode === current.mode
      ) {
        return
      }
      setCurrentDragState(next)
    },
    [setCurrentDragState],
  )

  const suppressClick = React.useCallback((...ids: string[]) => {
    const nextIds = Array.from(new Set(ids.map((id) => String(id ?? '')).filter(Boolean)))
    if (!nextIds.length) return
    suppressTaskRef.current?.cancel()
    const until = Date.now() + CLICK_SUPPRESSION_MS
    clickSuppressionRef.current = { ids: nextIds, until }
    suppressTaskRef.current = scheduleTimeoutTask(() => {
      if (clickSuppressionRef.current.until === until) {
        clickSuppressionRef.current = { ids: [], until: 0 }
      }
      suppressTaskRef.current = null
    }, CLICK_SUPPRESSION_MS)
  }, [])

  const shouldSuppressClick = React.useCallback((id: string) => {
    const current = clickSuppressionRef.current
    return Boolean(id) && current.ids.includes(id) && Date.now() <= current.until
  }, [])

  const trackItemTransform = React.useCallback((id: string, transform: string) => {
    if (transform) itemTransformsRef.current.set(id, transform)
    else itemTransformsRef.current.delete(id)
  }, [])

  const trackSectionItems = React.useCallback((id: string, items: readonly string[] | null) => {
    if (items) sectionItemsRef.current.set(id, items)
    else sectionItemsRef.current.delete(id)
  }, [])

  const clearSettleTimer = React.useCallback(() => {
    settleTaskRef.current?.cancel()
    settleTaskRef.current = null
  }, [])

  const releaseSettle = React.useCallback(() => {
    clearSettleTimer()
    setSettle(null)
  }, [clearSettleTimer])

  const beginSettle = React.useCallback(
    (activeId: string) => {
      const sections = new Map<string, string>()
      for (const [id, items] of sectionItemsRef.current) sections.set(id, itemsSignature(items))
      setSettle({ activeId, transforms: new Map(itemTransformsRef.current), sections })
      clearSettleTimer()
      settleTaskRef.current = scheduleTimeoutTask(() => {
        settleTaskRef.current = null
        setSettle(null)
      }, SETTLE_TIMEOUT_MS)
    },
    [clearSettleTimer],
  )

  React.useLayoutEffect(() => {
    if (!settle) return
    if (settleHasLanded(settle, sectionItemsRef.current)) releaseSettle()
  })

  React.useEffect(
    () => () => {
      suppressTaskRef.current?.cancel()
      settleTaskRef.current?.cancel()
    },
    [],
  )

  const dropEnabled = Boolean(drop)
  const dragging = Boolean(dragState)
  React.useEffect(() => {
    if (!dragging || !dropEnabled) return
    const handleControlKey = (event: KeyboardEvent) => {
      if (event.key !== 'Control') return
      patchDragState({ mode: resolveSortableDragMode(event.type === 'keydown') })
    }
    window.addEventListener('keydown', handleControlKey)
    window.addEventListener('keyup', handleControlKey)
    return () => {
      window.removeEventListener('keydown', handleControlKey)
      window.removeEventListener('keyup', handleControlKey)
    }
  }, [dragging, dropEnabled, patchDragState])

  const resolveCollision = React.useCallback<CollisionDetection>(
    (args) => resolveCollisionForMode(args, dragStateRef.current?.mode, drop, collisionDetection),
    [collisionDetection, drop],
  )

  const handleDragStart = React.useCallback(
    (event: DragStartEvent) => {
      const activeId = String(event.active.id ?? '').trim()
      if (!activeId) return
      releaseSettle()
      setCurrentDragState({
        activeId,
        overId: null,
        overTargetId: null,
        mode: resolveSortableDragMode(dropEnabled && hasCtrlKey(event.activatorEvent)),
      })
      onDragStart?.()
    },
    [dropEnabled, onDragStart, releaseSettle, setCurrentDragState],
  )

  const handleDragOver = React.useCallback(
    (event: DragOverEvent) => {
      patchDragState({
        overId: readOverContainerId(event.over),
        overTargetId: readOverTargetId(event.over),
      })
    },
    [patchDragState],
  )

  const handleDragEnd = React.useCallback(
    (event: DragEndEvent) => {
      const activeId = String(event.active.id ?? '').trim()
      const overId = readOverContainerId(event.over)
      const targetId = readOverTargetId(event.over)
      const mode = dragStateRef.current?.mode ?? 'sort'
      setCurrentDragState(null)
      if (activeId) suppressClick(activeId, targetId ?? '')
      onDragStop?.()
      if (!activeId || overId === null) return
      if (mode === 'drop') {
        if (targetId !== null && drop?.canDrop(activeId, targetId)) {
          beginSettle(activeId)
          drop.onDrop(activeId, targetId)
        }
        return
      }
      if (!overId || activeId === overId) return
      beginSettle(activeId)
      onMove(activeId, overId)
    },
    [beginSettle, drop, onDragStop, onMove, setCurrentDragState, suppressClick],
  )

  const handleDragCancel = React.useCallback(() => {
    const activeId = dragStateRef.current?.activeId ?? ''
    setCurrentDragState(null)
    releaseSettle()
    if (activeId) suppressClick(activeId)
    onDragStop?.()
  }, [onDragStop, releaseSettle, setCurrentDragState, suppressClick])

  const contextValue = React.useMemo<SortableRootContextValue>(
    () => ({ dragState, drop, settle, shouldSuppressClick, trackItemTransform, trackSectionItems }),
    [dragState, drop, settle, shouldSuppressClick, trackItemTransform, trackSectionItems],
  )

  return (
    <SortableRootContext.Provider value={contextValue}>
      <DndContext
        autoScroll={dragState?.mode !== 'drop'}
        sensors={sensors}
        collisionDetection={resolveCollision}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        {children}
      </DndContext>
    </SortableRootContext.Provider>
  )
}

export function SortableSection(props: SortableSectionProps) {
  const { items, strategy = verticalListSortingStrategy, children } = props
  const { trackSectionItems } = React.useContext(SortableRootContext)
  const sectionId = React.useId()
  React.useLayoutEffect(() => {
    trackSectionItems(sectionId, items)
    return () => trackSectionItems(sectionId, null)
  }, [items, sectionId, trackSectionItems])
  return (
    <SortableContext items={items} strategy={strategy}>
      {children}
    </SortableContext>
  )
}

function computeDropTargetFlags(
  dragState: SortableDragState | null,
  drop: SortableDropConfig | null,
  targetId: string,
) {
  const dragMode = dragState?.mode ?? null
  const overId = dragState?.overId ?? null
  const activeId = dragState?.activeId ?? ''
  const isDropMode = dragMode === 'drop'
  const isDropCandidate = Boolean(activeId && isDropMode && drop?.canDrop(activeId, targetId))
  const isDropTarget = isDropCandidate && dragState?.overTargetId === targetId
  return { dragMode, overId, isDropMode, isDropCandidate, isDropTarget }
}

export function SortableItem(props: SortableItemProps) {
  const { id, disabled = false, dropTargetId, children } = props
  const { dragState, drop, settle, shouldSuppressClick, trackItemTransform } =
    React.useContext(SortableRootContext)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({
      id,
      disabled,
      data: { role: SORTABLE_ITEM_ROLE, targetId: dropTargetId ?? id },
    })

  const { dragMode, overId, isDropMode, isDropCandidate, isDropTarget } = computeDropTargetFlags(
    dragState,
    drop,
    dropTargetId ?? id,
  )

  const transformText =
    CSS.Transform.toString(transform ? { x: transform.x, y: transform.y, scaleX: 1, scaleY: 1 } : null) ??
    ''

  React.useLayoutEffect(() => {
    trackItemTransform(id, transformText)
    return () => trackItemTransform(id, '')
  }, [id, trackItemTransform, transformText])

  const style = React.useMemo<React.CSSProperties>(
    () =>
      resolveSortableItemStyle({
        id,
        isDragging,
        isDropMode,
        transform: transformText,
        transition,
        settle,
      }),
    [id, isDragging, isDropMode, settle, transformText, transition],
  )

  return (
    <>
      {children({
        setNodeRef,
        setHandleRef: setActivatorNodeRef,
        handleProps: disabled ? {} : { ...attributes, ...listeners },
        isDragging,
        style,
        dragMode,
        overId,
        isDropCandidate,
        isDropTarget,
        shouldSuppressClick: () => shouldSuppressClick(id),
      })}
    </>
  )
}

export function SortableDropTarget(props: SortableDropTargetProps) {
  const { id, targetId = id, disabled = false, dropPriority = 0, children } = props
  const { dragState, drop, shouldSuppressClick } = React.useContext(SortableRootContext)
  const { setNodeRef } = useDroppable({
    id,
    disabled: disabled || !drop,
    data: { role: DROP_TARGET_ROLE, targetId, dropPriority },
  })
  const { dragMode, overId, isDropCandidate, isDropTarget } = computeDropTargetFlags(
    dragState,
    drop,
    targetId,
  )

  return (
    <>
      {children({
        setNodeRef,
        dragMode,
        overId,
        isDropCandidate,
        isDropTarget,
        shouldSuppressClick: () => shouldSuppressClick(id) || shouldSuppressClick(targetId),
      })}
    </>
  )
}

export function SortableDragStatus(props: SortableDragStatusProps) {
  const { children } = props
  const { dragState } = React.useContext(SortableRootContext)
  const dragMode = dragState?.mode ?? null
  return (
    <>
      {children({
        dragMode,
        activeId: dragState?.activeId ?? '',
        overId: dragState?.overId ?? null,
        overTargetId: dragState?.overTargetId ?? null,
        isDragging: Boolean(dragState?.activeId),
        isDropMode: dragMode === 'drop',
      })}
    </>
  )
}

export { rectSortingStrategy, verticalListSortingStrategy }
