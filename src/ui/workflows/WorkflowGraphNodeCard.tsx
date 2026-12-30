// ComfyUI 风格圆角矩形工作流节点卡：左侧输入插槽、右侧输出插槽、顶栏自由拖拽、右键菜单与实时运行态反馈。

import * as React from 'react'
import { Box, Button, Stack, Tooltip, Typography } from '@mui/material'
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded'
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined'
import TerminalOutlinedIcon from '@mui/icons-material/TerminalOutlined'
import type { WorkflowNodeLiveOutput } from '../../scheduler/workflowEventReducer'
import type { WorkflowNode, WorkflowNodeRunRecord } from '../../scheduler/types'
import { SettingsPill } from '../settings/SettingsSurfaces'
import { colorMixVar } from '../theme/deckMuiTheme'
import {
  CANVAS_NODE_PORT_Y,
  CANVAS_NODE_WIDTH,
  type NodePosition,
} from './canvasLayout'
import { extractReferencedPlaceholders, WORKFLOW_NODE_STATUS_META } from './workflowGraph'

export type PortKind = 'input' | 'output'

export type WorkflowGraphNodeCardProps = {
  node: WorkflowNode
  position: NodePosition
  selected: boolean
  isConnectTarget: boolean
  pluginName: string
  runRecord?: WorkflowNodeRunRecord
  liveOutput?: WorkflowNodeLiveOutput
  onSelect: (nodeId: string) => void
  onStartDragNode: (nodeId: string, event: React.PointerEvent<HTMLElement>) => void
  onStartConnect: (nodeId: string, portKind: PortKind, event: React.PointerEvent<HTMLElement>) => void
  onContextMenu: (nodeId: string, event: React.MouseEvent<HTMLElement>) => void
  onOpenSession?: (sessionId: string) => void
}

function resolveNodeBorderShadow(args: {
  selected: boolean
  isConnectTarget: boolean
  status?: WorkflowNodeRunRecord['status']
}): string {
  if (args.isConnectTarget) return '0 0 0 2.5px var(--deck-accent), var(--deck-card-shadow)'
  if (args.status === 'waiting_permission' || args.status === 'waiting_input') {
    return '0 0 0 2.5px var(--deck-warning), var(--deck-card-shadow)'
  }
  if (args.status === 'failed') return '0 0 0 2.5px var(--deck-danger), var(--deck-card-shadow)'
  if (args.status === 'running') return '0 0 0 2.5px var(--deck-accent), var(--deck-card-shadow)'
  if (args.selected) return '0 0 0 2px var(--deck-accent), var(--deck-card-shadow)'
  return 'var(--deck-card-shadow)'
}

function PortSocket(props: {
  nodeId: string
  kind: PortKind
  active: boolean
  highlighted: boolean
  title: string
  onStartConnect: (nodeId: string, kind: PortKind, event: React.PointerEvent<HTMLElement>) => void
}) {
  const { nodeId, kind, active, highlighted, title, onStartConnect } = props
  const isInput = kind === 'input'
  return (
    <Tooltip title={title} placement={isInput ? 'left' : 'right'}>
      <Box
        data-port-node-id={nodeId}
        data-port-kind={kind}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.stopPropagation()
          onStartConnect(nodeId, kind, event)
        }}
        sx={{
          position: 'absolute',
          top: CANVAS_NODE_PORT_Y - 9,
          ...(isInput ? { left: -9 } : { right: -9 }),
          width: 18,
          height: 18,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          cursor: 'crosshair',
          zIndex: 4,
          '&:hover > span': {
            transform: 'scale(1.28)',
            bgcolor: 'var(--deck-accent)',
          },
        }}
      >
        <Box
          component="span"
          sx={{
            width: 12,
            height: 12,
            borderRadius: '50%',
            bgcolor: highlighted || active ? 'var(--deck-accent)' : 'var(--deck-surface)',
            border: '2.5px solid',
            borderColor: highlighted || active ? 'var(--deck-accent)' : 'var(--deck-text-muted)',
            boxShadow: highlighted ? '0 0 0 4px var(--deck-accent-soft)' : 'none',
            transition: 'transform .12s ease, background-color .12s ease, box-shadow .12s ease',
          }}
        />
      </Box>
    </Tooltip>
  )
}

