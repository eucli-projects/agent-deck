// ComfyUI 风格贝塞尔连线层：绘制节点间有向连线、拖拽预览线、占位符中点标签与悬停断开按钮。

import * as React from 'react'
import type { WorkflowNode, WorkflowNodeRunRecord } from '../../scheduler/types'
import {
  computeBezierWire,
  getInputPortPoint,
  getOutputPortPoint,
  type NodePosition,
} from './canvasLayout'

export type PendingWireDraft = {
  fromX: number
  fromY: number
  toX: number
  toY: number
  hasPlaceholder: boolean
}

export type WorkflowCanvasWiresProps = {
  nodes: readonly WorkflowNode[]
  positions: Readonly<Record<string, NodePosition>>
  selectedNodeId: string
  activeRunNodesById?: ReadonlyMap<string, WorkflowNodeRunRecord>
  pendingWire: PendingWireDraft | null
  onDisconnect: (fromNodeId: string, toNodeId: string) => void
}

type ResolvedEdge = {
  key: string
  fromId: string
  toId: string
  path: string
  midX: number
  midY: number
  placeholder: string
  highlighted: boolean
  activeFlow: boolean
}

function buildResolvedEdges(args: {
  nodes: readonly WorkflowNode[]
  positions: Readonly<Record<string, NodePosition>>
  selectedNodeId: string
  activeRunNodesById?: ReadonlyMap<string, WorkflowNodeRunRecord>
}): ResolvedEdge[] {
  const byId = new Map(args.nodes.map((n) => [n.id, n]))
  const edges: ResolvedEdge[] = []
  for (const target of args.nodes) {
    const toPos = args.positions[target.id]
    if (!toPos) continue
    const end = getInputPortPoint(toPos)
    const targetRun = args.activeRunNodesById?.get(target.id)
    for (const depId of target.depends_on) {
      const source = byId.get(depId)
      const fromPos = args.positions[depId]
      if (!source || !fromPos) continue
      const start = getOutputPortPoint(fromPos)
      const wire = computeBezierWire(start.x, start.y, end.x, end.y)
      const srcRun = args.activeRunNodesById?.get(depId)
      edges.push({
        key: `${depId}->${target.id}`,
        fromId: depId,
        toId: target.id,
        path: wire.path,
        midX: wire.midX,
        midY: wire.midY,
        placeholder: source.register_output_as?.trim() ?? '',
        highlighted: args.selectedNodeId === depId || args.selectedNodeId === target.id,
        activeFlow: srcRun?.status === 'completed' && targetRun?.status === 'running',
      })
    }
  }
  return edges
}

function WireMidpointTag(props: {
  edgeKey: string
  midX: number
  midY: number
  labelText: string
  hovered: boolean
  onDisconnect: () => void
}) {
  const { edgeKey, midX, midY, labelText, hovered, onDisconnect } = props
  if (hovered) {
    return (
      <g
        data-wire-disconnect={edgeKey}
        transform={`translate(${midX}, ${midY})`}
        style={{ cursor: 'pointer', pointerEvents: 'auto' }}
        onMouseDown={(event) => {
          event.stopPropagation()
          event.preventDefault()
        }}
        onPointerDown={(event) => {
          event.stopPropagation()
          event.preventDefault()
        }}
        onClick={(event) => {
          event.stopPropagation()
          onDisconnect()
        }}
      >
        <circle r={12} fill="var(--deck-danger)" />
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={13}
          fontWeight={900}
          fill="#ffffff"
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          ×
        </text>
      </g>
    )
  }
  if (!labelText) return null
  const boxWidth = Math.min(140, labelText.length * 7 + 16)
  return (
    <g transform={`translate(${midX}, ${midY})`} style={{ pointerEvents: 'none' }}>
      <rect
        x={-boxWidth / 2}
        y={-11}
        width={boxWidth}
        height={22}
        rx={11}
        fill="var(--deck-surface)"
        stroke="var(--deck-accent)"
        strokeOpacity={0.35}
        strokeWidth={1}
      />
      <text
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={11}
        fontWeight={700}
        fill="var(--deck-accent)"
        style={{ fontFamily: 'var(--deck-mono-font)' }}
      >
        {labelText.length > 16 ? `${labelText.slice(0, 15)}…` : labelText}
      </text>
    </g>
  )
}

