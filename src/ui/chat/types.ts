// agent-deck 对话消息、工具调用、权限审批与结构化提问的纯净视图类型。
// 面向 eucli-agent-scheduler 的真实调度交互语义，零外部控制器依赖、零 any。

export type ChatMessageSender = 'user' | 'assistant' | 'system'

export type ChatReasoningDisplayMode = 'collapse-when-done' | 'stay-expanded' | 'never-expand'

export type ChatImageAttachment = {
  id: string
  src: string
  name?: string
  mimeType?: string
  sizeBytes?: number
}

export type ChatToolCallStatus =
  | 'pending'
  | 'running'
  | 'needs_permission'
  | 'completed'
  | 'error'
  | 'cancelled'
  | 'denied'

export type ChatToolCallView = {
  id: string
  title: string
  toolKind?: string
  status: ChatToolCallStatus
  input?: unknown
  /** 流式实时输出片段汇总（stdout / stderr） */
  streamOutput?: string
  /** 最终返回正文 */
  output?: string
  /** 失败或拒绝原因 */
  error?: string
  durationMs?: number
}

export type PermissionOptionKind =
  | 'allow_once'
  | 'allow_always'
  | 'reject_once'
  | 'reject_always'
  | (string & {})

export type PermissionOption = {
  id: string
  name: string
  kind: PermissionOptionKind
}

export type PermissionRequestStatus = 'pending' | 'approved' | 'rejected' | 'cancelled' | 'expired'

export type PermissionRequestView = {
  requestId: string
  toolCallId?: string
  title: string
  kind?: string
  description?: string
  options: readonly PermissionOption[]
  rawInput?: unknown
  status: PermissionRequestStatus
  selectedOptionId?: string
  resolvedReason?: string
}

export type ElicitationFieldKind = 'text' | 'select' | 'multi_select' | 'boolean' | 'number'

export type ElicitationFieldOption = {
  value: string
  label: string
  description?: string
}

export type ElicitationAnswerValue = string | number | boolean | string[]

export type ElicitationField = {
  id: string
  label: string
  description?: string
  kind: ElicitationFieldKind
  required?: boolean
  defaultValue?: ElicitationAnswerValue
  options?: readonly ElicitationFieldOption[]
  placeholder?: string
}

export type ElicitationRequestStatus = 'pending' | 'submitted' | 'cancelled' | 'expired'

export type ElicitationRequestView = {
  requestId: string
  title: string
  description?: string
  fields: readonly ElicitationField[]
  status: ElicitationRequestStatus
  submittedAnswers?: Readonly<Record<string, ElicitationAnswerValue>>
}

export type ChatMessageBlock =
  | { kind: 'text'; id: string; text: string }
  | { kind: 'reasoning'; id: string; text: string; durationMs?: number; active?: boolean }
  | { kind: 'tool_call'; id: string; toolCall: ChatToolCallView }
  | { kind: 'permission'; id: string; permission: PermissionRequestView }
  | { kind: 'elicitation'; id: string; elicitation: ElicitationRequestView }

export type ChatMessageError = {
  code?: string
  message: string
  detail?: string
}

export type ChatMessageView = {
  id: string
  sender: ChatMessageSender
  authorName?: string
  timestampText?: string
  metaText?: string
  text?: string
  blocks?: readonly ChatMessageBlock[]
  attachments?: readonly ChatImageAttachment[]
  streaming?: boolean
  error?: ChatMessageError | null
}
