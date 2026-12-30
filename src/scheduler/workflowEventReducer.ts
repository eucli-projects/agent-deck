// 工作流实时事件纯归约器：将 SSE 增量事件无副作用折叠到 WorkflowRunDetail 与节点流式输出缓冲。

import type {
  WorkflowNodeRunRecord,
  WorkflowNodeStatus,
  WorkflowRunDetail,
  WorkflowRunEvent,
  WorkflowRunStatus,
} from './workflowTypes'

export type WorkflowNodeLiveOutput = {
  stdout: string
  stderr: string
  pendingTitle?: string
}

const MAX_LIVE_OUTPUT_CHARS = 64_000

export function isWorkflowRunTerminal(status: WorkflowRunStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled'
}

function appendCapped(prev: string, chunk: string): string {
  const combined = prev + chunk
  if (combined.length <= MAX_LIVE_OUTPUT_CHARS) return combined
  return combined.slice(combined.length - MAX_LIVE_OUTPUT_CHARS)
}

function updateNodeRecord(
  nodes: readonly WorkflowNodeRunRecord[],
  nodeId: string,
  ts: string,
  updater: (node: WorkflowNodeRunRecord) => WorkflowNodeRunRecord,
): WorkflowNodeRunRecord[] {
  let found = false
  const next = nodes.map((node) => {
    if (node.node_id !== nodeId) return node
    found = true
    return updater({ ...node, updated_at: ts })
  })
  if (found) return next
  const placeholder: WorkflowNodeRunRecord = {
    run_id: '',
    node_id: nodeId,
    node_name: nodeId,
    node_kind: 'agent',
    status: 'pending',
    updated_at: ts,
  }
  return [...next, updater(placeholder)]
}

function applyRunLevelEvent(
  detail: WorkflowRunDetail,
  event: WorkflowRunEvent,
): WorkflowRunDetail | null {
  const baseRun = { ...detail.run, last_seq: Math.max(detail.run.last_seq, event.seq), updated_at: event.ts }
  if (event.type === 'workflow.run.started') {
    return { ...detail, run: { ...baseRun, status: 'running', started_at: baseRun.started_at ?? event.ts } }
  }
  if (event.type === 'workflow.run.completed') {
    return { ...detail, run: { ...baseRun, status: 'completed', finished_at: event.ts } }
  }
  if (event.type === 'workflow.run.failed') {
    return { ...detail, run: { ...baseRun, status: 'failed', error: event.error, finished_at: event.ts } }
  }
  if (event.type === 'workflow.run.cancelled') {
    return { ...detail, run: { ...baseRun, status: 'cancelled', error: event.reason, finished_at: event.ts } }
  }
  return null
}

function applyNodeStatusPatch(
  node: WorkflowNodeRunRecord,
  status: WorkflowNodeStatus,
  sessionId: string | null | undefined,
): WorkflowNodeRunRecord {
  return {
    ...node,
    status,
    session_id: sessionId ?? node.session_id,
  }
}

