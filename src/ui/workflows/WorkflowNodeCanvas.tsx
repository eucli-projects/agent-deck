// ComfyUI 风格自由节点编排画布：支持空白处右键菜单、全卡拖拽、端口贝塞尔连线、滚轮缩放平移与撤销历史协同，零 useEffect。

import * as React from 'react'
import { Box, Typography } from '@mui/material'
import type { WorkflowNodeLiveOutput } from '../../scheduler/workflowEventReducer'
import type {
  PluginSummary,
  WorkflowInput,
  WorkflowNode,
  WorkflowNodeRunRecord,
} from '../../scheduler/types'
import {
  CANVAS_NODE_WIDTH,
  clampZoom,
  computeAutoLayout,
  fitViewportToPositions,
  getInputPortPoint,
  getOutputPortPoint,
  reconcileNodePositions,
  screenToWorld,
  wouldCreateCycle,
  type CanvasViewport,
  type NodePosition,
} from './canvasLayout'
import {
  WorkflowCanvasMenus,
  WorkflowCanvasZoomBar,
  type CanvasContextMenuState,
} from './WorkflowCanvasMenus'
import { WorkflowCanvasWires, type PendingWireDraft } from './WorkflowCanvasWires'
import { WorkflowGraphNodeCard, type PortKind } from './WorkflowGraphNodeCard'
import { WorkflowNodeInspector } from './WorkflowNodeInspector'

export type WorkflowNodeCanvasProps = {
  nodes: readonly WorkflowNode[]
  positions: Readonly<Record<string, NodePosition>>
  plugins: readonly PluginSummary[]
  activeRunNodesById?: ReadonlyMap<string, WorkflowNodeRunRecord>
  liveOutputByNode?: Readonly<Record<string, WorkflowNodeLiveOutput>>
  disabled?: boolean
  onCommitGraphChange: (
    nextNodes: WorkflowNode[],
    nextPositions?: Record<string, NodePosition>,
    coalesceKey?: string,
  ) => void
  onPreviewPositions: (nextPositions: Record<string, NodePosition>) => void
  onCommitDragPositions: (
    beforePositions: Record<string, NodePosition>,
    afterPositions: Record<string, NodePosition>,
  ) => void
  onLoadTemplate: (input: WorkflowInput) => void
  onOpenJson: () => void
  onOpenSession?: (sessionId: string) => void
  onNotify?: (message: string, kind?: 'info' | 'warning' | 'error') => void
}

type ActiveInteraction =
  | { kind: 'pan'; pointerId: number; startClientX: number; startClientY: number; originX: number; originY: number }
  | {
      kind: 'drag-node'
      pointerId: number
      nodeId: string
      startClientX: number
      startClientY: number
      originPos: NodePosition
      beforePositions: Record<string, NodePosition>
      latestPositions: Record<string, NodePosition>
    }
  | { kind: 'connect'; pointerId: number; anchorNodeId: string; anchorPort: PortKind; cursorWorld: NodePosition; hoverTargetNodeId: string }

function createNewNode(
  kind: 'agent' | 'program',
  nodes: readonly WorkflowNode[],
  defaultPluginId: string,
): WorkflowNode {
  const prefix = kind === 'agent' ? 'agent' : 'prog'
  let seq = nodes.length + 1
  while (nodes.some((n) => n.id === `${prefix}_${seq}`)) seq += 1
  const id = `${prefix}_${seq}`
  if (kind === 'agent') {
    return {
      id,
      name: `Agent 节点 ${seq}`,
      kind: 'agent',
      depends_on: [],
      register_output_as: null,
      literal_placeholder_allowlist: [],
      plugin_id: defaultPluginId,
      cwd: '.',
      prompt: '',
      permission_policy: 'auto_approve_reads',
    }
  }
  return {
    id,
    name: `程序节点 ${seq}`,
    kind: 'program',
    depends_on: [],
    register_output_as: null,
    literal_placeholder_allowlist: [],
    command: 'node',
    args: ['-e', 'console.log("ok")'],
    cwd: '.',
    stdin: null,
  }
}

function cloneWorkflowNode(
  source: WorkflowNode,
  nodes: readonly WorkflowNode[],
  defaultPluginId: string,
): WorkflowNode {
  const fresh = createNewNode(source.kind, nodes, defaultPluginId)
  const common = {
    id: fresh.id,
    name: `${source.name || source.id} 副本`,
    depends_on: [...source.depends_on],
    register_output_as: null,
    literal_placeholder_allowlist: [...(source.literal_placeholder_allowlist ?? [])],
  }
  if (source.kind === 'agent') {
    return { ...source, ...common }
  }
  return { ...source, ...common, args: [...source.args] }
}

