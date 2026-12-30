// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider } from '@mui/material'
import { DEFAULT_COLOR_THEME_PRESET } from '../../theme/presets'
import { createDeckMuiTheme } from '../theme/deckMuiTheme'
import {
  ConfigFieldsForm,
  InstalledPluginsPanel,
  PluginStoreDialog,
  SchedulerConnectionPanel,
  SettingsPageLayout,
  setConfigValueAtPath,
  type InstalledPluginView,
  type StorePluginView,
} from './index'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function setNativeInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('Wave 2C 设置壳、动态配置表单、调度连接面板与插件商店', () => {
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

  it('SettingsPageLayout 按泛型条目切换分区并保持常驻面板不卸载', () => {
    type Tab = 'connection' | 'plugins' | 'theme'
    const onChange = vi.fn()

    function StatefulDraftPanel() {
      const [text, setText] = React.useState('keep-me')
      return <input aria-label="草稿保持" value={text} onChange={(e) => setText(e.target.value)} />
    }

    const renderPage = (active: Tab) =>
      renderInTheme(
        <SettingsPageLayout<Tab>
          value={active}
          onChange={onChange}
          items={[
            { value: 'connection', label: '调度连接' },
            { value: 'plugins', label: 'Agent 插件' },
            { value: 'theme', label: '外观主题' },
          ]}
          navOrder={['plugins', 'connection', 'theme']}
          onNavOrderChange={vi.fn()}
          panels={[
            { value: 'connection', content: <StatefulDraftPanel /> },
            { value: 'plugins', content: <div>插件管理面板</div> },
            { value: 'theme', content: <div>主题面板</div> },
          ]}
        />,
      )

    renderPage('connection')

    // 导航已按 navOrder 排序：plugins 排第一
    const navButtons = Array.from(host!.querySelectorAll('[data-settings-nav]'))
    expect(navButtons.map((b) => b.getAttribute('data-settings-nav'))).toEqual(['plugins', 'connection', 'theme'])

    const draftInput = host!.querySelector('input[aria-label="草稿保持"]') as HTMLInputElement
    act(() => {
      setNativeInputValue(draftInput, 'edited-draft')
    })

    // 切到 plugins 再切回 connection，内部草稿状态仍被保留
    act(() => {
      ;(navButtons[0] as HTMLButtonElement).click()
    })
    expect(onChange).toHaveBeenCalledWith('plugins')
    renderPage('plugins')
    expect(host!.querySelector('[data-settings-panel="plugins"]')?.getAttribute('data-settings-panel-active')).toBe('true')
    renderPage('connection')
    expect((host!.querySelector('input[aria-label="草稿保持"]') as HTMLInputElement).value).toBe('edited-draft')
  })

  it('ConfigFieldsForm 支持标量/开关/对象数组与恢复默认', () => {
    const onSetValue = vi.fn()
    const onRemoveValue = vi.fn()
    const schema = {
      type: 'object',
      required: ['endpoint'],
      properties: {
        endpoint: { type: 'string', title: '二进制路径' },
        autoApprove: { type: 'boolean', title: '自动跳过只读确认', default: false },
        retries: { type: 'integer', title: '重试次数', default: 2 },
        headers: {
          type: 'array',
          title: '额外环境变量',
          items: {
            type: 'object',
            title: '变量',
            properties: {
              key: { type: 'string', title: '键名', default: 'KEY' },
            },
          },
        },
      },
    }

    renderInTheme(
      <ConfigFieldsForm
        schema={schema}
        defaultConfig={{ retries: 2 }}
        draftConfig={{ endpoint: '/usr/bin/agent', headers: [{ key: 'FOO' }] }}
        onSetValue={onSetValue}
        onRemoveValue={onRemoveValue}
      />,
    )

    const switchInput = host!.querySelector('input[aria-label="自动跳过只读确认"]') as HTMLInputElement
    act(() => {
      switchInput.click()
    })
    expect(onSetValue).toHaveBeenCalledWith(['autoApprove'], true)

    const addBtn = Array.from(host!.querySelectorAll('button')).find((b) => b.textContent?.includes('新增变量'))!
    act(() => {
      addBtn.click()
    })
    expect(onSetValue).toHaveBeenCalledWith(['headers'], [{ key: 'FOO' }, { key: 'KEY' }])

    const delRowBtn = host!.querySelector('button[aria-label="删除变量 1"]') as HTMLButtonElement
    act(() => {
      delRowBtn.click()
    })
    expect(onRemoveValue).toHaveBeenCalledWith(['headers', '0'])

    // 验证 setConfigValueAtPath 点路径不可变写入
    const nextObj = setConfigValueAtPath({ endpoint: 'a' }, ['nested', 'flag'], true)
    expect(nextObj).toEqual({ endpoint: 'a', nested: { flag: true } })
  })

  it('ConfigFieldsForm 默认以密码掩码渲染 boxApiKey 等敏感凭据字段，并支持点击显隐切换', () => {
    const onSetValue = vi.fn()
    const onRemoveValue = vi.fn()
    const schema = {
      type: 'object',
      properties: {
        boxApiKey: { type: 'string', title: 'Box API Key' },
        access_token: { type: 'string', title: '访问令牌' },
        clientSecret: { type: 'string', title: '客户端密钥' },
        proxyPassword: { type: 'string', title: '代理密码' },
        endpoint: { type: 'string', title: '服务地址' },
        maxTokens: { type: 'string', title: '最大 Token 上限' },
      },
    }

    renderInTheme(
      <ConfigFieldsForm
        schema={schema}
        draftConfig={{
          boxApiKey: 'sk-box-live-secret',
          access_token: 'tok-123',
          clientSecret: 'sec-456',
          proxyPassword: 'pwd-789',
          endpoint: 'http://127.0.0.1:8080',
          maxTokens: '4096',
        }}
        onSetValue={onSetValue}
        onRemoveValue={onRemoveValue}
      />,
    )

    const apiKeyInput = host!.querySelector('input[aria-label="Box API Key"]') as HTMLInputElement
    const tokenInput = host!.querySelector('input[aria-label="访问令牌"]') as HTMLInputElement
    const secretInput = host!.querySelector('input[aria-label="客户端密钥"]') as HTMLInputElement
    const pwdInput = host!.querySelector('input[aria-label="代理密码"]') as HTMLInputElement
    const endpointInput = host!.querySelector('input[aria-label="服务地址"]') as HTMLInputElement
    const maxTokensInput = host!.querySelector('input[aria-label="最大 Token 上限"]') as HTMLInputElement

    expect(apiKeyInput.type).toBe('password')
    expect(tokenInput.type).toBe('password')
    expect(secretInput.type).toBe('password')
    expect(pwdInput.type).toBe('password')
    expect(endpointInput.type).toBe('text')
    expect(maxTokensInput.type).toBe('text')

    const revealBtn = host!.querySelector('button[aria-label="显示 Box API Key"]') as HTMLButtonElement
    expect(revealBtn).toBeTruthy()
    act(() => {
      revealBtn.click()
    })
    expect(apiKeyInput.type).toBe('text')

    const hideBtn = host!.querySelector('button[aria-label="隐藏 Box API Key"]') as HTMLButtonElement
    expect(hideBtn).toBeTruthy()
    act(() => {
      hideBtn.click()
    })
    expect(apiKeyInput.type).toBe('password')
  })

  it('SchedulerConnectionPanel 支持地址/密钥编辑保存、密钥显隐、测试连接与断开确认', () => {
    const onSave = vi.fn()
    const onTest = vi.fn()
    const onDisconnect = vi.fn()

    renderInTheme(
      <SchedulerConnectionPanel
        url="http://127.0.0.1:9380"
        apiKey="secret-token-123"
        health={{ status: 'connected', serverVersion: '0.4.2', clientVersion: '0.1.0', latencyMs: 12 }}
        onSave={onSave}
        onTest={onTest}
        onDisconnect={onDisconnect}
      />,
    )

    expect(host!.textContent).toContain('0.4.2')
    expect(host!.textContent).toContain('12 ms')

    // 密钥默认隐藏，点击显隐切换
    const keyInput = host!.querySelector('input[aria-label="访问密钥"]') as HTMLInputElement
    expect(keyInput.type).toBe('password')
    const revealBtn = host!.querySelector('button[aria-label="显示访问密钥"]') as HTMLButtonElement
    act(() => {
      revealBtn.click()
    })
    expect(keyInput.type).toBe('text')

    // 修改地址后出现未保存黄点并可保存/测试
    const urlInput = host!.querySelector('input[aria-label="调度服务端地址"]') as HTMLInputElement
    act(() => {
      setNativeInputValue(urlInput, 'http://127.0.0.1:9399')
    })
    expect(host!.querySelector('[data-testid="unsaved-dot"]')).toBeTruthy()

    const saveBtn = Array.from(host!.querySelectorAll('button')).find((b) => b.textContent?.includes('保存配置'))!
    const testBtn = Array.from(host!.querySelectorAll('button')).find((b) => b.textContent?.includes('测试连接'))!
    act(() => {
      testBtn.click()
      saveBtn.click()
    })
    expect(onTest).toHaveBeenCalledWith({ url: 'http://127.0.0.1:9399', apiKey: 'secret-token-123' })
    expect(onSave).toHaveBeenCalledWith({ url: 'http://127.0.0.1:9399', apiKey: 'secret-token-123' })

    // 断开连接弹出确认窗
    const disconnectBtn = Array.from(host!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('断开连接'),
    )!
    act(() => {
      disconnectBtn.click()
    })
    const confirmBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('确认断开'),
    )!
    act(() => {
      confirmBtn.click()
    })
    expect(onDisconnect).toHaveBeenCalledTimes(1)
  })

  it('PluginStoreDialog 与 InstalledPluginsPanel 支持安装/取消/离线导入、启停切换、配置保存与卸载确认', async () => {
    const onInstall = vi.fn()
    const onUpdate = vi.fn()
    const onCancel = vi.fn()
    const onImportZip = vi.fn()
    const onToggleEnabled = vi.fn()
    const onSaveConfig = vi.fn()
    const onUninstall = vi.fn()
    const onSelectPlugin = vi.fn()

    const storePlugins: StorePluginView[] = [
      {
        id: 'codex-agent',
        name: 'Codex Agent',
        description: 'OpenAI Codex 适配器',
        latestVersion: '1.2.0',
        updateAvailable: false,
        compatible: true,
        downloadSizeBytes: 2 * 1024 * 1024,
      },
      {
        id: 'claude-agent',
        name: 'Claude Agent',
        installedVersion: '1.0.0',
        latestVersion: '1.1.0',
        updateAvailable: true,
        compatible: true,
      },
    ]

    const installedPlugins: InstalledPluginView[] = [
      {
        id: 'claude-agent',
        name: 'Claude Agent',
        version: '1.0.0',
        enabled: true,
        running: true,
        healthStatus: 'ready',
        capabilities: ['resume', 'steering'],
        configSchema: {
          type: 'object',
          properties: {
            model: { type: 'string', title: '默认模型' },
          },
        },
        userConfig: { model: 'sonnet' },
      },
    ]

    renderInTheme(
      <>
        <InstalledPluginsPanel
          plugins={installedPlugins}
          selectedPluginId="claude-agent"
          onSelectPlugin={onSelectPlugin}
          onToggleEnabled={onToggleEnabled}
          onSaveConfig={onSaveConfig}
          onUninstall={onUninstall}
          onImportZip={onImportZip}
        />
        <PluginStoreDialog
          open
          plugins={storePlugins}
          installStates={{
            'claude-agent': {
              pluginId: 'claude-agent',
              stage: 'downloading',
              cancellable: true,
              receivedBytes: 512 * 1024,
              totalBytes: 1024 * 1024,
            },
          }}
          onClose={vi.fn()}
          onInstall={onInstall}
          onUpdate={onUpdate}
          onCancel={onCancel}
          onImportZip={onImportZip}
        />
      </>,
    )

    // 商店弹窗内：验证下载进度 50%、安装按钮与取消按钮
    expect(document.body.textContent).toContain('50%')
    const codexCard = document.body.querySelector('[data-store-plugin-id="codex-agent"]') as HTMLElement
    const installBtn = Array.from(codexCard.querySelectorAll('button')).find((b) => b.textContent?.includes('安装'))!
    act(() => {
      installBtn.click()
    })
    expect(onInstall).toHaveBeenCalledWith('codex-agent', '1.2.0')

    const claudeCard = document.body.querySelector('[data-store-plugin-id="claude-agent"]') as HTMLElement
    const cancelInstallBtn = Array.from(claudeCard.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('取消'),
    )!
    await act(async () => {
      cancelInstallBtn.click()
    })
    expect(onCancel).toHaveBeenCalledWith('claude-agent')

    // 已安装面板：启停切换
    const toggleSwitch = host!.querySelector('input[aria-label="Claude Agent 启用开关"]') as HTMLInputElement
    act(() => {
      toggleSwitch.click()
    })
    expect(onToggleEnabled).toHaveBeenCalledWith('claude-agent', false)

    // 编辑配置并保存
    const modelInput = host!.querySelector('input[aria-label="默认模型"]') as HTMLInputElement
    act(() => {
      setNativeInputValue(modelInput, 'opus')
    })
    const saveCfgBtn = Array.from(host!.querySelectorAll('button')).find((b) => b.textContent?.includes('保存配置'))!
    act(() => {
      saveCfgBtn.click()
    })
    expect(onSaveConfig).toHaveBeenCalledWith('claude-agent', { model: 'opus' })

    // 卸载确认（勾选清理自治数据目录）
    const uninstallBtn = Array.from(host!.querySelectorAll('button')).find((b) => b.textContent?.trim() === '卸载')!
    act(() => {
      uninstallBtn.click()
    })
    const purgeCheckbox = document.body.querySelector(
      'input[aria-label="同时清理该插件的自治运行态数据目录"]',
    ) as HTMLInputElement
    expect(purgeCheckbox).toBeTruthy()
    act(() => {
      purgeCheckbox.click()
    })
    const confirmUninstallBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('确认卸载'),
    )!
    act(() => {
      confirmUninstallBtn.click()
    })
    expect(onUninstall).toHaveBeenCalledWith('claude-agent', { purgeData: true })
  })
})
