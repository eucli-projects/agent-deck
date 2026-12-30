// ComfyUI 风格自由节点画布的纯几何、自动拓扑排布、贝塞尔曲线与防环校验工具。

import type { WorkflowNode } from '../../scheduler/types'
import { computeDagLayers } from './workflowGraph'

export const CANVAS_NODE_WIDTH = 272
export const CANVAS_NODE_PORT_Y = 58
export const CANVAS_STAGE_GAP_X = 356
export const CANVAS_NODE_GAP_Y = 196
export const CANVAS_ORIGIN_X = 80
export const CANVAS_ORIGIN_Y = 88
export const CANVAS_MIN_ZOOM = 0.35
export const CANVAS_MAX_ZOOM = 1.8

export type NodePosition = {
  x: number
  y: number
}

export type CanvasViewport = {
  x: number
  y: number
  zoom: number
}

const LAYOUT_STORAGE_PREFIX = 'agent-deck:workflow-canvas-layout:v1:'

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.max(CANVAS_MIN_ZOOM, Math.min(CANVAS_MAX_ZOOM, zoom))
}

export function computeAutoLayout(nodes: readonly WorkflowNode[]): Record<string, NodePosition> {
  const stages = computeDagLayers(nodes)
  const positions: Record<string, NodePosition> = {}
  for (const stage of stages) {
    const x = CANVAS_ORIGIN_X + stage.stageIndex * CANVAS_STAGE_GAP_X
    const totalHeight = Math.max(0, (stage.nodes.length - 1) * CANVAS_NODE_GAP_Y)
    const startY = CANVAS_ORIGIN_Y + Math.max(0, (240 - totalHeight) / 2)
    stage.nodes.forEach((node, rowIdx) => {
      positions[node.id] = {
        x: Math.round(x),
        y: Math.round(startY + rowIdx * CANVAS_NODE_GAP_Y),
      }
    })
  }
  return positions
}

export function reconcileNodePositions(
  nodes: readonly WorkflowNode[],
  existing: Readonly<Record<string, NodePosition>>,
): Record<string, NodePosition> {
  const auto = computeAutoLayout(nodes)
  const result: Record<string, NodePosition> = {}
  for (const node of nodes) {
    const saved = existing[node.id]
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      result[node.id] = saved
    } else {
      result[node.id] = auto[node.id] ?? { x: CANVAS_ORIGIN_X, y: CANVAS_ORIGIN_Y }
    }
  }
  return result
}

export function loadSavedNodePositions(workflowId: string): Record<string, NodePosition> {
  if (!workflowId || typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(`${LAYOUT_STORAGE_PREFIX}${workflowId}`)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, NodePosition> = {}
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const pos = value as { x?: unknown; y?: unknown }
      if (typeof pos.x === 'number' && Number.isFinite(pos.x) && typeof pos.y === 'number' && Number.isFinite(pos.y)) {
        out[id] = { x: pos.x, y: pos.y }
      }
    }
    return out
  } catch {
    return {}
  }
}

export function saveNodePositions(
  workflowId: string,
  positions: Readonly<Record<string, NodePosition>>,
): void {
  if (!workflowId || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(`${LAYOUT_STORAGE_PREFIX}${workflowId}`, JSON.stringify(positions))
  } catch {
    // 浏览器隐私模式或配额受限时静默忽略布局记忆写入
  }
}

/** 判断新增一条有向边 fromId -> toId（即 toId.depends_on 加入 fromId）是否会引入环路。 */
export function wouldCreateCycle(
  nodes: readonly WorkflowNode[],
  fromId: string,
  toId: string,
): boolean {
  if (!fromId || !toId || fromId === toId) return true
  const depsById = new Map(nodes.map((n) => [n.id, n.depends_on]))
  const visited = new Set<string>()
  const stack = [fromId]
  while (stack.length > 0) {
    const curr = stack.pop()
    if (!curr || visited.has(curr)) continue
    if (curr === toId) return true
    visited.add(curr)
    for (const parent of depsById.get(curr) ?? []) {
      stack.push(parent)
    }
  }
  return false
}

export function getOutputPortPoint(pos: NodePosition): { x: number; y: number } {
  return { x: pos.x + CANVAS_NODE_WIDTH, y: pos.y + CANVAS_NODE_PORT_Y }
}

export function getInputPortPoint(pos: NodePosition): { x: number; y: number } {
  return { x: pos.x, y: pos.y + CANVAS_NODE_PORT_Y }
}

export function computeBezierWire(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { path: string; midX: number; midY: number } {
  const dx = Math.abs(x2 - x1)
  const curve = Math.max(64, Math.min(240, dx * 0.52))
  const c1x = x1 + curve
  const c2x = x2 - curve
  const path = `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`
  // 三次贝塞尔曲线在 t=0.5 处的精确中点
  const midX = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2
  const midY = 0.5 * (y1 + y2)
  return { path, midX, midY }
}

export function screenToWorld(
  clientX: number,
  clientY: number,
  canvasRect: { left: number; top: number },
  viewport: CanvasViewport,
): NodePosition {
  const safeZoom = Number.isFinite(viewport.zoom) && viewport.zoom > 0 ? viewport.zoom : 1
  return {
    x: (clientX - canvasRect.left - viewport.x) / safeZoom,
    y: (clientY - canvasRect.top - viewport.y) / safeZoom,
  }
}

export function fitViewportToPositions(
  positions: Readonly<Record<string, NodePosition>>,
  containerWidth: number,
  containerHeight: number,
): CanvasViewport {
  const list = Object.values(positions)
  if (list.length === 0 || containerWidth <= 0 || containerHeight <= 0) {
    return { x: 24, y: 24, zoom: 1 }
  }
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of list) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x + CANVAS_NODE_WIDTH)
    maxY = Math.max(maxY, p.y + 170)
  }
  const pad = 72
  const boxW = Math.max(200, maxX - minX + pad * 2)
  const boxH = Math.max(200, maxY - minY + pad * 2)
  const zoom = clampZoom(Math.min(1, containerWidth / boxW, containerHeight / boxH))
  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  return {
    x: Math.round(containerWidth / 2 - centerX * zoom),
    y: Math.round(containerHeight / 2 - centerY * zoom),
    zoom,
  }
}
