import { describe, expect, it } from 'vitest'
import {
  applySchedulerEvent,
  applySchedulerEvents,
  createTimelineState,
  deriveSessionNoticeDot,
  formatContextUsageLabel,
  recordSubmittedElicitationAnswers,
} from './eventReducer'
import type { SchedulerEvent, SessionDetail } from './types'

function makeBaseDetail(overrides: Partial<SessionDetail> = {}): SessionDetail {
  return {
    record: {
      id: 'sess-1',
      plugin_id: 'codex-agent',
      cwd: '/workspace/demo',
      state: 'idle',
      options: {},
      permission_policy: 'manual',
      idle_ttl_secs: 600,
      last_seq: 0,
      created_at: '2026-12-29T10:00:00.000Z',
      updated_at: '2026-12-29T10:00:00.000Z',
      last_activity_at: '2026-12-29T10:00:00.000Z',
    },
    snapshot: {
      state: 'idle',
      last_seq: 0,
      assistant_chars: 0,
      assistant_text_preview: '',
      active_tools: [],
      plan: [],
      pending_permissions: [],
      pending_elicitation: null,
      options: [],
      usage: {},
      last_error: null,
    },
    queued_prompts: 0,
    ...overrides,
  }
}

describe('scheduler eventReducer', () => {
  it('完整归约用户消息、思考、流式文本、工具耗时、权限审批、结构化提问与用量收束', () => {
    let state = createTimelineState(makeBaseDetail())

    const events: SchedulerEvent[] = [
      {
        v: 1,
        seq: 1,
        ts: '2026-12-29T10:00:01.000Z',
        session_id: 'sess-1',
        turn: 1,
        type: 'prompt.received',
        text: '请检查构建并部署',
        blocks: [{ type: 'text', text: '请检查构建并部署' }],
      },
      {
        v: 1,
        seq: 2,
        ts: '2026-12-29T10:00:01.100Z',
        session_id: 'sess-1',
        turn: 1,
        type: 'turn.started',
        prompt: '请检查构建并部署',
        blocks: [{ type: 'text', text: '请检查构建并部署' }],
      },
      {
        v: 1,
        seq: 3,
        ts: '2026-12-29T10:00:02.000Z',
        session_id: 'sess-1',
        turn: 1,
        type: 'thought.delta',
        text: '先查看仓库状态',
      },
      {
        v: 1,
        seq: 4,
        ts: '2026-12-29T10:00:02.500Z',
        session_id: 'sess-1',
        turn: 1,
        type: 'thought.delta',
        text: '再运行命令',
      },
      {
        v: 1,
        seq: 5,
        ts: '2026-12-29T10:00:03.000Z',
        session_id: 'sess-1',
        turn: 1,
        type: 'tool.started',
        id: 'tool-1',
        title: 'Run shell',
        kind: 'execute',
        input: { cmd: 'pnpm test' },
      },
      {
        v: 1,
        seq: 6,
        ts: '2026-12-29T10:00:03.200Z',
        session_id: 'sess-1',
        turn: 1,
        type: 'permission.requested',
        request_id: 'perm-1',
        tool_call_id: 'tool-1',
        title: '执行测试命令',
        kind: 'execute',
        raw_input: { cmd: 'pnpm test' },
        options: [
          { id: 'opt-allow', name: '允许一次', kind: 'allow_once' },
          { id: 'opt-deny', name: '拒绝', kind: 'reject_once' },
        ],
      },
    ]

    state = applySchedulerEvents(state, events, true)
    // prompt.received 与 turn.started 合并，绝不生成重复用户消息
    expect(state.messages).toHaveLength(2)
    expect(state.messages[0].sender).toBe('user')
    expect(state.messages[0].text).toBe('请检查构建并部署')
    expect(state.snapshot.state).toBe('waiting_permission')
    expect(deriveSessionNoticeDot(state, false)).toBe('waiting_confirmation')

    const assistantBlocks = state.messages[1].blocks!
    expect(assistantBlocks[0]).toMatchObject({
      kind: 'reasoning',
      text: '先查看仓库状态再运行命令',
      active: false,
      durationMs: 1000,
    })
    expect(assistantBlocks[1]).toMatchObject({
      kind: 'tool_call',
      toolCall: { id: 'tool-1', status: 'needs_permission' },
    })
    expect(assistantBlocks[2]).toMatchObject({
      kind: 'permission',
      permission: { requestId: 'perm-1', status: 'pending' },
    })

    // 审批通过 + 工具完成 + 触发结构化提问
    state = applySchedulerEvent(state, {
      v: 1,
      seq: 7,
      ts: '2026-12-29T10:00:04.000Z',
      session_id: 'sess-1',
      turn: 1,
      type: 'permission.answered',
      request_id: 'perm-1',
      option_id: 'opt-allow',
      allow: true,
      by: 'operator',
    })
    expect(state.snapshot.state).toBe('running')

    state = applySchedulerEvent(state, {
      v: 1,
      seq: 8,
      ts: '2026-12-29T10:00:04.500Z',
      session_id: 'sess-1',
      turn: 1,
      type: 'tool.finished',
      id: 'tool-1',
      status: 'completed',
      output: 'all tests passed',
    })

    state = applySchedulerEvent(state, {
      v: 1,
      seq: 9,
      ts: '2026-12-29T10:00:05.000Z',
      session_id: 'sess-1',
      turn: 1,
      type: 'elicitation.pending',
      request_id: 'elic-1',
      title: '确认发布参数',
      fields: [
        { id: 'env', label: '环境', kind: 'select', required: true, options: [{ value: 'prod', label: '生产' }] },
      ],
      expires_at: '2026-12-29T10:10:00.000Z',
    })
    expect(state.snapshot.state).toBe('waiting_input')
    expect(deriveSessionNoticeDot(state, false)).toBe('waiting_confirmation')

    state = recordSubmittedElicitationAnswers(state, 'elic-1', { env: 'prod' })
    state = applySchedulerEvent(state, {
      v: 1,
      seq: 10,
      ts: '2026-12-29T10:00:06.000Z',
      session_id: 'sess-1',
      turn: 1,
      type: 'elicitation.resolved',
      request_id: 'elic-1',
      status: 'submitted',
    })

    // 收到增量文本 + 重复完整 message（必须被去重）+ 回合结束
    state = applySchedulerEvent(state, {
      v: 1,
      seq: 11,
      ts: '2026-12-29T10:00:07.000Z',
      session_id: 'sess-1',
      turn: 1,
      type: 'message.delta',
      text: '已全部完成',
    })
    state = applySchedulerEvent(state, {
      v: 1,
      seq: 12,
      ts: '2026-12-29T10:00:07.500Z',
      session_id: 'sess-1',
      turn: 1,
      type: 'message',
      text: '已全部完成',
    })
    state = applySchedulerEvent(state, {
      v: 1,
      seq: 13,
      ts: '2026-12-29T10:00:08.000Z',
      session_id: 'sess-1',
      turn: 1,
      type: 'turn.finished',
      stop_reason: 'end_turn',
      usage: { input_tokens: 120, output_tokens: 45 },
    })

    const finalAssistant = state.messages[1]
    expect(finalAssistant.streaming).toBe(false)
    expect(finalAssistant.metaText).toContain('输入 120 · 输出 45')
    const textBlocks = finalAssistant.blocks!.filter((b) => b.kind === 'text')
    expect(textBlocks).toHaveLength(1)
    expect(textBlocks[0].kind === 'text' && textBlocks[0].text).toBe('已全部完成')
    const toolBlock = finalAssistant.blocks!.find((b) => b.kind === 'tool_call')
    expect(toolBlock?.kind === 'tool_call' && toolBlock.toolCall.durationMs).toBe(1500)
    expect(toolBlock?.kind === 'tool_call' && toolBlock.toolCall.output).toBe('all tests passed')
    const elicBlock = finalAssistant.blocks!.find((b) => b.kind === 'elicitation')
    expect(elicBlock?.kind === 'elicitation' && elicBlock.elicitation.status).toBe('submitted')
    expect(elicBlock?.kind === 'elicitation' && elicBlock.elicitation.submittedAnswers).toEqual({ env: 'prod' })
    expect(deriveSessionNoticeDot(state, true)).toBe('completed')
  })

  it('归约插话、回合失败与会话异常，并严格按优先级输出指示点', () => {
    let state = createTimelineState(makeBaseDetail())
    state = applySchedulerEvents(
      state,
      [
        {
          v: 1,
          seq: 1,
          ts: '2026-12-29T10:00:01.000Z',
          session_id: 'sess-1',
          turn: 1,
          type: 'turn.started',
          prompt: '开始任务',
        },
        {
          v: 1,
          seq: 2,
          ts: '2026-12-29T10:00:02.000Z',
          session_id: 'sess-1',
          turn: 1,
          type: 'steer.submitted',
          text: '改用 TypeScript',
        },
        {
          v: 1,
          seq: 3,
          ts: '2026-12-29T10:00:02.500Z',
          session_id: 'sess-1',
          turn: 1,
          type: 'steer.applied',
          outcome: 'injected',
        },
        {
          v: 1,
          seq: 4,
          ts: '2026-12-29T10:00:03.000Z',
          session_id: 'sess-1',
          turn: 1,
          type: 'turn.failed',
          error: 'rate limited',
          retryable: true,
        },
      ],
      true,
    )

    const steerMsg = state.messages.find((m) => m.id === 'steer-seq-2')
    expect(steerMsg?.metaText).toBe('已实时注入')
    const assistantMsg = state.messages.find((m) => m.id === 'assistant-turn-1')
    expect(assistantMsg?.error).toEqual({ code: 'retryable', message: 'rate limited' })
    expect(deriveSessionNoticeDot(state, true)).toBe('error')
  })

  it('config.changed 与 options.updated 实时同步会话权限策略与动态选项状态', () => {
    let state = createTimelineState(
      makeBaseDetail({
        record: {
          ...makeBaseDetail().record,
          options: { model: 'gemini-pro', effort: 'high' },
          permission_policy: 'manual',
        },
        snapshot: {
          ...makeBaseDetail().snapshot,
          options: [
            {
              id: 'effort',
              name: 'Effort',
              category: 'effort',
              option_type: 'select',
              choices: [
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
              ],
              default_value: 'high',
              current_value: 'high',
            },
          ],
        },
      }),
    )

    state = applySchedulerEvent(state, {
      v: 1,
      seq: 1,
      ts: '2026-12-29T10:01:00.000Z',
      session_id: 'sess-1',
      type: 'config.changed',
      option: 'permission_policy',
      value: 'auto_approve_reads',
    })
    expect(state.record.permission_policy).toBe('auto_approve_reads')

    state = applySchedulerEvent(state, {
      v: 1,
      seq: 2,
      ts: '2026-12-29T10:01:01.000Z',
      session_id: 'sess-1',
      type: 'config.changed',
      option: 'effort',
      value: 'medium',
    })
    expect(state.record.options.effort).toBe('medium')
    expect(state.snapshot.options?.[0]?.current_value).toBe('medium')

    state = applySchedulerEvent(state, {
      v: 1,
      seq: 3,
      ts: '2026-12-29T10:01:02.000Z',
      session_id: 'sess-1',
      type: 'options.updated',
      options: [
        {
          id: 'effort',
          name: 'Effort',
          category: 'effort',
          option_type: 'select',
          choices: [
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' },
          ],
          default_value: 'high',
          current_value: 'high',
        },
      ],
    })
    expect(state.snapshot.options?.[0]?.current_value).toBe('high')
    expect(state.record.options.effort).toBe('high')
  })

  it('formatContextUsageLabel 仅在上下文容量有效时返回百分比胶囊文案，不混入输入输出计数', () => {
    expect(formatContextUsageLabel({ input_tokens: 12058, output_tokens: 2055 })).toBe('')
    expect(
      formatContextUsageLabel({
        input_tokens: 12058,
        output_tokens: 2055,
        context_used: 4000,
        context_size: 100000,
      }),
    ).toBe('上下文 4%')
    expect(formatContextUsageLabel({ context_used: 200000, context_size: 100000 })).toBe('上下文 100%')
  })

  it('tool.updated 携带流式输出增量时追加到 streamOutput 而不覆盖工具原始 input', () => {
    let state = createTimelineState(makeBaseDetail())
    state = applySchedulerEvents(
      state,
      [
        {
          v: 1,
          seq: 1,
          ts: '2026-12-29T10:00:01.000Z',
          session_id: 'sess-1',
          turn: 1,
          type: 'turn.started',
          prompt: '执行测试',
        },
        {
          v: 1,
          seq: 2,
          ts: '2026-12-29T10:00:02.000Z',
          session_id: 'sess-1',
          turn: 1,
          type: 'tool.started',
          id: 't-shell',
          title: 'Run tests',
          kind: 'execute',
          input: { command: 'cargo test' },
        },
        {
          v: 1,
          seq: 3,
          ts: '2026-12-29T10:00:02.500Z',
          session_id: 'sess-1',
          turn: 1,
          type: 'tool.updated',
          id: 't-shell',
          input: { stream: 'stdout', delta: 'running 10 tests\n' },
        },
        {
          v: 1,
          seq: 4,
          ts: '2026-12-29T10:00:03.000Z',
          session_id: 'sess-1',
          turn: 1,
          type: 'tool.updated',
          id: 't-shell',
          input: { stream: 'stdout', delta: 'ok.\n' },
        },
      ],
      true,
    )
    const toolBlock = state.messages[1].blocks?.find((b) => b.kind === 'tool_call')
    expect(toolBlock?.kind === 'tool_call' && toolBlock.toolCall.input).toEqual({ command: 'cargo test' })
    expect(toolBlock?.kind === 'tool_call' && toolBlock.toolCall.streamOutput).toBe('running 10 tests\nok.\n')
  })
})
