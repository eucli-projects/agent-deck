// 与 eucli-agent-scheduler HTTP / SSE 协议 1:1 对齐的 TypeScript 领域类型定义。
// 所有字段命名严格遵循服务端 src/event.rs、src/api/、src/plugin/、src/session/ 与 src/store/sessions.rs 契约。

import type { DeckDeskSpaces } from '../ui/desk/types'

export const DEFAULT_SCHEDULER_URL = 'http://127.0.0.1:9380'

export type SchedulerConnectionConfig = {
  url: string
  apiKey: string
}

export type SchedulerErrorEnvelope = {
  error: {
    code: string
    message: string
    errors?: unknown[]
  }
}

export type HealthResponse = {
  status: string
  service: string
  version: string
  instance_suffix?: string | null
  active_sessions: number
  installed_plugins: number
}

export type SessionState =
  | 'starting'
  | 'idle'
  | 'running'
  | 'waiting_permission'
  | 'waiting_input'
  | 'stopping'
  | 'stopped'
  | 'error'

export type PermissionPolicy = 'manual' | 'auto_approve' | 'auto_approve_reads' | 'auto_deny'

export type StopReason = 'end_turn' | 'max_tokens' | 'max_turn_requests' | 'refusal' | 'cancelled'

export type SteerOutcome = 'injected' | 'queued' | 'rejected'

export type Usage = {
  input_tokens?: number
  output_tokens?: number
  cached_input_tokens?: number
  total_tokens?: number
  context_used?: number
  context_size?: number
  cost_usd?: number
}

export type PlanEntry = {
  content: string
  status: string
  priority: string
}

export type SchedulerPermissionOption = {
  id: string
  name: string
  kind: string
}

export type PendingPermissionInfo = {
  request_id: string
  title: string
  tool_call_id?: string | null
  kind?: string | null
  raw_input?: unknown
  options: SchedulerPermissionOption[]
  created_at?: string | null
}

export type ActiveTool = {
  id: string
  title: string
  kind?: string | null
  input?: unknown
  locations?: string[]
  status?: string | null
}

export type PromptInputBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data_base64: string; filename?: string }
  | { type: 'image_attachment'; attachment_id: string }
  | { type: 'resource'; uri: string; mime_type?: string; text?: string }

export type StoredContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; attachment_id: string; mime_type: string; size_bytes: number; filename?: string | null }
  | { type: 'resource'; uri: string; mime_type?: string | null; text?: string | null }

export type OptionCategory = 'model' | 'effort' | 'mode' | 'other'

export type OptionType = 'select' | 'boolean' | 'string'

export type OptionChoice = {
  value: string
  label: string
  description?: string | null
}

export type OptionDescriptor = {
  id: string
  name: string
  description?: string | null
  category: OptionCategory
  option_type: OptionType
  choices?: OptionChoice[]
  default_value?: unknown
  current_value?: unknown
}

export type SchedulerElicitationFieldKind = 'text' | 'select' | 'multi_select' | 'boolean' | 'number'

export type SchedulerElicitationFieldOption = {
  value: string
  label: string
  description?: string | null
}

export type SchedulerElicitationField = {
  id: string
  label: string
  description?: string | null
  kind: SchedulerElicitationFieldKind
  required?: boolean
  default_value?: unknown
  options?: SchedulerElicitationFieldOption[]
}

export type PendingElicitationInfo = {
  request_id: string
  title: string
  description?: string | null
  fields: SchedulerElicitationField[]
  requested_at: string
  expires_at: string
}

export type ElicitationStatus = 'submitted' | 'cancelled'

export type ElicitationSubmission = {
  status: ElicitationStatus
  answers: Record<string, unknown>
}

