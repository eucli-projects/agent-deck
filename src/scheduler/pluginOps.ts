// 插件与商店生命周期操作协调器：封装安装/更新轮询、取消、启停、动态配置保存、卸载与离线 ZIP 导入。

import { scheduleTimeoutTask, type ScheduledTimeoutHandle } from '../ui/scheduling/frameBudget'
import { SchedulerApiError, type SchedulerHttpClient } from './httpClient'
import { mapInstallStateToView, mapStorePluginToView } from './mappers'
import {
  storeErrorText,
  type DeckStoreNotifyKind,
  type DeckStoreSnapshot,
} from './storeTypes'
import type { PluginSummary } from './types'

const PLUGIN_INSTALL_POLL_INTERVAL_MS = 600

export type PluginOpsHost = {
  getState: () => DeckStoreSnapshot
  setState: (updater: (prev: DeckStoreSnapshot) => DeckStoreSnapshot) => void
  createClient: () => SchedulerHttpClient
  isDisposed: () => boolean
  notify: (message: string, kind?: DeckStoreNotifyKind) => void
  upsertPluginSummary: (plugin: PluginSummary, schema?: Record<string, unknown> | null) => void
}

export type PluginOpsController = {
  stopAllPolling: () => void
  refreshPlugins: () => Promise<void>
  togglePluginEnabled: (pluginId: string, enabled: boolean) => Promise<void>
  savePluginConfig: (pluginId: string, config: Record<string, unknown>) => Promise<void>
  uninstallPlugin: (pluginId: string, options: { purgeData: boolean }) => Promise<void>
  importPluginZip: (bytes: Uint8Array | ArrayBuffer) => Promise<boolean>
  openStoreDialog: () => void
  closeStoreDialog: () => void
  refreshStore: () => Promise<void>
  installStorePlugin: (pluginId: string, version?: string) => Promise<void>
  updateStorePlugin: (pluginId: string, version?: string) => Promise<void>
  cancelPluginOperation: (pluginId: string) => Promise<void>
}

