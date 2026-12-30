// 纯函数事件流归约器：将 SessionDetail 与 eucli-agent-scheduler 实时 Event 流
// 无损映射为 Wave 2 ChatMessageView[] 与多桌面状态指示点（DeskNoticeDotKind）。

import type { ChatMessageBlock, ChatMessageView, ElicitationAnswerValue } from '../ui/chat/types'
import {
  appendBootstrapPendingBlocks,
  deriveSessionNoticeDot,
  ensureAssistantMessage,
  finalizeActiveReasoningBlocks,
  formatContextUsageLabel,
  formatIsoClock,
  formatToolDurationLabel,
  formatUsageSummary,
  hasElicitationBlock,
  hasPermissionBlock,
  isSessionRunning,
  isSessionTerminal,
  mapPendingElicitation,
  mapPendingPermission,
  mergeUsage,
  normalizeToolStatus,
  parseIsoMs,
  settleAllStreamingMessages,
  summarizeStoredBlocksMeta,
  updateMessageById,
  updateToolBlockInMessages,
  upsertActiveTool,
  type SessionTimelineState,
} from './eventHelpers'
import type {
  PendingElicitationInfo,
  PendingPermissionInfo,
  PermissionPolicy,
  SchedulerEvent,
  SessionDetail,
  SessionState,
  SteerOutcome,
} from './types'

export {
  deriveSessionNoticeDot,
  formatContextUsageLabel,
  formatToolDurationLabel,
  formatUsageSummary,
  isSessionRunning,
  isSessionTerminal,
  type SessionTimelineState,
}

const STEER_OUTCOME_LABELS: Record<SteerOutcome, string> = {
  injected: '已实时注入',
  queued: '已排入后续回合',
  rejected: '插话被拒绝',
}

export function createTimelineState(detail: SessionDetail): SessionTimelineState {
  const messages = appendBootstrapPendingBlocks(detail, [])
  return {
    sessionId: detail.record.id,
    record: detail.record,
    snapshot: {
      ...detail.snapshot,
      active_tools: [...(detail.snapshot.active_tools ?? [])],
      plan: [...(detail.snapshot.plan ?? [])],
      pending_permissions: [...(detail.snapshot.pending_permissions ?? [])],
      options: [...(detail.snapshot.options ?? [])],
      usage: { ...(detail.snapshot.usage ?? {}) },
    },
    queuedPrompts: detail.queued_prompts,
    historyLoaded: false,
    lastSeq: detail.snapshot.last_seq ?? detail.record.last_seq ?? 0,
    messages,
    sawDeltaInTurn: false,
    reasoningStartedAtMs: {},
    toolStartedAtMs: {},
    submittedElicitationAnswers: {},
    userTurnMessageIds: {},
    activeAssistantMessageId: messages.length > 0 ? messages[messages.length - 1].id : null,
    lastSteerMessageId: null,
  }
}

export function syncTimelineDetail(
  state: SessionTimelineState,
  detail: SessionDetail,
): SessionTimelineState {
  const nextMessages = state.historyLoaded
    ? state.messages
    : appendBootstrapPendingBlocks(detail, state.messages)
  const lastSeq = Math.max(state.lastSeq, detail.snapshot.last_seq ?? 0)
  const nextOptions =
    detail.snapshot.options !== undefined ? [...detail.snapshot.options] : state.snapshot.options
  return {
    ...state,
    record: detail.record,
    snapshot: { ...state.snapshot, ...detail.snapshot, options: nextOptions, last_seq: lastSeq },
    queuedPrompts: detail.queued_prompts,
    lastSeq,
    messages: nextMessages,
  }
}

export function recordSubmittedElicitationAnswers(
  state: SessionTimelineState,
  requestId: string,
  answers: Record<string, ElicitationAnswerValue>,
): SessionTimelineState {
  const nextSubmitted = { ...state.submittedElicitationAnswers, [requestId]: { ...answers } }
  const messages = state.messages.map((msg) => {
    if (!msg.blocks) return msg
    let changed = false
    const blocks = msg.blocks.map((block): ChatMessageBlock => {
      if (block.kind !== 'elicitation' || block.elicitation.requestId !== requestId) return block
      changed = true
      return { ...block, elicitation: { ...block.elicitation, submittedAnswers: { ...answers } } }
    })
    return changed ? { ...msg, blocks } : msg
  })
  return { ...state, submittedElicitationAnswers: nextSubmitted, messages }
}

