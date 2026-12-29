// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { DEFAULT_COLOR_THEME_PRESET } from '../../theme/presets'
import { createDeckMuiTheme } from '../theme/deckMuiTheme'
import { DeskSidebarPanel } from './DeskSidebarPanel'
import { deskGroupRowId, deskSessionRowId } from './model'
import type { DeskRowView, DeskSpaceSummary } from './types'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('DeskSidebarPanel 多桌面交互与状态指示', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root.unmount()
      })
      root = null
    }
    host?.remove()
    host = null
  })

  it('渲染桌面切换器、后台通知汇总点、运行徽章、状态点点击分流与分组折叠动作', () => {
    const onOpenSession = vi.fn()
    const onDismissNotice = vi.fn()
    const onToggleGroupCollapsed = vi.fn()
    const onCollapseAllGroups = vi.fn()
    const onCreateGroup = vi.fn()

    const desks: DeskSpaceSummary[] = [
      { id: 'd1', name: '主控台', color: '#286983', itemCount: 2 },
      { id: 'd2', name: '巡检台', color: '#907aa9', itemCount: 1, noticeDot: 'waiting_confirmation' },
    ]
    const rows: DeskRowView[] = [
      {
        kind: 'session',
        rowId: deskSessionRowId('s-wait'),
        session: {
          sessionId: 's-wait',
          title: '等待审批会话',
          subtitle: 'Agent Alpha',
          running: true,
          noticeDot: 'waiting_confirmation',
        },
      },
      {
        kind: 'group',
        rowId: deskGroupRowId('g-1'),
        group: {
          id: 'g-1',
          name: '后端任务',
          color: '#56949f',
          collapsed: false,
          sessions: [
            {
              sessionId: 's-done',
              title: '已完成会话',
              metaText: '12k tokens',
              noticeDot: 'completed',
            },
          ],
        },
      },
    ]

    const theme = createDeckMuiTheme(DEFAULT_COLOR_THEME_PRESET)
    act(() => {
      root.render(
        <ThemeProvider theme={theme}>
          <DeskSidebarPanel
            desks={desks}
            activeDeskId="d1"
            rows={rows}
            activeSessionId=""
            onSelectDesk={vi.fn()}
            onCreateDesk={vi.fn()}
            onRenameDesk={vi.fn()}
            onSetDeskColor={vi.fn()}
            onReorderDesks={vi.fn()}
            onDeleteDesk={vi.fn()}
            onCollapseAllGroups={onCollapseAllGroups}
            onCreateGroup={onCreateGroup}
            onRenameGroup={vi.fn()}
            onSetGroupColor={vi.fn()}
            onDissolveGroup={vi.fn()}
            onRemoveGroupWithSessions={vi.fn()}
            onToggleGroupCollapsed={onToggleGroupCollapsed}
            onMoveUnit={vi.fn()}
            onMoveUnitToGroupEnd={vi.fn()}
            onOpenSession={onOpenSession}
            onRemoveSession={vi.fn()}
            onDismissNotice={onDismissNotice}
          />
        </ThemeProvider>,
      )
    })

    // 后台桌面存在 waiting_confirmation 提示点
    expect(host!.querySelector('[data-desk-bg-dot="waiting_confirmation"]')).toBeTruthy()
    // 运行徽章渲染
    expect(host!.querySelector('[data-desk-running="1"]')?.textContent).toBe('running...')

    // 点击黄点（等待确认）→ 打开会话；点击绿点（已完成）→ 标记已读
    const waitDot = host!.querySelector('[data-desk-notice-dot="waiting_confirmation"]') as HTMLElement
    const doneDot = host!.querySelector('[data-desk-notice-dot="completed"]') as HTMLElement
    act(() => {
      waitDot.click()
      doneDot.click()
    })
    expect(onOpenSession).toHaveBeenCalledTimes(1)
    expect(onOpenSession.mock.calls[0][0].sessionId).toBe('s-wait')
    expect(onDismissNotice).toHaveBeenCalledTimes(1)
    expect(onDismissNotice.mock.calls[0][0].sessionId).toBe('s-done')

    // 工具栏按钮触发收起全部与新建分组
    const collapseBtn = host!.querySelector('button[aria-label="收起全部"]') as HTMLButtonElement
    const createGroupBtn = host!.querySelector('button[aria-label="新建分组"]') as HTMLButtonElement
    expect(collapseBtn.disabled).toBe(false)
    act(() => {
      collapseBtn.click()
      createGroupBtn.click()
    })
    expect(onCollapseAllGroups).toHaveBeenCalledTimes(1)
    expect(onCreateGroup).toHaveBeenCalledTimes(1)

    // 点击分组头折叠
    const groupHeader = host!.querySelector(`[data-desk-group-header="${deskGroupRowId('g-1')}"]`) as HTMLElement
    act(() => groupHeader.click())
    expect(onToggleGroupCollapsed).toHaveBeenCalledWith('g-1')
  })
})
