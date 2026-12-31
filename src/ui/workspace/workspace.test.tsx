// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { DEFAULT_COLOR_THEME_PRESET } from '../../theme/presets'
import { deskSessionRowId } from '../desk/model'
import { createDeckMuiTheme } from '../theme/deckMuiTheme'
import { AgentDeckWorkspace, DeckTopBar } from './index'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('Wave 2D 顶栏与 AgentDeckWorkspace 视窗装配骨架', () => {
  let host: HTMLDivElement | null = null
  let root: Root | null = null

  beforeEach(() => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount()
      })
      root = null
    }
    host?.remove()
    host = null
  })

  function renderInTheme(node: React.ReactElement) {
    const theme = createDeckMuiTheme(DEFAULT_COLOR_THEME_PRESET)
    act(() => {
      root!.render(<ThemeProvider theme={theme}>{node}</ThemeProvider>)
    })
  }

  it('DeckTopBar 响应侧边栏切换、自定义右侧槽、设置开关与返回操作，且全页面均不渲染左侧标题文字与已连接胶囊', () => {
    const onToggleSidebar = vi.fn()
    const onOpenSettings = vi.fn()
    const onCloseSettings = vi.fn()

    renderInTheme(
      <DeckTopBar
        page="chat"
        sidebarOpen
        onToggleSidebar={onToggleSidebar}
        onOpenSettings={onOpenSettings}
        extraActions={<div data-testid="topbar-extra">NAV</div>}
        windowControls={<div data-testid="win-controls">WIN</div>}
      />,
    )

    expect(host!.querySelector('[data-area="deck-topbar"]')?.textContent).toBe('NAVWIN')
    expect(host!.querySelector('[data-testid="topbar-extra"]')).toBeTruthy()
    expect(host!.querySelector('[data-testid="win-controls"]')).toBeTruthy()
    expect(host!.querySelector('[data-connection-status]')).toBeNull()

    act(() => {
      ;(host!.querySelector('button[aria-label="收起侧边栏"]') as HTMLButtonElement).click()
      ;(host!.querySelector('button[aria-label="打开设置"]') as HTMLButtonElement).click()
    })
    expect(onToggleSidebar).toHaveBeenCalledTimes(1)
    expect(onOpenSettings).toHaveBeenCalledTimes(1)

    renderInTheme(
      <DeckTopBar
        page="workflows"
        sidebarOpen
        onToggleSidebar={onToggleSidebar}
      />,
    )
    expect(host!.querySelector('[data-area="deck-topbar"]')?.textContent).toBe('')

    renderInTheme(
      <DeckTopBar
        page="settings"
        onCloseSettings={onCloseSettings}
      />,
    )
    expect(host!.querySelector('[data-area="deck-topbar"]')?.textContent).toBe('')
    act(() => {
      ;(host!.querySelector('button[aria-label="返回对话"]') as HTMLButtonElement).click()
    })
    expect(onCloseSettings).toHaveBeenCalledTimes(1)
  })

  it('AgentDeckWorkspace 完整装配顶栏、侧边栏、消息流、输入栏、设置页与通用弹窗', () => {
    const onSend = vi.fn()
    const onOpenSettings = vi.fn()
    const onConfirm = vi.fn()

    const baseProps = {
      topBar: {
        onToggleSidebar: vi.fn(),
        onOpenSettings,
        onCloseSettings: vi.fn(),
      },
      sidebar: {
        desks: [{ id: 'd1', name: '默认桌面', color: '', itemCount: 1 }],
        activeDeskId: 'd1',
        rows: [
          {
            kind: 'session' as const,
            rowId: deskSessionRowId('s1'),
            session: { sessionId: 's1', title: '调度会话 #1' },
          },
        ],
        activeSessionId: 's1',
        onSelectDesk: vi.fn(),
        onCreateDesk: vi.fn(),
        onRenameDesk: vi.fn(),
        onSetDeskColor: vi.fn(),
        onReorderDesks: vi.fn(),
        onDeleteDesk: vi.fn(),
        onCollapseAllGroups: vi.fn(),
        onCreateGroup: vi.fn(),
        onRenameGroup: vi.fn(),
        onSetGroupColor: vi.fn(),
        onDissolveGroup: vi.fn(),
        onRemoveGroupWithSessions: vi.fn(),
        onToggleGroupCollapsed: vi.fn(),
        onMoveUnit: vi.fn(),
        onMoveUnitToGroupEnd: vi.fn(),
        onOpenSession: vi.fn(),
        onRemoveSession: vi.fn(),
        onDismissNotice: vi.fn(),
      },
      chatList: {
        messages: [{ id: 'm1', sender: 'assistant' as const, text: '调度服务已就绪' }],
        sessionKey: 's1',
      },
      composer: {
        value: '执行健康检查',
        onChange: vi.fn(),
        onSend,
      },
      settings: {
        value: 'conn' as const,
        onChange: vi.fn(),
        items: [{ value: 'conn' as const, label: '连接设置' }],
        panels: [{ value: 'conn' as const, content: <div data-testid="settings-body">连接内容</div> }],
      },
      confirmDialog: {
        open: true,
        title: '确认重置',
        description: '确定要重置当前视图？',
        onCancel: vi.fn(),
        onConfirm,
      },
    }

    renderInTheme(<AgentDeckWorkspace {...baseProps} page="chat" sidebarOpen />)

    expect(host!.querySelector('[data-sidebar-id="left"]')).toBeTruthy()
    expect(host!.textContent).toContain('调度服务已就绪')
    expect(host!.querySelector('[data-workspace-view="chat"]')?.getAttribute('aria-hidden')).toBeNull()
    expect(host!.querySelector('[data-workspace-view="settings"]')?.getAttribute('aria-hidden')).toBe('true')

    // 输入栏采用悬浮定位，主视口不以 paddingTop 截断滚动区，且默认具备半透明磨砂属性
    const chatMain = host!.querySelector('[data-area="chat-main"]') as HTMLElement
    expect(chatMain).toBeTruthy()
    expect(['0px', '0', '']).toContain(getComputedStyle(chatMain).paddingTop)
    const floatingLayer = host!.querySelector('[data-area="floating-composer-layer"]') as HTMLElement
    expect(floatingLayer).toBeTruthy()
    expect(getComputedStyle(floatingLayer).position).toBe('absolute')
    const composerEl = host!.querySelector('[data-area="chat-composer"]') as HTMLElement
    expect(composerEl.getAttribute('data-surface-opacity')).toBe('86')
    expect(composerEl.getAttribute('data-surface-blur')).toBe('10')

    // 输入栏发送按钮触发
    const sendBtn = host!.querySelector('[data-send-mode="send"]') as HTMLButtonElement
    act(() => {
      sendBtn.click()
    })
    expect(onSend).toHaveBeenCalledTimes(1)

    // 确认弹窗生效
    const confirmBtn = Array.from(document.body.querySelectorAll('button')).find((b) => b.textContent?.trim() === '确认')!
    act(() => {
      confirmBtn.click()
    })
    expect(onConfirm).toHaveBeenCalledTimes(1)

    // 切换到设置页并折叠侧边栏
    renderInTheme(<AgentDeckWorkspace {...baseProps} page="settings" sidebarOpen={false} confirmDialog={null} />)
    expect(host!.querySelector('[data-sidebar-id="left"]')).toBeNull()
    expect(host!.querySelector('[data-workspace-view="settings"]')?.getAttribute('aria-hidden')).toBeNull()
    expect(host!.querySelector('[data-testid="settings-body"]')).toBeTruthy()
  })

  it('侧边栏标签页与右侧主视窗完全解耦：侧栏切到调度任务时右侧仍保持对话，反之亦然', () => {
    const onChangeSidebarTab = vi.fn()
    const onChangeMainMode = vi.fn()

    renderInTheme(
      <AgentDeckWorkspace
        page="chat"
        mainMode="chat"
        sidebarTab="workflows"
        onChangeSidebarTab={onChangeSidebarTab}
        onChangeMainMode={onChangeMainMode}
        sidebarOpen
        topBar={{}}
        sidebar={null}
        workflowSidebar={<div data-testid="wf-sidebar-shelf">调度任务快捷栏</div>}
        workflowWorkbench={<div data-testid="wf-main-stage">工作流主画布</div>}
        chatList={{
          messages: [{ id: 'm1', sender: 'assistant', text: '右侧仍留在对话区' }],
          sessionKey: 's1',
        }}
      />,
    )

    // 侧边栏展示调度任务快捷栏，而右侧主视窗仍展示对话（而非被强行切到工作流画布）
    expect(host!.querySelector('[data-testid="wf-sidebar-shelf"]')).toBeTruthy()
    expect(host!.querySelector('[data-area="chat-main"]')?.getAttribute('aria-hidden')).toBeNull()
    expect(host!.querySelector('[data-area="workflow-main-host"]')?.getAttribute('aria-hidden')).toBe('true')

    // 点击侧边栏标签切换：仅触发 onChangeSidebarTab，绝不触碰 onChangeMainMode
    const chatTab = Array.from(host!.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes('会话'),
    ) as HTMLElement
    act(() => {
      chatTab.click()
    })
    expect(onChangeSidebarTab).toHaveBeenCalledWith('chat')
    expect(onChangeMainMode).not.toHaveBeenCalled()
  })
})
