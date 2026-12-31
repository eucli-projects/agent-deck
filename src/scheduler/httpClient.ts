// eucli-agent-scheduler 纯 HTTP 适配客户端：
// 1. 统一以 Authorization: Bearer <key> 请求头传递访问密钥，绝不写入 URL 查询串；
// 2. 按等待性质区分短探活 / 常规控制 / 包传输三类命名超时预算，通过受控调度原语联动 AbortController；
// 3. 精确解析服务端结构化错误信封 { error: { code, message } }，快速失败不吞错。

import { scheduleTimeoutTask } from '../ui/scheduling/frameBudget'
import type {
  AnswerElicitationResponse,
  AnswerPermissionParams,
  AnswerPermissionResponse,
  ApiKeyDetailResponse,
  ApiKeyListResponse,
  CancelSessionResponse,
  CancelWorkflowRunResponse,
  CreateApiKeyParams,
  CreateApiKeyResponse,
  CreateSessionParams,
  DeletePluginResponse,
  DeleteSessionResponse,
  DeleteWorkflowResponse,
  ElicitationSubmission,
  EventsResponse,
  HealthResponse,
  InstallStateResponse,
  PatchWorkflowRequest,
  PluginDetailResponse,
  PluginInstallResponse,
  PluginResponse,
  PluginsListResponse,
  ProcessListResponse,
  PromptEnqueueResult,
  ResumeSessionParams,
  RevokeApiKeyResponse,
  SchedulerErrorEnvelope,
  SendPromptParams,
  SessionDetail,
  SessionState,
  SessionsResponse,
  SteerParams,
  SteerResult,
  StopManagedProcessResponse,
  StopPluginHostResponse,
  StorePluginsResponse,
  UpdateSessionParams,
  WorkflowInput,
  WorkflowResponse,
  WorkflowRunDetail,
  WorkflowRunsListResponse,
  WorkflowsListResponse,
  WorkflowValidationReport,
} from './types'

export const SCHEDULER_HEALTH_TIMEOUT_MS = 8_000
export const SCHEDULER_CONTROL_TIMEOUT_MS = 30_000
export const SCHEDULER_TRANSFER_TIMEOUT_MS = 180_000

export type SchedulerTimeouts = {
  healthMs?: number
  controlMs?: number
  transferMs?: number
}

export type SchedulerHttpClientOptions = {
  baseUrl: string
  apiKey: string
  fetchImpl?: typeof fetch
  timeouts?: SchedulerTimeouts
  now?: () => number
}

export class SchedulerApiError extends Error {
  readonly status: number
  readonly code: string
  readonly rawMessage: string
  readonly errors?: readonly unknown[]

  constructor(args: { status: number; code: string; message: string; errors?: readonly unknown[] }) {
    super(args.message)
    this.name = 'SchedulerApiError'
    this.status = args.status
    this.code = args.code
    this.rawMessage = args.message
    this.errors = args.errors
  }
}

export function normalizeSchedulerUrl(raw: string): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '')
  if (!trimmed) {
    throw new SchedulerApiError({
      status: 0,
      code: 'invalid_url',
      message: '调度服务端地址不能为空',
    })
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new SchedulerApiError({
      status: 0,
      code: 'invalid_url',
      message: `调度服务端地址格式无效：${trimmed}`,
    })
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SchedulerApiError({
      status: 0,
      code: 'invalid_url',
      message: `仅支持 http:// 或 https:// 协议：${trimmed}`,
    })
  }
  return trimmed
}

function defaultNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

function createTimedAbortScope(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): { signal: AbortSignal; wasTimedOut: () => boolean; dispose: () => void } {
  const controller = new AbortController()
  let timedOut = false

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason)
  }
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason)
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  const timer =
    timeoutMs > 0
      ? scheduleTimeoutTask(() => {
          timedOut = true
          controller.abort(new Error('scheduler request timeout'))
        }, timeoutMs)
      : null

  return {
    signal: controller.signal,
    wasTimedOut: () => timedOut,
    dispose: () => {
      timer?.cancel()
      externalSignal?.removeEventListener('abort', onExternalAbort)
    },
  }
}

