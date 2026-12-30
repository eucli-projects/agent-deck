// 调度任务 DAG 拓扑分层、占位符静态分析、状态元信息与可一键试跑的内置模板。

import type {
  AgentWorkflowNode,
  PermissionPolicy,
  ProgramWorkflowNode,
  WorkflowInput,
  WorkflowNode,
  WorkflowNodeStatus,
  WorkflowRunStatus,
} from '../../scheduler/types'
import type { SettingsSurfaceTone } from '../settings/SettingsSurfaces'

export type DagStage = {
  stageIndex: number
  isCycleFallback: boolean
  nodes: WorkflowNode[]
}

export type WorkflowStatusBadgeMeta = {
  label: string
  tone: SettingsSurfaceTone
  dotColor: string
}

export const WORKFLOW_RUN_STATUS_META: Record<WorkflowRunStatus, WorkflowStatusBadgeMeta> = {
  pending: { label: '排队中', tone: 'muted', dotColor: 'var(--deck-text-muted)' },
  running: { label: '运行中', tone: 'info', dotColor: 'var(--deck-accent)' },
  completed: { label: '已完成', tone: 'selected', dotColor: 'var(--deck-success)' },
  failed: { label: '执行失败', tone: 'danger', dotColor: 'var(--deck-danger)' },
  cancelled: { label: '已中止', tone: 'muted', dotColor: 'var(--deck-warning)' },
}

export const WORKFLOW_NODE_STATUS_META: Record<WorkflowNodeStatus, WorkflowStatusBadgeMeta> = {
  pending: { label: '等待上游', tone: 'muted', dotColor: 'var(--deck-text-muted)' },
  running: { label: '执行中', tone: 'info', dotColor: 'var(--deck-accent)' },
  waiting_permission: { label: '等待审批', tone: 'danger', dotColor: 'var(--deck-warning)' },
  waiting_input: { label: '等待输入', tone: 'danger', dotColor: 'var(--deck-warning)' },
  completed: { label: '已完成', tone: 'selected', dotColor: 'var(--deck-success)' },
  failed: { label: '失败', tone: 'danger', dotColor: 'var(--deck-danger)' },
  cancelled: { label: '已取消', tone: 'muted', dotColor: 'var(--deck-warning)' },
  skipped: { label: '已跳过', tone: 'muted', dotColor: 'var(--deck-text-muted)' },
}

const PLACEHOLDER_RE = /\{\{([^{}\s]+)\}\}/g

function buildDagAdjacency(nodes: readonly WorkflowNode[]): {
  byId: Map<string, WorkflowNode>
  inDegree: Map<string, number>
  children: Map<string, string[]>
} {
  const byId = new Map<string, WorkflowNode>()
  const inDegree = new Map<string, number>()
  const children = new Map<string, string[]>()
  for (const node of nodes) {
    byId.set(node.id, node)
    inDegree.set(node.id, 0)
    children.set(node.id, [])
  }
  for (const node of nodes) {
    const seenDeps = new Set<string>()
    for (const dep of node.depends_on) {
      if (!byId.has(dep) || dep === node.id || seenDeps.has(dep)) continue
      seenDeps.add(dep)
      inDegree.set(node.id, (inDegree.get(node.id) ?? 0) + 1)
      children.get(dep)?.push(node.id)
    }
  }
  return { byId, inDegree, children }
}

function advanceDagFrontier(
  stageNodes: readonly WorkflowNode[],
  children: ReadonlyMap<string, string[]>,
  inDegree: Map<string, number>,
): string[] {
  const nextFrontier: string[] = []
  for (const node of stageNodes) {
    for (const childId of children.get(node.id) ?? []) {
      const remaining = (inDegree.get(childId) ?? 1) - 1
      inDegree.set(childId, remaining)
      if (remaining === 0) nextFrontier.push(childId)
    }
  }
  return nextFrontier
}

export function computeDagLayers(nodes: readonly WorkflowNode[]): DagStage[] {
  if (nodes.length === 0) return []
  const { byId, inDegree, children } = buildDagAdjacency(nodes)
  const stages: DagStage[] = []
  const placed = new Set<string>()
  let frontier = nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0).map((n) => n.id)

  while (frontier.length > 0) {
    const stageNodes: WorkflowNode[] = []
    for (const id of frontier) {
      if (placed.has(id)) continue
      placed.add(id)
      const node = byId.get(id)
      if (node) stageNodes.push(node)
    }
    if (stageNodes.length > 0) {
      stages.push({ stageIndex: stages.length, isCycleFallback: false, nodes: stageNodes })
    }
    frontier = advanceDagFrontier(stageNodes, children, inDegree)
  }

  const leftovers = nodes.filter((n) => !placed.has(n.id))
  if (leftovers.length > 0) {
    stages.push({ stageIndex: stages.length, isCycleFallback: true, nodes: leftovers })
  }
  return stages
}