function handlePromptReceived(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'prompt.received' }>,
): SessionTimelineState {
  const turnKey = event.turn != null ? String(event.turn) : `seq-${event.seq}`
  if (state.userTurnMessageIds[turnKey]) return state
  const id = `user-${turnKey}`
  const userMsg: ChatMessageView = {
    id,
    sender: 'user',
    authorName: '你',
    timestampText: formatIsoClock(event.ts),
    metaText: summarizeStoredBlocksMeta(event.blocks),
    text: event.text,
  }
  return {
    ...state,
    messages: [...state.messages, userMsg],
    userTurnMessageIds: { ...state.userTurnMessageIds, [turnKey]: id },
  }
}

function handleTurnStarted(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'turn.started' }>,
): SessionTimelineState {
  const turnKey = event.turn != null ? String(event.turn) : `seq-${event.seq}`
  let messages = state.messages
  let userTurnMessageIds = state.userTurnMessageIds
  if (!userTurnMessageIds[turnKey] && event.prompt.trim()) {
    const userId = `user-${turnKey}`
    messages = [
      ...messages,
      {
        id: userId,
        sender: 'user',
        authorName: '你',
        timestampText: formatIsoClock(event.ts),
        metaText: summarizeStoredBlocksMeta(event.blocks),
        text: event.prompt,
      },
    ]
    userTurnMessageIds = { ...userTurnMessageIds, [turnKey]: userId }
  }
  const assistantId = event.turn != null ? `assistant-turn-${event.turn}` : `assistant-seq-${event.seq}`
  const nextMessages = messages.some((m) => m.id === assistantId)
    ? updateMessageById(messages, assistantId, (m) => ({ ...m, streaming: true }))
    : [
        ...messages,
        {
          id: assistantId,
          sender: 'assistant' as const,
          authorName: state.record.plugin_id,
          timestampText: formatIsoClock(event.ts),
          streaming: true,
          blocks: [],
        },
      ]
  return {
    ...state,
    record: { ...state.record, state: 'running', current_turn: event.turn ?? state.record.current_turn },
    snapshot: {
      ...state.snapshot,
      state: 'running',
      current_turn: event.turn ?? state.snapshot.current_turn,
      last_error: null,
    },
    messages: nextMessages,
    userTurnMessageIds,
    activeAssistantMessageId: assistantId,
    sawDeltaInTurn: false,
  }
}

function handleSteerSubmitted(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'steer.submitted' }>,
): SessionTimelineState {
  const id = `steer-seq-${event.seq}`
  return {
    ...state,
    messages: [
      ...state.messages,
      {
        id,
        sender: 'user',
        authorName: '你 · 插话',
        timestampText: formatIsoClock(event.ts),
        metaText: summarizeStoredBlocksMeta(event.blocks) || '插话发送中',
        text: event.text,
      },
    ],
    lastSteerMessageId: id,
  }
}

function handleSteerApplied(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'steer.applied' }>,
): SessionTimelineState {
  const targetId = state.lastSteerMessageId
  if (!targetId) return state
  const label = STEER_OUTCOME_LABELS[event.outcome] || event.outcome
  const suffix = event.reason ? `：${event.reason}` : ''
  return {
    ...state,
    messages: updateMessageById(state.messages, targetId, (m) => ({
      ...m,
      metaText: `${label}${suffix}`,
      error:
        event.outcome === 'rejected'
          ? { code: 'steer_rejected', message: event.reason || '插话被插件拒绝' }
          : m.error,
    })),
  }
}

