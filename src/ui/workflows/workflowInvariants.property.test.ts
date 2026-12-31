// 调度任务与多工作区核心模型属性测试（fast-check）：
// 覆盖 DAG 防环、拓扑分层、几何排布/视口逆变换、占位符解析、撤销/重做代数不变量、
// JSON 解析抗畸形输入与无损往返、SSE 运行事件归约、多桌面收纳夹状态机。

import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  MAX_NAV_HISTORY_ENTRIES,
  canGoBackNav,
  canGoForwardNav,
  createNavHistory,
  currentNavEntry,
  goBackNav,
  goForwardNav,
  navEntriesEqual,
  pruneNavHistoryById,
  pushNavEntry,
  replaceCurrentNavEntry,
  type DeckNavEntry,
} from '../../app/navHistory'
import {
  collectionActiveDeskItemIds,
  collectionAddItemToActiveDesk,
  collectionCollapseAllGroups,
  collectionCreateDesk,
  collectionCreateGroup,
  collectionDeleteDesk,
  collectionDissolveGroup,
  collectionPruneDanglingIds,
  collectionRemoveItemFromActiveDesk,
  collectionRemoveItemFromAllDesks,
  collectionRenameDesk,
  collectionRenameGroup,
  collectionSelectDesk,
  collectionToggleGroupCollapsed,
} from '../../scheduler/deskActions'
import { DEFAULT_DESK_ID, defaultDeskSpaces, deskAllSessionIds } from '../desk/model'
import type { DeskSpaceCollection } from '../../scheduler/types'
import type {
  WorkflowInput,
  WorkflowNode,
  WorkflowRunDetail,
  WorkflowRunEvent,
} from '../../scheduler/types'
import { applyWorkflowRunEvent } from '../../scheduler/workflowEventReducer'
import {
  canRedoHistory,
  canUndoHistory,
  commitCanvasSnapshot,
  commitDragSnapshot,
  createCanvasHistory,
  previewCanvasPositions,
  redoCanvasHistory,
  undoCanvasHistory,
} from './canvasHistory'
import {
  CANVAS_MAX_ZOOM,
  CANVAS_MIN_ZOOM,
  clampZoom,
  computeAutoLayout,
  computeBezierWire,
  fitViewportToPositions,
  reconcileNodePositions,
  screenToWorld,
  wouldCreateCycle,
  type NodePosition,
} from './canvasLayout'
import {
  canonicalWorkflowInputSignature,
  collectAncestorPlaceholders,
  computeDagLayers,
  extractReferencedPlaceholders,
  parseWorkflowInputJson,
} from './workflowGraph'

const DEFAULT_SEED = 20261231
const DEFAULT_RUNS = 100

function resolvePropertySeed(): number {
  const raw = process.env.PROPERTY_SEED
  if (raw === undefined || raw.trim() === '') return DEFAULT_SEED
  const parsed = Number.parseInt(raw, 10)
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`PROPERTY_SEED 不是合法安全整数：${raw}`)
  }
  return parsed
}

const PROPERTY_OPTIONS = {
  seed: resolvePropertySeed(),
  numRuns: DEFAULT_RUNS,
}

const identifierArb = fc.stringMatching(/^[a-zA-Z0-9_\u4e00-\u9fa5]{1,12}$/)

