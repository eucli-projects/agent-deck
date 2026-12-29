// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { DEFAULT_COLOR_THEME_PRESET } from '../../theme/presets'
import { createDeckMuiTheme } from '../theme/deckMuiTheme'
import { ChatComposer, ComposerInterjectionQueue, FillTextarea } from './index'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('Wave 2B 多模态输入框与运行中插话队列', () => {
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

  it('FillTextarea 在中文输入法组合态下拦截 Enter 防误触，Shift+Enter 换行，普通 Enter 发送', () => {
    const onSubmit = vi.fn()
    renderInTheme(<FillTextarea value="你好" onChange={vi.fn()} onSubmit={onSubmit} ariaLabel="测试输入" />)

    const textarea = host!.querySelector('textarea[aria-label="测试输入"]') as HTMLTextAreaElement
    expect(textarea).toBeTruthy()

    // 中文输入法 compositionstart -> Enter：不应触发发送
    act(() => {
      textarea.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    expect(onSubmit).not.toHaveBeenCalled()

    // nativeEvent.isComposing=true 兜底防护
    act(() => {
      textarea.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
      const composingKey = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
      Object.defineProperty(composingKey, 'isComposing', { value: true })
      textarea.dispatchEvent(composingKey)
    })
    expect(onSubmit).not.toHaveBeenCalled()

    // Shift+Enter：保留换行，不发送
    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }),
      )
    })
    expect(onSubmit).not.toHaveBeenCalled()

    // 非组合态普通 Enter：触发发送并阻止默认换行
    const enterEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    act(() => {
      textarea.dispatchEvent(enterEvent)
    })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(enterEvent.defaultPrevented).toBe(true)
  })

  it('ComposerInterjectionQueue 展示排队插话与附件芯片，支持单条撤销与清空', () => {
    const onRemove = vi.fn()
    const onClear = vi.fn()

    renderInTheme(
      <ComposerInterjectionQueue
        items={[
          { id: 'ij-1', text: '先检查类型定义', attachments: [{ id: 'a1', name: 'spec.png' }] },
          { id: 'ij-2', text: '再运行单测', attachments: [{ name: 'a.png' }, { name: 'b.png' }] },
        ]}
        onRemove={onRemove}
        onClear={onClear}
      />,
    )

    expect(host!.textContent).toContain('排队待插话（2）')
    expect(host!.textContent).toContain('spec.png')
    expect(host!.textContent).toContain('2 张图片')

    const removeButtons = host!.querySelectorAll('[data-testid="interjection-remove-btn"]')
    act(() => {
      ;(removeButtons[0] as HTMLButtonElement).click()
    })
    expect(onRemove).toHaveBeenCalledWith('ij-1')

    const clearBtn = host!.querySelector('[data-testid="interjection-clear-btn"]') as HTMLButtonElement
    act(() => {
      clearBtn.click()
    })
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('ChatComposer 支持插话/停止模式切换、附件芯片预览/移除、文件选择与自定义选项插槽', () => {
    const onSend = vi.fn()
    const onStop = vi.fn()
    const onAddFiles = vi.fn()
    const onRemoveAttachment = vi.fn()
    const onPreviewAttachment = vi.fn()
    const onRemoveInterjection = vi.fn()
    const onClearInterjections = vi.fn()

    renderInTheme(
      <ChatComposer
        value="请继续优化"
        onChange={vi.fn()}
        onSend={onSend}
        onStop={onStop}
        running
        attachments={[{ id: 'img-1', src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', name: 'ui.png' }]}
        onAddFiles={onAddFiles}
        onRemoveAttachment={onRemoveAttachment}
        onPreviewAttachment={onPreviewAttachment}
        interjections={[{ id: 'q-1', text: '补一个边界用例' }]}
        onRemoveInterjection={onRemoveInterjection}
        onClearInterjections={onClearInterjections}
        topSlot={<div data-testid="agent-picker-slot">Agent: codex</div>}
        toolbarStart={<span data-testid="option-slot">权限：询问</span>}
      />,
    )

    expect(host!.querySelector('[data-testid="agent-picker-slot"]')?.textContent).toContain('Agent: codex')
    expect(host!.querySelector('[data-testid="option-slot"]')?.textContent).toContain('权限：询问')
    expect(host!.querySelector('[data-testid="interjection-queue"]')).toBeTruthy()

    const sendBtn = host!.querySelector('[data-send-mode="interject"]') as HTMLButtonElement
    expect(sendBtn.textContent).toContain('插话')
    act(() => {
      sendBtn.click()
    })
    expect(onSend).toHaveBeenCalledTimes(1)

    const stopBtn = Array.from(host!.querySelectorAll('button')).find((b) => b.textContent?.trim() === '停止')!
    act(() => {
      stopBtn.click()
    })
    expect(onStop).toHaveBeenCalledTimes(1)

    // 点击附件缩略图触发预览，点击关闭触发移除
    const thumb = host!.querySelector('img[alt="ui.png"]') as HTMLImageElement
    act(() => {
      thumb.click()
    })
    expect(onPreviewAttachment).toHaveBeenCalledTimes(1)

    const removeAttBtn = host!.querySelector('button[aria-label="移除附件 ui.png"]') as HTMLButtonElement
    act(() => {
      removeAttBtn.click()
    })
    expect(onRemoveAttachment).toHaveBeenCalledWith('img-1')

    // 粘贴图片提取为 File 并触发 onAddFiles
    const fakeImageFile = new File(['png'], 'paste.png', { type: 'image/png' })
    const textarea = host!.querySelector('textarea') as HTMLTextAreaElement
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(pasteEvent, 'clipboardData', {
      value: {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => fakeImageFile }],
        files: [fakeImageFile],
      },
    })
    act(() => {
      textarea.dispatchEvent(pasteEvent)
    })
    expect(onAddFiles).toHaveBeenCalledWith([fakeImageFile])
  })
})
