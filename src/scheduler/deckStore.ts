// 零 React 耦合的外部状态存储（供 useSyncExternalStore 订阅）：
// 统一编排 eucli-agent-scheduler 连接、插件/商店委托、会话历史与实时 SSE 流、
// 多模态输入/插话/中止、权限审批、结构化提问表单、多桌面持久化与弹窗预览状态。

import type { ElicitationAnswerValue } from '../ui/chat/types'
import type { ImageViewerItem } from '../ui/dialogs/ImageDialog'
import type { MermaidViewerItem } from '../ui/dialogs/MermaidDialog'
import type { SchedulerHealthView } from '../ui/settings/SchedulerConnectionPanel'
import {
  activeSessionDeskItemIds,
  applyAddSessionToActiveDesk,
  applyPruneSessionDesks,
  applyRemoveSessionFromActiveDesk,
  applyRemoveSessionFromAllDesks,
  applySetSettingsNavOrder,
  applySetSidebarWidth,
  applyToggleSidebar,
} from './deskActions'
import { formatClockTime, type SessionTimelineState } from './eventHelpers'
import {
  applySchedulerEvent,
  applySchedulerEvents,
  createTimelineState,
  isSessionTerminal,
  syncTimelineDetail,
} from './eventReducer'
import {
  createSchedulerHttpClient,
  SchedulerApiError,
  type SchedulerHttpClient,
  type SchedulerTimeouts,
} from './httpClient'
import {
  normalizePersistedDesks,
  normalizePersistedScheduler,
} from './mappers'
import {
  createSessionDeskController,
  createWorkflowDeskController,
  type DeskSpaceController,
} from './deskSpaceController'
import { createKeyOps, type KeyOpsController } from './keyOps'
import { createMediaViewerOps, type MediaViewerController } from './mediaViewerOps'
import { createNewSessionOps, type NewSessionOpsController } from './newSessionOps'
import { createPluginOps, type PluginOpsController } from './pluginOps'
import { createProcessOps, type ProcessOpsController } from './processOps'
import {
  createSessionInteractionOps,
  type SessionInteractionController,
} from './sessionInteractionOps'
import { openSessionEventStream, type SessionEventStreamHandle } from './sseStream'
import { createWorkflowOps, type WorkflowOpsController } from './workflowOps'
import {
  DEFAULT_CLIENT_VERSION,
  createInitialDeckSnapshot,
  reconcileNewSessionDialog,
  storeErrorText,
  type DeckStoreNotifyKind,
  type DeckStoreOptions,
  type DeckStoreSnapshot,
  type NewSessionDialogState,
} from './storeTypes'
import type {
  CreateApiKeyParams,
  PersistedDesksState,
  PluginSummary,
  SchedulerConnectionConfig,
  SchedulerEvent,
  SessionDetail,
  UpdateSessionParams,
  WorkflowInput,
} from './types'

export type { DeckStoreNotifyKind, DeckStoreOptions, DeckStoreSnapshot, NewSessionDialogState }

const EVENTS_PAGE_LIMIT = 500

export class DeckStore {
  private state: DeckStoreSnapshot
  private readonly listeners = new Set<() => void>()
  private readonly streams = new Map<string, SessionEventStreamHandle>()
  private readonly pluginOps: PluginOpsController
  private readonly keyOps: KeyOpsController
  private readonly workflowOps: WorkflowOpsController
  private readonly processOps: ProcessOpsController
  private readonly interactionOps: SessionInteractionController
  private readonly mediaViewerOps: MediaViewerController
  private readonly newSessionOps: NewSessionOpsController
  readonly sessionDesks: DeskSpaceController
  readonly workflowDesks: DeskSpaceController
  private readonly fetchImpl?: typeof fetch
  private readonly timeouts?: SchedulerTimeouts
  private readonly clientVersion: string
  private persistSchedulerFn?: (config: SchedulerConnectionConfig) => Promise<void> | void
  private persistDesksFn?: (desks: PersistedDesksState) => Promise<void> | void
  private notifyFn?: (message: string, kind?: DeckStoreNotifyKind) => void
  private disposed = false
  private connectionGeneration = 0