export function collectAncestorPlaceholders(
  nodes: readonly WorkflowNode[],
  targetNodeId: string,
): { name: string; fromNodeId: string; fromNodeName: string }[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const target = byId.get(targetNodeId)
  if (!target) return []

  const visited = new Set<string>()
  const seenNames = new Set<string>()
  const stack = [...target.depends_on]
  const out: { name: string; fromNodeId: string; fromNodeName: string }[] = []

  while (stack.length > 0) {
    const id = stack.pop()
    if (!id || id === targetNodeId || visited.has(id)) continue
    visited.add(id)
    const node = byId.get(id)
    if (!node) continue
    const reg = node.register_output_as?.trim()
    if (reg && !seenNames.has(reg)) {
      seenNames.add(reg)
      out.push({ name: reg, fromNodeId: node.id, fromNodeName: node.name || node.id })
    }
    for (const parentId of node.depends_on) stack.push(parentId)
  }
  return out
}

const VALID_POLICIES = new Set<PermissionPolicy>([
  'manual',
  'auto_approve',
  'auto_approve_reads',
  'auto_deny',
])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function readOptionalStringArray(
  value: unknown,
  fieldLabel: string,
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, value: [] }
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    return { ok: false, error: `${fieldLabel} 必须是字符串数组` }
  }
  return { ok: true, value: [...value] }
}

function readOptionalEnv(
  value: unknown,
  nodeId: string,
): { ok: true; value?: Record<string, string> } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true }
  if (!isPlainObject(value)) return { ok: false, error: `节点 ${nodeId} 的 env 必须是键值对象` }
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(value)) {
    if (typeof v !== 'string') return { ok: false, error: `节点 ${nodeId} 的 env.${k} 必须是字符串` }
    out[k] = v
  }
  return { ok: true, value: out }
}

function parseAgentNodeFields(
  raw: Record<string, unknown>,
  base: Omit<AgentWorkflowNode, 'kind' | 'plugin_id' | 'prompt' | 'permission_policy'>,
): { ok: true; node: AgentWorkflowNode } | { ok: false; error: string } {
  if (typeof raw.plugin_id !== 'string' || !raw.plugin_id.trim()) {
    return { ok: false, error: `Agent 节点 ${base.id} 缺少非空 plugin_id` }
  }
  if (typeof raw.prompt !== 'string') {
    return { ok: false, error: `Agent 节点 ${base.id} 缺少字符串 prompt` }
  }
  const policy =
    typeof raw.permission_policy === 'string' && VALID_POLICIES.has(raw.permission_policy as PermissionPolicy)
      ? (raw.permission_policy as PermissionPolicy)
      : undefined
  return {
    ok: true,
    node: {
      ...base,
      kind: 'agent',
      plugin_id: raw.plugin_id.trim(),
      prompt: raw.prompt,
      ...(policy ? { permission_policy: policy } : {}),
    },
  }
}

function parseProgramNodeFields(
  raw: Record<string, unknown>,
  base: Omit<ProgramWorkflowNode, 'kind' | 'command' | 'args' | 'stdin'>,
): { ok: true; node: ProgramWorkflowNode } | { ok: false; error: string } {
  if (typeof raw.command !== 'string' || !raw.command.trim()) {
    return { ok: false, error: `纯程序节点 ${base.id} 缺少非空 command` }
  }
  const args = readOptionalStringArray(raw.args, `纯程序节点 ${base.id} 的 args`)
  if (!args.ok) return args
  return {
    ok: true,
    node: {
      ...base,
      kind: 'program',
      command: raw.command.trim(),
      args: args.value,
      stdin: typeof raw.stdin === 'string' ? raw.stdin : null,
    },
  }
}

function nonEmptyString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback
}

