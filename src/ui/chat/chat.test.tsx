// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { DEFAULT_COLOR_THEME_PRESET } from '../../theme/presets'
import { createDeckMuiTheme } from '../theme/deckMuiTheme'
import {
  AssistantReasoningPanel,
  ChatMessageList,
  ElicitationFormCard,
  PermissionApprovalCard,
  ToolCallBlock,
  ToolCallStatusDot,
  type ChatMessageView,
  type ElicitationRequestView,
  type PermissionRequestView,
} from './index'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function setNativeInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('Wave 2A 对话交互、工具块、权限审批与结构化表单', () => {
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

  it('AssistantReasoningPanel 支持按运行态自动开合、手动开合优先与耗时显示', () => {
    renderInTheme(
      <AssistantReasoningPanel
        id="r1"
        text="先分析依赖图，再整理变更步骤。"
        active
        durationMs={2400}
        displayMode="collapse-when-done"
        renderMarkdown={false}
      />,
    )

    const toggle = host!.querySelector('[role="button"]') as HTMLElement
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(host!.textContent).toContain('2.4 秒')
    expect(host!.textContent).toContain('先分析依赖图')

    // 结束后按 collapse-when-done 自动收起
    renderInTheme(
      <AssistantReasoningPanel
        id="r1"
        text="先分析依赖图，再整理变更步骤。"
        active={false}
        durationMs={2400}
        displayMode="collapse-when-done"
        renderMarkdown={false}
      />,
    )
    expect(toggle.getAttribute('aria-expanded')).toBe('false')

    // 手动展开后，手动状态优先
    act(() => {
      toggle.click()
    })
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
  })

  it('ToolCallStatusDot 与 ToolCallBlock 呈现相位状态、耗时、可折叠参数/实时输出/结果并支持复制', () => {
    const onCopyText = vi.fn()
    renderInTheme(
      <>
        <ToolCallStatusDot status="needs_permission" />
        <ToolCallBlock
          toolCall={{
            id: 'tc-1',
            title: '运行测试命令',
            toolKind: 'shell',
            status: 'completed',
            durationMs: 1500,
            input: {
              command: 'pnpm test',
              notes: '第一行\n第二行\n第三行\n第四行超长内容用于验证字段折叠',
            },
            streamOutput: 'running vitest...',
            output: 'All 12 tests passed',
          }}
          onCopyText={onCopyText}
        />
      </>,
    )

    expect(host!.querySelector('[data-tool-phase="pending"]')).toBeTruthy()
    expect(host!.querySelector('[data-tool-phase="success"]')).toBeTruthy()
    expect(host!.textContent).toContain('1.5 秒')

    // 展开工具块
    const headerBtn = host!.querySelector('[role="button"][aria-label*="展开工具"]') as HTMLElement
    act(() => {
      headerBtn.click()
    })
    expect(host!.textContent).toContain('pnpm test')
    expect(host!.querySelector('[data-testid="tool-stream-output"]')?.textContent).toContain('running vitest...')
    expect(host!.querySelector('[data-testid="tool-output"]')?.textContent).toContain('All 12 tests passed')

    // 超长字段独立展开
    const expandFieldBtn = host!.querySelector('button[aria-label="展开字段 notes"]') as HTMLButtonElement
    expect(expandFieldBtn).toBeTruthy()
    act(() => {
      expandFieldBtn.click()
    })
    expect(host!.querySelector('button[aria-label="收起字段 notes"]')).toBeTruthy()

    // 复制工具详情
    const copyBtn = host!.querySelector('button[aria-label*="复制工具"]') as HTMLButtonElement
    act(() => {
      copyBtn.click()
    })
    expect(onCopyText).toHaveBeenCalledTimes(1)
    expect(onCopyText.mock.calls[0][0]).toContain('All 12 tests passed')
  })

  it('PermissionApprovalCard 渲染动态审批选项、原始输入折叠与审批回调，已处理后锁定按钮', () => {
    const onRespond = vi.fn()
    const pendingReq: PermissionRequestView = {
      requestId: 'perm-1',
      title: '执行目录清理命令',
      kind: 'shell_exec',
      description: '将在工作区运行清理脚本',
      status: 'pending',
      rawInput: { cmd: 'rm -rf dist', cwd: '/repo' },
      options: [
        { id: 'opt-reject', name: '拒绝', kind: 'reject_once' },
        { id: 'opt-once', name: '仅本次允许', kind: 'allow_once' },
        { id: 'opt-always', name: '会话内始终允许', kind: 'allow_always' },
      ],
    }

    renderInTheme(<PermissionApprovalCard request={pendingReq} onRespond={onRespond} />)

    expect(host!.querySelector('[data-testid="permission-status-pill"]')?.textContent).toBe('等待审批')

    // 展开原始输入详情
    const rawBtn = Array.from(host!.querySelectorAll('button')).find((b) => b.textContent?.includes('原始输入'))!
    act(() => {
      rawBtn.click()
    })
    expect(host!.querySelector('[data-testid="permission-raw-input"]')?.textContent).toContain('rm -rf dist')

    // 点击「仅本次允许」
    const onceBtn = host!.querySelector('[data-permission-option-id="opt-once"]') as HTMLButtonElement
    act(() => {
      onceBtn.click()
    })
    expect(onRespond).toHaveBeenCalledWith('perm-1', 'opt-once')

    // 切到已审批态后，所有按钮禁用并标出已选项
    renderInTheme(
      <PermissionApprovalCard
        request={{ ...pendingReq, status: 'approved', selectedOptionId: 'opt-once' }}
        onRespond={onRespond}
      />,
    )
    expect(host!.querySelector('[data-testid="permission-status-pill"]')?.textContent).toBe('已允许')
    const resolvedBtn = host!.querySelector('[data-permission-option-id="opt-once"]') as HTMLButtonElement
    expect(resolvedBtn.disabled).toBe(true)
    expect(resolvedBtn.textContent).toContain('已选')
  })

  it('ElicitationFormCard 完整支持五类字段、必填校验拦截以及正确类型的提交与取消回调', () => {
    const onSubmit = vi.fn()
    const onCancel = vi.fn()
    const request: ElicitationRequestView = {
      requestId: 'elic-1',
      title: '发布参数确认',
      description: '请补充发布环境与并发度',
      status: 'pending',
      fields: [
        { id: 'branch', label: '目标分支', kind: 'text', required: true },
        {
          id: 'env',
          label: '部署环境',
          kind: 'select',
          required: true,
          options: [
            { value: 'staging', label: '预发环境' },
            { value: 'prod', label: '生产环境' },
          ],
        },
        {
          id: 'targets',
          label: '目标平台',
          kind: 'multi_select',
          required: true,
          options: [
            { value: 'win', label: 'Windows' },
            { value: 'mac', label: 'macOS' },
            { value: 'linux', label: 'Linux' },
          ],
        },
        { id: 'dryRun', label: '启用预演', kind: 'boolean', required: true },
        { id: 'workers', label: '并发数', kind: 'number', required: true },
      ],
    }

    renderInTheme(<ElicitationFormCard request={request} onSubmit={onSubmit} onCancel={onCancel} />)

    // 未填直接提交：应被校验拦截并展示五项必填提示
    const submitBtn = Array.from(host!.querySelectorAll('button')).find((b) => b.textContent?.trim() === '提交')!
    act(() => {
      submitBtn.click()
    })
    expect(onSubmit).not.toHaveBeenCalled()
    expect(host!.textContent).toContain('请填写「目标分支」')
    expect(host!.textContent).toContain('请选择「部署环境」')
    expect(host!.textContent).toContain('请至少为「目标平台」选择一项')
    expect(host!.textContent).toContain('请确认「启用预演」')
    expect(host!.textContent).toContain('请填写「并发数」')

    // 1. text
    const branchInput = host!.querySelector('input[aria-label="目标分支"]') as HTMLInputElement
    act(() => {
      setNativeInputValue(branchInput, 'release/v1.2')
    })

    // 2. select（打开 MUI Select 菜单并选择「生产环境」）
    const selectTrigger = host!.querySelector('[data-elicitation-field="env"] [role="combobox"]') as HTMLElement
    act(() => {
      selectTrigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    })
    const prodOption = Array.from(document.body.querySelectorAll('[role="option"]')).find((el) =>
      el.textContent?.includes('生产环境'),
    ) as HTMLElement
    expect(prodOption).toBeTruthy()
    act(() => {
      prodOption.click()
    })

    // 3. multi_select（勾选 Windows 与 Linux）
    const winCb = host!.querySelector('input[aria-label="目标平台 Windows"]') as HTMLInputElement
    const linuxCb = host!.querySelector('input[aria-label="目标平台 Linux"]') as HTMLInputElement
    act(() => {
      winCb.click()
      linuxCb.click()
    })

    // 4. boolean（打开开关）
    const dryRunSwitch = host!.querySelector('input[aria-label="启用预演"]') as HTMLInputElement
    act(() => {
      dryRunSwitch.click()
    })

    // 5. number
    const workersInput = host!.querySelector('input[aria-label="并发数"]') as HTMLInputElement
    act(() => {
      setNativeInputValue(workersInput, '4')
    })

    // 再次提交：应产出精确类型的值
    act(() => {
      submitBtn.click()
    })
    expect(onSubmit).toHaveBeenCalledTimes(1)
    expect(onSubmit).toHaveBeenCalledWith('elic-1', {
      branch: 'release/v1.2',
      env: 'prod',
      targets: ['win', 'linux'],
      dryRun: true,
      workers: 4,
    })

    // 取消回调
    const cancelBtn = Array.from(host!.querySelectorAll('button')).find((b) => b.textContent?.trim() === '取消')!
    act(() => {
      cancelBtn.click()
    })
    expect(onCancel).toHaveBeenCalledWith('elic-1')
  })

  it('ChatMessageList 整合 AssistantMessageHost、图片/Mermaid 点击预览、复制与错误提示条', () => {
    const onOpenImage = vi.fn()
    const onOpenMermaid = vi.fn()
    const onCopyText = vi.fn()

    const stubEngine = {
      renderAssistantInto: (el: unknown, text: unknown) => {
        if (el instanceof HTMLElement) {
          el.innerHTML = `<p>${String(text)}</p><div class="mermaid-block" data-mermaid="1"><svg></svg></div><img src="https://example.com/chart.png" alt="内嵌图" />`
        }
      },
    }

    const messages: ChatMessageView[] = [
      {
        id: 'm1',
        sender: 'user',
        text: '请分析这张架构图',
        attachments: [{ id: 'att-1', src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', name: 'arch.png' }],
      },
      {
        id: 'm2',
        sender: 'assistant',
        blocks: [{ kind: 'text', id: 'b1', text: '架构分析完成' }],
        error: { code: 'PLUGIN_TIMEOUT', message: '子进程响应异常', detail: 'stderr: broken pipe' },
      },
    ]

    renderInTheme(
      <ChatMessageList
        messages={messages}
        sessionKey="s-1"
        engine={stubEngine}
        onOpenImage={onOpenImage}
        onOpenMermaid={onOpenMermaid}
        onCopyText={onCopyText}
      />,
    )

    // 点击用户附件缩略图触发 onOpenImage
    const attImg = host!.querySelector('img[alt="arch.png"]') as HTMLImageElement
    act(() => {
      attImg.click()
    })
    expect(onOpenImage).toHaveBeenCalledTimes(1)
    expect(onOpenImage.mock.calls[0][0][0].alt).toBe('arch.png')

    // 点击富文本内嵌图片触发 onOpenImage
    const proseImg = host!.querySelector('.prose img[alt="内嵌图"]') as HTMLImageElement
    act(() => {
      proseImg.click()
    })
    expect(onOpenImage).toHaveBeenCalledTimes(2)
    expect(onOpenImage.mock.calls[1][0][0].src).toBe('https://example.com/chart.png')

    // 点击 Mermaid 块触发 onOpenMermaid
    const mermaidEl = host!.querySelector('.mermaid-block[data-mermaid="1"]') as HTMLElement
    act(() => {
      mermaidEl.click()
    })
    expect(onOpenMermaid).toHaveBeenCalledWith(mermaidEl)

    // 悬停助手消息后在底部操作栏显形复制按钮，并触发复制回调
    const assistantRow = host!.querySelector('[data-message-id="m2"]') as HTMLElement
    expect(assistantRow.querySelector('[data-deck-message-actions]')?.getAttribute('data-deck-message-actions')).toBe(
      'hidden',
    )
    expect(assistantRow.querySelector('button[aria-label="复制消息"]')).toBeNull()
    act(() => {
      assistantRow.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      assistantRow.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
    })
    expect(assistantRow.querySelector('[data-deck-message-actions]')?.getAttribute('data-deck-message-actions')).toBe(
      'revealed',
    )
    const copyBtn = assistantRow.querySelector('button[aria-label="复制消息"]') as HTMLButtonElement
    expect(copyBtn).toBeTruthy()
    act(() => {
      copyBtn.click()
    })
    expect(onCopyText).toHaveBeenCalledWith('架构分析完成')

    // 错误提示条与详情展开
    const errorBar = host!.querySelector('[data-testid="message-error-bar"]') as HTMLElement
    expect(errorBar.textContent).toContain('子进程响应异常')
    const detailBtn = Array.from(errorBar.querySelectorAll('button')).find((b) => b.textContent?.includes('详情'))!
    act(() => {
      detailBtn.click()
    })
    expect(errorBar.textContent).toContain('stderr: broken pipe')
  })

  it('ChatMessageRow 使助手消息无外层卡片底色与阴影，用户短消息为圆角矩形而非半圆胶囊', () => {
    const messages: ChatMessageView[] = [
      { id: 'u-short', sender: 'user', text: '你好', timestampText: '21:08:48' },
      {
        id: 'a-plain',
        sender: 'assistant',
        authorName: 'Antigravity',
        metaText: '输入 120 · 输出 36',
        timestampText: '21:08:50',
        blocks: [{ kind: 'text', id: 't1', text: '你好，有什么可以帮你？' }],
      },
      { id: 's-note', sender: 'system', text: '调度提示' },
    ]

    renderInTheme(<ChatMessageList messages={messages} sessionKey="style-check" onCopyText={vi.fn()} />)

    const userRow = host!.querySelector('[data-message-id="u-short"]') as HTMLElement
    const userPaper = userRow.querySelector('[data-message-surface]') as HTMLElement
    expect(userPaper).toBeTruthy()
    expect(userPaper.getAttribute('data-message-surface')).toBe('card')
    const userStyle = getComputedStyle(userPaper)
    expect(userStyle.borderRadius).toBe('14px')
    // 用户气泡内部不再混入顶部标题或时间戳，元数据沉底至消息行底部操作栏
    expect(userPaper.textContent?.trim()).toBe('你好')
    const userActionBar = userRow.querySelector('[data-deck-message-actions]') as HTMLElement
    expect(userActionBar).toBeTruthy()
    expect(userActionBar.textContent).toContain('21:08:48')
    expect(Boolean(userPaper.compareDocumentPosition(userActionBar) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)

    const assistantRow = host!.querySelector('[data-message-id="a-plain"]') as HTMLElement
    const assistantPaper = assistantRow.querySelector('[data-message-surface]') as HTMLElement
    expect(assistantPaper).toBeTruthy()
    expect(assistantPaper.getAttribute('data-message-surface')).toBe('transparent')
    const assistantStyle = getComputedStyle(assistantPaper)
    expect(['transparent', 'rgba(0, 0, 0, 0)']).toContain(assistantStyle.backgroundColor)
    expect(assistantStyle.backgroundImage).toBe('none')
    expect(assistantStyle.boxShadow).toBe('none')
    expect(['0px', '0']).toContain(assistantStyle.borderRadius)
    expect(assistantPaper.textContent).toContain('你好，有什么可以帮你？')
    expect(assistantPaper.textContent).not.toContain('21:08:50')
    const assistantActionBar = assistantRow.querySelector('[data-deck-message-actions]') as HTMLElement
    expect(assistantActionBar).toBeTruthy()
    expect(assistantActionBar.textContent).toContain('Antigravity')
    expect(assistantActionBar.textContent).toContain('输入 120 · 输出 36')
    expect(assistantActionBar.textContent).toContain('21:08:50')
    expect(Boolean(assistantPaper.compareDocumentPosition(assistantActionBar) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(
      true,
    )

    const systemRow = host!.querySelector('[data-message-id="s-note"]') as HTMLElement
    const systemPaper = systemRow.querySelector('[data-message-surface]') as HTMLElement
    expect(systemPaper).toBeTruthy()
    expect(systemPaper.getAttribute('data-message-surface')).toBe('card')
    const systemStyle = getComputedStyle(systemPaper)
    expect(systemStyle.borderRadius).toBe('14px')
    expect(systemStyle.boxShadow).toBe('none')
  })
})