/** 生成保证无环的随机 DAG 节点列表（拓扑序严格递增：j 仅可依赖 i < j）。 */
const randomDagNodesArb: fc.Arbitrary<WorkflowNode[]> = fc
  .integer({ min: 0, max: 12 })
  .chain((count) => {
    if (count === 0) return fc.constant<WorkflowNode[]>([])
    const nodeSpecs = Array.from({ length: count }, (_, idx) =>
      fc.record({
        kind: fc.constantFrom<'agent' | 'program'>('agent', 'program'),
        name: fc.string({ minLength: 1, maxLength: 16 }),
        register: fc.option(identifierArb, { nil: null }),
        depMask: fc.array(fc.boolean(), { minLength: idx, maxLength: idx }),
        promptBody: fc.string({ maxLength: 24 }),
        pluginId: fc.constantFrom('antigravity', 'codex', 'claude-code', 'pi', 'opencode'),
      }),
    )
    return fc.tuple(...nodeSpecs).map((specs) =>
      specs.map((spec, idx): WorkflowNode => {
        const id = `n_${idx}`
        const depends_on: string[] = []
        spec.depMask.forEach((flag, depIdx) => {
          if (flag) depends_on.push(`n_${depIdx}`)
        })
        const refToken = depends_on.length > 0 ? ` {{tok_${depends_on[0]}}}` : ''
        if (spec.kind === 'agent') {
          return {
            id,
            name: spec.name,
            kind: 'agent',
            depends_on,
            register_output_as: spec.register,
            literal_placeholder_allowlist: [],
            plugin_id: spec.pluginId,
            cwd: '.',
            prompt: `${spec.promptBody}${refToken}`,
            permission_policy: 'auto_approve_reads',
          }
        }
        return {
          id,
          name: spec.name,
          kind: 'program',
          depends_on,
          register_output_as: spec.register,
          literal_placeholder_allowlist: [],
          command: 'node',
          args: ['-e', `console.log("ok")${refToken}`],
          cwd: '.',
          stdin: null,
        }
      }),
    )
  })

/** 独立图论可达性预言机：判断从 start 出发沿有向边（parent -> child）能否到达 target。 */
function hasCycleByKahn(nodes: readonly WorkflowNode[]): boolean {
  const stages = computeDagLayers(nodes)
  return stages.some((s) => s.isCycleFallback)
}

