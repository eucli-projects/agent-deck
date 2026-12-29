import type { ChatToolCallStatus } from './types'

// 工具调用状态的单一事实表：相位归类、中文状态文案与 --deck-* 语义观感全部出自此处。

export type ToolCallVisualPhase = 'running' | 'success' | 'error' | 'pending'

export type ToolPhaseVisual = {
  bgcolor: string
  color: string
  label: string
  glyph: 'check' | 'cross' | 'pause' | 'dot'
}

const TOOL_STATUS_LABELS: Record<ChatToolCallStatus, string> = {
  pending: '等待执行',
  running: '运行中',
  needs_permission: '等待审批',
  completed: '已完成',
  error: '失败',
  cancelled: '已取消',
  denied: '已拒绝',
}

const TOOL_PHASE_VISUALS: Record<ToolCallVisualPhase, ToolPhaseVisual> = {
  success: {
    bgcolor: 'var(--deck-success-soft)',
    color: 'var(--deck-success)',
    label: '工具调用成功',
    glyph: 'check',
  },
  error: {
    bgcolor: 'var(--deck-danger-soft)',
    color: 'var(--deck-danger)',
    label: '工具调用异常或已终止',
    glyph: 'cross',
  },
  pending: {
    bgcolor: 'var(--deck-warning-soft)',
    color: 'var(--deck-warning)',
    label: '工具调用等待审批',
    glyph: 'pause',
  },
  running: {
    bgcolor: 'var(--deck-surface-strong)',
    color: 'var(--deck-text-muted)',
    label: '工具调用进行中',
    glyph: 'dot',
  },
}

export function toolCallPhase(status: ChatToolCallStatus): ToolCallVisualPhase {
  if (status === 'completed') return 'success'
  if (status === 'error' || status === 'cancelled' || status === 'denied') return 'error'
  if (status === 'needs_permission') return 'pending'
  return 'running'
}

export function toolCallStatusText(status: ChatToolCallStatus): string {
  return TOOL_STATUS_LABELS[status] || status
}

export function toolPhaseVisual(phase: ToolCallVisualPhase): ToolPhaseVisual {
  return TOOL_PHASE_VISUALS[phase]
}
