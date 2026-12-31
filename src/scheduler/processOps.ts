// 运行进程总览与启停控制协调器：
// 消费调度服务端的两层进程账本（插件适配器进程 + 插件上报的共享/独享 Agent 子进程）并支持手动关停释放资源。

import type { SchedulerHttpClient } from './httpClient'
import { storeErrorText, type DeckStoreNotifyKind, type DeckStoreSnapshot } from './storeTypes'

export type ProcessOpsHost = {
  getState: () => DeckStoreSnapshot
  setState: (updater: (prev: DeckStoreSnapshot) => DeckStoreSnapshot) => void
  createClient: () => SchedulerHttpClient
  isDisposed: () => boolean
  notify: (message: string, kind?: DeckStoreNotifyKind) => void
  onAfterProcessStopped?: () => Promise<void> | void
}

export type ProcessOpsController = {
  refreshProcesses: (options?: { silent?: boolean }) => Promise<void>
  stopPluginHost: (pluginId: string) => Promise<boolean>
  stopManagedProcess: (pluginId: string, processId: string) => Promise<boolean>
}

export function hostProcessStopKey(pluginId: string): string {
  return `host:${pluginId}`
}

export function agentProcessStopKey(pluginId: string, processId: string): string {
  return `agent:${pluginId}:${processId}`
}

export function createProcessOps(host: ProcessOpsHost): ProcessOpsController {
  function setStopping(key: string, active: boolean): void {
    host.setState((prev) => {
      const next = new Set(prev.stoppingProcessKeys)
      if (active) next.add(key)
      else next.delete(key)
      return { ...prev, stoppingProcessKeys: next }
    })
  }

  async function refreshProcesses(options?: { silent?: boolean }): Promise<void> {
    if (host.getState().health.status !== 'connected') return
    if (!options?.silent) {
      host.setState((prev) => ({ ...prev, processesLoading: true, processesError: '' }))
    }
    try {
      const res = await host.createClient().listProcesses()
      if (host.isDisposed()) return
      host.setState((prev) => ({
        ...prev,
        processGroups: res.plugins,
        processTotals: {
          hostProcesses: res.total_host_processes,
          agentProcesses: res.total_agent_processes,
          memoryBytes: res.total_memory_bytes,
        },
        processesLoading: false,
        processesError: '',
      }))
    } catch (error) {
      if (host.isDisposed()) return
      const msg = storeErrorText(error, '加载运行进程列表失败')
      host.setState((prev) => ({
        ...prev,
        processesLoading: false,
        processesError: options?.silent ? prev.processesError : msg,
      }))
      if (!options?.silent) host.notify(msg, 'error')
    }
  }

  return {
    refreshProcesses,

    async stopPluginHost(pluginId: string): Promise<boolean> {
      if (!pluginId) return false
      const key = hostProcessStopKey(pluginId)
      setStopping(key, true)
      try {
        await host.createClient().stopPluginHost(pluginId)
        if (host.isDisposed()) return false
        host.notify('已停止插件进程', 'success')
        await refreshProcesses({ silent: true })
        await host.onAfterProcessStopped?.()
        return true
      } catch (error) {
        if (host.isDisposed()) return false
        host.notify(storeErrorText(error, '停止插件进程失败'), 'error')
        return false
      } finally {
        if (!host.isDisposed()) setStopping(key, false)
      }
    },

    async stopManagedProcess(pluginId: string, processId: string): Promise<boolean> {
      if (!pluginId || !processId) return false
      const key = agentProcessStopKey(pluginId, processId)
      setStopping(key, true)
      try {
        await host.createClient().stopManagedProcess(pluginId, processId)
        if (host.isDisposed()) return false
        host.notify('已停止底层 Agent 进程', 'success')
        await refreshProcesses({ silent: true })
        await host.onAfterProcessStopped?.()
        return true
      } catch (error) {
        if (host.isDisposed()) return false
        host.notify(storeErrorText(error, '停止底层 Agent 进程失败'), 'error')
        return false
      } finally {
        if (!host.isDisposed()) setStopping(key, false)
      }
    },
  }
}
