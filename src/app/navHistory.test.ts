import { describe, expect, it } from 'vitest'
import {
  canGoBackNav,
  canGoForwardNav,
  createNavHistory,
  currentNavEntry,
  findLastNonSettingsEntry,
  goBackNav,
  goForwardNav,
  pruneNavHistoryById,
  pushNavEntry,
  replaceCurrentNavEntry,
} from './navHistory'

describe('navHistory 统一主视窗前进/后退导航栈', () => {
  it('会话、任务资产库、调度画布与设置页共用单条线性时间轴并支持完整前进/后退', () => {
    let h = createNavHistory({ kind: 'chat', sessionId: '' })
    expect(canGoBackNav(h)).toBe(false)
    expect(canGoForwardNav(h)).toBe(false)

    // 首屏水合后从 sess-1 跳到 sess-2：锚定 sess-1 后入栈 sess-2
    h = pushNavEntry(h, { kind: 'chat', sessionId: 'sess-2' }, { kind: 'chat', sessionId: 'sess-1' })
    h = pushNavEntry(h, { kind: 'workflow-gallery' })
    h = pushNavEntry(h, { kind: 'workflow', workflowId: 'wf-1' })
    h = pushNavEntry(h, { kind: 'settings', tab: 'plugins' })

    expect(currentNavEntry(h)).toEqual({ kind: 'settings', tab: 'plugins' })
    expect(findLastNonSettingsEntry(h)).toEqual({ kind: 'workflow', workflowId: 'wf-1' })
    expect(canGoBackNav(h)).toBe(true)
    expect(canGoForwardNav(h)).toBe(false)

    // 连续后退一路回到 sess-1
    h = goBackNav(h)
    expect(currentNavEntry(h)).toEqual({ kind: 'workflow', workflowId: 'wf-1' })
    h = goBackNav(h)
    expect(currentNavEntry(h)).toEqual({ kind: 'workflow-gallery' })
    h = goBackNav(h)
    expect(currentNavEntry(h)).toEqual({ kind: 'chat', sessionId: 'sess-2' })
    h = goBackNav(h)
    expect(currentNavEntry(h)).toEqual({ kind: 'chat', sessionId: 'sess-1' })
    expect(canGoBackNav(h)).toBe(false)

    // 连续前进再回到设置页
    h = goForwardNav(h)
    expect(currentNavEntry(h)).toEqual({ kind: 'chat', sessionId: 'sess-2' })
    h = goForwardNav(h)
    expect(currentNavEntry(h)).toEqual({ kind: 'workflow-gallery' })
    h = goForwardNav(h)
    expect(currentNavEntry(h)).toEqual({ kind: 'workflow', workflowId: 'wf-1' })
    h = goForwardNav(h)
    expect(currentNavEntry(h)).toEqual({ kind: 'settings', tab: 'plugins' })
    expect(canGoForwardNav(h)).toBe(false)
  })

  it('后退后导航新页面截断未来历史，原地替换支持新建草稿落库升级且删记录自动清扫悬空项', () => {
    let h = createNavHistory({ kind: 'chat', sessionId: 's-1' })
    h = pushNavEntry(h, { kind: 'workflow-draft', draftNonce: 1 })
    h = replaceCurrentNavEntry(h, { kind: 'workflow', workflowId: 'wf-new' })
    expect(h.entries).toEqual([
      { kind: 'chat', sessionId: 's-1' },
      { kind: 'workflow', workflowId: 'wf-new' },
    ])

    h = pushNavEntry(h, { kind: 'workflow-gallery' })
    h = goBackNav(h)
    // 从中间位置导航到新会话，原未来项 workflow-gallery 被截断
    h = pushNavEntry(h, { kind: 'chat', sessionId: 's-1' })
    expect(canGoForwardNav(h)).toBe(false)
    expect(h.entries).toEqual([
      { kind: 'chat', sessionId: 's-1' },
      { kind: 'workflow', workflowId: 'wf-new' },
      { kind: 'chat', sessionId: 's-1' },
    ])

    // 彻底删除 wf-new 后，前后相邻的两个 s-1 自动合并去重
    h = pruneNavHistoryById(h, 'workflow', 'wf-new')
    expect(h.entries).toEqual([{ kind: 'chat', sessionId: 's-1' }])
    expect(h.index).toBe(0)
  })
})
