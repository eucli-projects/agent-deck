// DeckStore 状态快照类型、默认工厂与纯工具函数。

import packageJson from '../../package.json'
import type { ComposerImageAttachment, ComposerInterjectionItem } from '../ui/composer/types'
import type { ImageViewerItem } from '../ui/dialogs/ImageDialog'
import type { MermaidViewerItem } from '../ui/dialogs/MermaidDialog'
import type { PluginInstallStateView, StorePluginView } from '../ui/settings/pluginTypes'
import type { SchedulerHealthView } from '../ui/settings/SchedulerConnectionPanel'
import type { SessionTimelineState } from './eventHelpers'
import { SchedulerApiError, type SchedulerTimeouts } from './httpClient'
import {
  defaultPersistedDesksState,
  normalizePersistedDesks,
  normalizePersistedScheduler,
} from './mappers'
import {
  DEFAULT_SCHEDULER_URL,
  type ApiKeyRecord,
  type OptionDescriptor,
  type PermissionPolicy,
  type PersistedDesksState,
  type PluginProcessGroup,
  type PluginSummary,
  type SchedulerConnectionConfig,
  type WorkflowDefinition,
  type WorkflowRunDetail,
  type WorkflowRunRecord,
  type WorkflowValidationReport,
} from './types'
import type { WorkflowNodeLiveOutput } from './workflowEventReducer'

export type NewSessionDialogState = {
  open: boolean
  pluginId: string
  cwd: string
  permissionPolicy: PermissionPolicy
  options: Record<string, unknown>
  probedOptions: OptionDescriptor[]
  probingOptions: boolean
  creating: boolean
  error: string
}

export type DeckStoreSnapshot = {
  connection: SchedulerConnectionConfig
  health: SchedulerHealthView
  connectionBusy: { saving: boolean; testing: boolean; disconnecting: boolean }
  plugins: PluginSummary[]
  pluginSchemasById: Record<string, Record<string, unknown>>
  selectedPluginId: string
  pluginsLoading: boolean
  pluginSaving: boolean
  togglingPluginId: string
  pluginsError: string
  storeDialogOpen: boolean
  storePlugins: StorePluginView[]
  storeCatalogUpdatedAt: string
  storeLoading: boolean
  storeError: string
  installStates: Record<string, PluginInstallStateView>
  sessionsById: Record<string, SessionTimelineState>
  sessionOrder: string[]
  activeSessionId: string
  loadingSessionId: string
  unreadCompletedIds: ReadonlySet<string>
  desks: PersistedDesksState
  draftBySessionId: Record<string, string>
  attachmentsBySessionId: Record<string, ComposerImageAttachment[]>
  interjectionsBySessionId: Record<string, ComposerInterjectionItem[]>
  sendingSessionIds: ReadonlySet<string>
  updatingSessionIds: ReadonlySet<string>
  submittingPermissions: Record<string, string>
  submittingElicitations: ReadonlySet<string>
  newSessionDialog: NewSessionDialogState
  apiKeys: ApiKeyRecord[]
  apiKeysLoading: boolean
  apiKeysError: string
  apiKeyCreating: boolean
  revokingKeyId: string
  latestCreatedKey: { key: string; record: ApiKeyRecord } | null
  workflows: WorkflowDefinition[]
  workflowsLoading: boolean
  workflowsError: string
  selectedWorkflowId: string
  workflowSaving: boolean
  workflowValidating: boolean
  validationByWorkflowId: Record<string, WorkflowValidationReport>
  runsByWorkflowId: Record<string, WorkflowRunRecord[]>
  runDetailsById: Record<string, WorkflowRunDetail>
  liveNodeOutputByRunId: Record<string, Record<string, WorkflowNodeLiveOutput>>
  activeRunIdByWorkflowId: Record<string, string>
  unreadWorkflowRunIds: ReadonlySet<string>
  startingRunWorkflowId: string
  cancellingRunId: string
  processGroups: PluginProcessGroup[]
  processTotals: { hostProcesses: number; agentProcesses: number; memoryBytes: number }
  processesLoading: boolean
  processesError: string
  stoppingProcessKeys: ReadonlySet<string>
  imageViewer: { open: boolean; items: ImageViewerItem[]; index: number }
  mermaidViewer: { open: boolean; items: MermaidViewerItem[]; index: number }
}

export type DeckStoreNotifyKind = 'info' | 'success' | 'warning' | 'error'

export type DeckStoreOptions = {
  initialConnection?: Partial<SchedulerConnectionConfig>
  initialDesks?: unknown
  clientVersion?: string
  fetchImpl?: typeof fetch
  timeouts?: SchedulerTimeouts
  persistScheduler?: (config: SchedulerConnectionConfig) => Promise<void> | void
  persistDesks?: (desks: PersistedDesksState) => Promise<void> | void
  notify?: (message: string, kind?: DeckStoreNotifyKind) => void
}

export const DEFAULT_CLIENT_VERSION = packageJson.version

export function storeErrorText(error: unknown, fallback: string): string {
  if (error instanceof SchedulerApiError) return error.message
  return String((error as { message?: string })?.message || error || fallback)
}

