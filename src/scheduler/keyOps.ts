// 客户端多密钥管理操作协调器：封装密钥列表刷新、签发（保留一次性明文展示态）与吊销流程。

import { SchedulerApiError, type SchedulerHttpClient } from './httpClient'
import {
  storeErrorText,
  type DeckStoreNotifyKind,
  type DeckStoreSnapshot,
} from './storeTypes'
import type { ApiKeyRecord, CreateApiKeyParams } from './workflowTypes'

export type KeyOpsHost = {
  getState: () => DeckStoreSnapshot
  setState: (updater: (prev: DeckStoreSnapshot) => DeckStoreSnapshot) => void
  createClient: () => SchedulerHttpClient
  isDisposed: () => boolean
  notify: (message: string, kind?: DeckStoreNotifyKind) => void
}

export type KeyOpsController = {
  refreshKeys: (options?: { silent?: boolean }) => Promise<void>
  createKey: (params: CreateApiKeyParams) => Promise<{ key: string; record: ApiKeyRecord } | null>
  revokeKey: (keyId: string) => Promise<boolean>
  dismissCreatedKeySecret: () => void
}

function formatKeyPermissionError(error: unknown, fallback: string): string {
  if (error instanceof SchedulerApiError && error.status === 403) {
    return '当前连接使用的访问密钥缺少密钥管理权限（需主密钥或含 manage_keys 作用域的密钥）。'
  }
  return storeErrorText(error, fallback)
}

export function createKeyOps(host: KeyOpsHost): KeyOpsController {
  return {
    async refreshKeys(options?: { silent?: boolean }): Promise<void> {
      host.setState((prev) => ({ ...prev, apiKeysLoading: true, apiKeysError: '' }))
      try {
        const res = await host.createClient().listKeys()
        if (host.isDisposed()) return
        host.setState((prev) => ({
          ...prev,
          apiKeys: res.keys,
          apiKeysLoading: false,
          apiKeysError: '',
        }))
      } catch (error) {
        if (host.isDisposed()) return
        const msg = formatKeyPermissionError(error, '加载访问密钥列表失败')
        host.setState((prev) => ({ ...prev, apiKeysLoading: false, apiKeysError: msg }))
        if (!options?.silent) host.notify(msg, 'error')
      }
    },

    async createKey(params: CreateApiKeyParams): Promise<{ key: string; record: ApiKeyRecord } | null> {
      host.setState((prev) => ({ ...prev, apiKeyCreating: true, apiKeysError: '' }))
      try {
        const res = await host.createClient().createKey(params)
        if (host.isDisposed()) return null
        host.setState((prev) => ({
          ...prev,
          apiKeyCreating: false,
          apiKeys: [res.record, ...prev.apiKeys.filter((item) => item.id !== res.record.id)],
          latestCreatedKey: { key: res.key, record: res.record },
        }))
        host.notify(`已签发新密钥「${res.record.name}」，请立即复制妥善保管`, 'success')
        return res
      } catch (error) {
        if (host.isDisposed()) return null
        const msg = formatKeyPermissionError(error, '签发访问密钥失败')
        host.setState((prev) => ({ ...prev, apiKeyCreating: false, apiKeysError: msg }))
        host.notify(msg, 'error')
        return null
      }
    },

    async revokeKey(keyId: string): Promise<boolean> {
      host.setState((prev) => ({ ...prev, revokingKeyId: keyId, apiKeysError: '' }))
      try {
        const res = await host.createClient().revokeKey(keyId)
        if (host.isDisposed()) return false
        host.setState((prev) => ({
          ...prev,
          revokingKeyId: prev.revokingKeyId === keyId ? '' : prev.revokingKeyId,
          apiKeys: prev.apiKeys.map((item) => (item.id === keyId ? res.record : item)),
          latestCreatedKey: prev.latestCreatedKey?.record.id === keyId ? null : prev.latestCreatedKey,
        }))
        host.notify(`已吊销密钥「${res.record.name}」`, 'success')
        return true
      } catch (error) {
        if (host.isDisposed()) return false
        const msg = formatKeyPermissionError(error, '吊销访问密钥失败')
        host.setState((prev) => ({
          ...prev,
          revokingKeyId: prev.revokingKeyId === keyId ? '' : prev.revokingKeyId,
          apiKeysError: msg,
        }))
        host.notify(msg, 'error')
        return false
      }
    },

    dismissCreatedKeySecret(): void {
      host.setState((prev) => (prev.latestCreatedKey ? { ...prev, latestCreatedKey: null } : prev))
    },
  }
}