function handleContentDelta(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'message.delta' | 'thought.delta' | 'message' }>,
): SessionTimelineState {
  if (event.type === 'message' && state.sawDeltaInTurn) return state
  const ensured = ensureAssistantMessage(state, event)
  const nowMs = parseIsoMs(event.ts)
  const nextReasoningStarts = { ...ensured.state.reasoningStartedAtMs }

  const messages = updateMessageById(ensured.state.messages, ensured.messageId, (msg) => {
    const currentBlocks = [...(msg.blocks ?? [])]
    if (event.type === 'thought.delta') {
      const last = currentBlocks[currentBlocks.length - 1]
      if (last && last.kind === 'reasoning' && last.active) {
        currentBlocks[currentBlocks.length - 1] = { ...last, text: last.text + event.text }
      } else {
        const blockId = `reasoning-${event.seq}`
        nextReasoningStarts[blockId] = nowMs
        currentBlocks.push({ kind: 'reasoning', id: blockId, text: event.text, active: true })
      }
      return { ...msg, blocks: currentBlocks }
    }
    const settled = finalizeActiveReasoningBlocks(currentBlocks, nextReasoningStarts, nowMs)
    const last = settled[settled.length - 1]
    if (last && last.kind === 'text') {
      settled[settled.length - 1] = { ...last, text: last.text + event.text }
    } else {
      settled.push({ kind: 'text', id: `text-${event.seq}`, text: event.text })
    }
    return { ...msg, blocks: settled }
  })

  return {
    ...ensured.state,
    snapshot: {
      ...ensured.state.snapshot,
      assistant_chars:
        ensured.state.snapshot.assistant_chars + (event.type === 'thought.delta' ? 0 : event.text.length),
    },
    messages,
    sawDeltaInTurn: ensured.state.sawDeltaInTurn || event.type === 'message.delta',
    reasoningStartedAtMs: nextReasoningStarts,
  }
}

function handleToolStarted(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'tool.started' }>,
): SessionTimelineState {
  const nowMs = parseIsoMs(event.ts)
  const ensured = ensureAssistantMessage(state, event)
  const nextToolStarts = { ...ensured.state.toolStartedAtMs, [event.id]: nowMs }
  const existing = updateToolBlockInMessages(ensured.state.messages, event.id, (prev) => ({
    ...prev,
    title: event.title || prev.title,
    toolKind: event.kind ?? prev.toolKind,
    input: event.input !== undefined ? event.input : prev.input,
    status: 'running',
  }))
  const messages = existing.found
    ? existing.messages
    : updateMessageById(ensured.state.messages, ensured.messageId, (msg) => {
        const settled = finalizeActiveReasoningBlocks(msg.blocks ?? [], ensured.state.reasoningStartedAtMs, nowMs)
        return {
          ...msg,
          blocks: [
            ...settled,
            {
              kind: 'tool_call',
              id: `tool:${event.id}`,
              toolCall: {
                id: event.id,
                title: event.title || event.id,
                toolKind: event.kind ?? undefined,
                status: 'running',
                input: event.input,
              },
            },
          ],
        }
      })
  return {
    ...ensured.state,
    snapshot: { ...ensured.state.snapshot, active_tools: upsertActiveTool(ensured.state.snapshot.active_tools, event) },
    messages,
    toolStartedAtMs: nextToolStarts,
  }
}

function extractToolStreamDelta(input: unknown): string | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const record = input as Record<string, unknown>
  if (typeof record.delta !== 'string' || !record.delta) return null
  const keys = Object.keys(record)
  if (keys.every((k) => k === 'delta' || k === 'stream')) return record.delta
  return null
}

function handleToolUpdated(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'tool.updated' }>,
): SessionTimelineState {
  const streamDelta = extractToolStreamDelta(event.input)
  const updated = updateToolBlockInMessages(state.messages, event.id, (prev) => ({
    ...prev,
    title: event.title ?? prev.title,
    toolKind: event.kind ?? prev.toolKind,
    input: streamDelta !== null ? prev.input : (event.input !== undefined ? event.input : prev.input),
    streamOutput: streamDelta !== null ? `${prev.streamOutput ?? ''}${streamDelta}` : prev.streamOutput,
  }))
  return {
    ...state,
    snapshot: { ...state.snapshot, active_tools: upsertActiveTool(state.snapshot.active_tools, event) },
    messages: updated.messages,
  }
}

