// 纯视图模型映射、持久化数据规范化（读旧写新）与多模态图片附件编解码。

import type { ComposerImageAttachment } from '../ui/composer/types'
import {
  DEFAULT_DESK_ID,
  addDeskSession,
  defaultDeskSpaces,
  deskAllSessionIds,
  normalizeDeskColor,
  sanitizeDeskName,
} from '../ui/desk/model'
import type { DeckDeskItem, DeckDeskSpace, DeskSessionView } from '../ui/desk/types'
import type {
  InstalledPluginHealthStatus,
  InstalledPluginView,
  PluginInstallStateView,
  StorePluginView,
} from '../ui/settings/pluginTypes'
import { deriveSessionNoticeDot, isSessionRunning, type SessionTimelineState } from './eventReducer'
import {
  DEFAULT_SCHEDULER_URL,
  type DeskSpaceCollection,
  type EnrichedStorePlugin,
  type InstallStateSnapshot,
  type PersistedDesksState,
  type PluginCapabilities,
  type PluginSummary,
  type PromptInputBlock,
  type SchedulerConnectionConfig,
  type SessionState,
  type WorkflowDefinition,
  type WorkflowRunRecord,
} from './types'

export const DEFAULT_SIDEBAR_WIDTH = 272
export const MIN_SIDEBAR_WIDTH = 216
export const MAX_SIDEBAR_WIDTH = 440

const CAPABILITY_LABELS: Array<[keyof PluginCapabilities, string]> = [
  ['resume', '恢复会话'],
  ['multimodalImage', '图片输入'],
  ['steering', '运行中插话'],
  ['elicitation', '结构化提问'],
  ['configOptions', '动态选项'],
  ['commands', '快捷指令'],
  ['plan', '任务计划'],
  ['usage', '用量统计'],
]

const SESSION_STATE_LABELS: Record<SessionState, string> = {
  starting: '启动中',
  idle: '就绪',
  running: '运行中',
  waiting_permission: '等待审批',
  waiting_input: '等待填写',
  stopping: '停止中',
  stopped: '已停止',
  error: '异常',
}

export function formatSessionStateLabel(state: SessionState): string {
  return SESSION_STATE_LABELS[state] || state
}

export function mapPluginCapabilitiesToLabels(capabilities: PluginCapabilities): string[] {
  const labels: string[] = []
  for (const [key, label] of CAPABILITY_LABELS) {
    if (capabilities[key]) labels.push(label)
  }
  return labels
}

export function mapPluginSummaryToView(
  summary: PluginSummary,
  cachedSchema?: Record<string, unknown> | null,
): InstalledPluginView {
  const healthStatus: InstalledPluginHealthStatus = summary.health?.status ?? 'ready'
  const healthReason = summary.health?.status === 'unavailable' ? summary.health.reason : undefined
  return {
    id: summary.id,
    name: summary.name || summary.id,
    description: summary.description || undefined,
    version: summary.version || '0.0.0',
    enabled: Boolean(summary.enabled),
    running: Boolean(summary.running),
    healthStatus,
    healthReason,
    capabilities: mapPluginCapabilitiesToLabels(summary.capabilities),
    source: summary.source ?? undefined,
    configSchema: summary.config_schema ?? cachedSchema ?? undefined,
    defaultConfig: summary.default_config,
    userConfig: summary.user_config ?? {},
  }
}

export function mapStorePluginToView(entry: EnrichedStorePlugin): StorePluginView {
  const latestVersion = entry.compatible_latest_version ?? entry.versions[0]?.version ?? undefined
  const matched =
    entry.versions.find((v) => v.version === entry.compatible_latest_version) ?? entry.versions[0]
  const artifact = matched?.artifacts?.[0]
  const upstream = matched?.upstreamCompatibility
    ? `${matched.upstreamCompatibility.target} ${matched.upstreamCompatibility.testedRange}`
    : undefined

  return {
    id: entry.id,
    name: entry.name || entry.id,
    description: entry.description || undefined,
    installedVersion: entry.installed_version ?? undefined,
    latestVersion,
    updateAvailable: Boolean(entry.update_available),
    compatible: Boolean(entry.compatible_latest_version),
    incompatibleReason: entry.compatible_latest_version ? undefined : '当前平台或调度服务版本无兼容构建',
    downloadSizeBytes: artifact?.sizeBytes,
    upstreamCompatibility: upstream,
  }
}