export function createPluginOps(host: PluginOpsHost): PluginOpsController {
  const pollTimers = new Map<string, ScheduledTimeoutHandle>()

  function stopPolling(pluginId: string): void {
    const timer = pollTimers.get(pluginId)
    if (timer) {
      timer.cancel()
      pollTimers.delete(pluginId)
    }
  }

  function stopAllPolling(): void {
    for (const timer of pollTimers.values()) timer.cancel()
    pollTimers.clear()
  }

  async function pollOnce(pluginId: string): Promise<boolean> {
    try {
      const res = await host.createClient().getPluginInstallState(pluginId)
      const mapped = mapInstallStateToView(res.install_state)
      host.setState((prev) => ({
        ...prev,
        installStates: { ...prev.installStates, [pluginId]: mapped },
      }))
      return (
        mapped.stage !== 'idle' &&
        mapped.stage !== 'completed' &&
        mapped.stage !== 'cancelled' &&
        mapped.stage !== 'failed'
      )
    } catch {
      return false
    }
  }

  function startPolling(pluginId: string): void {
    stopPolling(pluginId)
    const scheduleNext = () => {
      if (host.isDisposed()) return
      const handle = scheduleTimeoutTask(() => {
        if (host.isDisposed()) return
        void pollOnce(pluginId).then((keepGoing) => {
          if (keepGoing && pollTimers.has(pluginId)) scheduleNext()
        })
      }, PLUGIN_INSTALL_POLL_INTERVAL_MS)
      pollTimers.set(pluginId, handle)
    }
    scheduleNext()
  }

  async function refreshPlugins(): Promise<void> {
    host.setState((prev) => ({ ...prev, pluginsLoading: true, pluginsError: '' }))
    try {
      const res = await host.createClient().listPlugins()
      host.setState((prev) => ({
        ...prev,
        plugins: res.plugins,
        selectedPluginId:
          prev.selectedPluginId && res.plugins.some((p) => p.id === prev.selectedPluginId)
            ? prev.selectedPluginId
            : (res.plugins[0]?.id ?? ''),
        pluginsLoading: false,
        pluginsError: '',
      }))
    } catch (error) {
      const msg = storeErrorText(error, '加载已安装插件失败')
      host.setState((prev) => ({ ...prev, pluginsLoading: false, pluginsError: msg }))
      host.notify(msg, 'error')
    }
  }

  async function refreshStore(): Promise<void> {
    host.setState((prev) => ({ ...prev, storeLoading: true, storeError: '' }))
    try {
      const res = await host.createClient().listStorePlugins()
      host.setState((prev) => ({
        ...prev,
        storePlugins: res.plugins.map(mapStorePluginToView),
        storeCatalogUpdatedAt: res.catalog.updatedAt,
        storeLoading: false,
        storeError: '',
      }))
    } catch (error) {
      const msg = storeErrorText(error, '加载插件商店失败')
      host.setState((prev) => ({ ...prev, storeLoading: false, storeError: msg }))
    }
  }

  async function runStoreLifecycle(
    pluginId: string,
    action: 'install' | 'update',
    version?: string,
  ): Promise<void> {
    host.setState((prev) => ({
      ...prev,
      installStates: {
        ...prev.installStates,
        [pluginId]: { pluginId, action, targetVersion: version, stage: 'downloading', cancellable: true },
      },
    }))
    startPolling(pluginId)
    try {
      const client = host.createClient()
      const res =
        action === 'install'
          ? await client.installPlugin(pluginId, version)
          : await client.updatePlugin(pluginId, version)
      host.upsertPluginSummary(res.plugin, res.result.manifest.configSchema)
      host.setState((prev) => ({
        ...prev,
        selectedPluginId: prev.selectedPluginId || res.plugin.id,
        installStates: { ...prev.installStates, [pluginId]: mapInstallStateToView(res.result.state) },
      }))
      void refreshStore()
      host.notify(
        action === 'install'
          ? `已安装插件 ${res.plugin.name} v${res.plugin.version}`
          : `已更新插件 ${res.plugin.name} 至 v${res.plugin.version}`,
        'success',
      )
    } catch (error) {
      const msg = storeErrorText(error, action === 'install' ? '安装插件失败' : '更新插件失败')
      const stage = error instanceof SchedulerApiError && error.code === 'cancelled' ? 'cancelled' : 'failed'
      host.setState((prev) => ({
        ...prev,
        installStates: {
          ...prev.installStates,
          [pluginId]: { pluginId, action, targetVersion: version, stage, cancellable: false, error: msg },
        },
      }))
      host.notify(msg, 'error')
    } finally {
      stopPolling(pluginId)
    }
  }

  return {
    stopAllPolling,
    refreshPlugins,
    refreshStore,

    async togglePluginEnabled(pluginId, enabled) {
      host.setState((prev) => ({ ...prev, togglingPluginId: pluginId, pluginsError: '' }))
      try {
        const client = host.createClient()
        const res = enabled ? await client.enablePlugin(pluginId) : await client.disablePlugin(pluginId)
        host.upsertPluginSummary(res.plugin)
        host.notify(enabled ? `已启用插件 ${res.plugin.name}` : `已停用插件 ${res.plugin.name}`, 'success')
      } catch (error) {
        const msg = storeErrorText(error, '切换插件启停状态失败')
        host.setState((prev) => ({ ...prev, pluginsError: msg }))
        host.notify(msg, 'error')
      } finally {
        host.setState((prev) => ({ ...prev, togglingPluginId: '' }))
      }
    },

    async savePluginConfig(pluginId, config) {
      host.setState((prev) => ({ ...prev, pluginSaving: true, pluginsError: '' }))
      try {
        const res = await host.createClient().updatePluginConfig(pluginId, config)
        host.upsertPluginSummary(res.plugin)
        host.notify(`已保存插件 ${res.plugin.name} 配置`, 'success')
      } catch (error) {
        const msg = storeErrorText(error, '保存插件配置失败')
        host.setState((prev) => ({ ...prev, pluginsError: msg }))
        host.notify(msg, 'error')
      } finally {
        host.setState((prev) => ({ ...prev, pluginSaving: false }))
      }
    },

    async uninstallPlugin(pluginId, options) {
      host.setState((prev) => ({ ...prev, pluginsLoading: true, pluginsError: '' }))
      try {
        await host.createClient().uninstallPlugin(pluginId, { purgeData: options.purgeData })
        await refreshPlugins()
        if (host.getState().storeDialogOpen) void refreshStore()
        host.notify(`已卸载插件 ${pluginId}`, 'success')
      } catch (error) {
        const msg = storeErrorText(error, '卸载插件失败')
        host.setState((prev) => ({ ...prev, pluginsLoading: false, pluginsError: msg }))
        host.notify(msg, 'error')
      }
    },

    async importPluginZip(bytes) {
      host.setState((prev) => ({ ...prev, pluginsLoading: true, pluginsError: '' }))
      try {
        const res = await host.createClient().importPluginZip(bytes)
        host.upsertPluginSummary(res.plugin, res.result.manifest.configSchema)
        host.setState((prev) => ({
          ...prev,
          pluginsLoading: false,
          selectedPluginId: res.plugin.id,
          installStates: { ...prev.installStates, [res.plugin.id]: mapInstallStateToView(res.result.state) },
        }))
        host.notify(`已导入插件 ${res.plugin.name} v${res.plugin.version}`, 'success')
        return true
      } catch (error) {
        const msg = storeErrorText(error, '导入离线插件包失败')
        host.setState((prev) => ({ ...prev, pluginsLoading: false, pluginsError: msg }))
        host.notify(msg, 'error')
        return false
      }
    },

    openStoreDialog() {
      host.setState((prev) => ({ ...prev, storeDialogOpen: true }))
      void refreshStore()
    },

    closeStoreDialog() {
      host.setState((prev) => ({ ...prev, storeDialogOpen: false }))
    },

    installStorePlugin(pluginId, version) {
      return runStoreLifecycle(pluginId, 'install', version)
    },

    updateStorePlugin(pluginId, version) {
      return runStoreLifecycle(pluginId, 'update', version)
    },

    async cancelPluginOperation(pluginId) {
      try {
        const res = await host.createClient().cancelPluginOperation(pluginId)
        host.setState((prev) => ({
          ...prev,
          installStates: { ...prev.installStates, [pluginId]: mapInstallStateToView(res.install_state) },
        }))
        host.notify(`已请求取消插件 ${pluginId} 的操作`, 'info')
      } catch (error) {
        host.notify(storeErrorText(error, '取消插件安装失败'), 'error')
      }
    },
  }
}