function handleToolFinished(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'tool.finished' }>,
): SessionTimelineState {
  const nowMs = parseIsoMs(event.ts)
  const status = normalizeToolStatus(event.status)
  const startedAt = state.toolStartedAtMs[event.id]
  const durationMs = startedAt ? Math.max(0, nowMs - startedAt) : undefined
  const isFailure = status === 'error' || status === 'denied'
  const updated = updateToolBlockInMessages(state.messages, event.id, (prev) => ({
    ...prev,
    title: event.title ?? prev.title,
    status,
    output: isFailure ? prev.output : (event.output ?? prev.output),
    error: isFailure ? (event.output ?? prev.error ?? event.status) : prev.error,
    durationMs: durationMs ?? prev.durationMs,
  }))
  return {
    ...state,
    snapshot: { ...state.snapshot, active_tools: state.snapshot.active_tools.filter((t) => t.id !== event.id) },
    messages: updated.messages,
  }
}

function handlePermissionRequested(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'permission.requested' }>,
): SessionTimelineState {
  const ensured = ensureAssistantMessage(state, event)
  const info: PendingPermissionInfo = {
    request_id: event.request_id,
    title: event.title,
    tool_call_id: event.tool_call_id,
    kind: event.kind,
    raw_input: event.raw_input,
    options: event.options,
    created_at: event.ts,
  }
  let messages = ensured.state.messages
  if (event.tool_call_id) {
    messages = updateToolBlockInMessages(messages, event.tool_call_id, (tool) => ({
      ...tool,
      status: 'needs_permission',
    })).messages
  }
  if (!hasPermissionBlock(messages, event.request_id)) {
    messages = updateMessageById(messages, ensured.messageId, (msg) => ({
      ...msg,
      blocks: [
        ...(msg.blocks ?? []),
        { kind: 'permission', id: `perm:${event.request_id}`, permission: mapPendingPermission(info) },
      ],
    }))
  }
  return {
    ...ensured.state,
    record: { ...ensured.state.record, state: 'waiting_permission' },
    snapshot: {
      ...ensured.state.snapshot,
      state: 'waiting_permission',
      pending_permissions: [
        ...ensured.state.snapshot.pending_permissions.filter((p) => p.request_id !== event.request_id),
        info,
      ],
    },
    messages,
  }
}

function handlePermissionAnswered(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'permission.answered' }>,
): SessionTimelineState {
  const matchedToolCallId = state.snapshot.pending_permissions.find(
    (p) => p.request_id === event.request_id,
  )?.tool_call_id
  const remaining = state.snapshot.pending_permissions.filter((p) => p.request_id !== event.request_id)
  let messages = state.messages.map((msg) => {
    if (!msg.blocks) return msg
    let changed = false
    const blocks = msg.blocks.map((block): ChatMessageBlock => {
      if (block.kind !== 'permission' || block.permission.requestId !== event.request_id) return block
      changed = true
      return {
        ...block,
        permission: {
          ...block.permission,
          status: event.allow ? 'approved' : 'rejected',
          selectedOptionId: event.option_id ?? block.permission.selectedOptionId,
          resolvedReason: event.by ? `由 ${event.by} 裁定` : undefined,
        },
      }
    })
    return changed ? { ...msg, blocks } : msg
  })
  if (matchedToolCallId) {
    messages = updateToolBlockInMessages(messages, matchedToolCallId, (tool) =>
      tool.status === 'needs_permission'
        ? { ...tool, status: event.allow ? 'running' : 'denied' }
        : tool,
    ).messages
  }
  const nextState: SessionState =
    remaining.length > 0
      ? 'waiting_permission'
      : state.snapshot.pending_elicitation
        ? 'waiting_input'
        : 'running'
  return {
    ...state,
    record: { ...state.record, state: nextState },
    snapshot: { ...state.snapshot, state: nextState, pending_permissions: remaining },
    messages,
  }
}

