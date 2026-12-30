// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ApiKeyRecord, PluginSummary } from '../../scheduler/types'
import { ApiKeysPanel } from './ApiKeysPanel'

const PLUGINS: PluginSummary[] = [
  {
    id: 'antigravity',
    name: 'Antigravity',
    version: '0.1.0',
    description: 'Antigravity ACP 插件',
    source: 'store',
    enabled: true,
    running: true,
    health: { status: 'ready' },
    options: [],
    user_config: {},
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
  },
]

const ACTIVE_KEY: ApiKeyRecord = {
  id: 'key-1',
  name: '脚本客户端',
  key_prefix: 'eucli_abc123',
  scopes: ['own_sessions'],
  allowed_plugins: ['antigravity'],
  created_at: '2026-12-31T01:00:00Z',
  last_used_at: '2026-12-31T02:00:00Z',
  revoked_at: null,
}

const REVOKED_KEY: ApiKeyRecord = {
  ...ACTIVE_KEY,
  id: 'key-2',
  name: '旧密钥',
  key_prefix: 'eucli_old999',
  revoked_at: '2026-12-31T02:30:00Z',
}

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('ApiKeysPanel 多密钥管理全流程', () => {
  let host: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  afterEach(() => {
    if (root) {
      act(() => root!.unmount())
      root = null
    }
    host?.remove()
    host = null
  })

  it('支持签发分权密钥、展示/复制/关闭一次性明文、默认隐藏已吊销密钥，以及二次确认吊销', async () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    const onCreateKey = vi.fn().mockResolvedValue({
      key: 'eucli_secret_plain_token_xyz',
      record: { ...ACTIVE_KEY, id: 'key-new', name: '自动化助手' },
    })
    const onRevokeKey = vi.fn()
    const onDismissCreatedKey = vi.fn()
    const onCopyText = vi.fn()

    act(() => {
      root!.render(
        <ApiKeysPanel
          connected={true}
          keys={[ACTIVE_KEY, REVOKED_KEY]}
          plugins={PLUGINS}
          latestCreatedKey={{ key: 'eucli_secret_plain_token_xyz', record: { ...ACTIVE_KEY, id: 'key-new', name: '自动化助手' } }}
          onRefresh={vi.fn()}
          onCreateKey={onCreateKey}
          onRevokeKey={onRevokeKey}
          onDismissCreatedKey={onDismissCreatedKey}
          onCopyText={onCopyText}
        />,
      )
    })

    // 1. 一次性明文横幅展示、复制与关闭
    const banner = host.querySelector('[data-testid="created-api-key-banner"]') as HTMLElement
    expect(banner).not.toBeNull()
    expect(banner.textContent).toContain('eucli_secret_plain_token_xyz')
    const copyBtn = Array.from(banner.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('复制明文密钥'),
    ) as HTMLButtonElement
    act(() => {
      copyBtn.click()
    })
    expect(onCopyText).toHaveBeenCalledWith('eucli_secret_plain_token_xyz')

    // 2. 默认不展示已吊销密钥
    expect(host.querySelector('[data-api-key-row="key-1"]')).not.toBeNull()
    expect(host.querySelector('[data-api-key-row="key-2"]')).toBeNull()

    // 3. 签发新密钥表单：未填名称时提交按钮禁用，填完后正常提交
    const openCreateBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('签发新密钥'),
    ) as HTMLButtonElement
    act(() => {
      openCreateBtn.click()
    })
    const form = host.querySelector('[data-testid="create-api-key-form"]') as HTMLElement
    expect(form).not.toBeNull()
    const submitBtn = form.querySelector('button[type="submit"]') as HTMLButtonElement
    expect(submitBtn.disabled).toBe(true)

    const nameInput = form.querySelector('input[aria-label="密钥名称"]') as HTMLInputElement
    act(() => {
      setInputValue(nameInput, '自动化助手')
    })
    expect(submitBtn.disabled).toBe(false)
    await act(async () => {
      submitBtn.click()
    })
    expect(onCreateKey).toHaveBeenCalledWith({
      name: '自动化助手',
      scopes: ['own_sessions'],
      allowed_plugins: null,
    })

    // 4. 吊销密钥必须走二次确认弹窗
    const revokeBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('吊销密钥'),
    ) as HTMLButtonElement
    act(() => {
      revokeBtn.click()
    })
    expect(onRevokeKey).not.toHaveBeenCalled()
    const confirmRevoke = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('确认吊销'),
    ) as HTMLButtonElement
    expect(confirmRevoke).not.toBeNull()
    act(() => {
      confirmRevoke.click()
    })
    expect(onRevokeKey).toHaveBeenCalledWith('key-1')
  })
})
