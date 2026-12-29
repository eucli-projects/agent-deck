import type {
  DeckDeskBoard,
  DeckDeskGroup,
  DeckDeskItem,
  DeckDeskSpace,
  DeckDeskSpaces,
  DeskGroupDisbandMode,
  DeskGroupDisbandPlan,
  DeskNoticeDotKind,
  DeskRowView,
  DeskSessionView,
  DeskSpaceDeletePlan,
  DeskSpaceSummary,
} from './types'

export const DEFAULT_DESK_ID = 'desk-default'
export const DEFAULT_DESK_NAME = '默认桌面'
export const DESK_NAME_MAX = 60
export const DESK_GROUP_NAME_MAX = 60
export const DESK_MAX_COUNT = 100

const DESK_COLOR_MAX = 40
const DESK_COLOR_PATTERN = /^(#[0-9a-fA-F]{3,8}|(hsl|hsla|rgb|rgba)\(\s*[0-9.,%\s]+\))$/

export const DESK_GROUP_PRESET_COLORS: readonly string[] = Array.from({ length: 20 }, (_item, index) => {
  const hue = Math.round((360 / 20) * index)
  return `hsl(${hue}, 58%, 58%)`
})

export const DESK_GROUP_DEFAULT_COLOR = DESK_GROUP_PRESET_COLORS[0]

const SESSION_ROW_PREFIX = 'desk-session:'
const GROUP_ROW_PREFIX = 'desk-group:'
const ROOT_CONTAINER = 'root'
const GROUP_CONTAINER_PREFIX = 'grp:'

const NOTICE_DOT_PRIORITY: Record<DeskNoticeDotKind, number> = {
  completed: 1,
  error: 2,
  waiting_confirmation: 3,
}

function makeUid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

export function normalizeDeskColor(value: unknown): string {
  const color = String(value ?? '').trim()
  if (!color || color.length > DESK_COLOR_MAX || !DESK_COLOR_PATTERN.test(color)) return ''
  return color
}

export function sanitizeDeskName(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .replace(/[/\\\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return ''
  return cleaned.length > DESK_NAME_MAX ? cleaned.slice(0, DESK_NAME_MAX).trim() : cleaned
}

export function deskSessionRowId(sessionId: string): string {
  return `${SESSION_ROW_PREFIX}${String(sessionId || '')}`
}

export function deskGroupRowId(groupId: string): string {
  return `${GROUP_ROW_PREFIX}${String(groupId || '')}`
}

export type DeskRowRef = { kind: 'session'; sessionId: string } | { kind: 'group'; groupId: string }

export function parseDeskRowId(value: string): DeskRowRef | null {
  const raw = String(value || '')
  if (raw.startsWith(SESSION_ROW_PREFIX)) {
    const sessionId = raw.slice(SESSION_ROW_PREFIX.length)
    return sessionId ? { kind: 'session', sessionId } : null
  }
  if (raw.startsWith(GROUP_ROW_PREFIX)) {
    const groupId = raw.slice(GROUP_ROW_PREFIX.length)
    return groupId ? { kind: 'group', groupId } : null
  }
  return null
}

export function deskItemRowId(item: DeckDeskItem): string {
  return item.type === 'session' ? deskSessionRowId(item.sessionId) : deskGroupRowId(item.group.id)
}

export function defaultDeskSpace(stamp = 1): DeckDeskSpace {
  const ts = Number.isFinite(stamp) && stamp > 0 ? Math.floor(stamp) : 1
  return {
    id: DEFAULT_DESK_ID,
    name: DEFAULT_DESK_NAME,
    color: '',
    items: [],
    createdAt: ts,
    updatedAt: ts,
  }
}

export function defaultDeskSpaces(): DeckDeskSpaces {
  return { desks: [defaultDeskSpace()] }
}

export function deskAllSessionIds(board: DeckDeskBoard | null | undefined): string[] {
  const out: string[] = []
  for (const item of board?.items || []) {
    if (item.type === 'session') out.push(item.sessionId)
    else out.push(...item.group.sessionIds)
  }
  return out
}

export function deskGroupsOf(board: DeckDeskBoard | null | undefined): DeckDeskGroup[] {
  return (board?.items || []).flatMap((item) => (item.type === 'group' ? [item.group] : []))
}

export function findDeskGroup(board: DeckDeskBoard | null | undefined, groupId: string): DeckDeskGroup | null {
  const id = String(groupId || '').trim()
  if (!id) return null
  return deskGroupsOf(board).find((g) => g.id === id) || null
}

export function hasExpandedDeskGroups(board: DeckDeskBoard | null | undefined): boolean {
  return Boolean(board?.items.some((item) => item.type === 'group' && !item.group.collapsed))
}

export function higherPriorityNoticeDot(
  current: DeskNoticeDotKind | '',
  candidate: DeskNoticeDotKind | '',
): DeskNoticeDotKind | '' {
  if (!candidate) return current
  if (!current) return candidate
  return NOTICE_DOT_PRIORITY[candidate] > NOTICE_DOT_PRIORITY[current] ? candidate : current
}

export function resolveBackgroundDesksNoticeSummary(
  spaces: readonly DeskSpaceSummary[],
  activeDeskId: string,
): {
  dotByDeskId: Record<string, DeskNoticeDotKind>
  backgroundTopDot: DeskNoticeDotKind | ''
} {
  const dotByDeskId: Record<string, DeskNoticeDotKind> = {}
  let backgroundTopDot: DeskNoticeDotKind | '' = ''
  for (const space of spaces) {
    const dot = space.noticeDot || ''
    if (!dot) continue
    dotByDeskId[space.id] = dot
    if (space.id !== activeDeskId) {
      backgroundTopDot = higherPriorityNoticeDot(backgroundTopDot, dot)
    }
  }
  return { dotByDeskId, backgroundTopDot }
}

export function resolveDeskRows(
  board: DeckDeskBoard,
  sessionById: ReadonlyMap<string, DeskSessionView>,
): DeskRowView[] {
  const rows: DeskRowView[] = []
  for (const item of board.items) {
    if (item.type === 'session') {
      const session = sessionById.get(item.sessionId)
      if (session) rows.push({ kind: 'session', rowId: deskSessionRowId(session.sessionId), session })
      continue
    }
    const sessions: DeskSessionView[] = []
    for (const sid of item.group.sessionIds) {
      const session = sessionById.get(sid)
      if (session) sessions.push(session)
    }
    rows.push({
      kind: 'group',
      rowId: deskGroupRowId(item.group.id),
      group: {
        id: item.group.id,
        name: item.group.name,
        color: item.group.color,
        collapsed: item.group.collapsed,
        sessions,
      },
    })
  }
  return rows
}

function nextUniqueName(prefix: string, desired: string | undefined, used: ReadonlySet<string>): string {
  const sanitized = sanitizeDeskName(desired)
  if (sanitized) return sanitized
  for (let i = 1; i <= 999; i += 1) {
    const candidate = `${prefix} ${i}`
    if (!used.has(candidate)) return candidate
  }
  return prefix
}

function nextPresetColor(used: ReadonlySet<string>, count: number): string {
  for (const color of DESK_GROUP_PRESET_COLORS) {
    if (!used.has(color)) return color
  }
  return DESK_GROUP_PRESET_COLORS[count % DESK_GROUP_PRESET_COLORS.length] || DESK_GROUP_DEFAULT_COLOR
}

export function createDeskSpace(
  spaces: DeckDeskSpaces,
  input: { name?: string; color?: string } = {},
): { spaces: DeckDeskSpaces; created: DeckDeskSpace } {
  const stamp = Date.now()
  const usedNames = new Set(spaces.desks.map((d) => d.name))
  const usedColors = new Set(spaces.desks.map((d) => d.color).filter(Boolean))
  const created: DeckDeskSpace = {
    id: makeUid('desk'),
    name: nextUniqueName('桌面', input.name, usedNames),
    color: normalizeDeskColor(input.color) || nextPresetColor(usedColors, spaces.desks.length),
    items: [],
    createdAt: stamp,
    updatedAt: stamp,
  }
  return { spaces: { desks: [...spaces.desks, created] }, created }
}

export function updateDeskSpace(
  spaces: DeckDeskSpaces,
  deskId: string,
  patch: { name?: string; color?: string },
): DeckDeskSpaces {
  const id = String(deskId || '').trim()
  if (!id) return spaces
  let touched = false
  const nextDesks = spaces.desks.map((desk) => {
    if (desk.id !== id) return desk
    const next: DeckDeskSpace = { ...desk }
    if (typeof patch.name === 'string') {
      const sanitized = sanitizeDeskName(patch.name)
      if (sanitized && sanitized !== desk.name) {
        next.name = sanitized
        touched = true
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'color')) {
      const color = normalizeDeskColor(patch.color)
      if (color !== desk.color) {
        next.color = color
        touched = true
      }
    }
    if (!touched) return desk
    next.updatedAt = Date.now()
    return next
  })
  return touched ? { desks: nextDesks } : spaces
}

export function reorderDeskSpaces(spaces: DeckDeskSpaces, fromId: string, toId: string): DeckDeskSpaces {
  const from = spaces.desks.findIndex((d) => d.id === fromId)
  const to = spaces.desks.findIndex((d) => d.id === toId)
  if (from < 0 || to < 0 || from === to) return spaces
  const next = spaces.desks.slice()
  const [moved] = next.splice(from, 1)
  if (!moved) return spaces
  next.splice(to, 0, moved)
  return { desks: next }
}

export function planDeskSpaceDelete(spaces: DeckDeskSpaces, deskId: string): DeskSpaceDeletePlan | null {
  const index = spaces.desks.findIndex((d) => d.id === deskId)
  if (index < 0) return null
  const target = spaces.desks[index]
  const fallback = spaces.desks[index - 1] || spaces.desks[index + 1] || target
  return {
    deskId: target.id,
    deskName: target.name,
    leavingSessions: deskAllSessionIds(target).length,
    canDelete: spaces.desks.length > 1,
    nextActiveDeskId: fallback.id,
  }
}

export function removeDeskSpace(
  spaces: DeckDeskSpaces,
  deskId: string,
): { spaces: DeckDeskSpaces; changed: boolean; nextActiveDeskId: string } {
  const plan = planDeskSpaceDelete(spaces, deskId)
  if (!plan || !plan.canDelete) {
    return { spaces, changed: false, nextActiveDeskId: spaces.desks[0]?.id || DEFAULT_DESK_ID }
  }
  return {
    spaces: { desks: spaces.desks.filter((d) => d.id !== plan.deskId) },
    changed: true,
    nextActiveDeskId: plan.nextActiveDeskId,
  }
}

export function createDeskGroup(
  board: DeckDeskBoard,
  input: { name?: string; color?: string } = {},
): DeckDeskBoard {
  const groups = deskGroupsOf(board)
  const stamp = Date.now()
  const usedNames = new Set(groups.map((g) => g.name))
  const usedColors = new Set(groups.map((g) => g.color).filter(Boolean))
  const group: DeckDeskGroup = {
    id: makeUid('deskg'),
    name: nextUniqueName('分组', input.name, usedNames),
    color: normalizeDeskColor(input.color) || nextPresetColor(usedColors, groups.length),
    collapsed: false,
    sessionIds: [],
    createdAt: stamp,
    updatedAt: stamp,
  }
  return { items: [...board.items, { type: 'group', group }] }
}

export function updateDeskGroup(
  board: DeckDeskBoard,
  groupId: string,
  patch: { name?: string; color?: string },
): DeckDeskBoard {
  const id = String(groupId || '').trim()
  if (!id) return board
  let touched = false
  const items = board.items.map((item): DeckDeskItem => {
    if (item.type !== 'group' || item.group.id !== id) return item
    const next: DeckDeskGroup = { ...item.group }
    if (typeof patch.name === 'string') {
      const name = sanitizeDeskName(patch.name)
      if (name && name !== item.group.name) {
        next.name = name
        touched = true
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'color')) {
      const color = normalizeDeskColor(patch.color)
      if (color !== item.group.color) {
        next.color = color
        touched = true
      }
    }
    if (!touched) return item
    next.updatedAt = Date.now()
    return { type: 'group', group: next }
  })
  return touched ? { items } : board
}

export function toggleDeskGroupCollapsed(board: DeckDeskBoard, groupId: string): DeckDeskBoard {
  let touched = false
  const items = board.items.map((item): DeckDeskItem => {
    if (item.type !== 'group' || item.group.id !== groupId) return item
    touched = true
    return { type: 'group', group: { ...item.group, collapsed: !item.group.collapsed, updatedAt: Date.now() } }
  })
  return touched ? { items } : board
}

export function collapseAllDeskGroups(board: DeckDeskBoard): DeckDeskBoard {
  let touched = false
  const items = board.items.map((item): DeckDeskItem => {
    if (item.type !== 'group' || item.group.collapsed) return item
    touched = true
    return { type: 'group', group: { ...item.group, collapsed: true, updatedAt: Date.now() } }
  })
  return touched ? { items } : board
}

export function planDeskGroupDisband(
  board: DeckDeskBoard,
  groupId: string,
  mode: DeskGroupDisbandMode,
): DeskGroupDisbandPlan | null {
  const group = findDeskGroup(board, groupId)
  if (!group) return null
  const total = group.sessionIds.length
  return {
    mode,
    groupId: group.id,
    groupName: group.name,
    leavingSessions: mode === 'remove-with-sessions' ? total : 0,
    keepingSessions: mode === 'dissolve' ? total : 0,
  }
}

export function dissolveDeskGroup(board: DeckDeskBoard, groupId: string): DeckDeskBoard {
  const at = board.items.findIndex((item) => item.type === 'group' && item.group.id === groupId)
  if (at < 0) return board
  const target = board.items[at]
  if (target.type !== 'group') return board
  const flat: DeckDeskItem[] = target.group.sessionIds.map((sessionId) => ({ type: 'session', sessionId }))
  const items = board.items.slice()
  items.splice(at, 1, ...flat)
  return { items }
}

export function removeDeskGroupWithSessions(board: DeckDeskBoard, groupId: string): DeckDeskBoard {
  const items = board.items.filter((item) => !(item.type === 'group' && item.group.id === groupId))
  return items.length === board.items.length ? board : { items }
}

export function addDeskSession(board: DeckDeskBoard, sessionId: string): DeckDeskBoard {
  const id = String(sessionId || '').trim()
  if (!id || deskAllSessionIds(board).includes(id)) return board
  return { items: [...board.items, { type: 'session', sessionId: id }] }
}

export function removeDeskSession(board: DeckDeskBoard, sessionId: string): DeckDeskBoard {
  const id = String(sessionId || '').trim()
  if (!id) return board
  let touched = false
  const items = board.items.flatMap((item): DeckDeskItem[] => {
    if (item.type === 'session') {
      if (item.sessionId !== id) return [item]
      touched = true
      return []
    }
    const nextIds = item.group.sessionIds.filter((sid) => sid !== id)
    if (nextIds.length === item.group.sessionIds.length) return [item]
    touched = true
    return [{ type: 'group', group: { ...item.group, sessionIds: nextIds, updatedAt: Date.now() } }]
  })
  return touched ? { items } : board
}

function deskUnitContainer(board: DeckDeskBoard, unitId: string): string | null {
  const parsed = parseDeskRowId(unitId)
  if (!parsed) return null
  if (parsed.kind === 'group') return ROOT_CONTAINER
  for (const item of board.items) {
    if (item.type === 'session' && item.sessionId === parsed.sessionId) return ROOT_CONTAINER
    if (item.type === 'group' && item.group.sessionIds.includes(parsed.sessionId)) {
      return `${GROUP_CONTAINER_PREFIX}${item.group.id}`
    }
  }
  return null
}

function extractDeskUnit(board: DeckDeskBoard, unitId: string): { items: DeckDeskItem[]; moved: DeckDeskItem | null } {
  const parsed = parseDeskRowId(unitId)
  if (!parsed) return { items: board.items, moved: null }

  if (parsed.kind === 'group') {
    const at = board.items.findIndex((item) => item.type === 'group' && item.group.id === parsed.groupId)
    if (at < 0) return { items: board.items, moved: null }
    const items = board.items.slice()
    const [moved] = items.splice(at, 1)
    return { items, moved: moved || null }
  }

  for (let i = 0; i < board.items.length; i += 1) {
    const item = board.items[i]
    if (item.type === 'session' && item.sessionId === parsed.sessionId) {
      const items = board.items.slice()
      const [moved] = items.splice(i, 1)
      return { items, moved: moved || null }
    }
    if (item.type === 'group') {
      const at = item.group.sessionIds.indexOf(parsed.sessionId)
      if (at < 0) continue
      const sessionIds = item.group.sessionIds.slice()
      const [sid] = sessionIds.splice(at, 1)
      const items = board.items.slice()
      items[i] = { type: 'group', group: { ...item.group, sessionIds, updatedAt: Date.now() } }
      return { items, moved: sid ? { type: 'session', sessionId: sid } : null }
    }
  }

  return { items: board.items, moved: null }
}

function deskUnitIndex(items: DeckDeskItem[], unitId: string, container: string): number {
  if (container === ROOT_CONTAINER) return items.findIndex((item) => deskItemRowId(item) === unitId)
  const groupId = container.slice(GROUP_CONTAINER_PREFIX.length)
  const target = items.find((item) => item.type === 'group' && item.group.id === groupId)
  if (!target || target.type !== 'group') return -1
  return target.group.sessionIds.findIndex((sid) => deskSessionRowId(sid) === unitId)
}

function insertDeskUnit(items: DeckDeskItem[], moved: DeckDeskItem, container: string, index: number): DeckDeskItem[] {
  if (container === ROOT_CONTAINER) {
    const next = items.slice()
    next.splice(index < 0 ? next.length : index, 0, moved)
    return next
  }
  if (moved.type !== 'session') return items
  const groupId = container.slice(GROUP_CONTAINER_PREFIX.length)
  const at = items.findIndex((item) => item.type === 'group' && item.group.id === groupId)
  if (at < 0) return items
  const target = items[at]
  if (target.type !== 'group') return items
  const sessionIds = target.group.sessionIds.slice()
  sessionIds.splice(index < 0 ? sessionIds.length : index, 0, moved.sessionId)
  const next = items.slice()
  next[at] = { type: 'group', group: { ...target.group, sessionIds, updatedAt: Date.now() } }
  return next
}

export function moveDeskUnit(board: DeckDeskBoard, activeUnitId: string, overUnitId: string): DeckDeskBoard {
  if (!activeUnitId || !overUnitId || activeUnitId === overUnitId) return board
  const parsedActive = parseDeskRowId(activeUnitId)
  if (!parsedActive) return board

  let targetId = overUnitId
  let container = deskUnitContainer(board, targetId)
  if (!container) return board

  if (parsedActive.kind === 'group' && container !== ROOT_CONTAINER) {
    targetId = deskGroupRowId(container.slice(GROUP_CONTAINER_PREFIX.length))
    container = ROOT_CONTAINER
  }
  if (activeUnitId === targetId) return board

  const dropIndex = deskUnitIndex(board.items, targetId, container)
  if (dropIndex < 0) return board

  const picked = extractDeskUnit(board, activeUnitId)
  if (!picked.moved) return board

  const items = insertDeskUnit(picked.items, picked.moved, container, dropIndex)
  return items === picked.items ? board : { items }
}

export function moveDeskUnitToGroupEnd(
  board: DeckDeskBoard,
  activeUnitId: string,
  groupId: string,
): DeckDeskBoard {
  const parsedActive = parseDeskRowId(activeUnitId)
  if (!parsedActive || parsedActive.kind !== 'session') return board

  const picked = extractDeskUnit(board, activeUnitId)
  if (!picked.moved || picked.moved.type !== 'session') return board
  const movedId = picked.moved.sessionId

  const at = picked.items.findIndex((item) => item.type === 'group' && item.group.id === groupId)
  if (at < 0) return board
  const target = picked.items[at]
  if (target.type !== 'group' || target.group.sessionIds.includes(movedId)) return board

  const items = picked.items.slice()
  items[at] = {
    type: 'group',
    group: { ...target.group, sessionIds: [...target.group.sessionIds, movedId], updatedAt: Date.now() },
  }
  return { items }
}