export function defaultNewSessionDialog(): NewSessionDialogState {
  return {
    open: false,
    pluginId: '',
    cwd: '.',
    permissionPolicy: 'manual',
    options: {},
    probedOptions: [],
    probingOptions: false,
    creating: false,
    error: '',
  }
}

export function createInitialDeckSnapshot(options: DeckStoreOptions): DeckStoreSnapshot {
  const clientVersion = options.clientVersion ?? DEFAULT_CLIENT_VERSION
  const connection = normalizePersistedScheduler({
    url: options.initialConnection?.url ?? DEFAULT_SCHEDULER_URL,
    apiKey: options.initialConnection?.apiKey ?? '',
  })
  const desks = options.initialDesks
    ? normalizePersistedDesks(options.initialDesks)
    : defaultPersistedDesksState()

  return {
    connection,
    health: { status: 'disconnected', clientVersion },
    connectionBusy: { saving: false, testing: false, disconnecting: false },
    plugins: [],
    pluginSchemasById: {},
    selectedPluginId: '',
    pluginsLoading: false,
    pluginSaving: false,
    togglingPluginId: '',
    pluginsError: '',
    storeDialogOpen: false,
    storePlugins: [],
    storeCatalogUpdatedAt: '',
    storeLoading: false,
    storeError: '',
    installStates: {},
    sessionsById: {},
    sessionOrder: [],
    activeSessionId: '',
    loadingSessionId: '',
    unreadCompletedIds: new Set<string>(),
    desks,
    draftBySessionId: {},
    attachmentsBySessionId: {},
    interjectionsBySessionId: {},
    sendingSessionIds: new Set<string>(),
    updatingSessionIds: new Set<string>(),
    submittingPermissions: {},
    submittingElicitations: new Set<string>(),
    newSessionDialog: defaultNewSessionDialog(),
    apiKeys: [],
    apiKeysLoading: false,
    apiKeysError: '',
    apiKeyCreating: false,
    revokingKeyId: '',
    latestCreatedKey: null,
    workflows: [],
    workflowsLoading: false,
    workflowsError: '',
    selectedWorkflowId: '',
    workflowSaving: false,
    workflowValidating: false,
    validationByWorkflowId: {},
    runsByWorkflowId: {},
    runDetailsById: {},
    liveNodeOutputByRunId: {},
    activeRunIdByWorkflowId: {},
    unreadWorkflowRunIds: new Set<string>(),
    startingRunWorkflowId: '',
    cancellingRunId: '',
    processGroups: [],
    processTotals: { hostProcesses: 0, agentProcesses: 0, memoryBytes: 0 },
    processesLoading: false,
    processesError: '',
    stoppingProcessKeys: new Set<string>(),
    imageViewer: { open: false, items: [], index: 0 },
    mermaidViewer: { open: false, items: [], index: 0 },
  }
}

export function buildDefaultOptionsMap(descriptors: readonly OptionDescriptor[]): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const desc of descriptors) {
    if (desc.current_value !== undefined && desc.current_value !== null) {
      out[desc.id] = desc.current_value
    } else if (desc.default_value !== undefined && desc.default_value !== null) {
      out[desc.id] = desc.default_value
    }
  }
  return out
}

export function reconcileNewSessionDialog(
  dialog: NewSessionDialogState,
  plugins: readonly PluginSummary[],
): { dialog: NewSessionDialogState; shouldProbePluginId: string } {
  if (!dialog.open) return { dialog, shouldProbePluginId: '' }
  const readyEnabled = plugins.filter((p) => p.enabled && p.health.status === 'ready')
  const current = plugins.find((p) => p.id === dialog.pluginId)
  if (current && current.enabled && current.health.status === 'ready') {
    return { dialog, shouldProbePluginId: '' }
  }
  const nextPlugin = readyEnabled[0] ?? (!dialog.pluginId ? plugins[0] : undefined)
  if (!nextPlugin || nextPlugin.id === dialog.pluginId) {
    return { dialog, shouldProbePluginId: '' }
  }
  return {
    dialog: {
      ...dialog,
      pluginId: nextPlugin.id,
      probedOptions: nextPlugin.options,
      options: buildDefaultOptionsMap(nextPlugin.options),
      error: '',
    },
    shouldProbePluginId: nextPlugin.capabilities.configOptions ? nextPlugin.id : '',
  }
}

export function findPermissionOptionKind(
  timeline: SessionTimelineState | undefined,
  requestId: string,
  optionId: string,
): string {
  const pending = timeline?.snapshot.pending_permissions.find((p) => p.request_id === requestId)
  const fromPending = pending?.options.find((opt) => opt.id === optionId)
  if (fromPending) return fromPending.kind
  for (const msg of timeline?.messages ?? []) {
    for (const block of msg.blocks ?? []) {
      if (block.kind === 'permission' && block.permission.requestId === requestId) {
        const found = block.permission.options.find((opt) => opt.id === optionId)
        if (found) return found.kind
      }
    }
  }
  return 'allow_once'
}