export type EventBody =
  | {
      type: 'session.started'
      plugin_id: string
      cwd: string
      external_session_id?: string | null
      plugin_version?: string | null
      pid?: number | null
    }
  | {
      type: 'session.resumed'
      external_session_id?: string | null
      resumed_from_seq: number
    }
  | {
      type: 'prompt.received'
      text: string
      blocks?: StoredContentBlock[]
    }
  | {
      type: 'turn.started'
      prompt: string
      blocks?: StoredContentBlock[]
    }
  | {
      type: 'steer.submitted'
      text: string
      blocks?: StoredContentBlock[]
    }
  | {
      type: 'steer.applied'
      outcome: SteerOutcome
      reason?: string | null
    }
  | { type: 'message.delta'; text: string }
  | { type: 'thought.delta'; text: string }
  | { type: 'message'; text: string }
  | {
      type: 'tool.started'
      id: string
      title: string
      kind?: string | null
      input?: unknown
      locations?: string[]
    }
  | {
      type: 'tool.updated'
      id: string
      title?: string | null
      kind?: string | null
      input?: unknown
      locations?: string[]
    }
  | {
      type: 'tool.finished'
      id: string
      status: string
      title?: string | null
      output?: string | null
    }
  | { type: 'plan'; entries: PlanEntry[] }
  | {
      type: 'permission.requested'
      request_id: string
      title: string
      tool_call_id?: string | null
      kind?: string | null
      raw_input?: unknown
      options: SchedulerPermissionOption[]
    }
  | {
      type: 'permission.answered'
      request_id: string
      option_id?: string | null
      allow: boolean
      by: string
    }
  | {
      type: 'elicitation.pending'
      request_id: string
      title: string
      description?: string | null
      fields: SchedulerElicitationField[]
      expires_at: string
    }
  | {
      type: 'elicitation.resolved'
      request_id: string
      status: ElicitationStatus
      reason?: string | null
    }
  | ({ type: 'usage' } & Usage)
  | { type: 'config.changed'; option: string; value: string }
  | { type: 'options.updated'; options: OptionDescriptor[] }
  | { type: 'turn.finished'; stop_reason: StopReason; usage?: Usage }
  | { type: 'turn.failed'; error: string; retryable?: boolean }
  | { type: 'session.notice'; text: string }
  | { type: 'session.stopped'; reason: string }
  | { type: 'session.error'; error: string }

export type SchedulerEvent = {
  v: number
  seq: number
  ts: string
  session_id: string
  turn?: number | null
  raw?: unknown
} & EventBody

export type ProgressSnapshot = {
  state: SessionState
  last_seq: number
  current_turn?: number | null
  assistant_chars: number
  assistant_text_preview: string
  active_tools: ActiveTool[]
  plan: PlanEntry[]
  pending_permissions: PendingPermissionInfo[]
  pending_elicitation?: PendingElicitationInfo | null
  options?: OptionDescriptor[]
  usage: Usage
  last_error?: string | null
}

export type SessionRecord = {
  id: string
  plugin_id: string
  cwd: string
  state: SessionState
  options: Record<string, unknown>
  permission_policy: PermissionPolicy
  idle_ttl_secs: number
  external_session_id?: string | null
  pid?: number | null
  current_turn?: number | null
  last_seq: number
  resume_count?: number
  last_error?: string | null
  created_at: string
  updated_at: string
  last_activity_at: string
}

export type SessionDetail = {
  record: SessionRecord
  snapshot: ProgressSnapshot
  queued_prompts: number
}

export type CreateSessionParams = {
  plugin_id: string
  cwd: string
  options?: Record<string, unknown>
  permission_policy?: PermissionPolicy
  idle_ttl_secs?: number
  env?: Record<string, string>
}

export type ResumeSessionParams = {
  options?: Record<string, unknown>
  permission_policy?: PermissionPolicy
  idle_ttl_secs?: number
  env?: Record<string, string>
}

export type UpdateSessionParams = {
  options?: Record<string, unknown>
  permission_policy?: PermissionPolicy
}

export type SendPromptParams = {
  text?: string
  blocks?: PromptInputBlock[]
  queue?: boolean
}

export type PromptEnqueueResult = {
  turn: number
  queued: boolean
  position: number
}

export type SteerParams = {
  text?: string
  blocks?: PromptInputBlock[]
}

export type SteerResult = {
  turn: number
  outcome: SteerOutcome
  reason?: string | null
}

export type AnswerPermissionParams = {
  decision?: 'allow' | 'deny'
  allow?: boolean
  option_id?: string
  reason?: string
}

export type AnswerPermissionResponse = {
  answered: boolean
  request_id: string
}

export type AnswerElicitationResponse = {
  answered: boolean
  request_id: string
  status: ElicitationStatus
}

export type CancelSessionResponse = {
  cancelled: boolean
}

export type DeleteSessionResponse = {
  stopped: boolean
  purged: boolean
}

export type SessionsResponse = {
  sessions: SessionDetail[]
}

export type EventsResponse = {
  events: SchedulerEvent[]
}

// 插件宿主与生命周期类型（对齐 src/plugin/manifest.rs、host.rs、lifecycle.rs、store_index.rs）

export type PluginCapabilities = {
  resume: boolean
  multimodalImage: boolean
  steering: boolean
  elicitation: boolean
  configOptions: boolean
  commands: boolean
  plan: boolean
  usage: boolean
}

export type StartPolicy = 'boot' | 'lazy'
export type RestartPolicy = 'on-failure' | 'never'

export type HostingSpec = {
  resident: boolean
  start: StartPolicy
  restart: RestartPolicy
  stopTimeoutMs: number
}

export type BinarySpec = {
  os: string
  arch: string
  path: string
}

export type UpstreamCompatibilitySpec = {
  target: string
  protocol: string
  verifiedVersion: string
  testedRange: string
  policy: string
}

