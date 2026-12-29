// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { DEFAULT_COLOR_THEME_PRESET } from '../../theme/presets'
import { createDeckMuiTheme } from '../theme/deckMuiTheme'
import { SIDEBAR_TABS_VARIANT_OPTIONS } from './sidebarTabs'
import { SidebarTabsHeader } from './SidebarTabsHeader'
import { resolveTabSx, resolveThumbSx } from './sidebarTabsSx'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('侧边栏页签栏 SidebarTabsHeader', () => {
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

  function renderHeader(element: React.ReactElement) {
    const theme = createDeckMuiTheme(DEFAULT_COLOR_THEME_PRESET)
    act(() => {
      root.render(<ThemeProvider theme={theme}>{element}</ThemeProvider>)
    })
  }

  it('按页签表铺开、支持点击切换、左侧 leading 与方向键/Home/End 循环导航', () => {
    const seen: string[] = []
    renderHeader(
      <SidebarTabsHeader
        ariaLabel="测试页签"
        tabs={[{ value: 'a', label: '桌面' }, { value: 'b', label: '会话' }, { value: 'c', label: '审批' }]}
        value="a"
        onChange={(next) => seen.push(next)}
        leading={<button aria-label="附加动作" />}
      />,
    )

    const tabs = Array.from(host!.querySelectorAll('[role="tab"]')) as HTMLElement[]
    expect(tabs.map((it) => it.textContent)).toEqual(['桌面', '会话', '审批'])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    expect(tabs.map((it) => it.getAttribute('tabindex'))).toEqual(['0', '-1', '-1'])
    expect(host!.querySelector('[aria-label="附加动作"]')).toBeTruthy()

    act(() => {
      tabs[1].click()
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
      tabs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    })
    expect(seen).toEqual(['b', 'b', 'c', 'c', 'a'])
  })

  it.each(SIDEBAR_TABS_VARIANT_OPTIONS.map((option) => option.value))(
    '全部变体 %s 均可点击切换且不泄漏未解析主题令牌',
    (variant) => {
      const seen: string[] = []
      renderHeader(
        <SidebarTabsHeader
          ariaLabel="变体测试"
          tabs={[{ value: 'a', label: '桌面' }, { value: 'b', label: '历史' }]}
          value="a"
          onChange={(next) => seen.push(next)}
          variant={variant}
        />,
      )
      const tabs = Array.from(host!.querySelectorAll('[role="tab"]')) as HTMLElement[]
      expect(tabs).toHaveLength(2)
      act(() => tabs[1].click())
      expect(seen).toEqual(['b'])

      const paletteTokenRe = /^(primary|secondary|error|warning|info|success|text|background|action|divider)\./
      const checkObj = (obj: unknown) => {
        if (!obj || typeof obj !== 'object') return
        for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
          if (k === 'background' && typeof v === 'string') expect(paletteTokenRe.test(v)).toBe(false)
          if (v && typeof v === 'object') checkObj(v)
        }
      }
      checkObj(resolveTabSx(variant, true))
      checkObj(resolveTabSx(variant, false))
      checkObj(resolveThumbSx(variant))
    },
  )
})