function extractErrorEnvelope(
  payload: unknown,
): { code: string; message: string; errors?: unknown[] } | null {
  if (!payload || typeof payload !== 'object') return null
  const env = payload as Partial<SchedulerErrorEnvelope>
  if (!env.error || typeof env.error !== 'object') return null
  const code = typeof env.error.code === 'string' && env.error.code.trim() ? env.error.code.trim() : ''
  const message =
    typeof env.error.message === 'string' && env.error.message.trim() ? env.error.message.trim() : ''
  if (!code && !message) return null
  const errors = Array.isArray(env.error.errors) ? env.error.errors : undefined
  return { code: code || 'http_error', message: message || code, errors }
}

async function parseErrorResponse(response: Response): Promise<SchedulerApiError> {
  let bodyText = ''
  try {
    bodyText = await response.text()
  } catch {
    bodyText = ''
  }

  if (bodyText.trim()) {
    try {
      const parsed: unknown = JSON.parse(bodyText)
      const envelope = extractErrorEnvelope(parsed)
      if (envelope) {
        return new SchedulerApiError({
          status: response.status,
          code: envelope.code,
          message: envelope.message,
          errors: envelope.errors,
        })
      }
    } catch {
      // 非 JSON 错误体直接回退到文本摘要
    }
  }

  const summary = bodyText.trim() || response.statusText || `HTTP ${response.status}`
  return new SchedulerApiError({
    status: response.status,
    code: response.status === 401 ? 'unauthorized' : 'http_error',
    message: `请求失败（HTTP ${response.status}）：${summary}`,
  })
}

function classifyTransportError(error: unknown, timedOut: boolean, timeoutMs: number): SchedulerApiError {
  if (error instanceof SchedulerApiError) return error
  if (timedOut) {
    return new SchedulerApiError({
      status: 0,
      code: 'timeout',
      message: `请求超时（>${Math.round(timeoutMs / 1000)}s），请检查调度服务端状态`,
    })
  }
  const errName = (error as { name?: string })?.name
  if (errName === 'AbortError') {
    return new SchedulerApiError({
      status: 0,
      code: 'aborted',
      message: '请求已取消',
    })
  }
  const msg = String((error as { message?: string })?.message || error || '网络请求失败')
  return new SchedulerApiError({
    status: 0,
    code: 'network_error',
    message: msg,
  })
}

function buildAuthHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) }
  const trimmedKey = apiKey.trim()
  if (trimmedKey) {
    headers.Authorization = `Bearer ${trimmedKey}`
  }
  return headers
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value)
}

export type HealthProbeResult = {
  health: HealthResponse
  latencyMs: number
}

