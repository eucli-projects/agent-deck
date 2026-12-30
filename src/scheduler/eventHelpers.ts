// 事件归约器的共享类型与纯消息/块构造原语，供 eventReducer 复用。

import type {
  ChatMessageBlock,
  ChatMessageView,
  ChatToolCallStatus,
  ChatToolCallView,
  ElicitationAnswerValue,
  ElicitationField,
  ElicitationRequestView,
  PermissionRequestView,
} from '../ui/chat/types'
import type { DeskNoticeDotKind } from '../ui/desk/types'
import { formatDurationMs } from '../ui/utils/time'
import type {
  ActiveTool,
  PendingElicitationInfo,
  PendingPermissionInfo,
  ProgressSnapshot,
  SchedulerElicitationField,
  SchedulerEvent,
  SessionDetail,
  SessionRecord,
  SessionState,
  StopReason,
  StoredContentBlock,
  Usage,
} from './types'

export type SessionTimelineState = {
  sessionId: string
  record: SessionRecord
  snapshot: ProgressSnapshot
  queuedPrompts: number
  historyLoaded: boolean
  lastSeq: number
  messages: ChatMessageView[]
  sawDeltaInTurn: boolean
  reasoningStartedAtMs: Record<string, number>
  toolStartedAtMs: Record<string, number>
  submittedElicitationAnswers: Record<string, Record<string, ElicitationAnswerValue>>
  userTurnMessageIds: Record<string, string>
  activeAssistantMessageId: string | null
  lastSteerMessageId: string | null
}

const RUNNING_STATES = new Set<SessionState>([
  'starting',
  'running',
  'waiting_permission',
  'waiting_input',
  'stopping',
])

const STOP_REASON_LABELS: Record<StopReason, string> = {
  end_turn: '',
  max_tokens: '达到最大长度',
  max_turn_requests: '达到回合请求上限',
  refusal: '模型拒答',
  cancelled: '已中止',
}

export function isSessionRunning(state: SessionState): boolean {
  return RUNNING_STATES.has(state)
}

export function isSessionTerminal(state: SessionState): boolean {
  return state === 'stopped' || state === 'error'
}

export function deriveSessionNoticeDot(
  timeline: Pick<SessionTimelineState, 'snapshot'>,
  unreadCompleted: boolean,
): DeskNoticeDotKind | '' {
  const { snapshot } = timeline
  if (
    snapshot.state === 'waiting_permission' ||
    snapshot.state === 'waiting_input' ||
    snapshot.pending_permissions.length > 0 ||
    snapshot.pending_elicitation != null
  ) {
    return 'waiting_confirmation'
  }
  if (snapshot.state === 'error' || Boolean(snapshot.last_error)) {
    return 'error'
  }
  return unreadCompleted ? 'completed' : ''
}

export function parseIsoMs(ts: string): number {
  const parsed = Date.parse(ts)
  return Number.isFinite(parsed) ? parsed : Date.now()
}