function resolveWireStroke(edge: ResolvedEdge, hovered: boolean) {
  const emphasized = Boolean(edge.placeholder || edge.highlighted || edge.activeFlow)
  return {
    color: hovered ? 'var(--deck-danger)' : emphasized ? 'var(--deck-accent)' : 'var(--deck-text-muted)',
    width: hovered ? 3.5 : edge.highlighted || edge.activeFlow ? 3 : 2.25,
    opacity: hovered || emphasized ? 0.92 : 0.45,
  }
}

function SingleWireGroup(props: {
  edge: ResolvedEdge
  hovered: boolean
  onHoverChange: (key: string) => void
  onDisconnect: (fromId: string, toId: string) => void
}) {
  const { edge, hovered, onHoverChange, onDisconnect } = props
  const stroke = resolveWireStroke(edge, hovered)
  const labelText = edge.placeholder ? `{{${edge.placeholder}}}` : ''

  const triggerDisconnect = () => {
    onHoverChange('')
    onDisconnect(edge.fromId, edge.toId)
  }

  return (
    <g
      data-wire-edge={edge.key}
      onMouseEnter={() => onHoverChange(edge.key)}
      onMouseLeave={() => onHoverChange('')}
      style={{ pointerEvents: 'auto' }}
    >
      {/* 透明宽点击热区：阻止 pointerdown 冒泡到画布避免被平移捕获吞掉点击，左键/右键点击均可断开 */}
      <path
        data-wire-hit={edge.key}
        d={edge.path}
        fill="none"
        stroke="transparent"
        strokeWidth={18}
        style={{ cursor: 'pointer' }}
        onMouseDown={(event) => {
          if (event.button !== 0) return
          event.stopPropagation()
          event.preventDefault()
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.stopPropagation()
          event.preventDefault()
        }}
        onClick={(event) => {
          event.stopPropagation()
          triggerDisconnect()
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          event.stopPropagation()
          triggerDisconnect()
        }}
      />

      <path
        d={edge.path}
        fill="none"
        stroke={stroke.color}
        strokeWidth={stroke.width}
        strokeOpacity={stroke.opacity}
        strokeDasharray={edge.activeFlow ? '7 5' : undefined}
        strokeLinecap="round"
        style={{ pointerEvents: 'none' }}
      />

      <WireMidpointTag
        edgeKey={edge.key}
        midX={edge.midX}
        midY={edge.midY}
        labelText={labelText}
        hovered={hovered}
        onDisconnect={triggerDisconnect}
      />
    </g>
  )
}

export function WorkflowCanvasWires(props: WorkflowCanvasWiresProps) {
  const { nodes, positions, selectedNodeId, activeRunNodesById, pendingWire, onDisconnect } = props
  const [hoveredKey, setHoveredKey] = React.useState('')

  const edges = React.useMemo(
    () => buildResolvedEdges({ nodes, positions, selectedNodeId, activeRunNodesById }),
    [nodes, positions, selectedNodeId, activeRunNodesById],
  )

  const previewCurve = pendingWire
    ? computeBezierWire(pendingWire.fromX, pendingWire.fromY, pendingWire.toX, pendingWire.toY)
    : null

  return (
    <svg
      data-testid="workflow-canvas-wires"
      style={{
        position: 'absolute',
        inset: 0,
        width: 1,
        height: 1,
        overflow: 'visible',
        pointerEvents: 'none',
      }}
    >
      {edges.map((edge) => (
        <SingleWireGroup
          key={edge.key}
          edge={edge}
          hovered={hoveredKey === edge.key}
          onHoverChange={setHoveredKey}
          onDisconnect={onDisconnect}
        />
      ))}

      {previewCurve ? (
        <path
          d={previewCurve.path}
          fill="none"
          stroke="var(--deck-accent)"
          strokeWidth={2.75}
          strokeDasharray="6 4"
          strokeLinecap="round"
          strokeOpacity={0.9}
        />
      ) : null}
    </svg>
  )
}
