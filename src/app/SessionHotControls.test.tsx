// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { createTimelineState } from '../scheduler/eventReducer'
import type { OptionDescriptor, PluginSummary, SessionDetail } from '../scheduler/types'
import { DEFAULT_COLOR_THEME_PRESET } from '../theme/presets'
import { createDeckMuiTheme } from '../ui/theme/deckMuiTheme'
import { SessionHotControls } from './SessionHotControls'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SAMPLE_OPTIONS: OptionDescriptor[] = [
  {
    id: 'model',
    name: 'Model',
    category: 'model',
    option_type: 'select',
    choices: [
      { value: 'gemini-pro', label: 'Gemini Pro' },
      { value: 'gemini-neon', label: 'Gemini Neon' },
    ],
    default_value: 'gemini-pro',
    current_value: 'gemini-pro',
  },
  {
    id: 'effort',
    name: 'Effort',
    category: 'effort',
    option_type: 'select',
    choices: [
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
    ],
    default_value: 'high',
    current_value: 'high',
  },
  {
    id: 'sandbox',
    name: 'Sandbox',
    description: 'Startup-only boolean option',
    category: 'other',
    option_type: 'boolean',
    default_value: false,
  },
]

function makePlugin(options: OptionDescriptor[] = SAMPLE_OPTIONS): PluginSummary {
  return {
    id: 'antigravity',
    name: 'Antigravity',
    description: 'ACP Plugin',
    version: '0.1.0',
    enabled: true,
    running: true,
    health: { status: 'ready' },
    capabilities: {
      resume: true,
      multimodalImage: true,
      steering: true,
      elicitation: true,
      configOptions: true,
      commands: true,
      plan: true,
      usage: true,
    },
    options,
    user_config: {},
  }
}

function makeDetail(overrides?: {
  permission_policy?: SessionDetail['record']['permission_policy']
  recordOptions?: Record<string, unknown>
  snapshotOptions?: OptionDescriptor[]
}): SessionDetail {
  return {
    record: {
      id: 'sess-hot',
      plugin_id: 'antigravity',
      cwd: '/repo/demo',
      state: 'idle',
      options: overrides?.recordOptions ?? { model: 'gemini-pro', effort: 'high' },
      permission_policy: overrides?.permission_policy ?? 'manual',
      idle_ttl_secs: 600,
      last_seq: 0,
      created_at: '2026-12-30T00:00:00.000Z',
      updated_at: '2026-12-30T00:00:00.000Z',
      last_activity_at: '2026-12-30T00:00:00.000Z',
    },
    snapshot: {
      state: 'idle',
      last_seq: 0,
      assistant_chars: 0,
      assistant_text_preview: '',
      active_tools: [],
      plan: [],
      pending_permissions: [],
      pending_elicitation: null,
      options: overrides?.snapshotOptions ?? SAMPLE_OPTIONS,
      usage: {},
      last_error: null,
    },
    queued_prompts: 0,
  }
}

describe('SessionHotControls 会话底栏高频热切换控件', () => {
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

  it('呈现权限审批策略与可热切动态 select 选项胶囊，过滤布尔启动项，并支持通过菜单切换', () => {
    const onUpdateSession = vi.fn()
    const timeline = createTimelineState(makeDetail())

    renderInTheme(
      <SessionHotControls
        timeline={timeline}
        plugin={makePlugin()}
        disabled={false}
        updating={false}
        onUpdateSession={onUpdateSession}
      />,
    )

    const policyBtn = host!.querySelector('[data-hot-control="permission-policy"]') as HTMLButtonElement
    expect(policyBtn).toBeTruthy()
    expect(policyBtn.textContent).toContain('手动审批')

    const modelBtn = host!.querySelector('[data-hot-option-id="model"]') as HTMLButtonElement
    const effortBtn = host!.querySelector('[data-hot-option-id="effort"]') as HTMLButtonElement
    expect(modelBtn?.textContent).toContain('Gemini Pro')
    expect(effortBtn?.textContent).toContain('High')
    // 布尔启动选项不得出现在底栏热切换胶囊中
    expect(host!.querySelector('[data-hot-option-id="sandbox"]')).toBeNull()

    // 打开权限策略菜单并选择「放行只读」
    act(() => {
      policyBtn.click()
    })
    const readsItem = document.body.querySelector('[data-policy-option="auto_approve_reads"]') as HTMLElement
    expect(readsItem).toBeTruthy()
    act(() => {
      readsItem.click()
    })
    expect(onUpdateSession).toHaveBeenCalledWith({ permission_policy: 'auto_approve_reads' })

    // 打开 Effort 菜单并选择「Medium」
    act(() => {
      effortBtn.click()
    })
    const mediumItem = document.body.querySelector('[data-option-choice-value="medium"]') as HTMLElement
    expect(mediumItem).toBeTruthy()
    act(() => {
      mediumItem.click()
    })
    expect(onUpdateSession).toHaveBeenCalledWith({ options: { effort: 'medium' } })
  })

  it('snapshot.options 为空时回退到 plugin.options，并在禁用/更新态下锁定所有胶囊', () => {
    const onUpdateSession = vi.fn()
    const timeline = createTimelineState(makeDetail({ snapshotOptions: [] }))

    renderInTheme(
      <SessionHotControls
        timeline={timeline}
        plugin={makePlugin()}
        disabled
        updating
        onUpdateSession={onUpdateSession}
      />,
    )

    const policyBtn = host!.querySelector('[data-hot-control="permission-policy"]') as HTMLButtonElement
    const effortBtn = host!.querySelector('[data-hot-option-id="effort"]') as HTMLButtonElement
    expect(policyBtn.disabled).toBe(true)
    expect(effortBtn.disabled).toBe(true)
  })

  it('同语义类别（如 thought_level 与回退 effort）自动去重，不出现重复胶囊', () => {
    const duplicatedOptions: OptionDescriptor[] = [
      ...SAMPLE_OPTIONS.slice(0, 1),
      {
        id: 'thought_level',
        name: 'Thinking Level',
        category: 'effort',
        option_type: 'select',
        choices: [
          { value: 'low', label: 'Low' },
          { value: 'high', label: 'High' },
        ],
        default_value: 'high',
        current_value: 'high',
      },
      SAMPLE_OPTIONS[1],
    ]
    const timeline = createTimelineState(makeDetail({ snapshotOptions: duplicatedOptions }))

    renderInTheme(
      <SessionHotControls
        timeline={timeline}
        plugin={makePlugin(duplicatedOptions)}
        disabled={false}
        updating={false}
        onUpdateSession={vi.fn()}
      />,
    )

    expect(host!.querySelector('[data-hot-option-id="thought_level"]')).toBeTruthy()
    expect(host!.querySelector('[data-hot-option-id="effort"]')).toBeNull()
  })
})