function NodePreviewBody(props: {
  node: WorkflowNode
  pluginName: string
  refs: readonly string[]
}) {
  const { node, pluginName, refs } = props
  const snippet =
    node.kind === 'agent'
      ? node.prompt.trim() || '（点击节点编辑发送给 Agent 的指令）'
      : [node.command, ...node.args].filter(Boolean).join(' ') || '（点击节点编辑程序命令）'

  return (
    <Stack spacing={0.75} sx={{ px: 1.5, pt: 0.75, pb: 1.25 }}>
      <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
        <SettingsPill tone={node.kind === 'agent' ? 'info' : 'muted'} sx={{ minHeight: 20, fontSize: 11 }}>
          {node.kind === 'agent' ? pluginName : '本机程序'}
        </SettingsPill>
        <SettingsPill tone="muted" sx={{ minHeight: 20, fontSize: 11, maxWidth: 130 }}>
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {node.cwd || '.'}
          </Box>
        </SettingsPill>
      </Stack>

      <Typography
        variant="caption"
        sx={{
          color: 'var(--deck-text-muted)',
          fontFamily: node.kind === 'program' ? 'var(--deck-mono-font)' : 'inherit',
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          lineHeight: 1.45,
          minHeight: 34,
        }}
      >
        {snippet}
      </Typography>

      {refs.length > 0 ? (
        <Stack direction="row" spacing={0.45} sx={{ flexWrap: 'wrap', rowGap: 0.45 }}>
          {refs.slice(0, 3).map((token) => (
            <SettingsPill
              key={token}
              tone="info"
              sx={{ minHeight: 18, px: 0.65, fontSize: 10.5, fontFamily: 'var(--deck-mono-font)' }}
            >
              {`{{${token}}}`}
            </SettingsPill>
          ))}
        </Stack>
      ) : null}
    </Stack>
  )
}

function NodeLiveFooter(props: {
  runRecord: WorkflowNodeRunRecord
  liveOutput?: WorkflowNodeLiveOutput
  onOpenSession?: (sessionId: string) => void
}) {
  const { runRecord, liveOutput, onOpenSession } = props
  const statusMeta = WORKFLOW_NODE_STATUS_META[runRecord.status]
  const waitingHuman =
    runRecord.status === 'waiting_permission' || runRecord.status === 'waiting_input'
  const preview = (runRecord.error || runRecord.output_text || liveOutput?.stdout || '').trim()

  return (
    <Box
      sx={{
        px: 1.25,
        py: 0.75,
        bgcolor: waitingHuman || runRecord.status === 'failed'
          ? 'var(--deck-danger-soft)'
          : 'var(--deck-surface-muted)',
        borderBottomLeftRadius: 16,
        borderBottomRightRadius: 16,
      }}
    >
      <Stack spacing={0.5}>
        <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="space-between">
          <Stack direction="row" spacing={0.5} alignItems="center">
            <Box
              component="span"
              sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: statusMeta.dotColor }}
            />
            <Typography variant="caption" sx={{ fontWeight: 800, color: 'var(--deck-text)' }}>
              {statusMeta.label}
            </Typography>
          </Stack>
          {runRecord.session_id && onOpenSession ? (
            <Button
              size="small"
              variant={waitingHuman ? 'contained' : 'text'}
              color={waitingHuman ? 'warning' : 'primary'}
              endIcon={<OpenInNewRoundedIcon sx={{ fontSize: 13 }} />}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onOpenSession(runRecord.session_id!)
              }}
              sx={{ minHeight: 22, px: 0.8, py: 0, fontSize: 11, borderRadius: 999 }}
            >
              {waitingHuman ? '去处理' : '看会话'}
            </Button>
          ) : null}
        </Stack>
        {preview ? (
          <Typography
            variant="caption"
            sx={{
              color: runRecord.error ? 'var(--deck-danger)' : 'var(--deck-text-muted)',
              fontFamily: 'var(--deck-mono-font)',
              fontSize: 11,
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {preview}
          </Typography>
        ) : null}
      </Stack>
    </Box>
  )
}

