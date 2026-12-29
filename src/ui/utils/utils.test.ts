import { describe, expect, it } from 'vitest'
import {
  clampNum,
  clampOffset,
  formatDurationMs,
  formatFirstTokenMs,
  formatFirstTokenWaitMs,
  formatModelDurationMs,
  formatOutputDurationMs,
  hotkeyFromKeyEvent,
  isRenderableNode,
  matchesSearchQuery,
  normalizeHotkeyString,
  numericTimeValue,
  prettyJsonText,
  sessionMatchesSearch,
  snippetText,
} from './index'

describe('UI 通用工具函数', () => {
  it('时间与耗时格式化边界准确', () => {
    expect(numericTimeValue(1234)).toBe(1234)
    expect(numericTimeValue('2026-01-01T00:00:00Z')).toBeGreaterThan(0)
    expect(numericTimeValue('')).toBe(0)

    expect(formatDurationMs(0)).toBe('')
    expect(formatDurationMs(50)).toBe('0 秒')
    expect(formatDurationMs(1250)).toBe('1.2 秒')
    expect(formatDurationMs(65_000)).toBe('1 分 5 秒')
    expect(formatDurationMs(3_660_000)).toBe('1 小时 1 分')
    expect(formatFirstTokenMs(500)).toBe('首字 0.5 秒')
    expect(formatOutputDurationMs(2000)).toBe('输出 2.0 秒')
    expect(formatModelDurationMs(3000)).toBe('总耗时 3.0 秒')
    expect(formatFirstTokenWaitMs(0)).toBe('首字 0 秒')
  })

  it('快捷键标准化与键盘事件提取', () => {
    expect(normalizeHotkeyString('cmd+shift+k')).toBe('Shift+Meta+K')
    expect(normalizeHotkeyString('ctrl + alt + Enter')).toBe('Ctrl+Alt+Enter')
    expect(hotkeyFromKeyEvent({ key: 'Control', ctrlKey: true })).toBe('')
    expect(hotkeyFromKeyEvent({ key: ' ', ctrlKey: true })).toBe('Ctrl+Space')
    expect(hotkeyFromKeyEvent({ key: 'ArrowUp', altKey: true })).toBe('Alt+ArrowUp')
  })

  it('文本摘要、搜索过滤、JSON 格式化与数值工具', () => {
    expect(prettyJsonText({ a: 1 })).toContain('"a": 1')
    expect(snippetText('   \n  第一行内容很长很长很长很长很长  ', 8)).toBe('第一行内容很长…')
    expect(snippetText('')).toBe('（空）')
    expect(matchesSearchQuery('abc', ['Hello ABC'])).toBe(true)
    expect(sessionMatchesSearch({ title: 'Agent Session', subtitle: 'dev' }, '默认', 'session')).toBe(true)
    expect(sessionMatchesSearch({ title: 'Agent Session' }, '默认', 'missing')).toBe(false)
    expect(clampNum(NaN, 1, 5)).toBe(1)
    expect(clampNum(9, 1, 5)).toBe(5)
    expect(clampOffset({ x: 10, y: NaN }, { w: 100, h: 100 }, { w: 50, h: 50 }, 1, 1)).toEqual({ x: 10, y: 0 })
    expect(isRenderableNode(null)).toBe(false)
    expect(isRenderableNode('ok')).toBe(true)
  })
})
