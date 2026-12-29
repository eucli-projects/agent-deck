import { describe, expect, it } from 'vitest'
import {
  resolveSortableDragMode,
  resolveSortableItemStyle,
  resolveSortMovePosition,
  settleHasLanded,
  type SortableSettleSnapshot,
} from './SortableDnd'

function settleSnapshot(overrides: Partial<SortableSettleSnapshot> = {}): SortableSettleSnapshot {
  return {
    activeId: 'b',
    transforms: new Map([
      ['b', 'translate3d(0px, 40px, 0)'],
      ['c', 'translate3d(0px, -40px, 0)'],
    ]),
    sections: new Map([['list', 'a\u0000b\u0000c']]),
    ...overrides,
  }
}

describe('SortableDnd 纯判定与松手快照', () => {
  it('按住 Ctrl 为 drop 放置模式，否则为 sort 排序模式', () => {
    expect(resolveSortableDragMode(true)).toBe('drop')
    expect(resolveSortableDragMode(false)).toBe('sort')
  })

  it('resolveSortMovePosition 准确判断向前/向后插入方向', () => {
    const items = ['a', 'b', 'c']
    expect(resolveSortMovePosition(items, 'a', 'c')).toBe('after')
    expect(resolveSortMovePosition(items, 'c', 'a')).toBe('before')
    expect(resolveSortMovePosition(items, 'a', 'a')).toBeNull()
    expect(resolveSortMovePosition(items, 'a', 'missing')).toBeNull()
  })

  it('settleHasLanded 以条目顺序变化判断数据是否落地', () => {
    expect(settleHasLanded(settleSnapshot(), new Map([['list', ['a', 'c', 'b']]]))).toBe(true)
    expect(settleHasLanded(settleSnapshot(), new Map([['list', ['a', 'b', 'c']]]))).toBe(false)
    expect(settleHasLanded(settleSnapshot(), new Map())).toBe(true)
  })

  it('resolveSortableItemStyle 在松手冻结期间沿用快照位移且禁用过渡', () => {
    const settle = settleSnapshot()
    const activeStyle = resolveSortableItemStyle({
      id: 'b',
      isDragging: false,
      isDropMode: false,
      transform: '',
      transition: 'transform 200ms ease',
      settle,
    })
    expect(activeStyle.transform).toBe('translate3d(0px, 40px, 0)')
    expect(activeStyle.zIndex).toBe(2)
    expect(activeStyle.transition).toBeUndefined()

    const dropResting = resolveSortableItemStyle({
      id: 'c',
      isDragging: false,
      isDropMode: true,
      transform: 'translate3d(0px, -40px, 0)',
      transition: 'transform 200ms ease',
      settle: null,
    })
    expect(dropResting.transform).toBeUndefined()
    expect(dropResting.transition).toBeUndefined()
  })
})
