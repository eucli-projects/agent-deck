// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { DEFAULT_COLOR_THEME_PRESET } from '../../theme/presets'
import { createDeckMuiTheme } from '../theme/deckMuiTheme'
import { ConfirmDialog, ImageDialog, MermaidDialog } from './index'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

describe('通用弹窗 ConfirmDialog / ImageDialog / MermaidDialog（纯 props 契约）', () => {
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

  function renderInTheme(node: React.ReactElement) {
    const theme = createDeckMuiTheme(DEFAULT_COLOR_THEME_PRESET)
    act(() => {
      root.render(<ThemeProvider theme={theme}>{node}</ThemeProvider>)
    })
  }

  it('ConfirmDialog 展示文案并分别触发确认与取消回调', () => {
    const onCancel = vi.fn()
    const onConfirm = vi.fn()
    renderInTheme(
      <ConfirmDialog
        open
        title="删除会话"
        description="确定删除当前会话？"
        detail="此操作不可恢复。"
        confirmLabel="确认删除"
        cancelLabel="暂不删除"
        tone="error"
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    )

    expect(document.body.textContent).toContain('删除会话')
    expect(document.body.textContent).toContain('确定删除当前会话？')
    expect(document.body.textContent).toContain('此操作不可恢复。')

    const buttons = Array.from(document.body.querySelectorAll('button'))
    const cancelBtn = buttons.find((b) => b.textContent?.includes('暂不删除'))!
    const confirmBtn = buttons.find((b) => b.textContent?.includes('确认删除'))!
    act(() => {
      cancelBtn.click()
      confirmBtn.click()
    })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('ImageDialog 支持多图切换与关闭按钮回调', () => {
    const onClose = vi.fn()
    const onIndexChange = vi.fn()
    renderInTheme(
      <ImageDialog
        open
        items={[
          { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', alt: '图一' },
          { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', alt: '图二' },
        ]}
        index={0}
        onClose={onClose}
        onIndexChange={onIndexChange}
      />,
    )

    expect(document.body.querySelector('img[alt="图一"]')).toBeTruthy()
    const nextBtn = document.body.querySelector('button[aria-label="下一张"]') as HTMLButtonElement
    const prevBtn = document.body.querySelector('button[aria-label="上一张"]') as HTMLButtonElement
    const closeBtn = document.body.querySelector('button[aria-label="关闭"]') as HTMLButtonElement
    act(() => {
      nextBtn.click()
      prevBtn.click()
      closeBtn.click()
    })
    expect(onIndexChange).toHaveBeenNthCalledWith(1, 1)
    expect(onIndexChange).toHaveBeenNthCalledWith(2, 1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('MermaidDialog 渲染 SVG、显示页码并支持缩放/重置/翻页/关闭', () => {
    const onClose = vi.fn()
    const onIndexChange = vi.fn()
    renderInTheme(
      <MermaidDialog
        open
        items={[
          { svg: '<svg viewBox="0 0 100 60"><rect width="100" height="60" /></svg>' },
          { svg: '<svg viewBox="0 0 80 40"><circle cx="40" cy="20" r="10" /></svg>' },
        ]}
        index={0}
        onClose={onClose}
        onIndexChange={onIndexChange}
        onCopyImage={vi.fn()}
      />,
    )

    expect(document.body.textContent).toContain('1/2')
    expect(document.body.querySelector('svg rect')).toBeTruthy()

    const zoomInBtn = document.body.querySelector('button[aria-label="放大"]') as HTMLButtonElement
    const resetBtn = document.body.querySelector('button[aria-label="重置"]') as HTMLButtonElement
    const nextBtn = document.body.querySelector('button[aria-label="下一张"]') as HTMLButtonElement
    const closeBtn = document.body.querySelector('button[aria-label="关闭"]') as HTMLButtonElement
    act(() => {
      zoomInBtn.click()
      resetBtn.click()
      nextBtn.click()
      closeBtn.click()
    })
    expect(onIndexChange).toHaveBeenCalledWith(1)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('MermaidDialog 边界自净化危险脚本、事件属性与 javascript 链接', () => {
    renderInTheme(
      <MermaidDialog
        open
        items={[
          {
            svg: '<svg viewBox="0 0 100 60" onload="alert(1)"><script>alert(2)</script><foreignObject><div>x</div></foreignObject><a xlink:href="javascript:alert(3)"><rect width="100" height="60" /></a></svg>',
          },
        ]}
        index={0}
        onClose={vi.fn()}
      />,
    )

    const svgEl = document.body.querySelector('svg')
    expect(svgEl).toBeTruthy()
    expect(svgEl?.getAttribute('onload')).toBeNull()
    expect(document.body.querySelector('svg script')).toBeNull()
    expect(document.body.querySelector('svg foreignObject')).toBeNull()
    const html = svgEl?.outerHTML || ''
    expect(html.toLowerCase()).not.toContain('javascript:')
  })
})
