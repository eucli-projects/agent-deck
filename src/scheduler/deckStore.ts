// 零 React 耦合的外部状态存储（供 useSyncExternalStore 订阅）：
// 统一编排 eucli-agent-scheduler 连接、插件/商店委托、会话历史与实时 SSE 流、
// 多模态输入/插话/中止、权限审批、结构化提问表单、多桌面持久化与弹窗预览状态。

import type { ElicitationAnswerValue } from '../ui/chat/types'
import type { ImageViewerItem } from '../ui/dialogs/ImageDialog'
import type { MermaidViewerItem } from '../ui/dialogs/MermaidDialog'
import type { SchedulerHealthView } from '../ui/settings/SchedulerConnectionPanel'
import {
  applyAddSessionToActiveDesk,
  applyCollapseAllGroups,
  applyCreateDesk,
  applyCreateGroup,
  applyDeleteDesk,
  applyDissolveGroup,
  applyMoveGroupToDesk,
  applyMoveUnit,
  applyMoveUnitToGroupEnd,
  applyRemoveGroupWithSessions,
  applyRemoveSessionFromAllDesks,
  applyRenameDesk,
  applyRenameGroup,
  applyReorderDesks,
  applySelectDesk,
  applySetDeskColor,
  applySetGroupColor,
  applySetSettingsNavOrder,
  applySetSidebarWidth,
  applyToggleGroupCollapsed,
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
  reconcileDesksWithSessions,
} from './mappers'
import { createWorkflowDeskController, type DeskSpaceController } from './deskSpaceController'
import { createKeyOps, type KeyOpsController } from './keyOps'
import { createPluginOps, type PluginOpsController } from './pluginOps'
import {
  createSessionInteractionOps,
  type SessionInteractionController,
} from './sessionInteractionOps'
import { openSessionEventStream, type SessionEventStreamHandle } from './sseStream'
import { createWorkflowOps, type WorkflowOpsController } from './workflowOps'
import {
  DEFAULT_CLIENT_VERSION,
  buildDefaultOptionsMap,
  createInitialDeckSnapshot,
  defaultNewSessionDialog,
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
  private readonly interactionOps: SessionInteractionController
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
      notify: (msg, kind) => this.notify(msg, kind),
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

    this.workflowDesks = createWorkflowDeskController((updater) => this.mutateDesks(updater))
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
      const activeSessionId =
        prev.activeSessionId && nextSessionsById[prev.activeSessionId] ? prev.activeSessionId : (order[0] ?? '')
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
        desks: reconcileDesksWithSessions(prev.desks, order),
        newSessionDialog: reconciled.dialog,
      }
    })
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

  refreshWorkflows = (options?: { silent?: boolean }) => this.workflowOps.refreshWorkflows(options)
  selectWorkflow = (workflowId: string) => this.workflowOps.selectWorkflow(workflowId)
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
        const nextDesks = applyAddSessionToActiveDesk(this.state.desks, sessionId)
        this.setState((prev) => ({
          ...prev,
          sessionsById: { ...prev.sessionsById, [sessionId]: timeline },
          sessionOrder: [sessionId, ...prev.sessionOrder.filter((id) => id !== sessionId)],
          desks: nextDesks,
        }))
        this.commitDesksPersistence(nextDesks)
      } catch (error) {
        this.notify(storeErrorText(error, '打开关联会话失败'), 'error')
        return false
      }
    }
    await this.selectSession(sessionId)
    return true
  }

  // ---- 新建会话与会话生命周期 ----

  openNewSessionDialog(): void {
    const enabled = this.state.plugins.filter((p) => p.enabled && p.health.status === 'ready')
    const defaultPlugin = enabled[0] ?? this.state.plugins[0]
    this.setState((prev) => ({
      ...prev,
      newSessionDialog: {
        ...defaultNewSessionDialog(),
        open: true,
        pluginId: defaultPlugin?.id ?? '',
        probedOptions: defaultPlugin?.options ?? [],
        options: defaultPlugin ? buildDefaultOptionsMap(defaultPlugin.options) : {},
      },
    }))
    if (defaultPlugin?.capabilities.configOptions) {
      void this.probeNewSessionOptions(defaultPlugin.id, '.')
    }
    if (this.state.health.status === 'connected' && !this.state.pluginsLoading) {
      void this.refreshPlugins({ silent: true })
    }
  }

  closeNewSessionDialog(): void {
    this.setState((prev) => ({
      ...prev,
      newSessionDialog: { ...prev.newSessionDialog, open: false, error: '' },
    }))
  }

  updateNewSessionDraft(
    patch: Partial<Pick<NewSessionDialogState, 'pluginId' | 'cwd' | 'permissionPolicy' | 'options'>>,
  ): void {
    const pluginChanged = patch.pluginId !== undefined && patch.pluginId !== this.state.newSessionDialog.pluginId
    const nextPlugin = pluginChanged ? this.state.plugins.find((p) => p.id === patch.pluginId) : undefined
    this.setState((prev) => ({
      ...prev,
      newSessionDialog: {
        ...prev.newSessionDialog,
        ...patch,
        probedOptions: pluginChanged ? (nextPlugin?.options ?? []) : prev.newSessionDialog.probedOptions,
        options: pluginChanged
          ? buildDefaultOptionsMap(nextPlugin?.options ?? [])
          : (patch.options ?? prev.newSessionDialog.options),
        error: '',
      },
    }))
    if (pluginChanged && nextPlugin?.capabilities.configOptions) {
      void this.probeNewSessionOptions(nextPlugin.id, this.state.newSessionDialog.cwd)
    }
  }

  async probeNewSessionOptions(pluginId: string, cwd?: string): Promise<void> {
    if (!pluginId) return
    this.setState((prev) => ({
      ...prev,
      newSessionDialog: { ...prev.newSessionDialog, probingOptions: true, error: '' },
    }))
    try {
      const res = await this.createClient().getPlugin(pluginId, {
        probeOptions: true,
        cwd: cwd?.trim() || undefined,
      })
      this.upsertPluginSummary(res.plugin)
      this.setState((prev) => {
        if (prev.newSessionDialog.pluginId !== pluginId) return prev
        return {
          ...prev,
          newSessionDialog: {
            ...prev.newSessionDialog,
            probedOptions: res.options,
            options: { ...buildDefaultOptionsMap(res.options), ...prev.newSessionDialog.options },
            probingOptions: false,
          },
        }
      })
    } catch (error) {
      const msg = storeErrorText(error, '探测插件选项失败')
      this.setState((prev) => ({
        ...prev,
        newSessionDialog: { ...prev.newSessionDialog, probingOptions: false, error: msg },
      }))
    }
  }

  async createNewSession(): Promise<SessionDetail | null> {
    const draft = this.state.newSessionDialog
    if (!draft.pluginId.trim()) {
      this.setState((prev) => ({
        ...prev,
        newSessionDialog: { ...prev.newSessionDialog, error: '请选择一个已启用的 Agent 插件' },
      }))
      return null
    }
    this.setState((prev) => ({ ...prev, newSessionDialog: { ...prev.newSessionDialog, creating: true, error: '' } }))
    try {
      const detail = await this.createClient().createSession({
        plugin_id: draft.pluginId,
        cwd: draft.cwd.trim() || '.',
        permission_policy: draft.permissionPolicy,
        options: draft.options,
      })
      const timeline = { ...createTimelineState(detail), historyLoaded: true }
      const nextDesks = applyAddSessionToActiveDesk(this.state.desks, detail.record.id)
      this.setState((prev) => ({
        ...prev,
        sessionsById: { ...prev.sessionsById, [detail.record.id]: timeline },
        sessionOrder: [detail.record.id, ...prev.sessionOrder.filter((id) => id !== detail.record.id)],
        activeSessionId: detail.record.id,
        desks: nextDesks,
        newSessionDialog: { ...defaultNewSessionDialog(), open: false },
      }))
      this.commitDesksPersistence(nextDesks)
      this.attachSessionStream(detail.record.id, timeline.lastSeq)
      this.notify('已创建新 Agent 会话', 'success')
      return detail
    } catch (error) {
      const msg = storeErrorText(error, '创建会话失败')
      this.setState((prev) => ({
        ...prev,
        newSessionDialog: { ...prev.newSessionDialog, creating: false, error: msg },
      }))
      return null
    }
  }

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
    this.setState((prev) => {
      const { [sessionId]: _removed, ...restSessions } = prev.sessionsById
      const nextOrder = prev.sessionOrder.filter((id) => id !== sessionId)
      const nextUnread = new Set(prev.unreadCompletedIds)
      nextUnread.delete(sessionId)
      return {
        ...prev,
        sessionsById: restSessions,
        sessionOrder: nextOrder,
        activeSessionId: prev.activeSessionId === sessionId ? (nextOrder[0] ?? '') : prev.activeSessionId,
        unreadCompletedIds: nextUnread,
        desks: nextDesks,
      }
    })
    this.commitDesksPersistence(nextDesks)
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

  selectDesk = (deskId: string) => this.mutateDesks((d) => applySelectDesk(d, deskId))
  createDesk = () => this.mutateDesks(applyCreateDesk)
  renameDesk = (deskId: string, name: string) => this.mutateDesks((d) => applyRenameDesk(d, deskId, name))
  setDeskColor = (deskId: string, color: string) => this.mutateDesks((d) => applySetDeskColor(d, deskId, color))
  reorderDesks = (fromId: string, toId: string) => this.mutateDesks((d) => applyReorderDesks(d, fromId, toId))
  deleteDesk = (deskId: string) => this.mutateDesks((d) => applyDeleteDesk(d, deskId))
  createGroup = () => this.mutateDesks(applyCreateGroup)
  renameGroup = (groupId: string, name: string) => this.mutateDesks((d) => applyRenameGroup(d, groupId, name))
  setGroupColor = (groupId: string, color: string) => this.mutateDesks((d) => applySetGroupColor(d, groupId, color))
  toggleGroupCollapsed = (groupId: string) => this.mutateDesks((d) => applyToggleGroupCollapsed(d, groupId))
  collapseAllGroups = () => this.mutateDesks(applyCollapseAllGroups)
  dissolveGroup = (groupId: string) => this.mutateDesks((d) => applyDissolveGroup(d, groupId))
  removeGroupWithSessions = (groupId: string) => this.mutateDesks((d) => applyRemoveGroupWithSessions(d, groupId))
  moveGroupToDesk = (groupId: string, toDeskId: string) =>
    this.mutateDesks((d) => applyMoveGroupToDesk(d, groupId, toDeskId))
  moveUnit = (activeUnitId: string, overUnitId: string) =>
    this.mutateDesks((d) => applyMoveUnit(d, activeUnitId, overUnitId))
  moveUnitToGroupEnd = (activeUnitId: string, groupId: string) =>
    this.mutateDesks((d) => applyMoveUnitToGroupEnd(d, activeUnitId, groupId))
  toggleSidebar = () => this.mutateDesks(applyToggleSidebar)
  setSidebarWidth = (width: number) => this.mutateDesks((d) => applySetSidebarWidth(d, width))
  setSettingsNavOrder = (order: readonly string[]) =>
    this.mutateDesks((d) => applySetSettingsNavOrder(d, order))

  // ---- 图片与 Mermaid 弹窗状态 ----

  openImageViewer = (items: readonly ImageViewerItem[], index: number): void => {
    if (items.length === 0) return
    this.setState((prev) => ({
      ...prev,
      imageViewer: { open: true, items: [...items], index: Math.max(0, Math.min(items.length - 1, index)) },
    }))
  }

  closeImageViewer = (): void => {
    this.setState((prev) => ({ ...prev, imageViewer: { ...prev.imageViewer, open: false } }))
  }

  setImageViewerIndex = (index: number): void => {
    this.setState((prev) => ({ ...prev, imageViewer: { ...prev.imageViewer, index } }))
  }

  openMermaidViewer = (items: readonly MermaidViewerItem[], index: number): void => {
    if (items.length === 0) return
    this.setState((prev) => ({
      ...prev,
      mermaidViewer: { open: true, items: [...items], index: Math.max(0, Math.min(items.length - 1, index)) },
    }))
  }

  openMermaidFromBlock = (block: HTMLElement): void => {
    const svg = block.querySelector('svg')?.outerHTML || ''
    if (!svg) return
    this.openMermaidViewer([{ svg }], 0)
  }

  closeMermaidViewer = (): void => {
    this.setState((prev) => ({ ...prev, mermaidViewer: { ...prev.mermaidViewer, open: false } }))
  }

  setMermaidViewerIndex = (index: number): void => {
    this.setState((prev) => ({ ...prev, mermaidViewer: { ...prev.mermaidViewer, index } }))
  }
}

export function createDeckStore(options: DeckStoreOptions = {}): DeckStore {
  return new DeckStore(options)
}