function applyNodeEvent(
  detail: WorkflowRunDetail,
  event: WorkflowRunEvent,
): WorkflowRunDetail {
  const baseRun = { ...detail.run, last_seq: Math.max(detail.run.last_seq, event.seq), updated_at: event.ts }
  switch (event.type) {
    case 'workflow.node.started':
      return {
        run: baseRun,
        nodes: updateNodeRecord(detail.nodes, event.node_id, event.ts, (n) => ({
          ...n,
          node_kind: event.node_kind || n.node_kind,
          status: 'running',
          session_id: event.session_id ?? n.session_id,
          started_at: n.started_at ?? event.ts,
        })),
      }
    case 'workflow.node.status_changed':
      return {
        run: baseRun,
        nodes: updateNodeRecord(detail.nodes, event.node_id, event.ts, (n) =>
          applyNodeStatusPatch(n, event.status, event.session_id),
        ),
      }
    case 'workflow.node.waiting_permission':
      return {
        run: baseRun,
        nodes: updateNodeRecord(detail.nodes, event.node_id, event.ts, (n) =>
          applyNodeStatusPatch(n, 'waiting_permission', event.session_id),
        ),
      }
    case 'workflow.node.waiting_input':
      return {
        run: baseRun,
        nodes: updateNodeRecord(detail.nodes, event.node_id, event.ts, (n) =>
          applyNodeStatusPatch(n, 'waiting_input', event.session_id),
        ),
      }
    case 'workflow.node.completed':
      return {
        run: baseRun,
        nodes: updateNodeRecord(detail.nodes, event.node_id, event.ts, (n) => ({
          ...n,
          status: 'completed',
          session_id: event.session_id ?? n.session_id,
          exit_code: event.exit_code ?? n.exit_code,
          registered_placeholder: event.registered_placeholder ?? n.registered_placeholder,
          finished_at: event.ts,
        })),
      }
    case 'workflow.node.failed':
      return {
        run: baseRun,
        nodes: updateNodeRecord(detail.nodes, event.node_id, event.ts, (n) => ({
          ...n,
          status: 'failed',
          session_id: event.session_id ?? n.session_id,
          exit_code: event.exit_code ?? n.exit_code,
          error: event.error,
          finished_at: event.ts,
        })),
      }
    case 'workflow.node.cancelled':
      return {
        run: baseRun,
        nodes: updateNodeRecord(detail.nodes, event.node_id, event.ts, (n) => ({
          ...n,
          status: 'cancelled',
          session_id: event.session_id ?? n.session_id,
          finished_at: event.ts,
        })),
      }
    case 'workflow.node.skipped':
      return {
        run: baseRun,
        nodes: updateNodeRecord(detail.nodes, event.node_id, event.ts, (n) => ({
          ...n,
          status: 'skipped',
          error: event.reason,
          finished_at: event.ts,
        })),
      }
    default:
      return { ...detail, run: baseRun }
  }
}

function updateLiveOutputForEvent(
  prevLive: Readonly<Record<string, WorkflowNodeLiveOutput>>,
  event: WorkflowRunEvent,
): Record<string, WorkflowNodeLiveOutput> {
  const nextLive = { ...prevLive }
  if (event.type === 'workflow.node.output') {
    const prev = nextLive[event.node_id] ?? { stdout: '', stderr: '' }
    const isErr = event.stream === 'stderr'
    nextLive[event.node_id] = {
      ...prev,
      stdout: isErr ? prev.stdout : appendCapped(prev.stdout, event.chunk),
      stderr: isErr ? appendCapped(prev.stderr, event.chunk) : prev.stderr,
    }
    return nextLive
  }
  if (event.type === 'workflow.node.waiting_permission' || event.type === 'workflow.node.waiting_input') {
    const prev = nextLive[event.node_id] ?? { stdout: '', stderr: '' }
    nextLive[event.node_id] = { ...prev, pendingTitle: event.title }
    return nextLive
  }
  if (
    event.type === 'workflow.node.completed' ||
    event.type === 'workflow.node.failed' ||
    event.type === 'workflow.node.cancelled'
  ) {
    const prev = nextLive[event.node_id]
    if (prev?.pendingTitle) {
      nextLive[event.node_id] = { stdout: prev.stdout, stderr: prev.stderr }
    }
  }
  return nextLive
}

export function applyWorkflowRunEvent(
  detail: WorkflowRunDetail,
  liveByNode: Readonly<Record<string, WorkflowNodeLiveOutput>>,
  event: WorkflowRunEvent,
): {
  detail: WorkflowRunDetail
  liveByNode: Record<string, WorkflowNodeLiveOutput>
} {
  const runUpdated = applyRunLevelEvent(detail, event)
  if (runUpdated) {
    return { detail: runUpdated, liveByNode: { ...liveByNode } }
  }
  return {
    detail: applyNodeEvent(detail, event),
    liveByNode: updateLiveOutputForEvent(liveByNode, event),
  }
}