function handleElicitationPending(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'elicitation.pending' }>,
): SessionTimelineState {
  const ensured = ensureAssistantMessage(state, event)
  const info: PendingElicitationInfo = {
    request_id: event.request_id,
    title: event.title,
    description: event.description,
    fields: event.fields,
    requested_at: event.ts,
    expires_at: event.expires_at,
  }
  let messages = ensured.state.messages
  if (!hasElicitationBlock(messages, event.request_id)) {
    messages = updateMessageById(messages, ensured.messageId, (msg) => ({
      ...msg,
      blocks: [
        ...(msg.blocks ?? []),
        {
          kind: 'elicitation',
          id: `elic:${event.request_id}`,
          elicitation: mapPendingElicitation(info, ensured.state.submittedElicitationAnswers[event.request_id]),
        },
      ],
    }))
  }
  return {
    ...ensured.state,
    record: { ...ensured.state.record, state: 'waiting_input' },
    snapshot: { ...ensured.state.snapshot, state: 'waiting_input', pending_elicitation: info },
    messages,
  }
}

function handleElicitationResolved(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'elicitation.resolved' }>,
): SessionTimelineState {
  const nextPending =
    state.snapshot.pending_elicitation?.request_id === event.request_id
      ? null
      : state.snapshot.pending_elicitation
  const messages = state.messages.map((msg) => {
    if (!msg.blocks) return msg
    let changed = false
    const blocks = msg.blocks.map((block): ChatMessageBlock => {
      if (block.kind !== 'elicitation' || block.elicitation.requestId !== event.request_id) return block
      changed = true
      return {
        ...block,
        elicitation: {
          ...block.elicitation,
          status: event.status === 'submitted' ? 'submitted' : 'cancelled',
          submittedAnswers:
            state.submittedElicitationAnswers[event.request_id] ?? block.elicitation.submittedAnswers,
        },
      }
    })
    return changed ? { ...msg, blocks } : msg
  })
  const nextState: SessionState = nextPending
    ? 'waiting_input'
    : state.snapshot.pending_permissions.length > 0
      ? 'waiting_permission'
      : 'running'
  return {
    ...state,
    record: { ...state.record, state: nextState },
    snapshot: { ...state.snapshot, state: nextState, pending_elicitation: nextPending },
    messages,
  }
}

function handleTurnFinished(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'turn.finished' }>,
): SessionTimelineState {
  const usage = mergeUsage(state.snapshot.usage, event.usage)
  const meta = formatUsageSummary(usage, event.stop_reason)
  let messages = settleAllStreamingMessages(state.messages, state.reasoningStartedAtMs, parseIsoMs(event.ts))
  if (state.activeAssistantMessageId && meta) {
    messages = updateMessageById(messages, state.activeAssistantMessageId, (m) => ({ ...m, metaText: meta }))
  }
  return {
    ...state,
    record: { ...state.record, state: 'idle' },
    snapshot: {
      ...state.snapshot,
      state: 'idle',
      usage,
      active_tools: [],
      pending_permissions: [],
      pending_elicitation: null,
    },
    messages,
    sawDeltaInTurn: false,
    activeAssistantMessageId: null,
  }
}

function handleTurnFailed(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'turn.failed' }>,
): SessionTimelineState {
  let messages = settleAllStreamingMessages(state.messages, state.reasoningStartedAtMs, parseIsoMs(event.ts))
  const errorObj = { code: event.retryable ? 'retryable' : 'turn_failed', message: event.error }
  const targetId = state.activeAssistantMessageId
  if (targetId && messages.some((m) => m.id === targetId)) {
    messages = updateMessageById(messages, targetId, (m) => ({ ...m, streaming: false, error: errorObj }))
  } else {
    messages = [
      ...messages,
      { id: `turn-error-${event.seq}`, sender: 'system', timestampText: formatIsoClock(event.ts), error: errorObj },
    ]
  }
  return {
    ...state,
    record: { ...state.record, state: 'idle', last_error: event.error },
    snapshot: {
      ...state.snapshot,
      state: 'idle',
      last_error: event.error,
      active_tools: [],
      pending_permissions: [],
      pending_elicitation: null,
    },
    messages,
    sawDeltaInTurn: false,
    activeAssistantMessageId: null,
  }
}