  constructor(options: DeckStoreOptions = {}) {
    this.fetchImpl = options.fetchImpl
    this.timeouts = options.timeouts
    this.clientVersion = options.clientVersion ?? DEFAULT_CLIENT_VERSION
    this.persistSchedulerFn = options.persistScheduler
    this.persistDesksFn = options.persistDesks
    this.notifyFn = options.notify
    this.state = createInitialDeckSnapshot(options)

    this.pluginOps = createPluginOps({
      getState: () => this.state,
      setState: (updater) => this.setState(updater),
      createClient: () => this.createClient(),
      isDisposed: () => this.disposed,
      notify: (msg, kind) => this.notify(msg, kind),
      applyPluginsList: (plugins) => this.applyPluginsList(plugins),
      upsertPluginSummary: (plugin, schema) => this.upsertPluginSummary(plugin, schema),
    })

    this.interactionOps = createSessionInteractionOps({
      getState: () => this.state,
      setState: (updater) => this.setState(updater),
      createClient: () => this.createClient(),
      attachSessionStream: (sid, afterSeq) => this.attachSessionStream(sid, afterSeq),
      closeSessionStream: (sid) => this.closeStream(sid),
      onAfterPromptAccepted: () => {
        void this.processOps.refreshProcesses({ silent: true })
      },
      notify: (msg, kind) => this.notify(msg, kind),
    })

    this.processOps = createProcessOps({
      getState: () => this.state,
      setState: (updater) => this.setState(updater),
      createClient: () => this.createClient(),
      isDisposed: () => this.disposed,
      notify: (msg, kind) => this.notify(msg, kind),
      onAfterProcessStopped: async () => {
        await Promise.all([this.refreshSessions(), this.refreshPlugins({ silent: true })])
      },
    })

    this.keyOps = createKeyOps({
      getState: () => this.state,
      setState: (updater) => this.setState(updater),
      createClient: () => this.createClient(),
      isDisposed: () => this.disposed,
      notify: (msg, kind) => this.notify(msg, kind),
    })

    this.workflowOps = createWorkflowOps({
      getState: () => this.state,
      setState: (updater) => this.setState(updater),
      createClient: () => this.createClient(),
      fetchImpl: this.fetchImpl,
      isDisposed: () => this.disposed,
      notify: (msg, kind) => this.notify(msg, kind),
      persistDesks: (desks) => this.commitDesksPersistence(desks),
    })

    this.mediaViewerOps = createMediaViewerOps((updater) => this.setState(updater))
    this.newSessionOps = createNewSessionOps({
      getState: () => this.state,
      setState: (updater) => this.setState(updater),
      createClient: () => this.createClient(),
      refreshPlugins: (opts) => this.refreshPlugins(opts),
      upsertPluginSummary: (plugin) => this.upsertPluginSummary(plugin),
      attachSessionStream: (sid, afterSeq) => this.attachSessionStream(sid, afterSeq),
      commitDesksPersistence: (desks) => this.commitDesksPersistence(desks),
      notify: (msg, kind) => this.notify(msg, kind),
    })
    this.sessionDesks = createSessionDeskController(
      (updater) => this.mutateDesks(updater),
      () => this.reconcileActiveSessionToActiveDesk(),
    )
    this.workflowDesks = createWorkflowDeskController(
      (updater) => this.mutateDesks(updater),
      () => this.workflowOps.reconcileSelectionToActiveDesk(),
    )
  }

  setCallbacks(callbacks: {
    persistScheduler?: (config: SchedulerConnectionConfig) => Promise<void> | void
    persistDesks?: (desks: PersistedDesksState) => Promise<void> | void
    notify?: (message: string, kind?: DeckStoreNotifyKind) => void
  }): void {
    this.persistSchedulerFn = callbacks.persistScheduler
    this.persistDesksFn = callbacks.persistDesks
    this.notifyFn = callbacks.notify
  }