function optionalTrimmedString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function parseSingleWorkflowNode(
  raw: unknown,
  index: number,
  seenIds: Set<string>,
): { ok: true; node: WorkflowNode } | { ok: false; error: string } {
  if (!isPlainObject(raw)) return { ok: false, error: `第 ${index + 1} 个节点必须是对象` }
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!id) return { ok: false, error: `第 ${index + 1} 个节点缺少非空字符串 id` }
  if (seenIds.has(id)) return { ok: false, error: `节点 ID 重复：${id}` }
  seenIds.add(id)

  const deps = readOptionalStringArray(raw.depends_on, `节点 ${id} 的 depends_on`)
  if (!deps.ok) return deps
  const allowlist = readOptionalStringArray(raw.literal_placeholder_allowlist, `节点 ${id} 的 literal_placeholder_allowlist`)
  if (!allowlist.ok) return allowlist
  const env = readOptionalEnv(raw.env, id)
  if (!env.ok) return env

  const base = {
    id,
    name: nonEmptyString(raw.name, id),
    depends_on: deps.value,
    register_output_as: optionalTrimmedString(raw.register_output_as),
    literal_placeholder_allowlist: allowlist.value,
    cwd: nonEmptyString(raw.cwd, '.'),
    ...(env.value ? { env: env.value } : {}),
  }

  if (raw.kind === 'agent') return parseAgentNodeFields(raw, base)
  if (raw.kind === 'program') return parseProgramNodeFields(raw, base)
  return { ok: false, error: `节点 ${id} 的 kind 仅支持 agent 或 program` }
}

export function parseWorkflowInputJson(
  raw: string,
): { ok: true; value: WorkflowInput } | { ok: false; error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return { ok: false, error: `JSON 语法错误：${String((err as { message?: string })?.message || err)}` }
  }
  if (!isPlainObject(parsed)) return { ok: false, error: '顶层必须是 JSON 对象' }
  if (typeof parsed.name !== 'string' || !parsed.name.trim()) {
    return { ok: false, error: '缺少非空字符串字段 name' }
  }
  if (parsed.description !== undefined && typeof parsed.description !== 'string') {
    return { ok: false, error: '字段 description 必须是字符串' }
  }
  const allowlist = readOptionalStringArray(parsed.literal_placeholder_allowlist, 'literal_placeholder_allowlist')
  if (!allowlist.ok) return allowlist
  if (!Array.isArray(parsed.nodes)) return { ok: false, error: '缺少数组字段 nodes' }

  const seenIds = new Set<string>()
  const nodes: WorkflowNode[] = []
  for (let i = 0; i < parsed.nodes.length; i += 1) {
    const res = parseSingleWorkflowNode(parsed.nodes[i], i, seenIds)
    if (!res.ok) return res
    nodes.push(res.node)
  }

  return {
    ok: true,
    value: {
      name: parsed.name,
      description: typeof parsed.description === 'string' ? parsed.description : '',
      literal_placeholder_allowlist: allowlist.value,
      nodes,
    },
  }
}

export function extractReferencedPlaceholders(node: WorkflowNode): string[] {
  const texts: string[] = []
  if (node.kind === 'agent') {
    texts.push(node.prompt)
    for (const val of Object.values(node.env ?? {})) texts.push(val)
  } else {
    texts.push(...node.args)
    if (node.stdin) texts.push(node.stdin)
    for (const val of Object.values(node.env ?? {})) texts.push(val)
  }
  const found: string[] = []
  const seen = new Set<string>()
  for (const text of texts) {
    PLACEHOLDER_RE.lastIndex = 0
    let match = PLACEHOLDER_RE.exec(text)
    while (match) {
      const token = match[1]
      if (token && !seen.has(token)) {
        seen.add(token)
        found.push(token)
      }
      match = PLACEHOLDER_RE.exec(text)
    }
  }
  return found
}

function sortedRecordEntries<T>(record?: Readonly<Record<string, T>> | null): [string, T][] {
  if (!record) return []
  return Object.entries(record).sort(([a], [b]) => a.localeCompare(b))
}

function canonicalizeWorkflowNode(node: WorkflowNode): Record<string, unknown> {
  const common = {
    id: node.id,
    name: node.name || node.id,
    kind: node.kind,
    depends_on: [...node.depends_on],
    register_output_as: node.register_output_as?.trim() || null,
    literal_placeholder_allowlist: [...(node.literal_placeholder_allowlist ?? [])],
    cwd: node.cwd || '.',
    env: sortedRecordEntries(node.env),
  }
  if (node.kind === 'agent') {
    return {
      ...common,
      plugin_id: node.plugin_id,
      prompt: node.prompt,
      permission_policy: node.permission_policy ?? 'manual',
      options: sortedRecordEntries(node.options),
    }
  }
  return {
    ...common,
    command: node.command,
    args: [...node.args],
    stdin: node.stdin ?? null,
  }
}