function handleSessionStarted(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'session.started' }>,
): SessionTimelineState {
  return {
    ...state,
    record: {
      ...state.record,
      plugin_id: event.plugin_id || state.record.plugin_id,
      cwd: event.cwd || state.record.cwd,
      pid: event.pid ?? state.record.pid,
      external_session_id: event.external_session_id ?? state.record.external_session_id,
      state: 'idle',
      last_error: null,
    },
    snapshot: { ...state.snapshot, state: 'idle', last_error: null, pending_elicitation: null },
  }
}

function handleSessionResumed(state: SessionTimelineState): SessionTimelineState {
  return {
    ...state,
    record: { ...state.record, state: 'idle', last_error: null },
    snapshot: {
      ...state.snapshot,
      state: 'idle',
      last_error: null,
      active_tools: [],
      pending_permissions: [],
      pending_elicitation: null,
    },
    sawDeltaInTurn: false,
  }
}

function handleUsageEvent(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'usage' }>,
): SessionTimelineState {
  const usage = mergeUsage(state.snapshot.usage, event)
  const meta = formatUsageSummary(usage)
  const messages =
    state.activeAssistantMessageId && meta
      ? updateMessageById(state.messages, state.activeAssistantMessageId, (m) => ({ ...m, metaText: meta }))
      : state.messages
  return { ...state, snapshot: { ...state.snapshot, usage }, messages }
}

const VALID_PERMISSION_POLICIES: ReadonlySet<string> = new Set<PermissionPolicy>([
  'manual',
  'auto_approve',
  'auto_approve_reads',
  'auto_deny',
])

function handleConfigChanged(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'config.changed' }>,
): SessionTimelineState {
  if (event.option === 'permission_policy') {
    if (!VALID_PERMISSION_POLICIES.has(event.value)) return state
    return {
      ...state,
      record: { ...state.record, permission_policy: event.value as PermissionPolicy },
    }
  }
  const nextRecordOptions = { ...state.record.options, [event.option]: event.value }
  const nextDescriptors = state.snapshot.options?.map((opt) =>
    opt.id === event.option ? { ...opt, current_value: event.value } : opt,
  )
  return {
    ...state,
    record: { ...state.record, options: nextRecordOptions },
    snapshot: nextDescriptors ? { ...state.snapshot, options: nextDescriptors } : state.snapshot,
  }
}

function handleOptionsUpdated(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'options.updated' }>,
): SessionTimelineState {
  const nextRecordOptions = { ...state.record.options }
  for (const opt of event.options) {
    if (opt.current_value !== undefined && opt.current_value !== null) {
      nextRecordOptions[opt.id] = opt.current_value
    }
  }
  return {
    ...state,
    record: { ...state.record, options: nextRecordOptions },
    snapshot: { ...state.snapshot, options: event.options },
  }
}

function handleSessionStopped(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'session.stopped' }>,
): SessionTimelineState {
  const settled = settleAllStreamingMessages(state.messages, state.reasoningStartedAtMs, parseIsoMs(event.ts))
  const messages = event.reason
    ? [
        ...settled,
        { id: `stopped-${event.seq}`, sender: 'system' as const, authorName: '会话已停止', timestampText: formatIsoClock(event.ts), text: `会话已结束：${event.reason}` },
      ]
    : settled
  return {
    ...state,
    record: { ...state.record, state: 'stopped' },
    snapshot: { ...state.snapshot, state: 'stopped', active_tools: [], pending_permissions: [], pending_elicitation: null },
    messages,
    activeAssistantMessageId: null,
  }
}

function handleSessionError(
  state: SessionTimelineState,
  event: Extract<SchedulerEvent, { type: 'session.error' }>,
): SessionTimelineState {
  const settled = settleAllStreamingMessages(state.messages, state.reasoningStartedAtMs, parseIsoMs(event.ts))
  return {
    ...state,
    record: { ...state.record, state: 'error', last_error: event.error },
    snapshot: { ...state.snapshot, state: 'error', last_error: event.error, active_tools: [], pending_permissions: [], pending_elicitation: null },
    messages: [
      ...settled,
      { id: `session-error-${event.seq}`, sender: 'system', authorName: '会话异常', timestampText: formatIsoClock(event.ts), error: { code: 'session_error', message: event.error } },
    ],
    activeAssistantMessageId: null,
  }
}

