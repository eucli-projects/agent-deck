// eucli-agent-scheduler 多密钥管理与声明式 DAG 工作流领域类型（与服务端 Rust 契约 1:1 对齐）。

import type { PermissionPolicy, PromptInputBlock } from './types'

// ---- 多密钥接入管理（/v1/keys） ----

export type ApiScope = 'own_sessions' | 'all_sessions' | 'manage_plugins' | 'manage_keys'

export type ApiKeyRecord = {
  id: string
  key_prefix: string
  name: string
  scopes: ApiScope[]
  allowed_plugins?: string[] | null
  created_at: string
  revoked_at?: string | null
  last_used_at?: string | null
}

export type CreateApiKeyParams = {
  name: string
  scopes?: ApiScope[]
  allowed_plugins?: string[] | null
}

export type CreateApiKeyResponse = {
  key: string
  record: ApiKeyRecord
}

export type ApiKeyListResponse = {
  keys: ApiKeyRecord[]
}

export type ApiKeyDetailResponse = {
  record: ApiKeyRecord
}

export type RevokeApiKeyResponse = {
  revoked: boolean
  record: ApiKeyRecord
}

// ---- 声明式 DAG 工作流定义与校验（/v1/workflows） ----

export type WorkflowNodeKind = 'agent' | 'program'

export type WorkflowNodeBase = {
  id: string
  name: string
  depends_on: string[]
  register_output_as?: string | null
  literal_placeholder_allowlist?: string[]
}

export type AgentWorkflowNode = WorkflowNodeBase & {
  kind: 'agent'
  plugin_id: string
  cwd: string
  prompt: string
  blocks?: PromptInputBlock[] | null
  options?: Record<string, unknown>
  permission_policy?: PermissionPolicy | null
  env?: Record<string, string>
}

export type ProgramWorkflowNode = WorkflowNodeBase & {
  kind: 'program'
  command: string
  args: string[]
  cwd: string
  stdin?: string | null
  env?: Record<string, string>
}

export type WorkflowNode = AgentWorkflowNode | ProgramWorkflowNode

export type WorkflowDefinition = {
  id: string
  owner_key_id?: string | null
  name: string
  description: string
  literal_placeholder_allowlist: string[]
  nodes: WorkflowNode[]
  created_at: string
  updated_at: string
}

export type WorkflowInput = {
  name: string
  description: string
  literal_placeholder_allowlist: string[]
  nodes: WorkflowNode[]
}

export type PatchWorkflowRequest = {
  name?: string
  description?: string
  literal_placeholder_allowlist?: string[]
  add_literal_placeholders?: string[]
  remove_literal_placeholders?: string[]
  add_nodes?: WorkflowNode[]
  update_nodes?: WorkflowNode[]
  upsert_nodes?: WorkflowNode[]
  remove_node_ids?: string[]
}

export type WorkflowValidationErrorItem = {
  code: string
  node_id?: string | null
  field?: string | null
  message: string
}

export type WorkflowValidationReport = {
  valid: boolean
  errors: WorkflowValidationErrorItem[]
}

// ---- 工作流运行记录、节点状态与实时 SSE 事件（/v1/workflow-runs） ----

export type WorkflowRunStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'

export type WorkflowNodeStatus =
  | 'pending'
  | 'running'
  | 'waiting_permission'
  | 'waiting_input'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'skipped'

export type WorkflowRunRecord = {
  id: string
  workflow_id: string
  owner_key_id?: string | null
  status: WorkflowRunStatus
  placeholders: Record<string, string>
  last_seq: number
  error?: string | null
  created_at: string
  started_at?: string | null
  finished_at?: string | null
  updated_at: string
}

export type WorkflowNodeRunRecord = {
  run_id: string
  node_id: string
  node_name: string
  node_kind: string
  status: WorkflowNodeStatus
  session_id?: string | null
  exit_code?: number | null
  output_text?: string | null
  stderr_text?: string | null
  registered_placeholder?: string | null
  error?: string | null
  started_at?: string | null
  finished_at?: string | null
  updated_at: string
}

export type WorkflowRunDetail = {
  run: WorkflowRunRecord
  nodes: WorkflowNodeRunRecord[]
}

export type WorkflowRunEventBody =
  | { type: 'workflow.run.started'; total_nodes: number }
  | { type: 'workflow.run.completed' }
  | { type: 'workflow.run.failed'; error: string }
  | { type: 'workflow.run.cancelled'; reason: string }
  | {
      type: 'workflow.node.started'
      node_id: string
      node_kind: string
      session_id?: string | null
    }
  | {
      type: 'workflow.node.status_changed'
      node_id: string
      status: WorkflowNodeStatus
      session_id?: string | null
    }
  | {
      type: 'workflow.node.waiting_permission'
      node_id: string
      session_id: string
      request_id: string
      title: string
    }
  | {
      type: 'workflow.node.waiting_input'
      node_id: string
      session_id: string
      request_id: string
      title: string
    }
  | {
      type: 'workflow.node.output'
      node_id: string
      stream: string
      chunk: string
    }
  | {
      type: 'workflow.node.completed'
      node_id: string
      session_id?: string | null
      exit_code?: number | null
      registered_placeholder?: string | null
    }
  | {
      type: 'workflow.node.failed'
      node_id: string
      session_id?: string | null
      exit_code?: number | null
      error: string
    }
  | {
      type: 'workflow.node.cancelled'
      node_id: string
      session_id?: string | null
    }
  | {
      type: 'workflow.node.skipped'
      node_id: string
      reason: string
    }

export type WorkflowRunEvent = {
  v: number
  seq: number
  ts: string
  run_id: string
  workflow_id: string
} & WorkflowRunEventBody

export type WorkflowResponse = {
  workflow: WorkflowDefinition
}

export type WorkflowsListResponse = {
  workflows: WorkflowDefinition[]
}

export type DeleteWorkflowResponse = {
  deleted: boolean
  workflow_id: string
}

export type WorkflowRunsListResponse = {
  runs: WorkflowRunRecord[]
}

export type CancelWorkflowRunResponse = {
  cancelled: boolean
  run: WorkflowRunRecord
}