export function mapInstallStateToView(snapshot: InstallStateSnapshot): PluginInstallStateView {
  return {
    pluginId: snapshot.pluginId,
    action: snapshot.action,
    targetVersion: snapshot.targetVersion ?? undefined,
    stage: snapshot.stage,
    cancellable: Boolean(snapshot.cancellable),
    error: snapshot.error ?? undefined,
  }
}

export function shortenDirectoryPath(rawPath: string): string {
  const cleaned = String(rawPath || '').trim().replace(/[\\/]+$/, '')
  if (!cleaned) return ''
  const parts = cleaned.split(/[\\/]/).filter(Boolean)
  if (parts.length <= 2) return cleaned
  return `…/${parts.slice(-2).join('/')}`
}

export function deriveSessionTitle(timeline: SessionTimelineState): string {
  const firstUser = timeline.messages.find((m) => m.sender === 'user' && (m.text || '').trim())
  if (firstUser?.text) {
    const firstLine = firstUser.text.trim().split(/\r?\n/)[0].trim()
    if (firstLine) {
      return firstLine.length > 36 ? `${firstLine.slice(0, 36)}…` : firstLine
    }
  }
  const dirName = timeline.record.cwd
    .trim()
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .filter(Boolean)
    .pop()
  const shortId = timeline.sessionId.slice(0, 8)
  return dirName ? `${dirName} · ${shortId}` : `会话 ${shortId}`
}

export function mapSessionToDeskView(
  timeline: SessionTimelineState,
  pluginName: string,
  unreadCompleted: boolean,
): DeskSessionView {
  const shortCwd = shortenDirectoryPath(timeline.record.cwd)
  const subtitle = shortCwd ? `${pluginName} · ${shortCwd}` : pluginName
  return {
    sessionId: timeline.sessionId,
    title: deriveSessionTitle(timeline),
    subtitle,
    metaText: formatSessionStateLabel(timeline.snapshot.state),
    running: isSessionRunning(timeline.snapshot.state),
    noticeDot: deriveSessionNoticeDot(timeline, unreadCompleted),
  }
}

export function normalizePersistedScheduler(raw: unknown): SchedulerConnectionConfig {
  if (!raw || typeof raw !== 'object') {
    return { url: DEFAULT_SCHEDULER_URL, apiKey: '' }
  }
  const obj = raw as Record<string, unknown>
  const url = typeof obj.url === 'string' && obj.url.trim() ? obj.url.trim() : DEFAULT_SCHEDULER_URL
  const apiKey = typeof obj.apiKey === 'string' ? obj.apiKey.trim() : ''
  return { url, apiKey }
}

function normalizeDeskSessionItem(
  item: Record<string, unknown>,
  seenSessions: Set<string>,
): DeckDeskItem | null {
  const sid = typeof item.sessionId === 'string' ? item.sessionId.trim() : ''
  if (!sid || seenSessions.has(sid)) return null
  seenSessions.add(sid)
  return { type: 'session', sessionId: sid }
}

function normalizeDeskGroupItem(
  item: Record<string, unknown>,
  seenSessions: Set<string>,
): DeckDeskItem | null {
  if (!item.group || typeof item.group !== 'object') return null
  const grp = item.group as Record<string, unknown>
  const id = typeof grp.id === 'string' ? grp.id.trim() : ''
  const name = sanitizeDeskName(grp.name)
  if (!id || !name) return null
  const sessionIds: string[] = []
  for (const rawId of Array.isArray(grp.sessionIds) ? grp.sessionIds : []) {
    const sid = typeof rawId === 'string' ? rawId.trim() : ''
    if (sid && !seenSessions.has(sid)) {
      seenSessions.add(sid)
      sessionIds.push(sid)
    }
  }
  const createdAt = Number.isFinite(Number(grp.createdAt)) ? Number(grp.createdAt) : 1
  const updatedAt = Number.isFinite(Number(grp.updatedAt)) ? Number(grp.updatedAt) : 1
  return {
    type: 'group',
    group: { id, name, color: normalizeDeskColor(grp.color), collapsed: Boolean(grp.collapsed), sessionIds, createdAt, updatedAt },
  }
}