type EventHandlerMap = {
  [K in SchedulerEvent['type']]: (
    state: SessionTimelineState,
    event: Extract<SchedulerEvent, { type: K }>,
  ) => SessionTimelineState
}

const EVENT_HANDLERS: EventHandlerMap = {
  'session.started': handleSessionStarted,
  'session.resumed': (state) => handleSessionResumed(state),
  'prompt.received': handlePromptReceived,
  'turn.started': handleTurnStarted,
  'steer.submitted': handleSteerSubmitted,
  'steer.applied': handleSteerApplied,
  'message.delta': handleContentDelta,
  'thought.delta': handleContentDelta,
  message: handleContentDelta,
  'tool.started': handleToolStarted,
  'tool.updated': handleToolUpdated,
  'tool.finished': handleToolFinished,
  plan: (state, event) => ({ ...state, snapshot: { ...state.snapshot, plan: event.entries } }),
  'permission.requested': handlePermissionRequested,
  'permission.answered': handlePermissionAnswered,
  'elicitation.pending': handleElicitationPending,
  'elicitation.resolved': handleElicitationResolved,
  usage: handleUsageEvent,
  'config.changed': handleConfigChanged,
  'options.updated': handleOptionsUpdated,
  'turn.finished': handleTurnFinished,
  'turn.failed': handleTurnFailed,
  'session.notice': (state, event) => ({
    ...state,
    messages: [
      ...state.messages,
      { id: `notice-${event.seq}`, sender: 'system', authorName: '调度提示', timestampText: formatIsoClock(event.ts), text: event.text },
    ],
  }),
  'session.stopped': handleSessionStopped,
  'session.error': handleSessionError,
}

function dispatchEventBody(state: SessionTimelineState, event: SchedulerEvent): SessionTimelineState {
  const handler = EVENT_HANDLERS[event.type] as (
    s: SessionTimelineState,
    e: SchedulerEvent,
  ) => SessionTimelineState
  return handler ? handler(state, event) : state
}

export function applySchedulerEvent(
  state: SessionTimelineState,
  event: SchedulerEvent,
): SessionTimelineState {
  if (event.seq <= state.lastSeq && state.historyLoaded) {
    return state
  }
  const nextSeq = Math.max(state.lastSeq, event.seq)
  const base: SessionTimelineState = {
    ...state,
    lastSeq: nextSeq,
    record: {
      ...state.record,
      last_seq: Math.max(state.record.last_seq, event.seq),
      updated_at: event.ts || state.record.updated_at,
      last_activity_at: event.ts || state.record.last_activity_at,
    },
    snapshot: {
      ...state.snapshot,
      last_seq: Math.max(state.snapshot.last_seq, event.seq),
      current_turn: event.turn ?? state.snapshot.current_turn,
    },
  }
  return dispatchEventBody(base, event)
}

export function applySchedulerEvents(
  state: SessionTimelineState,
  events: readonly SchedulerEvent[],
  markHistoryLoaded = false,
): SessionTimelineState {
  const sorted = events.slice().sort((a, b) => a.seq - b.seq)
  let current: SessionTimelineState =
    markHistoryLoaded && !state.historyLoaded
      ? {
          ...state,
          lastSeq: 0,
          messages: [],
          userTurnMessageIds: {},
          activeAssistantMessageId: null,
          lastSteerMessageId: null,
          sawDeltaInTurn: false,
        }
      : state

  for (const ev of sorted) {
    current = applySchedulerEvent(current, ev)
  }
  if (markHistoryLoaded) {
    current = {
      ...current,
      historyLoaded: true,
      lastSeq: Math.max(current.lastSeq, state.snapshot.last_seq ?? 0),
    }
  }
  return current
}