export type SchedulerHttpClient = {
  readonly baseUrl: string
  health: (signal?: AbortSignal) => Promise<HealthProbeResult>
  listPlugins: (signal?: AbortSignal) => Promise<PluginsListResponse>
  getPlugin: (
    pluginId: string,
    options?: { probeOptions?: boolean; cwd?: string },
    signal?: AbortSignal,
  ) => Promise<PluginDetailResponse>
  enablePlugin: (pluginId: string, signal?: AbortSignal) => Promise<PluginResponse>
  disablePlugin: (pluginId: string, signal?: AbortSignal) => Promise<PluginResponse>
  updatePluginConfig: (
    pluginId: string,
    config: Record<string, unknown>,
    signal?: AbortSignal,
  ) => Promise<PluginResponse>
  importPluginZip: (bytes: Uint8Array | ArrayBuffer, signal?: AbortSignal) => Promise<PluginInstallResponse>
  installPlugin: (pluginId: string, version?: string, signal?: AbortSignal) => Promise<PluginInstallResponse>
  updatePlugin: (pluginId: string, version?: string, signal?: AbortSignal) => Promise<PluginInstallResponse>
  cancelPluginOperation: (pluginId: string, signal?: AbortSignal) => Promise<InstallStateResponse>
  getPluginInstallState: (pluginId: string, signal?: AbortSignal) => Promise<InstallStateResponse>
  uninstallPlugin: (
    pluginId: string,
    options?: { purgeData?: boolean },
    signal?: AbortSignal,
  ) => Promise<DeletePluginResponse>
  listStorePlugins: (signal?: AbortSignal) => Promise<StorePluginsResponse>
  createSession: (params: CreateSessionParams, signal?: AbortSignal) => Promise<SessionDetail>
  listSessions: (state?: SessionState, signal?: AbortSignal) => Promise<SessionsResponse>
  getSession: (sessionId: string, signal?: AbortSignal) => Promise<SessionDetail>
  updateSession: (
    sessionId: string,
    params: UpdateSessionParams,
    signal?: AbortSignal,
  ) => Promise<SessionDetail>
  deleteSession: (
    sessionId: string,
    options?: { purge?: boolean },
    signal?: AbortSignal,
  ) => Promise<DeleteSessionResponse>
  resumeSession: (
    sessionId: string,
    params?: ResumeSessionParams,
    signal?: AbortSignal,
  ) => Promise<SessionDetail>
  sendPrompt: (
    sessionId: string,
    params: SendPromptParams,
    signal?: AbortSignal,
  ) => Promise<PromptEnqueueResult>
  steerSession: (sessionId: string, params: SteerParams, signal?: AbortSignal) => Promise<SteerResult>
  cancelSession: (sessionId: string, signal?: AbortSignal) => Promise<CancelSessionResponse>
  answerPermission: (
    sessionId: string,
    requestId: string,
    params: AnswerPermissionParams,
    signal?: AbortSignal,
  ) => Promise<AnswerPermissionResponse>
  answerElicitation: (
    sessionId: string,
    requestId: string,
    submission: ElicitationSubmission,
    signal?: AbortSignal,
  ) => Promise<AnswerElicitationResponse>
  listEvents: (
    sessionId: string,
    options?: { afterSeq?: number; limit?: number; includeRaw?: boolean },
    signal?: AbortSignal,
  ) => Promise<EventsResponse>
  listKeys: (signal?: AbortSignal) => Promise<ApiKeyListResponse>
  createKey: (params: CreateApiKeyParams, signal?: AbortSignal) => Promise<CreateApiKeyResponse>
  getKey: (keyId: string, signal?: AbortSignal) => Promise<ApiKeyDetailResponse>
  revokeKey: (keyId: string, signal?: AbortSignal) => Promise<RevokeApiKeyResponse>
  listWorkflows: (signal?: AbortSignal) => Promise<WorkflowsListResponse>
  getWorkflow: (workflowId: string, signal?: AbortSignal) => Promise<WorkflowResponse>
  createWorkflow: (input: WorkflowInput, signal?: AbortSignal) => Promise<WorkflowResponse>
  replaceWorkflow: (
    workflowId: string,
    input: WorkflowInput,
    signal?: AbortSignal,
  ) => Promise<WorkflowResponse>
  patchWorkflow: (
    workflowId: string,
    patch: PatchWorkflowRequest,
    signal?: AbortSignal,
  ) => Promise<WorkflowResponse>
  deleteWorkflow: (workflowId: string, signal?: AbortSignal) => Promise<DeleteWorkflowResponse>
  validateWorkflow: (workflowId: string, signal?: AbortSignal) => Promise<WorkflowValidationReport>
  startWorkflowRun: (workflowId: string, signal?: AbortSignal) => Promise<WorkflowRunDetail>
  listWorkflowRuns: (workflowId: string, signal?: AbortSignal) => Promise<WorkflowRunsListResponse>
  getWorkflowRun: (runId: string, signal?: AbortSignal) => Promise<WorkflowRunDetail>
  cancelWorkflowRun: (runId: string, signal?: AbortSignal) => Promise<CancelWorkflowRunResponse>
  listProcesses: (signal?: AbortSignal) => Promise<ProcessListResponse>
  stopPluginHost: (pluginId: string, signal?: AbortSignal) => Promise<StopPluginHostResponse>
  stopManagedProcess: (
    pluginId: string,
    processId: string,
    signal?: AbortSignal,
  ) => Promise<StopManagedProcessResponse>
}