function normalizeDeskItem(raw: unknown, seenSessions: Set<string>): DeckDeskItem | null {
  if (!raw || typeof raw !== 'object') return null
  const item = raw as Record<string, unknown>
  if (item.type === 'session') return normalizeDeskSessionItem(item, seenSessions)
  if (item.type === 'group') return normalizeDeskGroupItem(item, seenSessions)
  return null
}

function normalizeDeskSpace(raw: unknown): DeckDeskSpace | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const id = typeof obj.id === 'string' ? obj.id.trim() : ''
  const name = sanitizeDeskName(obj.name)
  if (!id || !name) return null
  const seenSessions = new Set<string>()
  const rawItems = Array.isArray(obj.items) ? obj.items : []
  const items: DeckDeskItem[] = []
  for (const rawItem of rawItems) {
    const parsed = normalizeDeskItem(rawItem, seenSessions)
    if (parsed) items.push(parsed)
  }
  return {
    id,
    name,
    color: normalizeDeskColor(obj.color),
    items,
    createdAt: Number.isFinite(Number(obj.createdAt)) ? Number(obj.createdAt) : 1,
    updatedAt: Number.isFinite(Number(obj.updatedAt)) ? Number(obj.updatedAt) : 1,
  }
}

export function defaultDeskSpaceCollection(): DeskSpaceCollection {
  return {
    activeDeskId: DEFAULT_DESK_ID,
    spaces: defaultDeskSpaces(),
  }
}

export function normalizeDeskSpaceCollection(raw: unknown): DeskSpaceCollection {
  const fallback = defaultDeskSpaceCollection()
  if (!raw || typeof raw !== 'object') return fallback
  const obj = raw as Record<string, unknown>
  const spacesObj = obj.spaces && typeof obj.spaces === 'object' ? (obj.spaces as Record<string, unknown>) : null
  const rawDesks = Array.isArray(spacesObj?.desks) ? spacesObj.desks : []
  const seenDeskIds = new Set<string>()
  const desks: DeckDeskSpace[] = []
  for (const entry of rawDesks) {
    const normalized = normalizeDeskSpace(entry)
    if (normalized && !seenDeskIds.has(normalized.id)) {
      seenDeskIds.add(normalized.id)
      desks.push(normalized)
    }
  }
  const finalDesks = desks.length > 0 ? desks : fallback.spaces.desks
  const requestedActive = typeof obj.activeDeskId === 'string' ? obj.activeDeskId.trim() : ''
  const activeDeskId = finalDesks.some((d) => d.id === requestedActive) ? requestedActive : finalDesks[0].id
  return { activeDeskId, spaces: { desks: finalDesks } }
}

export function defaultPersistedDesksState(): PersistedDesksState {
  const base = defaultDeskSpaceCollection()
  return {
    activeDeskId: base.activeDeskId,
    spaces: base.spaces,
    workflowSpaces: defaultDeskSpaceCollection(),
    sidebarOpen: true,
    sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
    settingsNavOrder: [],
  }
}

export function normalizePersistedDesks(raw: unknown): PersistedDesksState {
  const fallback = defaultPersistedDesksState()
  if (!raw || typeof raw !== 'object') return fallback
  const obj = raw as Record<string, unknown>
  const sessionCollection = normalizeDeskSpaceCollection(obj)
  const workflowSpaces = normalizeDeskSpaceCollection(obj.workflowSpaces)
  const widthNum = Number(obj.sidebarWidth)
  const sidebarWidth = Number.isFinite(widthNum)
    ? Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(widthNum)))
    : DEFAULT_SIDEBAR_WIDTH
  const settingsNavOrder = Array.isArray(obj.settingsNavOrder)
    ? obj.settingsNavOrder.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    : []

  return {
    activeDeskId: sessionCollection.activeDeskId,
    spaces: sessionCollection.spaces,
    workflowSpaces,
    sidebarOpen: obj.sidebarOpen !== false,
    sidebarWidth,
    settingsNavOrder,
  }
}