  getSnapshot = (): DeckStoreSnapshot => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.closeAllStreams()
    this.workflowOps.closeAllStreams()
    this.pluginOps.stopAllPolling()
    this.listeners.clear()
  }

  private setState(updater: (prev: DeckStoreSnapshot) => DeckStoreSnapshot): void {
    if (this.disposed) return
    const next = updater(this.state)
    if (next === this.state) return
    this.state = next
    for (const listener of this.listeners) listener()
  }

  private notify(message: string, kind: DeckStoreNotifyKind = 'info'): void {
    this.notifyFn?.(message, kind)
  }

  private createClient(target: SchedulerConnectionConfig = this.state.connection): SchedulerHttpClient {
    return createSchedulerHttpClient({
      baseUrl: target.url,
      apiKey: target.apiKey,
      fetchImpl: this.fetchImpl,
      timeouts: this.timeouts,
    })
  }

  private closeAllStreams(): void {
    for (const stream of this.streams.values()) stream.close()
    this.streams.clear()
  }

  private closeStream(sessionId: string): void {
    const existing = this.streams.get(sessionId)
    if (existing) {
      existing.close()
      this.streams.delete(sessionId)
    }
  }

  private applyPluginsList(plugins: PluginSummary[]): void {
    let probePluginId = ''
    let probeCwd = '.'
    this.setState((prev) => {
      const reconciled = reconcileNewSessionDialog(prev.newSessionDialog, plugins)
      probePluginId = reconciled.shouldProbePluginId
      probeCwd = reconciled.dialog.cwd
      return {
        ...prev,
        plugins,
        selectedPluginId:
          prev.selectedPluginId && plugins.some((p) => p.id === prev.selectedPluginId)
            ? prev.selectedPluginId
            : (plugins[0]?.id ?? ''),
        pluginsLoading: false,
        pluginsError: '',
        newSessionDialog: reconciled.dialog,
      }
    })
    if (probePluginId) void this.probeNewSessionOptions(probePluginId, probeCwd)
  }

  private upsertPluginSummary(plugin: PluginSummary, schema?: Record<string, unknown> | null): void {
    this.setState((prev) => {
      const idx = prev.plugins.findIndex((p) => p.id === plugin.id)
      const plugins = idx >= 0 ? prev.plugins.map((item, i) => (i === idx ? plugin : item)) : [...prev.plugins, plugin]
      const pluginSchemasById =
        schema && typeof schema === 'object'
          ? { ...prev.pluginSchemasById, [plugin.id]: schema }
          : prev.pluginSchemasById
      return { ...prev, plugins, pluginSchemasById }
    })
  }

  // ---- 设置水合与调度连接管理 ----

  hydrateFromPersisted(
    persisted: { scheduler?: unknown; desks?: unknown },
    options: { autoConnect?: boolean } = {},
  ): void {
    const connection = normalizePersistedScheduler(persisted.scheduler)
    const desks = normalizePersistedDesks(persisted.desks)
    this.setState((prev) => ({ ...prev, connection, desks }))
    if (options.autoConnect !== false) {
      void this.connectAndSync({ silent: true })
    }
  }

  async testConnection(target: SchedulerConnectionConfig): Promise<boolean> {
    const normalized = normalizePersistedScheduler(target)
    const sameAsSaved =
      normalized.url === this.state.connection.url &&
      normalized.apiKey === this.state.connection.apiKey
    const previousStatus = this.state.health.status
    const gen = sameAsSaved ? ++this.connectionGeneration : this.connectionGeneration
    this.setState((prev) => ({
      ...prev,
      connectionBusy: { ...prev.connectionBusy, testing: true },
      health: {
        ...prev.health,
        status: 'connecting',
        clientVersion: this.clientVersion,
        message: '正在探测调度服务端…',
      },
    }))
    try {
      const client = this.createClient(normalized)
      const { health, latencyMs } = await client.health()
      if (this.disposed || (sameAsSaved && gen !== this.connectionGeneration)) return false
      if (sameAsSaved) {
        return await this.completeSavedTargetTest(client, health, latencyMs, gen)
      }
      if (normalized.apiKey) await client.listPlugins()
      if (this.disposed) return false
      this.setState((prev) => ({
        ...prev,
        connectionBusy: { ...prev.connectionBusy, testing: false },
        health: {
          ...prev.health,
          status: previousStatus === 'connecting' ? 'disconnected' : previousStatus,
          serverVersion: health.version,
          clientVersion: this.clientVersion,
          latencyMs,
          checkedAtText: formatClockTime(Date.now()),
          message: `测试通过：${health.service}（请点击「保存配置」应用新参数）`,
        },
      }))
      this.notify('连接测试通过，请点击「保存配置」应用新参数', 'success')
      return true
    } catch (error) {
      if (this.disposed || (sameAsSaved && gen !== this.connectionGeneration)) return false
      const msg = storeErrorText(error, '无法连接调度服务端')
      this.setState((prev) => ({
        ...prev,
        connectionBusy: { ...prev.connectionBusy, testing: false },
        health: {
          ...prev.health,
          status: 'error',
          clientVersion: this.clientVersion,
          checkedAtText: formatClockTime(Date.now()),
          message: msg,
        },
      }))
      this.notify(`连接测试失败：${msg}`, 'error')
      return false
    }
  }

  private async completeSavedTargetTest(
    client: SchedulerHttpClient,
    health: { service: string; version: string; installed_plugins: number; active_sessions: number },
    latencyMs: number,
    gen: number,
  ): Promise<boolean> {
    const [pluginsRes, sessionsRes] = await Promise.all([client.listPlugins(), client.listSessions()])
    if (this.disposed || gen !== this.connectionGeneration) return false
    this.applySyncedData(pluginsRes.plugins, sessionsRes.sessions, {
      status: 'connected',
      serverVersion: health.version,
      clientVersion: this.clientVersion,
      latencyMs,
      checkedAtText: formatClockTime(Date.now()),
      message: `已连通 ${health.service}（${health.installed_plugins} 个插件，${health.active_sessions} 个活跃会话）`,
    })
    this.setState((prev) => ({
      ...prev,
      connectionBusy: { ...prev.connectionBusy, testing: false },
    }))
    if (this.state.activeSessionId) {
      await this.ensureSessionLoadedAndStreaming(this.state.activeSessionId)
    }
    void this.processOps.refreshProcesses({ silent: true })
    this.notify('调度服务端连接测试通过', 'success')
    return true
  }

  async saveConnection(target: SchedulerConnectionConfig): Promise<boolean> {
    const normalized = normalizePersistedScheduler(target)
    this.setState((prev) => ({
      ...prev,
      connection: normalized,
      connectionBusy: { ...prev.connectionBusy, saving: true },
    }))
    try {
      await this.persistSchedulerFn?.(normalized)
      this.closeAllStreams()
      const ok = await this.connectAndSync({ silent: true })
      this.setState((prev) => ({ ...prev, connectionBusy: { ...prev.connectionBusy, saving: false } }))
      this.notify(ok ? '调度服务端连接配置已保存并连通' : '配置已保存，但调度服务端暂不可达', ok ? 'success' : 'warning')
      return ok
    } catch (error) {
      const msg = storeErrorText(error, '保存调度连接配置失败')
      this.setState((prev) => ({ ...prev, connectionBusy: { ...prev.connectionBusy, saving: false } }))
      this.notify(msg, 'error')
      return false
    }
  }

  disconnect(): void {
    this.connectionGeneration += 1
    this.closeAllStreams()
    this.workflowOps.closeAllStreams()
    this.pluginOps.stopAllPolling()
    this.setState((prev) => ({
      ...prev,
      health: {
        ...prev.health,
        status: 'disconnected',
        message: '已手动断开与调度服务端的实时连接',
        checkedAtText: formatClockTime(Date.now()),
      },
    }))
    this.notify('已断开调度服务端连接', 'info')
  }

  async connectAndSync(options: { silent?: boolean } = {}): Promise<boolean> {
    const gen = ++this.connectionGeneration
    this.setState((prev) => ({
      ...prev,
      pluginsLoading: true,
      health: { ...prev.health, status: 'connecting', clientVersion: this.clientVersion },
    }))
    try {
      const client = this.createClient()
      const { health, latencyMs } = await client.health()
      if (gen !== this.connectionGeneration || this.disposed) return false

      const [pluginsRes, sessionsRes] = await Promise.all([client.listPlugins(), client.listSessions()])
      if (gen !== this.connectionGeneration || this.disposed) return false

      this.applySyncedData(pluginsRes.plugins, sessionsRes.sessions, {
        status: 'connected',
        serverVersion: health.version,
        clientVersion: this.clientVersion,
        latencyMs,
        checkedAtText: formatClockTime(Date.now()),
        message: `${health.service} 运行正常`,
      })
      if (this.state.activeSessionId) {
        await this.ensureSessionLoadedAndStreaming(this.state.activeSessionId)
      }
      void this.workflowOps.refreshWorkflows({ silent: true })
      void this.processOps.refreshProcesses({ silent: true })
      return true
    } catch (error) {
      if (gen !== this.connectionGeneration || this.disposed) return false
      const msg = storeErrorText(error, '连接调度服务端失败')
      this.setState((prev) => ({
        ...prev,
        pluginsLoading: false,
        health: {
          ...prev.health,
          status: 'error',
          clientVersion: this.clientVersion,
          checkedAtText: formatClockTime(Date.now()),
          message: msg,
        },
      }))
      if (!options.silent) this.notify(`调度连接失败：${msg}`, 'error')
      return false
    }
  }

  private applySyncedData(
    plugins: PluginSummary[],
    sessions: SessionDetail[],
    health: SchedulerHealthView,
  ): void {
    let probePluginId = ''
    let probeCwd = '.'
    let prunedDesksToPersist: PersistedDesksState | null = null
    this.setState((prev) => {
      const nextSessionsById: Record<string, SessionTimelineState> = {}
      const order: string[] = []
      for (const detail of sessions) {
        const sid = detail.record.id
        order.push(sid)
        const existing = prev.sessionsById[sid]
        nextSessionsById[sid] = existing ? syncTimelineDetail(existing, detail) : createTimelineState(detail)
      }
      const selectedPluginId =
        prev.selectedPluginId && plugins.some((p) => p.id === prev.selectedPluginId)
          ? prev.selectedPluginId
          : (plugins[0]?.id ?? '')
      const validIds = new Set(order)
      const prunedDesks = applyPruneSessionDesks(prev.desks, validIds)
      if (prunedDesks !== prev.desks) prunedDesksToPersist = prunedDesks
      const activeDeskIds = activeSessionDeskItemIds(prunedDesks)
      const activeSessionId =
        prev.activeSessionId && nextSessionsById[prev.activeSessionId]
          ? prev.activeSessionId
          : (activeDeskIds[0] ?? '')
      const reconciled = reconcileNewSessionDialog(prev.newSessionDialog, plugins)
      probePluginId = reconciled.shouldProbePluginId
      probeCwd = reconciled.dialog.cwd
      return {
        ...prev,
        health,
        plugins,
        selectedPluginId,
        pluginsLoading: false,
        pluginsError: '',
        sessionsById: nextSessionsById,
        sessionOrder: order,
        activeSessionId,
        desks: prunedDesks,
        newSessionDialog: reconciled.dialog,
      }
    })
    if (prunedDesksToPersist) this.commitDesksPersistence(prunedDesksToPersist)
    if (probePluginId) void this.probeNewSessionOptions(probePluginId, probeCwd)
  }

  // ---- 插件与商店委托 ----

  selectPlugin = (pluginId: string): void => {
    this.setState((prev) => (prev.selectedPluginId === pluginId ? prev : { ...prev, selectedPluginId: pluginId }))
  }

  refreshPlugins = (options?: { silent?: boolean }) => this.pluginOps.refreshPlugins(options)
  togglePluginEnabled = (id: string, enabled: boolean) => this.pluginOps.togglePluginEnabled(id, enabled)
  savePluginConfig = (id: string, config: Record<string, unknown>) => this.pluginOps.savePluginConfig(id, config)
  uninstallPlugin = (id: string, opts: { purgeData: boolean }) => this.pluginOps.uninstallPlugin(id, opts)
  importPluginZip = (bytes: Uint8Array | ArrayBuffer) => this.pluginOps.importPluginZip(bytes)
  openStoreDialog = () => this.pluginOps.openStoreDialog()
  closeStoreDialog = () => this.pluginOps.closeStoreDialog()
  refreshStore = () => this.pluginOps.refreshStore()
  installStorePlugin = (id: string, version?: string) => this.pluginOps.installStorePlugin(id, version)
  updateStorePlugin = (id: string, version?: string) => this.pluginOps.updateStorePlugin(id, version)
  cancelPluginOperation = (id: string) => this.pluginOps.cancelPluginOperation(id)

  // ---- 多密钥与调度工作流委托 ----

  refreshKeys = (options?: { silent?: boolean }) => this.keyOps.refreshKeys(options)
  createKey = (params: CreateApiKeyParams) => this.keyOps.createKey(params)
  revokeKey = (keyId: string) => this.keyOps.revokeKey(keyId)
  dismissCreatedKeySecret = () => this.keyOps.dismissCreatedKeySecret()

  refreshProcesses = (options?: { silent?: boolean }) => this.processOps.refreshProcesses(options)
  stopPluginHost = (pluginId: string) => this.processOps.stopPluginHost(pluginId)
  stopManagedProcess = (pluginId: string, processId: string) =>
    this.processOps.stopManagedProcess(pluginId, processId)

  refreshWorkflows = (options?: { silent?: boolean }) => this.workflowOps.refreshWorkflows(options)
  selectWorkflow = (workflowId: string) => this.workflowOps.selectWorkflow(workflowId)
  openWorkflowFromLibrary = (workflowId: string) => this.workflowOps.openWorkflowFromLibrary(workflowId)
  pinWorkflowToActiveDesk = (workflowId: string) => this.workflowOps.pinWorkflowToActiveDesk(workflowId)
  closeWorkflowFromActiveDesk = (workflowId: string) =>
    this.workflowOps.closeWorkflowFromActiveDesk(workflowId)
  createWorkflow = (input: WorkflowInput) => this.workflowOps.createWorkflow(input)
  replaceWorkflow = (workflowId: string, input: WorkflowInput) =>
    this.workflowOps.replaceWorkflow(workflowId, input)
  deleteWorkflow = (workflowId: string) => this.workflowOps.deleteWorkflow(workflowId)
  validateWorkflow = (workflowId: string) => this.workflowOps.validateWorkflow(workflowId)
  startWorkflowRun = (workflowId: string) => this.workflowOps.startWorkflowRun(workflowId)
  refreshWorkflowRuns = (workflowId: string, options?: { silent?: boolean }) =>
    this.workflowOps.refreshWorkflowRuns(workflowId, options)
  selectWorkflowRun = (workflowId: string, runId: string) =>
    this.workflowOps.selectWorkflowRun(workflowId, runId)
  markWorkflowRunRead = (runId: string) => this.workflowOps.markWorkflowRunRead(runId)
  dismissWorkflowUnread = (workflowId: string) => this.workflowOps.dismissWorkflowUnread(workflowId)
  cancelWorkflowRun = (runId: string) => this.workflowOps.cancelWorkflowRun(runId)

  async openSessionById(sessionId: string): Promise<boolean> {
    if (!sessionId) return false
    if (!this.state.sessionsById[sessionId]) {
      try {
        const detail = await this.createClient().getSession(sessionId)
        if (this.disposed) return false
        const timeline = createTimelineState(detail)
        this.setState((prev) => ({
          ...prev,
          sessionsById: { ...prev.sessionsById, [sessionId]: timeline },
          sessionOrder: [sessionId, ...prev.sessionOrder.filter((id) => id !== sessionId)],
        }))
      } catch (error) {
        this.notify(storeErrorText(error, '打开关联会话失败'), 'error')
        return false
      }
    }
    this.pinSessionToActiveDesk(sessionId, { silent: true })
    await this.selectSession(sessionId)
    return true
  }

  async openSessionFromHistory(sessionId: string): Promise<boolean> {
    return this.openSessionById(sessionId)
  }

  pinSessionToActiveDesk(sessionId: string, options?: { silent?: boolean }): void {
    if (!sessionId || !this.state.sessionsById[sessionId]) return
    const nextDesks = applyAddSessionToActiveDesk(this.state.desks, sessionId)
    if (nextDesks === this.state.desks) return
    this.setState((prev) => ({ ...prev, desks: nextDesks }))
    this.commitDesksPersistence(nextDesks)
    if (!options?.silent) this.notify('已添加到当前工作桌面', 'success')
  }

  closeSessionFromActiveDesk(sessionId: string): void {
    if (!sessionId) return
    const prevDesks = this.state.desks
    const nextDesks = applyRemoveSessionFromActiveDesk(prevDesks, sessionId)
    const remainingIds = activeSessionDeskItemIds(nextDesks)
    let fallbackSessionId = ''
    this.setState((prev) => {
      const nextActive =
        prev.activeSessionId === sessionId ? (remainingIds[0] ?? '') : prev.activeSessionId
      if (nextActive && nextActive !== prev.activeSessionId) {
        fallbackSessionId = nextActive
      }
      return { ...prev, desks: nextDesks, activeSessionId: nextActive }
    })
    if (nextDesks !== prevDesks) this.commitDesksPersistence(nextDesks)
    if (fallbackSessionId) void this.ensureSessionLoadedAndStreaming(fallbackSessionId)
  }

  private reconcileActiveSessionToActiveDesk(): void {
    let fallbackSessionId = ''
    this.setState((prev) => {
      if (!prev.activeSessionId) return prev
      const activeIds = activeSessionDeskItemIds(prev.desks)
      if (activeIds.includes(prev.activeSessionId)) return prev
      const nextActive = activeIds[0] ?? ''
      fallbackSessionId = nextActive
      return { ...prev, activeSessionId: nextActive }
    })
    if (fallbackSessionId) void this.ensureSessionLoadedAndStreaming(fallbackSessionId)
  }

  // ---- 新建会话弹窗与创建委托 ----

  openNewSessionDialog = () => this.newSessionOps.openNewSessionDialog()
  closeNewSessionDialog = () => this.newSessionOps.closeNewSessionDialog()
  updateNewSessionDraft = (
    patch: Partial<Pick<NewSessionDialogState, 'pluginId' | 'cwd' | 'permissionPolicy' | 'options'>>,
  ) => this.newSessionOps.updateNewSessionDraft(patch)
  probeNewSessionOptions = (pluginId: string, cwd?: string) =>
    this.newSessionOps.probeNewSessionOptions(pluginId, cwd)
  createNewSession = () => this.newSessionOps.createNewSession()

  async refreshSessions(): Promise<void> {
    try {
      const res = await this.createClient().listSessions()
      this.applySyncedData(this.state.plugins, res.sessions, this.state.health)
    } catch (error) {
      this.notify(storeErrorText(error, '刷新会话列表失败'), 'error')
    }
  }

  async selectSession(sessionId: string): Promise<void> {
    if (!sessionId || !this.state.sessionsById[sessionId]) return
    this.setState((prev) => {
      const nextUnread = new Set(prev.unreadCompletedIds)
      nextUnread.delete(sessionId)
      return { ...prev, activeSessionId: sessionId, unreadCompletedIds: nextUnread }
    })
    await this.ensureSessionLoadedAndStreaming(sessionId)
  }

  dismissSessionNotice(sessionId: string): void {
    if (!this.state.unreadCompletedIds.has(sessionId)) return
    this.setState((prev) => {
      const next = new Set(prev.unreadCompletedIds)
      next.delete(sessionId)
      return { ...prev, unreadCompletedIds: next }
    })
  }

  async ensureSessionLoadedAndStreaming(sessionId: string): Promise<void> {
    const timeline = this.state.sessionsById[sessionId]
    if (!timeline) return

    if (!timeline.historyLoaded) {
      this.setState((prev) => ({ ...prev, loadingSessionId: sessionId }))
      try {
        const allEvents = await this.fetchAllSessionEvents(sessionId)
        this.setState((prev) => {
          const current = prev.sessionsById[sessionId]
          if (!current) return { ...prev, loadingSessionId: '' }
          return {
            ...prev,
            loadingSessionId: prev.loadingSessionId === sessionId ? '' : prev.loadingSessionId,
            sessionsById: { ...prev.sessionsById, [sessionId]: applySchedulerEvents(current, allEvents, true) },
          }
        })
      } catch (error) {
        this.setState((prev) => ({
          ...prev,
          loadingSessionId: prev.loadingSessionId === sessionId ? '' : prev.loadingSessionId,
        }))
        this.notify(storeErrorText(error, '加载会话历史失败'), 'error')
      }
    }

    const refreshed = this.state.sessionsById[sessionId]
    if (refreshed && !isSessionTerminal(refreshed.snapshot.state)) {
      this.attachSessionStream(sessionId, refreshed.lastSeq)
    }
  }

  private async fetchAllSessionEvents(sessionId: string): Promise<SchedulerEvent[]> {
    const client = this.createClient()
    const collected: SchedulerEvent[] = []
    let afterSeq = 0
    for (let page = 0; page < 20; page += 1) {
      const res = await client.listEvents(sessionId, { afterSeq, limit: EVENTS_PAGE_LIMIT })
      if (res.events.length === 0) break
      collected.push(...res.events)
      afterSeq = res.events[res.events.length - 1].seq
      if (res.events.length < EVENTS_PAGE_LIMIT) break
    }
    return collected
  }

  private attachSessionStream(sessionId: string, afterSeq: number): void {
    if (this.disposed || this.streams.has(sessionId)) return
    const handle = openSessionEventStream({
      baseUrl: this.state.connection.url,
      apiKey: this.state.connection.apiKey,
      sessionId,
      afterSeq,
      fetchImpl: this.fetchImpl,
      onEvent: (event) => this.handleIncomingEvent(sessionId, event),
      onError: (error) => {
        if (error.status === 401 || error.status === 404) this.closeStream(sessionId)
      },
      onEnd: () => {
        if (this.streams.get(sessionId) === handle) this.streams.delete(sessionId)
      },
    })
    this.streams.set(sessionId, handle)
  }

  private handleIncomingEvent(sessionId: string, event: SchedulerEvent): void {
    this.setState((prev) => {
      const existing = prev.sessionsById[sessionId]
      if (!existing) return prev
      const updated = applySchedulerEvent(existing, event)
      let nextUnread = prev.unreadCompletedIds
      if (event.type === 'turn.finished' && prev.activeSessionId !== sessionId) {
        const copy = new Set(prev.unreadCompletedIds)
        copy.add(sessionId)
        nextUnread = copy
      }
      let nextInterjections = prev.interjectionsBySessionId
      if (
        (event.type === 'turn.started' || event.type === 'steer.applied') &&
        (prev.interjectionsBySessionId[sessionId]?.length ?? 0) > 0
      ) {
        nextInterjections = {
          ...prev.interjectionsBySessionId,
          [sessionId]: prev.interjectionsBySessionId[sessionId].slice(1),
        }
      }
      return {
        ...prev,
        sessionsById: { ...prev.sessionsById, [sessionId]: updated },
        unreadCompletedIds: nextUnread,
        interjectionsBySessionId: nextInterjections,
      }
    })
  }

  async resumeSession(sessionId: string): Promise<void> {
    try {
      const detail = await this.createClient().resumeSession(sessionId)
      this.setState((prev) => {
        const existing = prev.sessionsById[sessionId]
        return {
          ...prev,
          sessionsById: {
            ...prev.sessionsById,
            [sessionId]: existing ? syncTimelineDetail(existing, detail) : createTimelineState(detail),
          },
        }
      })
      this.closeStream(sessionId)
      this.attachSessionStream(sessionId, this.state.sessionsById[sessionId]?.lastSeq ?? 0)
    } catch (error) {
      this.notify(storeErrorText(error, '恢复会话失败'), 'error')
    }
  }

  async updateSessionConfig(sessionId: string, patch: UpdateSessionParams): Promise<boolean> {
    if (!sessionId || !this.state.sessionsById[sessionId]) return false
    this.setState((prev) => ({
      ...prev,
      updatingSessionIds: new Set([...prev.updatingSessionIds, sessionId]),
    }))
    try {
      const detail = await this.createClient().updateSession(sessionId, patch)
      if (this.disposed) return false
      this.setState((prev) => {
        const existing = prev.sessionsById[sessionId]
        const nextUpdating = new Set(prev.updatingSessionIds)
        nextUpdating.delete(sessionId)
        return {
          ...prev,
          updatingSessionIds: nextUpdating,
          sessionsById: existing
            ? { ...prev.sessionsById, [sessionId]: syncTimelineDetail(existing, detail) }
            : prev.sessionsById,
        }
      })
      return true
    } catch (error) {
      if (this.disposed) return false
      this.setState((prev) => {
        const nextUpdating = new Set(prev.updatingSessionIds)
        nextUpdating.delete(sessionId)
        return { ...prev, updatingSessionIds: nextUpdating }
      })
      this.notify(storeErrorText(error, '更新会话配置失败'), 'error')
      return false
    }
  }

  async deleteSession(sessionId: string, options: { purge?: boolean } = {}): Promise<void> {
    try {
      await this.createClient().deleteSession(sessionId, { purge: options.purge ?? true })
    } catch (error) {
      if (!(error instanceof SchedulerApiError && error.status === 404)) {
        this.notify(storeErrorText(error, '删除会话失败'), 'error')
        return
      }
    }
    this.closeStream(sessionId)
    const nextDesks = applyRemoveSessionFromAllDesks(this.state.desks, sessionId)
    const remainingDeskIds = activeSessionDeskItemIds(nextDesks)
    let fallbackSessionId = ''
    this.setState((prev) => {
      const { [sessionId]: _removed, ...restSessions } = prev.sessionsById
      const nextOrder = prev.sessionOrder.filter((id) => id !== sessionId)
      const nextUnread = new Set(prev.unreadCompletedIds)
      nextUnread.delete(sessionId)
      const nextActive =
        prev.activeSessionId === sessionId ? (remainingDeskIds[0] ?? '') : prev.activeSessionId
      if (nextActive && nextActive !== prev.activeSessionId) {
        fallbackSessionId = nextActive
      }
      return {
        ...prev,
        sessionsById: restSessions,
        sessionOrder: nextOrder,
        activeSessionId: nextActive,
        unreadCompletedIds: nextUnread,
        desks: nextDesks,
      }
    })
    this.commitDesksPersistence(nextDesks)
    if (fallbackSessionId) void this.ensureSessionLoadedAndStreaming(fallbackSessionId)
  }

  // ---- 对话发送、多模态附件、插话、中止、权限与结构化提问委托 ----

  setComposerDraft = (sessionId: string, text: string) =>
    this.interactionOps.setComposerDraft(sessionId, text)
  addComposerFiles = (sessionId: string, files: readonly File[]) =>
    this.interactionOps.addComposerFiles(sessionId, files)
  removeComposerAttachment = (sessionId: string, attachmentId: string) =>
    this.interactionOps.removeComposerAttachment(sessionId, attachmentId)
  removeInterjection = (sessionId: string, interjectionId: string) =>
    this.interactionOps.removeInterjection(sessionId, interjectionId)
  clearInterjections = (sessionId: string) => this.interactionOps.clearInterjections(sessionId)
  sendMessage = (sessionId?: string) => this.interactionOps.sendMessage(sessionId)
  cancelActiveTurn = (sessionId?: string) => this.interactionOps.cancelActiveTurn(sessionId)
  respondPermission = (requestId: string, optionId: string, sessionId?: string) =>
    this.interactionOps.respondPermission(requestId, optionId, sessionId)
  submitElicitation = (
    requestId: string,
    answers: Record<string, ElicitationAnswerValue>,
    sessionId?: string,
  ) => this.interactionOps.submitElicitation(requestId, answers, sessionId)
  cancelElicitation = (requestId: string, sessionId?: string) =>
    this.interactionOps.cancelElicitation(requestId, sessionId)

  // ---- 多桌面与布局操作 ----

  private mutateDesks(updater: (desks: PersistedDesksState) => PersistedDesksState): void {
    const next = updater(this.state.desks)
    if (next === this.state.desks) return
    this.setState((prev) => ({ ...prev, desks: next }))
    this.commitDesksPersistence(next)
  }

  private commitDesksPersistence(desks: PersistedDesksState): void {
    if (!this.persistDesksFn) return
    void Promise.resolve(this.persistDesksFn(desks)).catch(() => {
      // 本地布局持久化失败不阻断交互
    })
  }

  selectDesk = (deskId: string) => this.sessionDesks.selectDesk(deskId)
  createDesk = () => this.sessionDesks.createDesk()
  renameDesk = (deskId: string, name: string) => this.sessionDesks.renameDesk(deskId, name)
  setDeskColor = (deskId: string, color: string) => this.sessionDesks.setDeskColor(deskId, color)
  reorderDesks = (fromId: string, toId: string) => this.sessionDesks.reorderDesks(fromId, toId)
  deleteDesk = (deskId: string) => this.sessionDesks.deleteDesk(deskId)
  createGroup = () => this.sessionDesks.createGroup()
  renameGroup = (groupId: string, name: string) => this.sessionDesks.renameGroup(groupId, name)
  setGroupColor = (groupId: string, color: string) => this.sessionDesks.setGroupColor(groupId, color)
  toggleGroupCollapsed = (groupId: string) => this.sessionDesks.toggleGroupCollapsed(groupId)
  collapseAllGroups = () => this.sessionDesks.collapseAllGroups()
  dissolveGroup = (groupId: string) => this.sessionDesks.dissolveGroup(groupId)
  removeGroupWithSessions = (groupId: string) => this.sessionDesks.removeGroupWithItems(groupId)
  moveGroupToDesk = (groupId: string, toDeskId: string) => this.sessionDesks.moveGroupToDesk(groupId, toDeskId)
  moveUnit = (activeUnitId: string, overUnitId: string) => this.sessionDesks.moveUnit(activeUnitId, overUnitId)
  moveUnitToGroupEnd = (activeUnitId: string, groupId: string) =>
    this.sessionDesks.moveUnitToGroupEnd(activeUnitId, groupId)
  toggleSidebar = () => this.mutateDesks(applyToggleSidebar)
  setSidebarWidth = (width: number) => this.mutateDesks((d) => applySetSidebarWidth(d, width))
  setSettingsNavOrder = (order: readonly string[]) =>
    this.mutateDesks((d) => applySetSettingsNavOrder(d, order))

  // ---- 图片与 Mermaid 弹窗状态委托 ----

  openImageViewer = (items: readonly ImageViewerItem[], index: number) =>
    this.mediaViewerOps.openImageViewer(items, index)
  closeImageViewer = () => this.mediaViewerOps.closeImageViewer()
  setImageViewerIndex = (index: number) => this.mediaViewerOps.setImageViewerIndex(index)
  openMermaidViewer = (items: readonly MermaidViewerItem[], index: number) =>
    this.mediaViewerOps.openMermaidViewer(items, index)
  openMermaidFromBlock = (block: HTMLElement) => this.mediaViewerOps.openMermaidFromBlock(block)
  closeMermaidViewer = () => this.mediaViewerOps.closeMermaidViewer()
  setMermaidViewerIndex = (index: number) => this.mediaViewerOps.setMermaidViewerIndex(index)
}

export function createDeckStore(options: DeckStoreOptions = {}): DeckStore {
  return new DeckStore(options)
}