export function createSchedulerHttpClient(options: SchedulerHttpClientOptions): SchedulerHttpClient {
  const baseUrl = normalizeSchedulerUrl(options.baseUrl)
  const apiKey = String(options.apiKey || '')
  const fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const now = options.now ?? defaultNow
  const healthTimeoutMs = options.timeouts?.healthMs ?? SCHEDULER_HEALTH_TIMEOUT_MS
  const controlTimeoutMs = options.timeouts?.controlMs ?? SCHEDULER_CONTROL_TIMEOUT_MS
  const transferTimeoutMs = options.timeouts?.transferMs ?? SCHEDULER_TRANSFER_TIMEOUT_MS

  async function requestJson<T>(args: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
    path: string
    authenticated?: boolean
    jsonBody?: unknown
    binaryBody?: Uint8Array | ArrayBuffer
    contentType?: string
    timeoutMs: number
    signal?: AbortSignal
  }): Promise<T> {
    const scope = createTimedAbortScope(args.timeoutMs, args.signal)
    const extraHeaders: Record<string, string> = { Accept: 'application/json' }
    let body: BodyInit | undefined

    if (args.binaryBody !== undefined) {
      extraHeaders['Content-Type'] = args.contentType ?? 'application/zip'
      const bytes =
        args.binaryBody instanceof Uint8Array ? args.binaryBody : new Uint8Array(args.binaryBody)
      body = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer])
    } else if (args.jsonBody !== undefined) {
      extraHeaders['Content-Type'] = 'application/json'
      body = JSON.stringify(args.jsonBody)
    }

    const headers = args.authenticated === false ? extraHeaders : buildAuthHeaders(apiKey, extraHeaders)

    try {
      const response = await fetchFn(`${baseUrl}${args.path}`, {
        method: args.method,
        headers,
        body,
        cache: 'no-store',
        signal: scope.signal,
      })
      if (!response.ok) {
        throw await parseErrorResponse(response)
      }
      return (await response.json()) as T
    } catch (error) {
      throw classifyTransportError(error, scope.wasTimedOut(), args.timeoutMs)
    } finally {
      scope.dispose()
    }
  }

  return {
    baseUrl,

    async health(signal) {
      const start = now()
      const health = await requestJson<HealthResponse>({
        method: 'GET',
        path: '/health',
        authenticated: false,
        timeoutMs: healthTimeoutMs,
        signal,
      })
      return { health, latencyMs: Math.max(0, Math.round(now() - start)) }
    },

    listPlugins(signal) {
      return requestJson<PluginsListResponse>({
        method: 'GET',
        path: '/v1/plugins',
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    getPlugin(pluginId, opts, signal) {
      const params = new URLSearchParams()
      if (opts?.probeOptions) params.set('probe_options', 'true')
      if (opts?.cwd) params.set('cwd', opts.cwd)
      const qs = params.toString()
      return requestJson<PluginDetailResponse>({
        method: 'GET',
        path: `/v1/plugins/${encodeSegment(pluginId)}${qs ? `?${qs}` : ''}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    enablePlugin(pluginId, signal) {
      return requestJson<PluginResponse>({
        method: 'PUT',
        path: `/v1/plugins/${encodeSegment(pluginId)}/enable`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    disablePlugin(pluginId, signal) {
      return requestJson<PluginResponse>({
        method: 'PUT',
        path: `/v1/plugins/${encodeSegment(pluginId)}/disable`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    updatePluginConfig(pluginId, config, signal) {
      return requestJson<PluginResponse>({
        method: 'PUT',
        path: `/v1/plugins/${encodeSegment(pluginId)}/config`,
        jsonBody: { config },
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    importPluginZip(bytes, signal) {
      return requestJson<PluginInstallResponse>({
        method: 'POST',
        path: '/v1/plugins/import',
        binaryBody: bytes,
        contentType: 'application/zip',
        timeoutMs: transferTimeoutMs,
        signal,
      })
    },

    installPlugin(pluginId, version, signal) {
      return requestJson<PluginInstallResponse>({
        method: 'POST',
        path: `/v1/plugins/${encodeSegment(pluginId)}/install`,
        jsonBody: version ? { version } : {},
        timeoutMs: transferTimeoutMs,
        signal,
      })
    },

    updatePlugin(pluginId, version, signal) {
      return requestJson<PluginInstallResponse>({
        method: 'POST',
        path: `/v1/plugins/${encodeSegment(pluginId)}/update`,
        jsonBody: version ? { version } : {},
        timeoutMs: transferTimeoutMs,
        signal,
      })
    },

    cancelPluginOperation(pluginId, signal) {
      return requestJson<InstallStateResponse>({
        method: 'POST',
        path: `/v1/plugins/${encodeSegment(pluginId)}/cancel`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    getPluginInstallState(pluginId, signal) {
      return requestJson<InstallStateResponse>({
        method: 'GET',
        path: `/v1/plugins/${encodeSegment(pluginId)}/install-state`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    uninstallPlugin(pluginId, opts, signal) {
      const qs = opts?.purgeData ? '?purge_data=true' : ''
      return requestJson<DeletePluginResponse>({
        method: 'DELETE',
        path: `/v1/plugins/${encodeSegment(pluginId)}${qs}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    listStorePlugins(signal) {
      return requestJson<StorePluginsResponse>({
        method: 'GET',
        path: '/v1/store/plugins',
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    createSession(params, signal) {
      return requestJson<SessionDetail>({
        method: 'POST',
        path: '/v1/sessions',
        jsonBody: params,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    listSessions(state, signal) {
      const qs = state ? `?state=${encodeURIComponent(state)}` : ''
      return requestJson<SessionsResponse>({
        method: 'GET',
        path: `/v1/sessions${qs}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    getSession(sessionId, signal) {
      return requestJson<SessionDetail>({
        method: 'GET',
        path: `/v1/sessions/${encodeSegment(sessionId)}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    updateSession(sessionId, params, signal) {
      return requestJson<SessionDetail>({
        method: 'PATCH',
        path: `/v1/sessions/${encodeSegment(sessionId)}`,
        jsonBody: params,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    deleteSession(sessionId, opts, signal) {
      const qs = opts?.purge ? '?purge=true' : ''
      return requestJson<DeleteSessionResponse>({
        method: 'DELETE',
        path: `/v1/sessions/${encodeSegment(sessionId)}${qs}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    resumeSession(sessionId, params, signal) {
      return requestJson<SessionDetail>({
        method: 'POST',
        path: `/v1/sessions/${encodeSegment(sessionId)}/resume`,
        jsonBody: params ?? {},
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    sendPrompt(sessionId, params, signal) {
      return requestJson<PromptEnqueueResult>({
        method: 'POST',
        path: `/v1/sessions/${encodeSegment(sessionId)}/prompts`,
        jsonBody: params,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    steerSession(sessionId, params, signal) {
      return requestJson<SteerResult>({
        method: 'POST',
        path: `/v1/sessions/${encodeSegment(sessionId)}/steer`,
        jsonBody: params,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    cancelSession(sessionId, signal) {
      return requestJson<CancelSessionResponse>({
        method: 'POST',
        path: `/v1/sessions/${encodeSegment(sessionId)}/cancel`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    answerPermission(sessionId, requestId, params, signal) {
      return requestJson<AnswerPermissionResponse>({
        method: 'POST',
        path: `/v1/sessions/${encodeSegment(sessionId)}/permissions/${encodeSegment(requestId)}`,
        jsonBody: params,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    answerElicitation(sessionId, requestId, submission, signal) {
      return requestJson<AnswerElicitationResponse>({
        method: 'POST',
        path: `/v1/sessions/${encodeSegment(sessionId)}/elicitations/${encodeSegment(requestId)}`,
        jsonBody: submission,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    listEvents(sessionId, opts, signal) {
      const params = new URLSearchParams()
      if (opts?.afterSeq && opts.afterSeq > 0) params.set('after_seq', String(opts.afterSeq))
      if (opts?.limit && opts.limit > 0) params.set('limit', String(opts.limit))
      if (opts?.includeRaw) params.set('include_raw', 'true')
      const qs = params.toString()
      return requestJson<EventsResponse>({
        method: 'GET',
        path: `/v1/sessions/${encodeSegment(sessionId)}/events${qs ? `?${qs}` : ''}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    listKeys(signal) {
      return requestJson<ApiKeyListResponse>({
        method: 'GET',
        path: '/v1/keys',
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    createKey(params, signal) {
      return requestJson<CreateApiKeyResponse>({
        method: 'POST',
        path: '/v1/keys',
        jsonBody: params,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    getKey(keyId, signal) {
      return requestJson<ApiKeyDetailResponse>({
        method: 'GET',
        path: `/v1/keys/${encodeSegment(keyId)}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    revokeKey(keyId, signal) {
      return requestJson<RevokeApiKeyResponse>({
        method: 'DELETE',
        path: `/v1/keys/${encodeSegment(keyId)}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    listWorkflows(signal) {
      return requestJson<WorkflowsListResponse>({
        method: 'GET',
        path: '/v1/workflows',
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    getWorkflow(workflowId, signal) {
      return requestJson<WorkflowResponse>({
        method: 'GET',
        path: `/v1/workflows/${encodeSegment(workflowId)}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    createWorkflow(input, signal) {
      return requestJson<WorkflowResponse>({
        method: 'POST',
        path: '/v1/workflows',
        jsonBody: input,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    replaceWorkflow(workflowId, input, signal) {
      return requestJson<WorkflowResponse>({
        method: 'PUT',
        path: `/v1/workflows/${encodeSegment(workflowId)}`,
        jsonBody: input,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    patchWorkflow(workflowId, patch, signal) {
      return requestJson<WorkflowResponse>({
        method: 'PATCH',
        path: `/v1/workflows/${encodeSegment(workflowId)}`,
        jsonBody: patch,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    deleteWorkflow(workflowId, signal) {
      return requestJson<DeleteWorkflowResponse>({
        method: 'DELETE',
        path: `/v1/workflows/${encodeSegment(workflowId)}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    validateWorkflow(workflowId, signal) {
      return requestJson<WorkflowValidationReport>({
        method: 'POST',
        path: `/v1/workflows/${encodeSegment(workflowId)}/validate`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    startWorkflowRun(workflowId, signal) {
      return requestJson<WorkflowRunDetail>({
        method: 'POST',
        path: `/v1/workflows/${encodeSegment(workflowId)}/runs`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    listWorkflowRuns(workflowId, signal) {
      return requestJson<WorkflowRunsListResponse>({
        method: 'GET',
        path: `/v1/workflows/${encodeSegment(workflowId)}/runs`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    getWorkflowRun(runId, signal) {
      return requestJson<WorkflowRunDetail>({
        method: 'GET',
        path: `/v1/workflow-runs/${encodeSegment(runId)}`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    cancelWorkflowRun(runId, signal) {
      return requestJson<CancelWorkflowRunResponse>({
        method: 'POST',
        path: `/v1/workflow-runs/${encodeSegment(runId)}/cancel`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    listProcesses(signal) {
      return requestJson<ProcessListResponse>({
        method: 'GET',
        path: '/v1/processes',
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    stopPluginHost(pluginId, signal) {
      return requestJson<StopPluginHostResponse>({
        method: 'POST',
        path: `/v1/plugins/${encodeSegment(pluginId)}/stop`,
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },

    stopManagedProcess(pluginId, processId, signal) {
      return requestJson<StopManagedProcessResponse>({
        method: 'POST',
        path: `/v1/plugins/${encodeSegment(pluginId)}/processes/stop`,
        jsonBody: { process_id: processId },
        timeoutMs: controlTimeoutMs,
        signal,
      })
    },
  }
}