/**
 * 计算与服务端默认序列化形态（缺省 options/env/allowlist/null 归一化）完全等价的工作流内容签名，
 * 避免前后端 JSON 可选字段省略策略差异导致保存后“未保存黄点”无法熄灭。
 */
export function canonicalWorkflowInputSignature(input: WorkflowInput): string {
  return JSON.stringify({
    name: input.name,
    description: input.description ?? '',
    literal_placeholder_allowlist: [...(input.literal_placeholder_allowlist ?? [])],
    nodes: input.nodes.map(canonicalizeWorkflowNode),
  })
}

export function countWorkflowNodes(nodes: readonly WorkflowNode[]): {
  agentCount: number
  programCount: number
} {
  let agentCount = 0
  let programCount = 0
  for (const node of nodes) {
    if (node.kind === 'agent') agentCount += 1
    else programCount += 1
  }
  return { agentCount, programCount }
}

export function formatShortTime(raw?: string | null): string {
  if (!raw) return '—'
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return raw
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export type WorkflowPresetTemplate = {
  id: string
  label: string
  hint: string
  build: (defaultPluginId: string) => WorkflowInput
}

export const WORKFLOW_PRESET_TEMPLATES: readonly WorkflowPresetTemplate[] = [
  {
    id: 'parallel-program-demo',
    label: '并行程序汇聚示例（零 Token 极速可跑）',
    hint: '两个纯程序节点并行采集环境信息，再由下游节点汇聚输出，适合一键验证调度与占位符替换',
    build: () => ({
      name: '双路并行采集与汇总示例',
      description: '展示无并发上限并行扇出 + 全局中英文 {{占位符}} 显式注册与下游汇合',
      literal_placeholder_allowlist: [],
      nodes: [
        {
          id: 'branch_a',
          name: '采集分支 A',
          kind: 'program',
          depends_on: [],
          register_output_as: '分支A结果',
          command: 'node',
          args: ['-e', 'console.log("Branch A ready @ " + new Date().toISOString())'],
          cwd: '.',
        },
        {
          id: 'branch_b',
          name: '采集分支 B',
          kind: 'program',
          depends_on: [],
          register_output_as: 'branch_b_out',
          command: 'node',
          args: ['-e', 'console.log("Branch B platform=" + process.platform)'],
          cwd: '.',
        },
        {
          id: 'merge',
          name: '汇合输出',
          kind: 'program',
          depends_on: ['branch_a', 'branch_b'],
          register_output_as: '最终汇总',
          command: 'node',
          args: [
            '-e',
            'console.log("=== 汇总结果 ===\\n" + process.argv[1] + "\\n" + process.argv[2])',
            '{{分支A结果}}',
            '{{branch_b_out}}',
          ],
          cwd: '.',
        },
      ],
    }),
  },
  {
    id: 'hybrid-agent-dag',
    label: '并行双 Agent 调研 + 汇合总结',
    hint: '两个 Agent 并行从不同视角分析并显式注册产出，最后交由汇总 Agent 整合交付',
    build: (defaultPluginId: string) => {
      const pid = defaultPluginId || 'antigravity'
      return {
        name: '并行双视角调研与汇总',
        description: '两个上游 Agent 并行分析并通过 {{占位符}} 交给下游汇总节点',
        literal_placeholder_allowlist: [],
        nodes: [
          {
            id: 'tech_scan',
            name: '技术可行性分析',
            kind: 'agent',
            depends_on: [],
            register_output_as: '技术视角',
            plugin_id: pid,
            cwd: '.',
            permission_policy: 'auto_approve_reads',
            prompt: '请用 3 条简洁要点概括当前项目的核心技术架构优势。',
          },
          {
            id: 'risk_scan',
            name: '风险与边界审查',
            kind: 'agent',
            depends_on: [],
            register_output_as: '风险视角',
            plugin_id: pid,
            cwd: '.',
            permission_policy: 'auto_approve_reads',
            prompt: '请用 3 条简洁要点列出当前项目最需要关注的工程风险或边界条件。',
          },
          {
            id: 'synthesize',
            name: '整合行动建议',
            kind: 'agent',
            depends_on: ['tech_scan', 'risk_scan'],
            register_output_as: '最终方案',
            plugin_id: pid,
            cwd: '.',
            permission_policy: 'auto_approve_reads',
            prompt:
              '请综合以下两路并行分析结果，输出一份 200 字以内的可执行建议：\n\n【技术视角】\n{{技术视角}}\n\n【风险视角】\n{{风险视角}}',
          },
        ],
      }
    },
  },
]
