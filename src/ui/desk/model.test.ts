import { describe, expect, it } from 'vitest'
import {
  addDeskSession,
  collapseAllDeskGroups,
  createDeskGroup,
  createDeskSpace,
  defaultDeskSpaces,
  deskGroupRowId,
  deskGroupsOf,
  deskSessionRowId,
  dissolveDeskGroup,
  hasExpandedDeskGroups,
  higherPriorityNoticeDot,
  moveDeskUnit,
  moveDeskUnitToGroupEnd,
  planDeskSpaceDelete,
  removeDeskGroupWithSessions,
  removeDeskSession,
  removeDeskSpace,
  reorderDeskSpaces,
  resolveBackgroundDesksNoticeSummary,
  resolveDeskRows,
  toggleDeskGroupCollapsed,
  updateDeskGroup,
  updateDeskSpace,
} from './model'
import type { DeckDeskBoard, DeskSessionView } from './types'

describe('多桌面侧边栏纯净数据模型', () => {
  it('多桌面新建、改名、换色、排序与删除护栏（至少保留一张桌面）', () => {
    const initial = defaultDeskSpaces()
    expect(planDeskSpaceDelete(initial, initial.desks[0].id)?.canDelete).toBe(false)

    const { spaces: withSecond, created } = createDeskSpace(initial, { name: '代码审查' })
    expect(withSecond.desks).toHaveLength(2)
    expect(created.name).toBe('代码审查')

    const renamed = updateDeskSpace(withSecond, created.id, { name: '值班台', color: '#286983' })
    expect(renamed.desks[1].name).toBe('值班台')
    expect(renamed.desks[1].color).toBe('#286983')

    const reordered = reorderDeskSpaces(renamed, created.id, renamed.desks[0].id)
    expect(reordered.desks[0].id).toBe(created.id)

    const removed = removeDeskSpace(reordered, created.id)
    expect(removed.changed).toBe(true)
    expect(removed.spaces.desks).toHaveLength(1)
  })

  it('单桌面会话与分组拖拽混排、移入空组、折叠/全部收起、解散与整组移出', () => {
    let board: DeckDeskBoard = defaultDeskSpaces().desks[0]
    board = addDeskSession(board, 's-1')
    board = addDeskSession(board, 's-2')
    board = createDeskGroup(board, { name: '构建组' })
    const groupId = deskGroupsOf(board)[0].id

    expect(hasExpandedDeskGroups(board)).toBe(true)

    // 拖会话到空分组末尾
    board = moveDeskUnitToGroupEnd(board, deskSessionRowId('s-1'), groupId)
    expect(deskGroupsOf(board)[0].sessionIds).toEqual(['s-1'])

    // 拖另一个会话到组内会话位置
    board = moveDeskUnit(board, deskSessionRowId('s-2'), deskSessionRowId('s-1'))
    expect(deskGroupsOf(board)[0].sessionIds).toEqual(['s-2', 's-1'])

    // 改名、折叠、全部收起
    board = updateDeskGroup(board, groupId, { name: '核心任务' })
    expect(deskGroupsOf(board)[0].name).toBe('核心任务')
    board = toggleDeskGroupCollapsed(board, groupId)
    expect(hasExpandedDeskGroups(board)).toBe(false)
    board = toggleDeskGroupCollapsed(board, groupId)
    board = collapseAllDeskGroups(board)
    expect(hasExpandedDeskGroups(board)).toBe(false)

    // 仅解散分组保留会话
    const dissolved = dissolveDeskGroup(board, groupId)
    expect(deskGroupsOf(dissolved)).toHaveLength(0)
    expect(dissolved.items).toEqual([
      { type: 'session', sessionId: 's-2' },
      { type: 'session', sessionId: 's-1' },
    ])

    // 连同组内会话移除
    const wiped = removeDeskGroupWithSessions(board, groupId)
    expect(wiped.items).toHaveLength(0)

    // 单独移除会话
    const afterRemove = removeDeskSession(dissolved, 's-1')
    expect(afterRemove.items).toEqual([{ type: 'session', sessionId: 's-2' }])

    // 视图行解析
    const sessionMap = new Map<string, DeskSessionView>([
      ['s-1', { sessionId: 's-1', title: '一' }],
      ['s-2', { sessionId: 's-2', title: '二', running: true, noticeDot: 'waiting_confirmation' }],
    ])
    const rows = resolveDeskRows(board, sessionMap)
    expect(rows).toHaveLength(1)
    expect(rows[0].rowId).toBe(deskGroupRowId(groupId))
  })

  it('状态点按 等待确认 > 异常中断 > 已完成 优先级聚合后台桌面', () => {
    expect(higherPriorityNoticeDot('completed', 'error')).toBe('error')
    expect(higherPriorityNoticeDot('error', 'waiting_confirmation')).toBe('waiting_confirmation')
    expect(higherPriorityNoticeDot('waiting_confirmation', 'completed')).toBe('waiting_confirmation')

    const summary = resolveBackgroundDesksNoticeSummary(
      [
        { id: 'd1', name: '当前', color: '', itemCount: 1, noticeDot: 'waiting_confirmation' },
        { id: 'd2', name: '后台A', color: '', itemCount: 2, noticeDot: 'completed' },
        { id: 'd3', name: '后台B', color: '', itemCount: 1, noticeDot: 'error' },
      ],
      'd1',
    )
    expect(summary.dotByDeskId).toEqual({
      d1: 'waiting_confirmation',
      d2: 'completed',
      d3: 'error',
    })
    expect(summary.backgroundTopDot).toBe('error')
  })
})