function NodePortsBanner(props: { depCount: number; outputName: string }) {
  const { depCount, outputName } = props
  const hasOutput = Boolean(outputName)
  return (
    <Stack
      direction="row"
      alignItems="center"
      justifyContent="space-between"
      sx={{ px: 1.5, height: 28, bgcolor: 'var(--deck-surface-muted)' }}
    >
      <Typography variant="caption" sx={{ fontSize: 11, fontWeight: 700, color: 'var(--deck-text-muted)' }}>
        ← 输入 ({depCount})
      </Typography>
      <Typography
        variant="caption"
        sx={{
          fontSize: 11,
          fontWeight: 800,
          color: hasOutput ? 'var(--deck-accent)' : 'var(--deck-text-muted)',
          fontFamily: hasOutput ? 'var(--deck-mono-font)' : 'inherit',
          maxWidth: 145,
        }}
        noWrap
      >
        {hasOutput ? `{{${outputName}}}` : '完成信号'} →
      </Typography>
    </Stack>
  )
}

export function WorkflowGraphNodeCard(props: WorkflowGraphNodeCardProps) {
  const {
    node,
    position,
    selected,
    isConnectTarget,
    pluginName,
    runRecord,
    liveOutput,
    onSelect,
    onStartDragNode,
    onStartConnect,
    onContextMenu,
    onOpenSession,
  } = props

  const refs = React.useMemo(() => extractReferencedPlaceholders(node), [node])
  const isAgent = node.kind === 'agent'
  const headerBg = isAgent
    ? colorMixVar('--deck-accent', 15)
    : colorMixVar('--deck-text-muted', 14)
  const outputName = node.register_output_as?.trim() ?? ''
  const outputLabel = outputName ? `{{${outputName}}}` : '完成信号'
  const cardShadow = resolveNodeBorderShadow({
    selected,
    isConnectTarget,
    status: runRecord?.status,
  })

  return (
    <Box
      data-graph-node-id={node.id}
      onClick={(event) => {
        event.stopPropagation()
        onSelect(node.id)
      }}
      onContextMenu={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onContextMenu(node.id, event)
      }}
      sx={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: CANVAS_NODE_WIDTH,
        transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
        borderRadius: '16px',
        bgcolor: selected ? 'color-mix(in srgb, var(--deck-accent-soft) 36%, var(--deck-surface))' : 'var(--deck-surface)',
        boxShadow: cardShadow,
        cursor: 'grab',
        userSelect: 'none',
        zIndex: selected ? 3 : 2,
        transition: 'box-shadow .14s ease, background-color .14s ease, filter .12s ease',
        '&:hover': {
          boxShadow: selected ? cardShadow : '0 0 0 1.5px var(--deck-accent-ring), var(--deck-card-shadow)',
        },
        '&:active': {
          cursor: 'grabbing',
          filter: 'brightness(0.985)',
        },
      }}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.stopPropagation()
        onStartDragNode(node.id, event)
      }}
    >
      <PortSocket
        nodeId={node.id}
        kind="input"
        active={node.depends_on.length > 0}
        highlighted={isConnectTarget}
        title="依赖输入（可拖入多条上游连线）"
        onStartConnect={onStartConnect}
      />

      <PortSocket
        nodeId={node.id}
        kind="output"
        active={Boolean(outputName)}
        highlighted={false}
        title={`输出端口：${outputLabel}（按住拖向任意下游节点输入口）`}
        onStartConnect={onStartConnect}
      />

      {/* 顶部标题栏 */}
      <Stack
        direction="row"
        spacing={0.75}
        alignItems="center"
        sx={{
          px: 1.5,
          py: 1,
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          bgcolor: headerBg,
        }}
      >
        {isAgent ? (
          <SmartToyOutlinedIcon sx={{ fontSize: 17, color: 'var(--deck-accent)', flexShrink: 0 }} />
        ) : (
          <TerminalOutlinedIcon sx={{ fontSize: 17, color: 'var(--deck-text)', flexShrink: 0 }} />
        )}
        <Typography variant="body2" sx={{ fontWeight: 900, color: 'var(--deck-text)', flex: 1, minWidth: 0 }} noWrap>
          {node.name || node.id}
        </Typography>
        <Typography
          variant="caption"
          sx={{ fontFamily: 'var(--deck-mono-font)', color: 'var(--deck-text-muted)', fontSize: 10.5 }}
        >
          {node.id}
        </Typography>
      </Stack>

      <NodePortsBanner depCount={node.depends_on.length} outputName={outputName} />

      <NodePreviewBody node={node} pluginName={pluginName} refs={refs} />

      {runRecord ? (
        <NodeLiveFooter runRecord={runRecord} liveOutput={liveOutput} onOpenSession={onOpenSession} />
      ) : null}
    </Box>
  )
}
