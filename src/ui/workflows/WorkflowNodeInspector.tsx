// 画布右侧悬浮节点参数检查器：点选任意画布节点即刻编辑其参数、上游占位符插入与连线管理，零 useEffect。

import * as React from 'react'
import {
  Box,
  Button,
  Chip,
  FormControl,
  IconButton,
  InputLabel,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import MoreVertIcon from '@mui/icons-material/MoreVert'
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined'
import TerminalOutlinedIcon from '@mui/icons-material/TerminalOutlined'
import { PERMISSION_POLICY_OPTIONS } from '../../app/SessionHotControls'
import type {
  AgentWorkflowNode,
  PermissionPolicy,
  PluginSummary,
  ProgramWorkflowNode,
  WorkflowNode,
  WorkflowNodeKind,
} from '../../scheduler/types'
import { DependableMenu } from '../components/DependableOverlay'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'
import { collectAncestorPlaceholders } from './workflowGraph'

export type WorkflowNodeInspectorProps = {
  node: WorkflowNode
  allNodes: readonly WorkflowNode[]
  plugins: readonly PluginSummary[]
  disabled: boolean
  canvasDragging?: boolean
  onChange: (next: WorkflowNode, previousId: string) => void
  onDelete: (nodeId: string) => void
  onClose: () => void
}

function parseAllowlist(raw: string): string[] {
  return raw
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function switchNodeKind(
  node: WorkflowNode,
  nextKind: WorkflowNodeKind,
  defaultPluginId: string,
): WorkflowNode {
  if (node.kind === nextKind) return node
  const base = {
    id: node.id,
    name: node.name,
    depends_on: node.depends_on,
    register_output_as: node.register_output_as ?? null,
    literal_placeholder_allowlist: node.literal_placeholder_allowlist ?? [],
  }
  if (nextKind === 'agent') {
    return {
      ...base,
      kind: 'agent',
      plugin_id: defaultPluginId,
      cwd: node.cwd || '.',
      prompt: '',
      permission_policy: 'auto_approve_reads',
    }
  }
  return {
    ...base,
    kind: 'program',
    command: 'node',
    args: ['-e', 'console.log("ok")'],
    cwd: node.cwd || '.',
    stdin: null,
  }
}

function UpstreamPlaceholderBar(props: {
  placeholders: readonly { name: string; fromNodeName: string }[]
  disabled: boolean
  onInsert: (token: string) => void
}) {
  if (props.placeholders.length === 0) return null
  return (
    <Stack spacing={0.5}>
      <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', fontWeight: 700 }}>
        点击插入已连线上游的全局占位符：
      </Typography>
      <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
        {props.placeholders.map((item) => {
          const token = `{{${item.name}}}`
          return (
            <Chip
              key={item.name}
              size="small"
              label={token}
              color="primary"
              variant="outlined"
              disabled={props.disabled}
              onClick={() => props.onInsert(token)}
              sx={{ fontFamily: 'var(--deck-mono-font)', fontSize: 11 }}
            />
          )
        })}
      </Stack>
    </Stack>
  )
}

function InspectorAgentSection(props: {
  node: AgentWorkflowNode
  plugins: readonly PluginSummary[]
  placeholders: readonly { name: string; fromNodeName: string }[]
  disabled: boolean
  onUpdate: (next: AgentWorkflowNode) => void
}) {
  const { node, plugins, placeholders, disabled, onUpdate } = props
  return (
    <Stack spacing={1.25}>
      <FormControl size="small" fullWidth disabled={disabled}>
        <InputLabel id="inspector-plugin-label">Agent 插件</InputLabel>
        <Select
          labelId="inspector-plugin-label"
          label="Agent 插件"
          value={node.plugin_id}
          onChange={(e) => onUpdate({ ...node, plugin_id: String(e.target.value) })}
        >
          {plugins.map((plugin) => (
            <MenuItem key={plugin.id} value={plugin.id}>
              {plugin.name || plugin.id}
            </MenuItem>
          ))}
          {node.plugin_id && !plugins.some((p) => p.id === node.plugin_id) ? (
            <MenuItem value={node.plugin_id}>{node.plugin_id}</MenuItem>
          ) : null}
        </Select>
      </FormControl>

      <FormControl size="small" fullWidth disabled={disabled}>
        <InputLabel id="inspector-policy-label">权限审批策略</InputLabel>
        <Select
          labelId="inspector-policy-label"
          label="权限审批策略"
          value={node.permission_policy ?? 'manual'}
          onChange={(e) => onUpdate({ ...node, permission_policy: e.target.value as PermissionPolicy })}
        >
          {PERMISSION_POLICY_OPTIONS.map((opt) => (
            <MenuItem key={opt.value} value={opt.value}>
              {opt.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>

      <TextField
        size="small"
        fullWidth
        label="工作目录（cwd）"
        value={node.cwd}
        disabled={disabled}
        onChange={(e) => onUpdate({ ...node, cwd: e.target.value })}
      />

      <UpstreamPlaceholderBar
        placeholders={placeholders}
        disabled={disabled}
        onInsert={(token) => onUpdate({ ...node, prompt: node.prompt ? `${node.prompt}${token}` : token })}
      />

      <TextField
        size="small"
        fullWidth
        multiline
        minRows={4}
        label="发送给 Agent 的指令（Prompt）"
        placeholder="输入指令，可用 {{占位符}} 嵌入上游产出"
        value={node.prompt}
        disabled={disabled}
        onChange={(e) => onUpdate({ ...node, prompt: e.target.value })}
      />
    </Stack>
  )
}

function InspectorProgramSection(props: {
  node: ProgramWorkflowNode
  placeholders: readonly { name: string; fromNodeName: string }[]
  disabled: boolean
  onUpdate: (next: ProgramWorkflowNode) => void
}) {
  const { node, placeholders, disabled, onUpdate } = props
  return (
    <Stack spacing={1.25}>
      <TextField
        size="small"
        fullWidth
        label="程序命令（command）"
        placeholder="node / python / pwsh"
        value={node.command}
        disabled={disabled}
        onChange={(e) => onUpdate({ ...node, command: e.target.value })}
      />

      <TextField
        size="small"
        fullWidth
        label="工作目录（cwd）"
        value={node.cwd}
        disabled={disabled}
        onChange={(e) => onUpdate({ ...node, cwd: e.target.value })}
      />

      <UpstreamPlaceholderBar
        placeholders={placeholders}
        disabled={disabled}
        onInsert={(token) => onUpdate({ ...node, args: [...node.args, token] })}
      />

      <TextField
        size="small"
        fullWidth
        multiline
        minRows={3}
        label="命令行参数（每行一个）"
        value={node.args.join('\n')}
        disabled={disabled}
        onChange={(e) => onUpdate({ ...node, args: e.target.value ? e.target.value.split('\n') : [] })}
      />

      <TextField
        size="small"
        fullWidth
        multiline
        minRows={2}
        label="标准输入（stdin，可选）"
        value={node.stdin ?? ''}
        disabled={disabled}
        onChange={(e) => onUpdate({ ...node, stdin: e.target.value ? e.target.value : null })}
      />
    </Stack>
  )
}

function InspectorHeaderBar(props: {
  node: WorkflowNode
  disabled: boolean
  onDelete: (nodeId: string) => void
  onClose: () => void
}) {
  const { node, disabled, onDelete, onClose } = props
  const [menuAnchor, setMenuAnchor] = React.useState<HTMLElement | null>(null)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = React.useState(false)
  const nodeLabel = node.name || node.id

  return (
    <>
      <Stack
        direction="row"
        spacing={0.75}
        alignItems="center"
        justifyContent="space-between"
        sx={{ px: 1.5, py: 1.1, bgcolor: 'var(--deck-surface-muted)', flexShrink: 0 }}
      >
        <Stack
          direction="row"
          spacing={0.5}
          alignItems="center"
          data-testid="inspector-header-left"
          sx={{ minWidth: 0 }}
        >
          {node.kind === 'agent' ? (
            <SmartToyOutlinedIcon sx={{ fontSize: 18, color: 'var(--deck-accent)' }} />
          ) : (
            <TerminalOutlinedIcon sx={{ fontSize: 18, color: 'var(--deck-text-muted)' }} />
          )}
          <Typography variant="subtitle2" sx={{ fontWeight: 900 }} noWrap>
            节点属性
          </Typography>
          <Tooltip title="更多操作">
            <span>
              <IconButton
                size="small"
                disabled={disabled}
                onClick={(e) => setMenuAnchor(e.currentTarget)}
                aria-label="节点更多操作"
                data-testid="inspector-more-btn"
              >
                <MoreVertIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>
        <IconButton size="small" onClick={onClose} aria-label="收起节点属性">
          <CloseIcon fontSize="small" />
        </IconButton>
      </Stack>

      <DependableMenu
        open={Boolean(menuAnchor)}
        anchorEl={menuAnchor}
        onClose={() => setMenuAnchor(null)}
        slotProps={{
          paper: {
            sx: {
              borderRadius: 2,
              minWidth: 156,
              bgcolor: 'var(--deck-surface)',
              boxShadow: 'var(--deck-card-shadow)',
            },
          },
        }}
      >
        <MenuItem
          onClick={() => {
            setMenuAnchor(null)
            setDeleteConfirmOpen(true)
          }}
          sx={{ color: 'var(--deck-danger)' }}
        >
          <ListItemIcon>
            <DeleteOutlineIcon fontSize="small" color="error" />
          </ListItemIcon>
          <ListItemText primary="删除节点" />
        </MenuItem>
      </DependableMenu>

      <ConfirmDialog
        open={deleteConfirmOpen}
        title={`删除节点「${nodeLabel}」`}
        description="删除后该节点及其关联的所有上下游连线会被移除（可通过顶部撤销按钮恢复）。"
        confirmLabel="确认删除"
        tone="error"
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => {
          setDeleteConfirmOpen(false)
          onDelete(node.id)
        }}
      />
    </>
  )
}

function NodeIdField(props: {
  nodeId: string
  otherIds: ReadonlySet<string>
  disabled: boolean
  onCommitId: (nextId: string) => void
}) {
  const { nodeId, otherIds, disabled, onCommitId } = props
  const [draftId, setDraftId] = React.useState(nodeId)
  const trimmed = draftId.trim()
  const errorText = !trimmed
    ? '节点 ID 不能为空'
    : trimmed !== nodeId && otherIds.has(trimmed)
      ? '该节点 ID 已被其他节点占用'
      : ''

  const commitIfValid = () => {
    if (errorText) {
      setDraftId(nodeId)
      return
    }
    if (trimmed !== nodeId) onCommitId(trimmed)
  }

  return (
    <TextField
      size="small"
      fullWidth
      label="节点 ID（唯一标识）"
      value={draftId}
      disabled={disabled}
      error={Boolean(errorText)}
      helperText={errorText || undefined}
      onChange={(e) => setDraftId(e.target.value)}
      onBlur={commitIfValid}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commitIfValid()
        } else if (e.key === 'Escape') {
          setDraftId(nodeId)
        }
      }}
    />
  )
}

function resolveDefaultPluginId(plugins: readonly PluginSummary[]): string {
  return plugins.find((p) => p.enabled && p.health.status === 'ready')?.id ?? plugins[0]?.id ?? 'antigravity'
}

export function WorkflowNodeInspector(props: WorkflowNodeInspectorProps) {
  const { node, allNodes, plugins, disabled, canvasDragging = false, onChange, onDelete, onClose } = props
  const defaultPluginId = resolveDefaultPluginId(plugins)
  const ancestorPlaceholders = React.useMemo(
    () => collectAncestorPlaceholders(allNodes, node.id),
    [allNodes, node.id],
  )
  const otherNodeIds = React.useMemo(
    () => new Set(allNodes.filter((item) => item.id !== node.id).map((item) => item.id)),
    [allNodes, node.id],
  )

  const emit = (next: WorkflowNode) => onChange(next, node.id)

  return (
    <Paper
      elevation={0}
      data-testid="workflow-node-inspector"
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      sx={{
        position: 'absolute',
        top: 12,
        right: 12,
        bottom: 12,
        width: { xs: 320, sm: 400, md: 416 },
        zIndex: 8,
        borderRadius: 3,
        bgcolor: 'var(--deck-surface)',
        boxShadow: 'var(--deck-card-shadow)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        userSelect: canvasDragging ? 'none' : 'auto',
        pointerEvents: canvasDragging ? 'none' : 'auto',
        '& input, & textarea': {
          userSelect: canvasDragging ? 'none' : 'text',
        },
      }}
    >
      <InspectorHeaderBar node={node} disabled={disabled} onDelete={onDelete} onClose={onClose} />

      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          p: 1.75,
          ...customScrollbarHiddenSx,
          '& .MuiOutlinedInput-root': {
            borderRadius: 2,
            bgcolor: 'var(--deck-input-bg)',
            '& .MuiOutlinedInput-notchedOutline': { border: 0 },
            '&.Mui-focused': {
              bgcolor: 'var(--deck-input-focus-bg)',
              boxShadow: '0 0 0 2px var(--deck-accent-ring)',
            },
          },
        }}
      >
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={0.75}>
            <Button
              size="small"
              variant={node.kind === 'agent' ? 'contained' : 'text'}
              fullWidth
              disabled={disabled}
              onClick={() => emit(switchNodeKind(node, 'agent', defaultPluginId))}
              sx={{ borderRadius: 999, boxShadow: 'none' }}
            >
              Agent 节点
            </Button>
            <Button
              size="small"
              variant={node.kind === 'program' ? 'contained' : 'text'}
              fullWidth
              disabled={disabled}
              onClick={() => emit(switchNodeKind(node, 'program', defaultPluginId))}
              sx={{ borderRadius: 999, boxShadow: 'none' }}
            >
              纯程序节点
            </Button>
          </Stack>

          <TextField
            size="small"
            fullWidth
            label="节点名称"
            value={node.name}
            disabled={disabled}
            onChange={(e) => emit({ ...node, name: e.target.value })}
          />

          <NodeIdField
            key={node.id}
            nodeId={node.id}
            otherIds={otherNodeIds}
            disabled={disabled}
            onCommitId={(nextId) => emit({ ...node, id: nextId })}
          />

          <TextField
            size="small"
            fullWidth
            label="输出注册为占位符（可选）"
            placeholder="填名称后右侧输出口即暴露 {{名称}}"
            value={node.register_output_as ?? ''}
            disabled={disabled}
            onChange={(e) =>
              emit({ ...node, register_output_as: e.target.value.trim() ? e.target.value : null })
            }
          />

          {node.kind === 'agent' ? (
            <InspectorAgentSection
              node={node}
              plugins={plugins}
              placeholders={ancestorPlaceholders}
              disabled={disabled}
              onUpdate={emit}
            />
          ) : (
            <InspectorProgramSection
              node={node}
              placeholders={ancestorPlaceholders}
              disabled={disabled}
              onUpdate={emit}
            />
          )}

          <TextField
            size="small"
            fullWidth
            label="节点字面占位符白名单（逗号分隔）"
            value={(node.literal_placeholder_allowlist ?? []).join(', ')}
            disabled={disabled}
            onChange={(e) => emit({ ...node, literal_placeholder_allowlist: parseAllowlist(e.target.value) })}
          />
        </Stack>
      </Box>
    </Paper>
  )
}
