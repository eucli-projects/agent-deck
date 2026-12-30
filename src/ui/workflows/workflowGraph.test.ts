import { describe, expect, it } from 'vitest'
import { applyWorkflowRunEvent } from '../../scheduler/workflowEventReducer'
import type { WorkflowNode, WorkflowRunDetail, WorkflowRunEvent } from '../../scheduler/types'
import {
  collectAncestorPlaceholders,
  computeDagLayers,
  extractReferencedPlaceholders,
} from './workflowGraph'

const SAMPLE_NODES: WorkflowNode[] = [
  {
    id: 'a',
    name: '分支 A',
    kind: 'program',
    depends_on: [],
    register_output_as: '结果A',
    command: 'node',
    args: ['-e', 'console.log(1)'],
    cwd: '.',
  },
  {
    id: 'b',
    name: '分支 B',
    kind: 'program',
    depends_on: [],
    register_output_as: 'result_b',
    command: 'node',
    args: ['-e', 'console.log(2)'],
    cwd: '.',
  },
  {
    id: 'merge',
    name: '汇合总结',
    kind: 'agent',
    depends_on: ['a', 'b'],
    register_output_as: '最终报告',
    plugin_id: 'antigravity',
    cwd: '.',
    prompt: '综合 {{结果A}} 与 {{result_b}} 生成结论',
  },
]

describe('workflowGraph 拓扑分层与占位符解析', () => {
  it('将并行起点节点与汇合下游节点分入正确阶段', () => {
    const stages = computeDagLayers(SAMPLE_NODES)
    expect(stages).toHaveLength(2)
    expect(stages[0].isCycleFallback).toBe(false)
    expect(stages[0].nodes.map((n) => n.id)).toEqual(['a', 'b'])
    expect(stages[1].nodes.map((n) => n.id)).toEqual(['merge'])
  })

  it('存在环路时不会死循环而是落入兜底异常阶段', () => {
    const cyclic: WorkflowNode[] = [
      { ...SAMPLE_NODES[0], depends_on: ['b'] },
      { ...SAMPLE_NODES[1], depends_on: ['a'] },
    ]
    const stages = computeDagLayers(cyclic)
    expect(stages).toHaveLength(1)
    expect(stages[0].isCycleFallback).toBe(true)
    expect(stages[0].nodes.map((n) => n.id)).toEqual(['a', 'b'])
  })

  it('仅收集严格祖先节点显式声明的占位符并提取节点引用', () => {
    const ancestors = collectAncestorPlaceholders(SAMPLE_NODES, 'merge')
    expect(ancestors.map((item) => item.name).sort()).toEqual(['result_b', '结果A'])
    expect(collectAncestorPlaceholders(SAMPLE_NODES, 'a')).toEqual([])
    expect(extractReferencedPlaceholders(SAMPLE_NODES[2])).toEqual(['结果A', 'result_b'])
  })
})

describe('workflowEventReducer 实时事件归约', () => {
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
        node_id: 'a',
        node_name: '分支 A',
        node_kind: 'agent',
        status: 'pending',
        updated_at: '2026-12-31T00:00:00Z',
      },
    ],
  }

  it('正确流转运行状态、节点审批等待、实时流式输出与终态收敛', () => {
    const events: WorkflowRunEvent[] = [
      {
        v: 1,
        seq: 1,
        ts: '2026-12-31T00:00:01Z',
        run_id: 'run-1',
        workflow_id: 'wf-1',
        type: 'workflow.run.started',
        total_nodes: 1,
      },
      {
        v: 1,
        seq: 2,
        ts: '2026-12-31T00:00:02Z',
        run_id: 'run-1',
        workflow_id: 'wf-1',
        type: 'workflow.node.started',
        node_id: 'a',
        node_kind: 'agent',
        session_id: 'sess-99',
      },
      {
        v: 1,
        seq: 3,
        ts: '2026-12-31T00:00:03Z',
        run_id: 'run-1',
        workflow_id: 'wf-1',
        type: 'workflow.node.waiting_permission',
        node_id: 'a',
        session_id: 'sess-99',
        request_id: 'perm-1',
        title: 'Run shell command',
      },
      {
        v: 1,
        seq: 4,
        ts: '2026-12-31T00:00:04Z',
        run_id: 'run-1',
        workflow_id: 'wf-1',
        type: 'workflow.node.output',
        node_id: 'a',
        stream: 'stdout',
        chunk: 'hello world',
      },
      {
        v: 1,
        seq: 5,
        ts: '2026-12-31T00:00:05Z',
        run_id: 'run-1',
        workflow_id: 'wf-1',
        type: 'workflow.node.completed',
        node_id: 'a',
        session_id: 'sess-99',
        registered_placeholder: '结果A',
      },
      {
        v: 1,
        seq: 6,
        ts: '2026-12-31T00:00:06Z',
        run_id: 'run-1',
        workflow_id: 'wf-1',
        type: 'workflow.run.completed',
      },
    ]

    let detail = initialDetail
    let live: Record<string, { stdout: string; stderr: string; pendingTitle?: string }> = {}
    for (const ev of events) {
      const next = applyWorkflowRunEvent(detail, live, ev)
      detail = next.detail
      live = next.liveByNode
      if (ev.seq === 3) {
        expect(detail.nodes[0].status).toBe('waiting_permission')
        expect(detail.nodes[0].session_id).toBe('sess-99')
        expect(live.a.pendingTitle).toBe('Run shell command')
      }
    }

    expect(detail.run.status).toBe('completed')
    expect(detail.run.last_seq).toBe(6)
    expect(detail.nodes[0].status).toBe('completed')
    expect(detail.nodes[0].registered_placeholder).toBe('结果A')
    expect(live.a.stdout).toBe('hello world')
  })
})