function findNodeUnderPoint(clientX: number, clientY: number): string {
  if (typeof document === 'undefined' || typeof document.elementsFromPoint !== 'function') return ''
  for (const el of document.elementsFromPoint(clientX, clientY)) {
    const portNode = el.closest?.('[data-port-node-id]')
    if (portNode) return portNode.getAttribute('data-port-node-id') ?? ''
    const graphNode = el.closest?.('[data-graph-node-id]')
    if (graphNode) return graphNode.getAttribute('data-graph-node-id') ?? ''
  }
  return ''
}

function resolvePendingWire(
  interaction: ActiveInteraction | null,
  nodes: readonly WorkflowNode[],
  positions: Readonly<Record<string, NodePosition>>,
): PendingWireDraft | null {
  if (!interaction || interaction.kind !== 'connect') return null
  const anchorPos = positions[interaction.anchorNodeId]
  if (!anchorPos) return null
  const anchorNode = nodes.find((n) => n.id === interaction.anchorNodeId)
  const hasPlaceholder = Boolean(anchorNode?.register_output_as?.trim())
  if (interaction.anchorPort === 'output') {
    const start = getOutputPortPoint(anchorPos)
    return { fromX: start.x, fromY: start.y, toX: interaction.cursorWorld.x, toY: interaction.cursorWorld.y, hasPlaceholder }
  }
  const end = getInputPortPoint(anchorPos)
  return { fromX: interaction.cursorWorld.x, fromY: interaction.cursorWorld.y, toX: end.x, toY: end.y, hasPlaceholder: false }
}

function applyWireConnection(args: {
  nodes: readonly WorkflowNode[]
  anchorNodeId: string
  anchorPort: PortKind
  targetNodeId: string
  onCommitNodes: (next: WorkflowNode[]) => void
  onNotify?: (msg: string, kind?: 'info' | 'warning' | 'error') => void
}): void {
  const { nodes, anchorNodeId, anchorPort, targetNodeId, onCommitNodes, onNotify } = args
  if (!targetNodeId || targetNodeId === anchorNodeId) return
  const fromId = anchorPort === 'output' ? anchorNodeId : targetNodeId
  const toId = anchorPort === 'output' ? targetNodeId : anchorNodeId
  const target = nodes.find((n) => n.id === toId)
  if (!target || target.depends_on.includes(fromId)) return
  if (wouldCreateCycle(nodes, fromId, toId)) {
    onNotify?.('连线失败：不允许形成循环依赖环路', 'warning')
    return
  }
  onCommitNodes(
    nodes.map((n) => (n.id === toId ? { ...n, depends_on: [...n.depends_on, fromId] } : n)),
  )
}