export function reconcileSpaceCollectionWithIds(
  collection: DeskSpaceCollection,
  itemIds: readonly string[],
): DeskSpaceCollection {
  const known = new Set<string>()
  for (const desk of collection.spaces.desks) {
    for (const id of deskAllSessionIds(desk)) known.add(id)
  }
  const missing = itemIds.filter((id) => id && !known.has(id))
  if (missing.length === 0) return collection

  const targetId = collection.spaces.desks.some((d) => d.id === collection.activeDeskId)
    ? collection.activeDeskId
    : collection.spaces.desks[0].id

  const desks = collection.spaces.desks.map((desk) => {
    if (desk.id !== targetId) return desk
    let updated = desk
    for (const id of missing) {
      const nextBoard = addDeskSession(updated, id)
      updated = { ...updated, items: nextBoard.items }
    }
    return updated
  })
  return { ...collection, spaces: { desks } }
}

export function reconcileDesksWithSessions(
  desksState: PersistedDesksState,
  sessionIds: readonly string[],
): PersistedDesksState {
  const reconciled = reconcileSpaceCollectionWithIds(
    { activeDeskId: desksState.activeDeskId, spaces: desksState.spaces },
    sessionIds,
  )
  if (reconciled.spaces === desksState.spaces) return desksState
  return { ...desksState, spaces: reconciled.spaces }
}

export function reconcileWorkflowDesksWithIds(
  desksState: PersistedDesksState,
  workflowIds: readonly string[],
): PersistedDesksState {
  const reconciled = reconcileSpaceCollectionWithIds(desksState.workflowSpaces, workflowIds)
  if (reconciled === desksState.workflowSpaces) return desksState
  return { ...desksState, workflowSpaces: reconciled }
}

export function mapWorkflowToDeskView(
  workflow: WorkflowDefinition,
  latestRun: WorkflowRunRecord | undefined,
  unread: boolean,
): DeskSessionView {
  let agentCount = 0
  let programCount = 0
  for (const n of workflow.nodes) {
    if (n.kind === 'agent') agentCount += 1
    else programCount += 1
  }
  const parts: string[] = []
  if (agentCount > 0) parts.push(`${agentCount} Agent`)
  if (programCount > 0) parts.push(`${programCount} 程序`)
  const subtitle = parts.length > 0 ? parts.join(' · ') : '空白画布'

  const statusLabels: Record<WorkflowRunRecord['status'], string> = {
    pending: '排队中',
    running: '运行中',
    completed: '已完成',
    failed: '执行失败',
    cancelled: '已中止',
  }
  const running = latestRun?.status === 'running' || latestRun?.status === 'pending'
  const noticeDot = unread
    ? latestRun?.status === 'failed'
      ? 'error'
      : 'completed'
    : ''

  return {
    sessionId: workflow.id,
    title: workflow.name,
    subtitle,
    metaText: latestRun ? statusLabels[latestRun.status] : undefined,
    iconKind: 'workflow',
    running,
    noticeDot,
  }
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error(`读取文件失败：${file.name}`))
    reader.readAsDataURL(file)
  })
}

export async function fileToComposerAttachment(file: File): Promise<ComposerImageAttachment> {
  const src = await readFileAsDataUrl(file)
  return {
    id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    src,
    name: file.name || 'image.png',
    mimeType: file.type || 'image/png',
    sizeBytes: file.size,
  }
}

export function parseImageDataUrl(
  dataUrl: string,
): { mimeType: string; dataBase64: string } | null {
  const match = /^data:([^;]+);base64,(.+)$/i.exec(String(dataUrl || '').trim())
  if (!match) return null
  return { mimeType: match[1].trim().toLowerCase(), dataBase64: match[2].trim() }
}

export function buildPromptInputBlocks(
  text: string,
  attachments: readonly ComposerImageAttachment[],
): PromptInputBlock[] {
  const blocks: PromptInputBlock[] = []
  const trimmed = text.trim()
  if (trimmed) {
    blocks.push({ type: 'text', text: trimmed })
  }
  for (const att of attachments) {
    const parsed = parseImageDataUrl(att.src)
    if (!parsed) continue
    blocks.push({
      type: 'image',
      mime_type: att.mimeType || parsed.mimeType,
      data_base64: parsed.dataBase64,
      filename: att.name,
    })
  }
  return blocks
}

export function isPermissionOptionAllow(kind: string): boolean {
  const lower = String(kind || '').trim().toLowerCase()
  return !(lower.startsWith('reject') || lower === 'deny' || lower === 'cancel')
}