export type PluginManifest = {
  protocolVersion: number
  id: string
  name: string
  description: string
  version: string
  schedulerCompatibility: string
  hosting: HostingSpec
  binaries: BinarySpec[]
  capabilities: PluginCapabilities
  upstreamCompatibility?: UpstreamCompatibilitySpec | null
  configSchema?: Record<string, unknown> | null
}

export type PluginCurrentRecord = {
  pluginId: string
  version: string
  source: string
  sha256?: string | null
  installedAt: string
  updatedAt: string
}

export type PluginHealth =
  | { status: 'ready' }
  | { status: 'disabled' }
  | { status: 'unavailable'; reason: string }

export type PluginSummary = {
  id: string
  name: string
  description: string
  version: string
  enabled: boolean
  running: boolean
  pid?: number | null
  health: PluginHealth
  capabilities: PluginCapabilities
  upstream_compatibility?: UpstreamCompatibilitySpec | null
  hosting?: HostingSpec | null
  source?: string | null
  installed_at?: string | null
  updated_at?: string | null
  options: OptionDescriptor[]
  user_config: Record<string, unknown>
  /** 未来服务端扩展或导入响应缓存的 JSON Schema 与默认配置（可选）。 */
  config_schema?: Record<string, unknown> | null
  default_config?: Record<string, unknown>
}

export type InstallStage =
  | 'idle'
  | 'downloading'
  | 'preparing'
  | 'draining'
  | 'probing'
  | 'migrating'
  | 'switching'
  | 'refreshing'
  | 'completed'
  | 'cancelled'
  | 'failed'

export type InstallStateSnapshot = {
  pluginId: string
  operationId: string
  action: string
  targetVersion?: string | null
  stage: InstallStage
  cancellable: boolean
  startedAt: string
  updatedAt: string
  error?: string | null
}

export type InstallResultDto = {
  plugin_id: string
  version: string
  previous_version?: string | null
  current: PluginCurrentRecord
  manifest: PluginManifest
  state: InstallStateSnapshot
}

export type PluginInstallResponse = {
  result: InstallResultDto
  plugin: PluginSummary
}

export type InstallStateResponse = {
  install_state: InstallStateSnapshot
}

export type DeletePluginResponse = {
  removed: boolean
  plugin_id: string
  purged_data: boolean
}

export type PluginsListResponse = {
  plugins: PluginSummary[]
}

export type PluginResponse = {
  plugin: PluginSummary
}

export type PluginDetailResponse = {
  plugin: PluginSummary
  options: OptionDescriptor[]
}

export type StoreArtifact = {
  os: string
  arch: string
  url: string
  sha256: string
  sizeBytes: number
}

export type StorePluginVersion = {
  version: string
  publishedAt: string
  schedulerCompatibility: string
  protocolVersion: number
  capabilities: PluginCapabilities
  upstreamCompatibility?: UpstreamCompatibilitySpec | null
  artifacts: StoreArtifact[]
}

export type StorePluginEntry = {
  id: string
  name: string
  description: string
  homepage?: string | null
  versions: StorePluginVersion[]
}

export type StoreCatalog = {
  schemaVersion: number
  updatedAt: string
  plugins: StorePluginEntry[]
}

export type EnrichedStorePlugin = StorePluginEntry & {
  installed_version?: string | null
  update_available: boolean
  compatible_latest_version?: string | null
}

export type StorePluginsResponse = {
  catalog: StoreCatalog
  plugins: EnrichedStorePlugin[]
}

export type ManagedProcessKind = 'shared' | 'session'

export type ManagedProcessSummary = {
  process_id: string
  kind: ManagedProcessKind
  pid?: number | null
  memory_bytes?: number | null
  child_process_count?: number | null
  command: string
  cwd?: string | null
  session_ids: string[]
  started_at: string
}

export type PluginProcessGroup = {
  plugin_id: string
  plugin_name: string
  running: boolean
  host_pid?: number | null
  host_memory_bytes?: number | null
  host_started_at?: string | null
  processes: ManagedProcessSummary[]
}

export type ProcessListResponse = {
  plugins: PluginProcessGroup[]
  total_host_processes: number
  total_agent_processes: number
  total_memory_bytes: number
}

export type StopPluginHostResponse = {
  stopped: boolean
  plugin_id: string
  closed_session_ids: string[]
}

export type StopManagedProcessResponse = {
  stopped: boolean
  plugin_id: string
  process_id: string
}

// 视窗本地持久化偏好（存于 Go 侧车 settings.json 的 desks 可选字段）
export type DeskSpaceCollection = {
  activeDeskId: string
  spaces: DeckDeskSpaces
}

export type PersistedDesksState = {
  activeDeskId: string
  spaces: DeckDeskSpaces
  workflowSpaces: DeskSpaceCollection
  sidebarOpen: boolean
  sidebarWidth: number
  settingsNavOrder: string[]
}

export * from './workflowTypes'
