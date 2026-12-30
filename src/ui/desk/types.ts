// agent-deck 多工作桌面侧边栏纯净视图与数据模型类型。
// 不含任何外部后端领域字段，仅表达桌面、分组、会话条目与状态指示。

/** 桌面条目或后台桌面汇总的状态指示点（优先级：等待确认 > 异常中断 > 已完成）。 */
export type DeskNoticeDotKind = 'waiting_confirmation' | 'error' | 'completed'

export type DeskSessionView = {
  /** 会话唯一标识 */
  sessionId: string
  /** 显示标题 */
  title: string
  /** 副标题（如 Agent 名称或项目路径简称，纯展示文案） */
  subtitle?: string
  /** 附加元信息（如上下文规模或耗时，纯展示文案） */
  metaText?: string
  /** 可选头像图片地址 */
  avatarUrl?: string
  /** 条目图标类型（默认 session 机器人图标，workflow 展示工作流拓扑图标） */
  iconKind?: 'session' | 'workflow'
  /** 是否为未发送临时草稿会话（淡色呈现） */
  isDraft?: boolean
  /** 是否正在运行 */
  running?: boolean
  /** 行尾状态/未读指示点 */
  noticeDot?: DeskNoticeDotKind | ''
}

export type DeskGroupView = {
  id: string
  name: string
  color: string
  collapsed: boolean
  sessions: readonly DeskSessionView[]
}

export type DeskRowView =
  | { kind: 'session'; rowId: string; session: DeskSessionView }
  | { kind: 'group'; rowId: string; group: DeskGroupView }

export type DeskSpaceSummary = {
  id: string
  name: string
  color: string
  itemCount: number
  noticeDot?: DeskNoticeDotKind | ''
}

export type DeckDeskGroup = {
  id: string
  name: string
  color: string
  collapsed: boolean
  sessionIds: string[]
  createdAt: number
  updatedAt: number
}

export type DeckDeskItem =
  | { type: 'session'; sessionId: string }
  | { type: 'group'; group: DeckDeskGroup }

export type DeckDeskBoard = {
  items: DeckDeskItem[]
}

export type DeckDeskSpace = DeckDeskBoard & {
  id: string
  name: string
  color: string
  createdAt: number
  updatedAt: number
}

export type DeckDeskSpaces = {
  desks: DeckDeskSpace[]
}

export type DeskGroupDisbandMode = 'dissolve' | 'remove-with-sessions'

export type DeskGroupDisbandPlan = {
  mode: DeskGroupDisbandMode
  groupId: string
  groupName: string
  leavingSessions: number
  keepingSessions: number
}

export type DeskSpaceDeletePlan = {
  deskId: string
  deskName: string
  leavingSessions: number
  canDelete: boolean
  nextActiveDeskId: string
}