export function formatClockTime(ms: number): string {
  const date = new Date(Number.isFinite(ms) ? ms : Date.now())
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export function formatIsoClock(ts: string): string {
  return formatClockTime(parseIsoMs(ts))
}

export function mergeUsage(base: Usage, next?: Usage): Usage {
  if (!next) return base
  return {
    input_tokens: next.input_tokens ?? base.input_tokens,
    output_tokens: next.output_tokens ?? base.output_tokens,
    cached_input_tokens: next.cached_input_tokens ?? base.cached_input_tokens,
    total_tokens: next.total_tokens ?? base.total_tokens,
    context_used: next.context_used ?? base.context_used,
    context_size: next.context_size ?? base.context_size,
    cost_usd: next.cost_usd ?? base.cost_usd,
  }
}

export function formatContextUsageLabel(usage: Usage): string {
  if (typeof usage.context_used === 'number' && typeof usage.context_size === 'number' && usage.context_size > 0) {
    const pct = Math.min(100, Math.round((usage.context_used / usage.context_size) * 100))
    return `上下文 ${pct}%`
  }
  return ''
}

export function formatUsageSummary(usage: Usage, stopReason?: StopReason): string {
  const parts: string[] = []
  if (typeof usage.input_tokens === 'number' || typeof usage.output_tokens === 'number') {
    parts.push(`输入 ${usage.input_tokens ?? 0} · 输出 ${usage.output_tokens ?? 0}`)
  } else if (typeof usage.total_tokens === 'number') {
    parts.push(`共 ${usage.total_tokens} tokens`)
  }
  if (typeof usage.context_used === 'number' && typeof usage.context_size === 'number' && usage.context_size > 0) {
    const pct = Math.min(100, Math.round((usage.context_used / usage.context_size) * 100))
    parts.push(`上下文 ${pct}%`)
  }
  if (typeof usage.cost_usd === 'number' && usage.cost_usd > 0) {
    parts.push(`$${usage.cost_usd.toFixed(4)}`)
  }
  if (stopReason && STOP_REASON_LABELS[stopReason]) {
    parts.push(STOP_REASON_LABELS[stopReason])
  }
  return parts.join(' · ')
}

export function normalizeToolStatus(raw: string): ChatToolCallStatus {
  const lower = String(raw || '').trim().toLowerCase()
  if (lower === 'ok' || lower === 'success' || lower === 'completed' || lower === 'done') return 'completed'
  if (lower === 'denied' || lower === 'rejected') return 'denied'
  if (lower === 'cancelled' || lower === 'canceled') return 'cancelled'
  if (lower === 'running' || lower === 'in_progress') return 'running'
  if (lower === 'pending') return 'pending'
  return 'error'
}

function normalizeElicitationDefault(
  kind: SchedulerElicitationField['kind'],
  raw: unknown,
): ElicitationAnswerValue | undefined {
  if (raw === undefined || raw === null) return undefined
  if (kind === 'boolean') return typeof raw === 'boolean' ? raw : undefined
  if (kind === 'number') return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined
  if (kind === 'multi_select') return Array.isArray(raw) ? raw.map(String) : undefined
  return typeof raw === 'string' ? raw : String(raw)
}

export function mapPendingPermission(info: PendingPermissionInfo): PermissionRequestView {
  return {
    requestId: info.request_id,
    toolCallId: info.tool_call_id ?? undefined,
    title: info.title,
    kind: info.kind ?? undefined,
    rawInput: info.raw_input,
    options: info.options.map((opt) => ({ id: opt.id, name: opt.name, kind: opt.kind })),
    status: 'pending',
  }
}

export function mapPendingElicitation(
  info: PendingElicitationInfo,
  submittedAnswers?: Record<string, ElicitationAnswerValue>,
): ElicitationRequestView {
  const fields: ElicitationField[] = info.fields.map((field) => ({
    id: field.id,
    label: field.label,
    description: field.description ?? undefined,
    kind: field.kind,
    required: Boolean(field.required),
    defaultValue: normalizeElicitationDefault(field.kind, field.default_value),
    options: (field.options ?? []).map((opt) => ({
      value: opt.value,
      label: opt.label,
      description: opt.description ?? undefined,
    })),
  }))
  return {
    requestId: info.request_id,
    title: info.title,
    description: info.description ?? undefined,
    fields,
    status: 'pending',
    submittedAnswers,
  }
}

export function summarizeStoredBlocksMeta(blocks?: readonly StoredContentBlock[]): string | undefined {
  if (!blocks || blocks.length === 0) return undefined
  const imageCount = blocks.filter((b) => b.type === 'image').length
  const resourceCount = blocks.filter((b) => b.type === 'resource').length
  const parts: string[] = []
  if (imageCount > 0) parts.push(`${imageCount} 张图片`)
  if (resourceCount > 0) parts.push(`${resourceCount} 个资源`)
  return parts.length > 0 ? parts.join(' · ') : undefined
}

export function hasPermissionBlock(messages: readonly ChatMessageView[], requestId: string): boolean {
  return messages.some((msg) =>
    (msg.blocks ?? []).some((b) => b.kind === 'permission' && b.permission.requestId === requestId),
  )
}

export function hasElicitationBlock(messages: readonly ChatMessageView[], requestId: string): boolean {
  return messages.some((msg) =>
    (msg.blocks ?? []).some((b) => b.kind === 'elicitation' && b.elicitation.requestId === requestId),
  )
}

export function appendBootstrapPendingBlocks(
  detail: SessionDetail,
  messages: ChatMessageView[],
): ChatMessageView[] {
  const extraBlocks: ChatMessageBlock[] = []
  for (const perm of detail.snapshot.pending_permissions) {
    if (!hasPermissionBlock(messages, perm.request_id)) {
      extraBlocks.push({
        kind: 'permission',
        id: `perm:${perm.request_id}`,
        permission: mapPendingPermission(perm),
      })
    }
  }
  const elic = detail.snapshot.pending_elicitation
  if (elic && !hasElicitationBlock(messages, elic.request_id)) {
    extraBlocks.push({
      kind: 'elicitation',
      id: `elic:${elic.request_id}`,
      elicitation: mapPendingElicitation(elic),
    })
  }
  if (extraBlocks.length === 0) return messages
  return [
    ...messages,
    {
      id: `assistant-snapshot-${detail.snapshot.current_turn ?? 0}`,
      sender: 'assistant',
      authorName: detail.record.plugin_id,
      timestampText: formatIsoClock(detail.record.updated_at),
      streaming: isSessionRunning(detail.snapshot.state),
      blocks: extraBlocks,
    },
  ]
}

export function updateMessageById(
  messages: readonly ChatMessageView[],
  messageId: string,
  updater: (msg: ChatMessageView) => ChatMessageView,
): ChatMessageView[] {
  let changed = false
  const next = messages.map((msg) => {
    if (msg.id !== messageId) return msg
    changed = true
    return updater(msg)
  })
  return changed ? next : [...messages]
}

export function updateToolBlockInMessages(
  messages: readonly ChatMessageView[],
  toolId: string,
  updater: (tool: ChatToolCallView) => ChatToolCallView,
): { messages: ChatMessageView[]; found: boolean } {
  let found = false
  const next = messages.map((msg) => {
    if (!msg.blocks) return msg
    let msgChanged = false
    const blocks = msg.blocks.map((block): ChatMessageBlock => {
      if (block.kind !== 'tool_call' || block.toolCall.id !== toolId) return block
      found = true
      msgChanged = true
      return { ...block, toolCall: updater(block.toolCall) }
    })
    return msgChanged ? { ...msg, blocks } : msg
  })
  return { messages: found ? next : [...messages], found }
}

export function ensureAssistantMessage(
  state: SessionTimelineState,
  event: SchedulerEvent,
): { state: SessionTimelineState; messageId: string } {
  const existingId = state.activeAssistantMessageId
  if (existingId && state.messages.some((m) => m.id === existingId)) {
    return { state, messageId: existingId }
  }
  const id = event.turn != null ? `assistant-turn-${event.turn}` : `assistant-seq-${event.seq}`
  if (state.messages.some((m) => m.id === id)) {
    return { state: { ...state, activeAssistantMessageId: id }, messageId: id }
  }
  const created: ChatMessageView = {
    id,
    sender: 'assistant',
    authorName: state.record.plugin_id,
    timestampText: formatIsoClock(event.ts),
    streaming: true,
    blocks: [],
  }
  return {
    state: { ...state, messages: [...state.messages, created], activeAssistantMessageId: id },
    messageId: id,
  }
}

export function finalizeActiveReasoningBlocks(
  blocks: readonly ChatMessageBlock[],
  reasoningStartedAtMs: Readonly<Record<string, number>>,
  nowMs: number,
): ChatMessageBlock[] {
  let changed = false
  const next = blocks.map((block): ChatMessageBlock => {
    if (block.kind !== 'reasoning' || !block.active) return block
    changed = true
    const startedAt = reasoningStartedAtMs[block.id]
    const durationMs = startedAt ? Math.max(0, nowMs - startedAt) : block.durationMs
    return { ...block, active: false, durationMs }
  })
  return changed ? next : [...blocks]
}

export function settleAllStreamingMessages(
  messages: readonly ChatMessageView[],
  reasoningStartedAtMs: Readonly<Record<string, number>>,
  nowMs: number,
): ChatMessageView[] {
  return messages.map((msg) => {
    if (!msg.streaming) return msg
    const blocks = msg.blocks
      ? finalizeActiveReasoningBlocks(msg.blocks, reasoningStartedAtMs, nowMs)
      : msg.blocks
    return { ...msg, streaming: false, blocks }
  })
}

export function upsertActiveTool(
  tools: readonly ActiveTool[],
  tool: { id: string; title?: string | null; kind?: string | null; input?: unknown; locations?: string[] },
): ActiveTool[] {
  const idx = tools.findIndex((t) => t.id === tool.id)
  if (idx < 0) {
    return [
      ...tools,
      {
        id: tool.id,
        title: tool.title || tool.id,
        kind: tool.kind ?? undefined,
        input: tool.input,
        locations: tool.locations ?? [],
        status: 'running',
      },
    ]
  }
  const prev = tools[idx]
  const next = tools.slice()
  next[idx] = {
    ...prev,
    title: tool.title ?? prev.title,
    kind: tool.kind ?? prev.kind,
    input: tool.input !== undefined ? tool.input : prev.input,
    locations: tool.locations && tool.locations.length > 0 ? tool.locations : prev.locations,
    status: 'running',
  }
  return next
}

export function formatToolDurationLabel(durationMs?: number): string {
  return typeof durationMs === 'number' ? formatDurationMs(durationMs) : ''
}
