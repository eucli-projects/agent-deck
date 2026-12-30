import { describe, expect, it } from 'vitest'
import type { WorkflowNode } from '../../scheduler/types'
import {
  computeAutoLayout,
  computeBezierWire,
  fitViewportToPositions,
  screenToWorld,
  wouldCreateCycle,
} from './canvasLayout'

const DAG_NODES: WorkflowNode[] = [
  {
    id: 'n1',
    name: '节点 1',
    kind: 'program',
    depends_on: [],
    command: 'node',
    args: ['-v'],
    cwd: '.',
  },
  {
    id: 'n2',
    name: '节点 2',
    kind: 'program',
    depends_on: ['n1'],
    command: 'node',
    args: ['-v'],
    cwd: '.',
  },
  {
    id: 'n3',
    name: '节点 3',
    kind: 'program',
    depends_on: ['n2'],
    command: 'node',
    args: ['-v'],
    cwd: '.',
  },
]

describe('canvasLayout 自由画布几何与防环校验', () => {
  it('按拓扑阶段从左到右自动排布节点且不重叠', () => {
    const pos = computeAutoLayout(DAG_NODES)
    expect(pos.n1.x).toBeLessThan(pos.n2.x)
    expect(pos.n2.x).toBeLessThan(pos.n3.x)
  })

  it('精准拦截自环与传递成环连线，同时放行合法前向连线', () => {
    expect(wouldCreateCycle(DAG_NODES, 'n1', 'n1')).toBe(true)
    expect(wouldCreateCycle(DAG_NODES, 'n3', 'n1')).toBe(true)
    expect(wouldCreateCycle(DAG_NODES, 'n2', 'n1')).toBe(true)
    expect(wouldCreateCycle(DAG_NODES, 'n1', 'n3')).toBe(false)
  })

  it('生成平滑水平三次贝塞尔路径与屏幕到世界坐标换算', () => {
    const wire = computeBezierWire(100, 120, 420, 260)
    expect(wire.path.startsWith('M 100 120 C ')).toBe(true)
    expect(wire.midX).toBeCloseTo(260, 1)
    expect(wire.midY).toBeCloseTo(190, 1)

    const world = screenToWorld(300, 200, { left: 100, top: 50 }, { x: 40, y: 30, zoom: 2 })
    expect(world).toEqual({ x: 80, y: 60 })

    const fitted = fitViewportToPositions(computeAutoLayout(DAG_NODES), 1200, 800)
    expect(fitted.zoom).toBeGreaterThan(0.35)
    expect(fitted.zoom).toBeLessThanOrEqual(1)
  })
})