export function WorkflowNodeCanvas(props: WorkflowNodeCanvasProps) {
  const {
    nodes,
    positions,
    plugins,
    activeRunNodesById,
    liveOutputByNode,
    disabled = false,
    onCommitGraphChange,
    onPreviewPositions,
    onCommitDragPositions,
    onLoadTemplate,
    onOpenJson,
    onOpenSession,
    onNotify,
  } = props

  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const interactionRef = React.useRef<ActiveInteraction | null>(null)
  const [viewport, setViewport] = React.useState<CanvasViewport>({ x: 40, y: 36, zoom: 0.95 })
  const [selectedNodeId, setSelectedNodeId] = React.useState('')
  const [menu, setMenu] = React.useState<CanvasContextMenuState>(null)
  const [interaction, setInteraction] = React.useState<ActiveInteraction | null>(null)

  const updateInteraction = (next: ActiveInteraction | null) => {
    interactionRef.current = next
    setInteraction(next)
  }

  const resolvedPositions = React.useMemo(() => reconcileNodePositions(nodes, positions), [nodes, positions])
  const pluginNames = React.useMemo(() => new Map(plugins.map((p) => [p.id, p.name || p.id])), [plugins])
  const defaultPluginId =
    plugins.find((p) => p.enabled && p.health.status === 'ready')?.id ?? plugins[0]?.id ?? 'antigravity'
  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null
  const pendingWire = resolvePendingWire(interaction, nodes, resolvedPositions)
  const hoverTargetNodeId = interaction?.kind === 'connect' ? interaction.hoverTargetNodeId : ''

  const captureOnCanvas = (pointerId: number) => {
    try {
      containerRef.current?.setPointerCapture(pointerId)
    } catch {
      // 测试环境或非指针事件忽略 capture
    }
  }

  // 点击或拖拽空白画布仅平移视野与关闭右键菜单，绝不自动关掉右侧已打开的节点详情侧边栏
  const handleCanvasPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) return
    event.preventDefault()
    setMenu(null)
    captureOnCanvas(event.pointerId)
    updateInteraction({
      kind: 'pan',
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: viewport.x,
      originY: viewport.y,
    })
  }

  const handleStartDragNode = (nodeId: string, event: React.PointerEvent<HTMLElement>) => {
    event.preventDefault()
    setMenu(null)
    setSelectedNodeId(nodeId)
    const originPos = resolvedPositions[nodeId] ?? { x: 80, y: 80 }
    captureOnCanvas(event.pointerId)
    updateInteraction({
      kind: 'drag-node',
      pointerId: event.pointerId,
      nodeId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originPos,
      beforePositions: resolvedPositions,
      latestPositions: resolvedPositions,
    })
  }

  const handleStartConnect = (nodeId: string, portKind: PortKind, event: React.PointerEvent<HTMLElement>) => {
    if (disabled) return
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    event.preventDefault()
    setMenu(null)
    captureOnCanvas(event.pointerId)
    updateInteraction({
      kind: 'connect',
      pointerId: event.pointerId,
      anchorNodeId: nodeId,
      anchorPort: portKind,
      cursorWorld: screenToWorld(event.clientX, event.clientY, rect, viewport),
      hoverTargetNodeId: '',
    })
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const active = interactionRef.current
    if (!active || active.pointerId !== event.pointerId) return
    if (active.kind === 'pan') {
      setViewport((prev) => ({
        ...prev,
        x: active.originX + (event.clientX - active.startClientX),
        y: active.originY + (event.clientY - active.startClientY),
      }))
      return
    }
    if (active.kind === 'drag-node') {
      const dx = (event.clientX - active.startClientX) / viewport.zoom
      const dy = (event.clientY - active.startClientY) / viewport.zoom
      const nextPositions = {
        ...active.beforePositions,
        [active.nodeId]: {
          x: Math.round(active.originPos.x + dx),
          y: Math.round(active.originPos.y + dy),
        },
      }
      updateInteraction({ ...active, latestPositions: nextPositions })
      onPreviewPositions(nextPositions)
      return
    }
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    const candidate = findNodeUnderPoint(event.clientX, event.clientY)
    updateInteraction({
      ...active,
      cursorWorld: screenToWorld(event.clientX, event.clientY, rect, viewport),
      hoverTargetNodeId: candidate && candidate !== active.anchorNodeId ? candidate : '',
    })
  }

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    const active = interactionRef.current
    if (!active || active.pointerId !== event.pointerId) return
    if (active.kind === 'drag-node') {
      onCommitDragPositions(active.beforePositions, active.latestPositions)
    } else if (active.kind === 'connect') {
      const dropNodeId = findNodeUnderPoint(event.clientX, event.clientY) || active.hoverTargetNodeId
      applyWireConnection({
        nodes,
        anchorNodeId: active.anchorNodeId,
        anchorPort: active.anchorPort,
        targetNodeId: dropNodeId,
        onCommitNodes: (next) => onCommitGraphChange(next),
        onNotify,
      })
    }
    updateInteraction(null)
  }

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    const factor = event.deltaY < 0 ? 1.1 : 0.91
    const nextZoom = clampZoom(viewport.zoom * factor)
    const pointerX = event.clientX - rect.left
    const pointerY = event.clientY - rect.top
    const worldX = (pointerX - viewport.x) / viewport.zoom
    const worldY = (pointerY - viewport.y) / viewport.zoom
    setViewport({
      zoom: nextZoom,
      x: Math.round(pointerX - worldX * nextZoom),
      y: Math.round(pointerY - worldY * nextZoom),
    })
  }

  const handleBlankContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    setMenu({
      kind: 'blank',
      clientX: event.clientX,
      clientY: event.clientY,
      worldPos: screenToWorld(event.clientX, event.clientY, rect, viewport),
    })
  }

  const handleAddNodeAt = (kind: 'agent' | 'program', worldPos: NodePosition) => {
    const created = createNewNode(kind, nodes, defaultPluginId)
    const nextPos = {
      ...resolvedPositions,
      [created.id]: { x: Math.round(worldPos.x - CANVAS_NODE_WIDTH / 2), y: Math.round(worldPos.y - 40) },
    }
    onCommitGraphChange([...nodes, created], nextPos)
    setSelectedNodeId(created.id)
  }

  const handleUpdateNode = (next: WorkflowNode, previousId: string) => {
    const idChanged = next.id !== previousId
    const nextNodes = nodes.map((item) => {
      if (item.id === previousId) return next
      if (idChanged && item.depends_on.includes(previousId)) {
        return { ...item, depends_on: item.depends_on.map((d) => (d === previousId ? next.id : d)) }
      }
      return item
    })
    let nextPos: Record<string, NodePosition> | undefined
    if (idChanged) {
      nextPos = { ...resolvedPositions }
      if (nextPos[previousId]) {
        nextPos[next.id] = nextPos[previousId]
        delete nextPos[previousId]
      }
      setSelectedNodeId(next.id)
    }
    onCommitGraphChange(nextNodes, nextPos, idChanged ? undefined : `edit-node:${previousId}`)
  }

  const handleDeleteNode = (nodeId: string) => {
    const nextNodes = nodes
      .filter((n) => n.id !== nodeId)
      .map((n) => ({ ...n, depends_on: n.depends_on.filter((dep) => dep !== nodeId) }))
    const nextPos = { ...resolvedPositions }
    delete nextPos[nodeId]
    onCommitGraphChange(nextNodes, nextPos)
    if (selectedNodeId === nodeId) setSelectedNodeId('')
  }

  const handleDuplicateNode = (nodeId: string) => {
    const source = nodes.find((n) => n.id === nodeId)
    if (!source) return
    const cloned = cloneWorkflowNode(source, nodes, defaultPluginId)
    const origin = resolvedPositions[nodeId] ?? { x: 80, y: 80 }
    onCommitGraphChange([...nodes, cloned], {
      ...resolvedPositions,
      [cloned.id]: { x: origin.x + 32, y: origin.y + 188 },
    })
    setSelectedNodeId(cloned.id)
  }

  const handleDisconnectNode = (nodeId: string) => {
    const hasConnectedWire = nodes.some((n) =>
      n.id === nodeId ? n.depends_on.length > 0 : n.depends_on.includes(nodeId),
    )
    if (!hasConnectedWire) return
    onCommitGraphChange(
      nodes.map((n) =>
        n.id === nodeId
          ? { ...n, depends_on: [] }
          : { ...n, depends_on: n.depends_on.filter((dep) => dep !== nodeId) },
      ),
    )
  }

  const visibleCanvasWidth = (rectWidth: number) =>
    selectedNode ? Math.max(240, rectWidth - 428) : rectWidth

  const handleAutoLayout = () => {
    const nextPos = computeAutoLayout(nodes)
    onCommitGraphChange([...nodes], nextPos)
    const rect = containerRef.current?.getBoundingClientRect()
    if (rect) setViewport(fitViewportToPositions(nextPos, visibleCanvasWidth(rect.width), rect.height))
  }

  const handleFitView = () => {
    const rect = containerRef.current?.getBoundingClientRect()
    if (rect) setViewport(fitViewportToPositions(resolvedPositions, visibleCanvasWidth(rect.width), rect.height))
  }

  const gridSize = Math.max(12, Math.round(24 * viewport.zoom))

  return (
    <Box
      sx={{
        position: 'relative',
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        overflow: 'hidden',
        display: 'flex',
      }}
    >
      {/* 画布交互舞台层：与右侧检查器、缩放条、右键菜单 Portal 严格平级隔离，彻底阻断弹层合成事件冒泡回画布引发平移捕获或关闭菜单 */}
      <Box
        ref={containerRef}
        data-testid="workflow-node-canvas"
        onMouseDown={(event) => {
          if (event.button === 0 || event.button === 1) event.preventDefault()
        }}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onWheel={handleWheel}
        onContextMenu={handleBlankContextMenu}
        sx={{
          position: 'relative',
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          overflow: 'hidden',
          touchAction: 'none',
          overscrollBehavior: 'contain',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          cursor: interaction?.kind === 'pan' ? 'grabbing' : 'default',
          backgroundImage:
            'radial-gradient(circle, color-mix(in srgb, var(--deck-text-muted) 26%, transparent) 1.25px, transparent 1.25px)',
          backgroundSize: `${gridSize}px ${gridSize}px`,
          backgroundPosition: `${viewport.x}px ${viewport.y}px`,
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            left: 0,
            top: 0,
            transformOrigin: '0 0',
            transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0) scale(${viewport.zoom})`,
          }}
        >
          <WorkflowCanvasWires
            nodes={nodes}
            positions={resolvedPositions}
            selectedNodeId={selectedNodeId}
            activeRunNodesById={activeRunNodesById}
            pendingWire={pendingWire}
            onDisconnect={(fromId, toId) =>
              onCommitGraphChange(
                nodes.map((n) => (n.id === toId ? { ...n, depends_on: n.depends_on.filter((d) => d !== fromId) } : n)),
              )
            }
          />

          {nodes.map((node) => (
            <WorkflowGraphNodeCard
              key={node.id}
              node={node}
              position={resolvedPositions[node.id] ?? { x: 80, y: 80 }}
              selected={node.id === selectedNodeId}
              isConnectTarget={hoverTargetNodeId === node.id}
              pluginName={node.kind === 'agent' ? (pluginNames.get(node.plugin_id) ?? node.plugin_id) : '程序'}
              runRecord={activeRunNodesById?.get(node.id)}
              liveOutput={liveOutputByNode?.[node.id]}
              onSelect={setSelectedNodeId}
              onStartDragNode={handleStartDragNode}
              onStartConnect={handleStartConnect}
              onContextMenu={(nid, ev) => {
                setMenu({ kind: 'node', clientX: ev.clientX, clientY: ev.clientY, nodeId: nid })
              }}
              onOpenSession={onOpenSession}
            />
          ))}
        </Box>

        {nodes.length === 0 ? (
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              display: 'grid',
              placeItems: 'center',
              pointerEvents: 'none',
            }}
          >
            <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)', fontWeight: 700 }}>
              画布为空：在空白处单击鼠标右键即可添加 Agent / 纯程序节点，或一键载入演示模板
            </Typography>
          </Box>
        ) : null}
      </Box>

      {/* 悬浮覆层与右键菜单：独立挂载于舞台兄弟层，不与画布共享事件冒泡路径 */}
      <WorkflowCanvasZoomBar
        zoom={viewport.zoom}
        onZoomIn={() => setViewport((v) => ({ ...v, zoom: clampZoom(v.zoom * 1.15) }))}
        onZoomOut={() => setViewport((v) => ({ ...v, zoom: clampZoom(v.zoom / 1.15) }))}
        onAutoLayout={handleAutoLayout}
        onFitView={handleFitView}
      />

      <Box
        sx={{
          position: 'absolute',
          right: selectedNode ? { xs: 14, sm: 424, md: 440 } : 14,
          bottom: 14,
          zIndex: 6,
          px: 1.25,
          py: 0.5,
          borderRadius: 999,
          bgcolor: 'var(--deck-surface)',
          boxShadow: 'var(--deck-shadow-soft)',
          pointerEvents: 'none',
          opacity: 0.85,
        }}
      >
        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', fontWeight: 700 }}>
          右键空白处添加节点 · 拖拽左右圆点连线 · 悬停连线点击断开 · 滚轮缩放
        </Typography>
      </Box>

      {selectedNode ? (
        <WorkflowNodeInspector
          node={selectedNode}
          allNodes={nodes}
          plugins={plugins}
          disabled={disabled}
          canvasDragging={Boolean(interaction)}
          onChange={handleUpdateNode}
          onDelete={handleDeleteNode}
          onClose={() => setSelectedNodeId('')}
        />
      ) : null}

      <WorkflowCanvasMenus
        menu={menu}
        nodes={nodes}
        defaultPluginId={defaultPluginId}
        onClose={() => setMenu(null)}
        onAddNodeAt={handleAddNodeAt}
        onAutoLayout={handleAutoLayout}
        onFitView={handleFitView}
        onLoadTemplate={onLoadTemplate}
        onOpenJson={onOpenJson}
        onInspectNode={(nid) => setSelectedNodeId(nid)}
        onDuplicateNode={handleDuplicateNode}
        onDisconnectNode={handleDisconnectNode}
        onDeleteNode={handleDeleteNode}
      />
    </Box>
  )
}
