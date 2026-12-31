// 调度任务资产卡片顶部迷你 DAG 拓扑缩略图：
// 复用工作流画布坐标算法与贝塞尔连线计算，真实还原用户保存的节点布局与连线流向（纯 SVG，零副作用）。

import * as React from 'react'
import { Box, Typography } from '@mui/material'
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import type { WorkflowNode } from '../../scheduler/types'
import { colorMixVar } from '../theme/deckMuiTheme'
import {
  CANVAS_NODE_WIDTH,
  computeBezierWire,
  loadSavedNodePositions,
  reconcileNodePositions,
  type NodePosition,
} from './canvasLayout'

const PREVIEW_NODE_W = CANVAS_NODE_WIDTH
const PREVIEW_NODE_H = 128
const PREVIEW_PAD = 42

type MiniGraphLayout = {
  viewBox: string
  nodes: Array<{ id: string; kind: WorkflowNode['kind']; x: number; y: number }>
  wires: Array<{ key: string; path: string }>
}

function buildMiniGraphLayout(workflowId: string, nodes: readonly WorkflowNode[]): MiniGraphLayout | null {
  if (nodes.length === 0) return null
  const saved = loadSavedNodePositions(workflowId)
  const positions: Record<string, NodePosition> = reconcileNodePositions(nodes, saved)

  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY

  const mappedNodes = nodes.map((node) => {
    const pos = positions[node.id] ?? { x: 0, y: 0 }
    minX = Math.min(minX, pos.x)
    minY = Math.min(minY, pos.y)
    maxX = Math.max(maxX, pos.x + PREVIEW_NODE_W)
    maxY = Math.max(maxY, pos.y + PREVIEW_NODE_H)
    return { id: node.id, kind: node.kind, x: pos.x, y: pos.y }
  })

  const posById = new Map(mappedNodes.map((n) => [n.id, n]))
  const wires: Array<{ key: string; path: string }> = []
  for (const node of nodes) {
    const target = posById.get(node.id)
    if (!target) continue
    for (const depId of node.depends_on) {
      const source = posById.get(depId)
      if (!source) continue
      const wire = computeBezierWire(
        source.x + PREVIEW_NODE_W,
        source.y + PREVIEW_NODE_H / 2,
        target.x,
        target.y + PREVIEW_NODE_H / 2,
      )
      wires.push({ key: `${depId}->${node.id}`, path: wire.path })
    }
  }

  const rawW = Math.max(maxX - minX, PREVIEW_NODE_W)
  const rawH = Math.max(maxY - minY, PREVIEW_NODE_H)
  const targetRatio = 2.35
  let vbW = rawW + PREVIEW_PAD * 2
  let vbH = rawH + PREVIEW_PAD * 2
  if (vbW / vbH < targetRatio) vbW = vbH * targetRatio
  else vbH = vbW / targetRatio

  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  const vbX = Math.round(cx - vbW / 2)
  const vbY = Math.round(cy - vbH / 2)

  return {
    viewBox: `${vbX} ${vbY} ${Math.round(vbW)} ${Math.round(vbH)}`,
    nodes: mappedNodes,
    wires,
  }
}

export function WorkflowMiniGraphPreview(props: {
  workflowId: string
  nodes: readonly WorkflowNode[]
}) {
  const { workflowId, nodes } = props
  const layout = React.useMemo(() => buildMiniGraphLayout(workflowId, nodes), [workflowId, nodes])

  return (
    <Box
      data-testid={`workflow-mini-preview-${workflowId}`}
      sx={{
        position: 'relative',
        width: '100%',
        height: 128,
        overflow: 'hidden',
        bgcolor: 'var(--deck-canvas)',
        backgroundImage: `radial-gradient(${colorMixVar('--deck-text-muted', 22)} 1px, transparent 1px)`,
        backgroundSize: '14px 14px',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      {layout ? (
        <svg
          width="100%"
          height="100%"
          viewBox={layout.viewBox}
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
          style={{ display: 'block' }}
        >
          {layout.wires.map((wire) => (
            <path
              key={wire.key}
              d={wire.path}
              fill="none"
              stroke="var(--deck-accent)"
              strokeOpacity={0.55}
              strokeWidth={10}
              strokeLinecap="round"
            />
          ))}
          {layout.nodes.map((node) => {
            const isAgent = node.kind === 'agent'
            const fill = isAgent ? 'var(--deck-surface)' : 'var(--deck-surface-muted)'
            const stroke = isAgent ? 'var(--deck-accent)' : 'var(--deck-secondary)'
            return (
              <g key={node.id} transform={`translate(${node.x}, ${node.y})`}>
                <rect
                  width={PREVIEW_NODE_W}
                  height={PREVIEW_NODE_H}
                  rx={24}
                  ry={24}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={9}
                  strokeOpacity={0.85}
                />
                <rect
                  x={18}
                  y={22}
                  width={PREVIEW_NODE_W * 0.52}
                  height={20}
                  rx={10}
                  fill={stroke}
                  fillOpacity={0.55}
                />
                <rect
                  x={18}
                  y={58}
                  width={PREVIEW_NODE_W * 0.78}
                  height={14}
                  rx={7}
                  fill="var(--deck-text-muted)"
                  fillOpacity={0.28}
                />
                <rect
                  x={18}
                  y={84}
                  width={PREVIEW_NODE_W * 0.6}
                  height={14}
                  rx={7}
                  fill="var(--deck-text-muted)"
                  fillOpacity={0.2}
                />
              </g>
            )
          })}
        </svg>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.5, opacity: 0.65 }}>
          <AccountTreeOutlinedIcon sx={{ fontSize: 24, color: 'var(--deck-text-muted)' }} />
          <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', fontWeight: 700 }}>
            空白工作流画布
          </Typography>
        </Box>
      )}
    </Box>
  )
}
