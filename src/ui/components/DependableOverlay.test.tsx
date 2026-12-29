// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OVERLAY_UNMOUNT_DELAY_MS } from '../theme/overlayTransition'
import { DependableDialog, DependableMenu, DependablePopover } from './DependableOverlay'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@mui/material', async (importOriginal) => {
  const actual = await importOriginal<any>()
  const react = await import('react')
  const makeStuck = (testId: string) => (props: any) =>
    react.createElement(
      'div',
      {
        'data-testid': testId,
        'data-pointer-events': props?.sx?.pointerEvents ?? (Array.isArray(props?.sx) ? props.sx[props.sx.length - 1]?.pointerEvents : ''),
      },
      props.children ?? null,
    )
  return {
    ...actual,
    Popover: makeStuck('stuck-popover'),
    Dialog: makeStuck('stuck-dialog'),
    Menu: makeStuck('stuck-menu'),
  }
})

describe('DependableOverlay 关闭后确定性卸载与交互穿透', () => {
  let host: HTMLDivElement | null = null
  let root: any = null

  beforeEach(() => {
    vi.useFakeTimers()
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
  })

  afterEach(async () => {
    if (root) {
      await act(async () => root.unmount())
      root = null
    }
    host?.remove()
    host = null
    vi.useRealTimers()
  })

  it.each([
    ['Popover', DependablePopover, 'stuck-popover'],
    ['Menu', DependableMenu, 'stuck-menu'],
    ['Dialog', DependableDialog, 'stuck-dialog'],
  ])('%s 关闭瞬间穿透指针并在退场窗口后必然卸载', async (_label, Comp: any, testId) => {
    await act(async () => {
      root.render(React.createElement(Comp, { open: true }, React.createElement('div', null, '内容')))
    })
    expect(host!.querySelector(`[data-testid="${testId}"]`)).not.toBeNull()

    await act(async () => {
      root.render(React.createElement(Comp, { open: false }, React.createElement('div', null, '内容')))
    })
    const closingNode = host!.querySelector(`[data-testid="${testId}"]`)
    expect(closingNode).not.toBeNull()
    expect(closingNode?.getAttribute('data-pointer-events')).toBe('none')

    await act(async () => {
      vi.advanceTimersByTime(OVERLAY_UNMOUNT_DELAY_MS + 1)
    })
    expect(host!.querySelector(`[data-testid="${testId}"]`)).toBeNull()
  })

  it('退场窗口内重新打开取消卸载计时', async () => {
    await act(async () => {
      root.render(React.createElement(DependableDialog, { open: true }, React.createElement('div', null, '内容')))
    })
    await act(async () => {
      root.render(React.createElement(DependableDialog, { open: false }, React.createElement('div', null, '内容')))
    })
    await act(async () => {
      vi.advanceTimersByTime(OVERLAY_UNMOUNT_DELAY_MS - 1)
    })
    await act(async () => {
      root.render(React.createElement(DependableDialog, { open: true }, React.createElement('div', null, '内容')))
    })
    await act(async () => {
      vi.advanceTimersByTime(OVERLAY_UNMOUNT_DELAY_MS * 2)
    })
    expect(host!.querySelector('[data-testid="stuck-dialog"]')).not.toBeNull()
  })
})