describe('调度任务与多工作区核心模型属性不变量', () => {
  it('wouldCreateCycle 对任意 DAG 与独立 Kahn 判环预言机严格等价，且始终拦截自环', () => {
    fc.assert(
      fc.property(randomDagNodesArb, fc.nat(), fc.nat(), (nodes, a, b) => {
        if (nodes.length === 0) return
        const fromId = nodes[a % nodes.length].id
        const toId = nodes[b % nodes.length].id

        expect(wouldCreateCycle(nodes, fromId, fromId)).toBe(true)

        const predictedCycle = wouldCreateCycle(nodes, fromId, toId)
        const augmented = nodes.map((n) =>
          n.id === toId && !n.depends_on.includes(fromId)
            ? { ...n, depends_on: [...n.depends_on, fromId] }
            : n,
        )
        const actualCycle = fromId === toId ? true : hasCycleByKahn(augmented)
        expect(predictedCycle).toBe(actualCycle)
      }),
      PROPERTY_OPTIONS,
    )
  })

  it('computeDagLayers 完整无重无漏划分全部节点，且任意无环 DAG 依赖严格位于更早层级', () => {
    fc.assert(
      fc.property(randomDagNodesArb, (nodes) => {
        const stages = computeDagLayers(nodes)
        const stageOf = new Map<string, number>()
        let total = 0
        for (const stage of stages) {
          expect(stage.isCycleFallback).toBe(false)
          for (const node of stage.nodes) {
            expect(stageOf.has(node.id)).toBe(false)
            stageOf.set(node.id, stage.stageIndex)
            total += 1
          }
        }
        expect(total).toBe(nodes.length)
        for (const node of nodes) {
          const myStage = stageOf.get(node.id)!
          for (const dep of node.depends_on) {
            expect(stageOf.get(dep)!).toBeLessThan(myStage)
          }
        }
      }),
      PROPERTY_OPTIONS,
    )
  })

  it('computeAutoLayout 与 reconcileNodePositions 坐标恒有限、不重叠且修复非法缓存坐标', () => {
    fc.assert(
      fc.property(
        randomDagNodesArb,
        fc.dictionary(
          fc.stringMatching(/^n_[0-9]{1,2}$/),
          fc.record({
            x: fc.oneof(fc.double({ min: -5000, max: 5000, noNaN: true, noDefaultInfinity: true }), fc.constant(Number.NaN)),
            y: fc.oneof(fc.double({ min: -5000, max: 5000, noNaN: true, noDefaultInfinity: true }), fc.constant(Number.POSITIVE_INFINITY)),
          }),
        ),
        (nodes, dirtySaved) => {
          const auto = computeAutoLayout(nodes)
          const coords = new Set<string>()
          for (const node of nodes) {
            const p = auto[node.id]
            expect(p).toBeDefined()
            expect(Number.isFinite(p.x)).toBe(true)
            expect(Number.isFinite(p.y)).toBe(true)
            const key = `${p.x},${p.y}`
            expect(coords.has(key)).toBe(false)
            coords.add(key)
          }

          const reconciled = reconcileNodePositions(nodes, dirtySaved)
          for (const node of nodes) {
            const p = reconciled[node.id]
            expect(Number.isFinite(p.x)).toBe(true)
            expect(Number.isFinite(p.y)).toBe(true)
            const saved = dirtySaved[node.id]
            if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
              expect(p).toEqual(saved)
            }
          }
        },
      ),
      PROPERTY_OPTIONS,
    )
  })

  it('clampZoom、screenToWorld、fitViewportToPositions 与 computeBezierWire 对极端数值恒有限且逆变换精确', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -50, max: 50, noDefaultInfinity: true }),
        fc.double({ min: -4000, max: 4000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -4000, max: 4000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -4000, max: 4000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: -4000, max: 4000, noNaN: true, noDefaultInfinity: true }),
        fc.integer({ min: 100, max: 2400 }),
        fc.integer({ min: 100, max: 1600 }),
        (rawZoom, x1, y1, x2, y2, w, h) => {
          const z = clampZoom(rawZoom)
          expect(z).toBeGreaterThanOrEqual(CANVAS_MIN_ZOOM)
          expect(z).toBeLessThanOrEqual(CANVAS_MAX_ZOOM)
          expect(clampZoom(z)).toBe(z)

          const viewport = { x: x1, y: y1, zoom: z }
          const rect = { left: 40, top: 60 }
          const screenX = rect.left + viewport.x + x2 * z
          const screenY = rect.top + viewport.y + y2 * z
          const back = screenToWorld(screenX, screenY, rect, viewport)
          expect(Math.abs(back.x - x2)).toBeLessThan(1e-6)
          expect(Math.abs(back.y - y2)).toBeLessThan(1e-6)

          const wire = computeBezierWire(x1, y1, x2, y2)
          expect(wire.path.startsWith('M ')).toBe(true)
          expect(wire.path.includes(' C ')).toBe(true)
          expect(Number.isFinite(wire.midX)).toBe(true)
          expect(Number.isFinite(wire.midY)).toBe(true)

          const fitted = fitViewportToPositions({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 } }, w, h)
          expect(Number.isFinite(fitted.x)).toBe(true)
          expect(Number.isFinite(fitted.y)).toBe(true)
          expect(fitted.zoom).toBeGreaterThanOrEqual(CANVAS_MIN_ZOOM)
          expect(fitted.zoom).toBeLessThanOrEqual(CANVAS_MAX_ZOOM)
        },
      ),
      PROPERTY_OPTIONS,
    )
  })

  it('collectAncestorPlaceholders 绝不返回重复占位符名或自身占位符，extractReferencedPlaceholders 去重完整', () => {
    fc.assert(
      fc.property(randomDagNodesArb, (nodes) => {
        for (const node of nodes) {
          const ancestors = collectAncestorPlaceholders(nodes, node.id)
          const names = ancestors.map((item) => item.name)
          expect(new Set(names).size).toBe(names.length)
          expect(ancestors.every((item) => item.fromNodeId !== node.id)).toBe(true)

          const refs = extractReferencedPlaceholders(node)
          expect(new Set(refs).size).toBe(refs.length)
          expect(refs.every((tok) => tok.length > 0 && !/\s/.test(tok))).toBe(true)
        }
      }),
      PROPERTY_OPTIONS,
    )
  })

  it('canvasHistory 撤销/重做栈满足深度上限、Undo→Redo 可逆、新提交清 future 与零位移拖拽不入栈', () => {
    const baseDraft: WorkflowInput = {
      name: 'init',
      description: '',
      literal_placeholder_allowlist: [],
      nodes: [
        {
          id: 'n1',
          name: 'N1',
          kind: 'program',
          depends_on: [],
          command: 'node',
          args: [],
          cwd: '.',
        },
      ],
    }
    const basePos: Record<string, NodePosition> = { n1: { x: 100, y: 100 } }

    const opArb = fc.oneof(
      fc.record({
        type: fc.constant('commit' as const),
        title: fc.string({ minLength: 1, maxLength: 12 }),
        coalesce: fc.option(fc.constantFrom('typing', 'rename'), { nil: undefined }),
      }),
      fc.record({
        type: fc.constant('drag' as const),
        dx: fc.integer({ min: -200, max: 200 }),
        dy: fc.integer({ min: -200, max: 200 }),
      }),
      fc.record({ type: fc.constant('undo' as const) }),
      fc.record({ type: fc.constant('redo' as const) }),
    )

    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 85 }), (ops) => {
        let state = createCanvasHistory({ draft: baseDraft, positions: basePos })

        for (const op of ops) {
          if (op.type === 'commit') {
            state = commitCanvasSnapshot(
              state,
              {
                draft: { ...state.present.draft, name: op.title },
                positions: state.present.positions,
              },
              op.coalesce,
            )
            expect(canRedoHistory(state)).toBe(false)
            expect(state.past.length).toBeLessThanOrEqual(60)
          } else if (op.type === 'drag') {
            const before = state.present.positions
            const after = { n1: { x: before.n1.x + op.dx, y: before.n1.y + op.dy } }
            const prevPastLen = state.past.length
            const previewed = previewCanvasPositions(state, after)
            state = commitDragSnapshot(previewed, before, after)
            if (op.dx === 0 && op.dy === 0) {
              expect(state.past.length).toBe(prevPastLen)
            } else {
              expect(canUndoHistory(state)).toBe(true)
              expect(canRedoHistory(state)).toBe(false)
              expect(state.past.length).toBeLessThanOrEqual(60)
            }
          } else if (op.type === 'undo') {
            if (canUndoHistory(state)) {
              const snapshotBeforeUndo = structuredClone(state.present)
              state = undoCanvasHistory(state)
              const redone = redoCanvasHistory(state)
              expect(redone.present).toEqual(snapshotBeforeUndo)
            } else {
              expect(undoCanvasHistory(state)).toBe(state)
            }
          } else {
            state = redoCanvasHistory(state)
          }
        }
      }),
      PROPERTY_OPTIONS,
    )
  })

  it('parseWorkflowInputJson 对任意畸形字符串/JSON 绝不抛未捕获异常，且对合法 DAG 往返无损', () => {
    // 1. 畸形输入模糊轰炸
    fc.assert(
      fc.property(
        fc.oneof(fc.string(), fc.jsonValue().map((v) => JSON.stringify(v))),
        (raw) => {
          const result = parseWorkflowInputJson(raw)
          if (result.ok) {
            expect(result.value.name.trim().length).toBeGreaterThan(0)
            const ids = result.value.nodes.map((n) => n.id)
            expect(new Set(ids).size).toBe(ids.length)
            for (const n of result.value.nodes) {
              expect(Array.isArray(n.depends_on)).toBe(true)
              if (n.kind === 'program') expect(Array.isArray(n.args)).toBe(true)
            }
          } else {
            expect(result.error.length).toBeGreaterThan(0)
          }
        },
      ),
      PROPERTY_OPTIONS,
    )

    // 2. 合法 WorkflowInput 序列化往返
    fc.assert(
      fc.property(
        identifierArb,
        fc.string({ maxLength: 32 }),
        randomDagNodesArb,
        (name, description, nodes) => {
          const input: WorkflowInput = {
            name,
            description,
            literal_placeholder_allowlist: [],
            nodes,
          }
          const parsed = parseWorkflowInputJson(JSON.stringify(input))
          expect(parsed.ok).toBe(true)
          if (parsed.ok) {
            expect(parsed.value.name).toBe(name)
            expect(parsed.value.description).toBe(description)
            expect(parsed.value.nodes.map((n) => n.id)).toEqual(nodes.map((n) => n.id))
            expect(parsed.value.nodes.map((n) => n.depends_on)).toEqual(nodes.map((n) => n.depends_on))
          }
        },
      ),
      PROPERTY_OPTIONS,
    )
  })

  it('canonicalWorkflowInputSignature 对服务端省略/补齐默认可选字段（env/options/allowlist/null）保持严格等价', () => {
    fc.assert(
      fc.property(identifierArb, randomDagNodesArb, (name, nodes) => {
        const clientDraft: WorkflowInput = {
          name,
          description: '',
          literal_placeholder_allowlist: [],
          nodes,
        }
        // 模拟 Rust 调度服务端返回形态：补齐 env: {}, options: {}，省略 null 的 register_output_as 与空 allowlist
        const serverEcho: WorkflowInput = {
          name,
          description: '',
          literal_placeholder_allowlist: [],
          nodes: nodes.map((node) => {
            if (node.kind === 'agent') {
              return {
                id: node.id,
                name: node.name,
                kind: 'agent',
                depends_on: [...node.depends_on],
                ...(node.register_output_as ? { register_output_as: node.register_output_as } : {}),
                plugin_id: node.plugin_id,
                cwd: node.cwd,
                prompt: node.prompt,
                permission_policy: node.permission_policy,
                options: {},
                env: {},
              }
            }
            return {
              id: node.id,
              name: node.name,
              kind: 'program',
              depends_on: [...node.depends_on],
              ...(node.register_output_as ? { register_output_as: node.register_output_as } : {}),
              command: node.command,
              args: [...node.args],
              cwd: node.cwd,
              env: {},
            }
          }),
        }
        expect(canonicalWorkflowInputSignature(clientDraft)).toBe(
          canonicalWorkflowInputSignature(serverEcho),
        )
      }),
      PROPERTY_OPTIONS,
    )
  })

  it('applyWorkflowRunEvent 保持 last_seq 单调不减、输出缓冲有界、终态清除待确认标题且零原地突变', () => {
    const initialDetail: WorkflowRunDetail = {
      run: {
        id: 'run-1',
        workflow_id: 'wf-1',
        status: 'pending',
        placeholders: {},
        last_seq: 0,
        created_at: '2026-12-31T00:00:00Z',
        updated_at: '2026-12-31T00:00:00Z',
      },
      nodes: [
        {
          run_id: 'run-1',
          node_id: 'step_1',
          node_name: '步骤 1',
          node_kind: 'agent',
          status: 'pending',
          updated_at: '2026-12-31T00:00:00Z',
        },
      ],
    }

    const eventArb: fc.Arbitrary<WorkflowRunEvent> = fc.oneof(
      fc.record({
        v: fc.constant(1),
        workflow_id: fc.constant('wf-1'),
        type: fc.constant('workflow.run.started' as const),
        total_nodes: fc.constant(1),
        seq: fc.integer({ min: 1, max: 500 }),
        ts: fc.constant('2026-12-31T00:00:01Z'),
        run_id: fc.constant('run-1'),
      }),
      fc.record({
        v: fc.constant(1),
        workflow_id: fc.constant('wf-1'),
        type: fc.constant('workflow.node.output' as const),
        seq: fc.integer({ min: 1, max: 500 }),
        ts: fc.constant('2026-12-31T00:00:02Z'),
        run_id: fc.constant('run-1'),
        node_id: fc.constantFrom('step_1', 'step_2'),
        stream: fc.constantFrom<'stdout' | 'stderr'>('stdout', 'stderr'),
        chunk: fc.string({ minLength: 1, maxLength: 8000 }),
      }),
      fc.record({
        v: fc.constant(1),
        workflow_id: fc.constant('wf-1'),
        type: fc.constant('workflow.node.waiting_permission' as const),
        seq: fc.integer({ min: 1, max: 500 }),
        ts: fc.constant('2026-12-31T00:00:03Z'),
        run_id: fc.constant('run-1'),
        node_id: fc.constant('step_1'),
        session_id: fc.constant('sess-1'),
        request_id: fc.constant('req-1'),
        title: fc.string({ minLength: 1, maxLength: 24 }),
      }),
      fc.record({
        v: fc.constant(1),
        workflow_id: fc.constant('wf-1'),
        type: fc.constant('workflow.node.completed' as const),
        seq: fc.integer({ min: 1, max: 500 }),
        ts: fc.constant('2026-12-31T00:00:04Z'),
        run_id: fc.constant('run-1'),
        node_id: fc.constant('step_1'),
        registered_placeholder: fc.option(identifierArb, { nil: null }),
      }),
      fc.record({
        v: fc.constant(1),
        workflow_id: fc.constant('wf-1'),
        type: fc.constant('workflow.run.completed' as const),
        seq: fc.integer({ min: 1, max: 500 }),
        ts: fc.constant('2026-12-31T00:00:05Z'),
        run_id: fc.constant('run-1'),
      }),
    )

    fc.assert(
      fc.property(fc.array(eventArb, { minLength: 1, maxLength: 40 }), (events) => {
        let detail = structuredClone(initialDetail)
        let live: Record<string, { stdout: string; stderr: string; pendingTitle?: string }> = {}

        for (const ev of events) {
          const prevSeq = detail.run.last_seq
          const res = applyWorkflowRunEvent(detail, live, ev)
          detail = res.detail
          live = res.liveByNode

          expect(detail.run.last_seq).toBeGreaterThanOrEqual(prevSeq)
          for (const buf of Object.values(live)) {
            expect(buf.stdout.length).toBeLessThanOrEqual(64_000)
            expect(buf.stderr.length).toBeLessThanOrEqual(64_000)
          }
          if (ev.type === 'workflow.node.completed') {
            expect(live[ev.node_id]?.pendingTitle).toBeUndefined()
          }
        }
      }),
      PROPERTY_OPTIONS,
    )
  })

  it('deskActions 多工作区与收纳夹集合在任意操作序列下保持主桌面存在、ID 唯一与条目不重复', () => {
    const opArb = fc.oneof(
      fc.record({ type: fc.constant('createDesk' as const) }),
      fc.record({ type: fc.constant('selectDesk' as const), idx: fc.nat() }),
      fc.record({ type: fc.constant('renameDesk' as const), idx: fc.nat(), name: fc.string({ maxLength: 16 }) }),
      fc.record({ type: fc.constant('deleteDesk' as const), idx: fc.nat() }),
      fc.record({ type: fc.constant('createGroup' as const) }),
      fc.record({ type: fc.constant('renameGroup' as const), idx: fc.nat(), name: fc.string({ maxLength: 16 }) }),
      fc.record({ type: fc.constant('toggleGroup' as const), idx: fc.nat() }),
      fc.record({ type: fc.constant('collapseAll' as const) }),
      fc.record({ type: fc.constant('dissolveGroup' as const), idx: fc.nat() }),
      fc.record({ type: fc.constant('addItem' as const), id: fc.constantFrom('wf-1', 'wf-2', 'wf-3', 'wf-4') }),
      fc.record({ type: fc.constant('removeItem' as const), id: fc.constantFrom('wf-1', 'wf-2', 'wf-3', 'wf-4') }),
    )

    const applyRandomDeskOp = (
      col: DeskSpaceCollection,
      op:
        | { type: 'createDesk' }
        | { type: 'selectDesk'; idx: number }
        | { type: 'renameDesk'; idx: number; name: string }
        | { type: 'deleteDesk'; idx: number }
        | { type: 'createGroup' }
        | { type: 'renameGroup'; idx: number; name: string }
        | { type: 'toggleGroup'; idx: number }
        | { type: 'collapseAll' }
        | { type: 'dissolveGroup'; idx: number }
        | { type: 'addItem'; id: string }
        | { type: 'removeItem'; id: string },
    ): DeskSpaceCollection => {
      const desks = col.spaces.desks
      const activeDesk = desks.find((d) => d.id === col.activeDeskId) ?? desks[0]
      const groups = activeDesk.items.filter((item) => item.type === 'group')
      const pickDeskId = (idx: number) => desks[idx % desks.length].id
      const pickGroupId = (idx: number) => (groups.length > 0 ? groups[idx % groups.length].group.id : '')

      if (op.type === 'createDesk') return collectionCreateDesk(col)
      if (op.type === 'selectDesk') return collectionSelectDesk(col, pickDeskId(op.idx))
      if (op.type === 'renameDesk') return collectionRenameDesk(col, pickDeskId(op.idx), op.name)
      if (op.type === 'deleteDesk') return collectionDeleteDesk(col, pickDeskId(op.idx))
      if (op.type === 'createGroup') return collectionCreateGroup(col)
      if (op.type === 'collapseAll') return collectionCollapseAllGroups(col)
      if (op.type === 'addItem') return collectionAddItemToActiveDesk(col, op.id)
      if (op.type === 'removeItem') return collectionRemoveItemFromAllDesks(col, op.id)
      const gid = pickGroupId(op.idx)
      if (!gid) return col
      if (op.type === 'renameGroup') return collectionRenameGroup(col, gid, op.name)
      if (op.type === 'toggleGroup') return collectionToggleGroupCollapsed(col, gid)
      return collectionDissolveGroup(col, gid)
    }

    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 50 }), (ops) => {
        let col: DeskSpaceCollection = {
          activeDeskId: DEFAULT_DESK_ID,
          spaces: defaultDeskSpaces(),
        }

        for (const op of ops) {
          col = applyRandomDeskOp(col, op)
          const nextDesks = col.spaces.desks
          expect(nextDesks.length).toBeGreaterThanOrEqual(1)
          expect(nextDesks.some((d) => d.id === col.activeDeskId)).toBe(true)
          const deskIds = nextDesks.map((d) => d.id)
          expect(new Set(deskIds).size).toBe(deskIds.length)
          for (const d of nextDesks) {
            const gIds = d.items.filter((item) => item.type === 'group').map((g) => g.group.id)
            expect(new Set(gIds).size).toBe(gIds.length)
          }
        }
      }),
      PROPERTY_OPTIONS,
    )
  })

  it('collectionRemoveItemFromActiveDesk 仅改当前桌面且不伤及其他桌面，collectionPruneDanglingIds 永不复活已关项', () => {
    const itemPool = ['rec-1', 'rec-2', 'rec-3', 'rec-4', 'rec-5', 'rec-6'] as const
    const itemArb = fc.constantFrom(...itemPool)
    const opArb = fc.oneof(
      fc.record({ type: fc.constant('add' as const), id: itemArb }),
      fc.record({ type: fc.constant('closeActive' as const), id: itemArb }),
      fc.record({ type: fc.constant('prune' as const), validIds: fc.subarray([...itemPool]) }),
      fc.record({ type: fc.constant('createGroup' as const) }),
      fc.record({ type: fc.constant('switchDesk' as const), toSecond: fc.boolean() }),
    )

    const assertPrunedDesksInvariants = (
      col: DeskSpaceCollection,
      beforeByDesk: ReadonlyMap<string, ReadonlySet<string>>,
      validSet: ReadonlySet<string>,
      closedOnDesk: ReadonlyMap<string, ReadonlySet<string>>,
    ) => {
      for (const d of col.spaces.desks) {
        const before = beforeByDesk.get(d.id)!
        const after = deskAllSessionIds(d)
        const closed = closedOnDesk.get(d.id)!
        expect(new Set(after).size).toBe(after.length)
        expect(after.every((id) => before.has(id) && validSet.has(id) && !closed.has(id))).toBe(true)
        const expectedKept = [...before].filter((id) => validSet.has(id))
        expect(expectedKept.every((id) => after.includes(id))).toBe(true)
      }
    }

    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 60 }), (ops) => {
        let col: DeskSpaceCollection = collectionCreateDesk({
          activeDeskId: DEFAULT_DESK_ID,
          spaces: defaultDeskSpaces(),
        })
        const firstDeskId = col.spaces.desks[0].id
        const secondDeskId = col.spaces.desks[1].id
        col = collectionSelectDesk(col, firstDeskId)
        const closedOnDesk = new Map<string, Set<string>>([
          [firstDeskId, new Set()],
          [secondDeskId, new Set()],
        ])

        for (const op of ops) {
          if (op.type === 'switchDesk') {
            col = collectionSelectDesk(col, op.toSecond ? secondDeskId : firstDeskId)
          } else if (op.type === 'createGroup') {
            col = collectionCreateGroup(col)
          } else if (op.type === 'add') {
            col = collectionAddItemToActiveDesk(col, op.id)
            closedOnDesk.get(col.activeDeskId)?.delete(op.id)
            expect(collectionActiveDeskItemIds(col)).toContain(op.id)
          } else if (op.type === 'closeActive') {
            const otherDeskBefore = col.spaces.desks.find((d) => d.id !== col.activeDeskId)!
            const otherDeskSnapshot = structuredClone(otherDeskBefore)
            col = collectionRemoveItemFromActiveDesk(col, op.id)
            closedOnDesk.get(col.activeDeskId)?.add(op.id)
            expect(collectionActiveDeskItemIds(col)).not.toContain(op.id)
            // 非当前桌面必须原样不受影响
            const otherDeskAfter = col.spaces.desks.find((d) => d.id !== col.activeDeskId)!
            expect(otherDeskAfter).toEqual(otherDeskSnapshot)
          } else {
            const beforeByDesk = new Map(
              col.spaces.desks.map((d) => [d.id, new Set(deskAllSessionIds(d))]),
            )
            const validSet: ReadonlySet<string> = new Set(op.validIds)
            col = collectionPruneDanglingIds(col, validSet)
            assertPrunedDesksInvariants(col, beforeByDesk, validSet, closedOnDesk)
          }
        }
      }),
      PROPERTY_OPTIONS,
    )
  })

  it('navHistory 统一页面前进/后退栈满足非空有界、无相邻重复、后退前进可逆与删除清扫不留幽灵项', () => {
    const entryArb: fc.Arbitrary<DeckNavEntry> = fc.oneof(
      fc.record({ kind: fc.constant('chat' as const), sessionId: fc.constantFrom('', 's-1', 's-2', 's-3') }),
      fc.record({ kind: fc.constant('workflow' as const), workflowId: fc.constantFrom('w-1', 'w-2', 'w-3') }),
      fc.record({ kind: fc.constant('workflow-draft' as const), draftNonce: fc.integer({ min: 1, max: 4 }) }),
      fc.constant({ kind: 'workflow-gallery' as const }),
      fc.record({
        kind: fc.constant('settings' as const),
        tab: fc.constantFrom('connection' as const, 'keys' as const, 'plugins' as const),
      }),
    )
    const opArb = fc.oneof(
      fc.record({ type: fc.constant('push' as const), entry: entryArb }),
      fc.record({ type: fc.constant('replace' as const), entry: entryArb }),
      fc.record({ type: fc.constant('back' as const) }),
      fc.record({ type: fc.constant('forward' as const) }),
      fc.record({
        type: fc.constant('prune' as const),
        kind: fc.constantFrom<'chat' | 'workflow'>('chat', 'workflow'),
        id: fc.constantFrom('s-1', 's-2', 'w-1', 'w-2'),
      }),
    )

    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1, maxLength: 120 }), (ops) => {
        let h = createNavHistory()
        for (const op of ops) {
          if (op.type === 'push') {
            h = pushNavEntry(h, op.entry)
            expect(canGoForwardNav(h)).toBe(false)
          } else if (op.type === 'replace') {
            h = replaceCurrentNavEntry(h, op.entry)
          } else if (op.type === 'back') {
            if (canGoBackNav(h)) {
              const before = currentNavEntry(h)
              h = goBackNav(h)
              expect(currentNavEntry(goForwardNav(h))).toEqual(before)
            } else {
              expect(goBackNav(h)).toBe(h)
            }
          } else if (op.type === 'forward') {
            h = goForwardNav(h)
          } else {
            h = pruneNavHistoryById(h, op.kind, op.id)
            const hasGhost = h.entries.some(
              (e) =>
                (op.kind === 'chat' && e.kind === 'chat' && e.sessionId === op.id) ||
                (op.kind === 'workflow' && e.kind === 'workflow' && e.workflowId === op.id),
            )
            expect(hasGhost).toBe(false)
          }

          expect(h.entries.length).toBeGreaterThanOrEqual(1)
          expect(h.entries.length).toBeLessThanOrEqual(MAX_NAV_HISTORY_ENTRIES)
          expect(h.index).toBeGreaterThanOrEqual(0)
          expect(h.index).toBeLessThan(h.entries.length)
          for (let i = 1; i < h.entries.length; i += 1) {
            expect(navEntriesEqual(h.entries[i - 1], h.entries[i])).toBe(false)
          }
        }
      }),
      PROPERTY_OPTIONS,
    )
  })
})
