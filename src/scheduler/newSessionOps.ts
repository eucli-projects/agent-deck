// 新建会话弹窗草稿、插件选项实时探测与会话创建控制器：
// 从 DeckStore 拆出的高内聚子模块，保持主存储职责单一与单文件体量紧凑。

import { applyAddSessionToActiveDesk } from './deskActions'
import { createTimelineState } from './eventReducer'
import type { SchedulerHttpClient } from './httpClient'
import {
  buildDefaultOptionsMap,
  defaultNewSessionDialog,
  storeErrorText,
  type DeckStoreNotifyKind,
  type DeckStoreSnapshot,
  type NewSessionDialogState,
} from './storeTypes'
import type { PersistedDesksState, PluginSummary, SessionDetail } from './types'

export type NewSessionOpsHost = {
  getState: () => DeckStoreSnapshot
  setState: (updater: (prev: DeckStoreSnapshot) => DeckStoreSnapshot) => void
  createClient: () => SchedulerHttpClient
  refreshPlugins: (options?: { silent?: boolean }) => Promise<void>
  upsertPluginSummary: (plugin: PluginSummary) => void
  attachSessionStream: (sessionId: string, afterSeq: number) => void
  commitDesksPersistence: (desks: PersistedDesksState) => void
  notify: (message: string, kind?: DeckStoreNotifyKind) => void
}

export type NewSessionOpsController = {
  openNewSessionDialog: () => void
  closeNewSessionDialog: () => void
  updateNewSessionDraft: (
    patch: Partial<Pick<NewSessionDialogState, 'pluginId' | 'cwd' | 'permissionPolicy' | 'options'>>,
  ) => void
  probeNewSessionOptions: (pluginId: string, cwd?: string) => Promise<void>
  createNewSession: () => Promise<SessionDetail | null>
}

export function createNewSessionOps(host: NewSessionOpsHost): NewSessionOpsController {
  async function probeNewSessionOptions(pluginId: string, cwd?: string): Promise<void> {
    if (!pluginId) return
    host.setState((prev) => ({
      ...prev,
      newSessionDialog: { ...prev.newSessionDialog, probingOptions: true, error: '' },
    }))
    try {
      const res = await host.createClient().getPlugin(pluginId, {
        probeOptions: true,
        cwd: cwd?.trim() || undefined,
      })
      host.upsertPluginSummary(res.plugin)
      host.setState((prev) => {
        if (prev.newSessionDialog.pluginId !== pluginId) return prev
        return {
          ...prev,
          newSessionDialog: {
            ...prev.newSessionDialog,
            probedOptions: res.options,
            options: { ...buildDefaultOptionsMap(res.options), ...prev.newSessionDialog.options },
            probingOptions: false,
          },
        }
      })
    } catch (error) {
      const msg = storeErrorText(error, '探测插件选项失败')
      host.setState((prev) => ({
        ...prev,
        newSessionDialog: { ...prev.newSessionDialog, probingOptions: false, error: msg },
      }))
    }
  }

  return {
    probeNewSessionOptions,

    openNewSessionDialog(): void {
      const snap = host.getState()
      const enabled = snap.plugins.filter((p) => p.enabled && p.health.status === 'ready')
      const defaultPlugin = enabled[0] ?? snap.plugins[0]
      host.setState((prev) => ({
        ...prev,
        newSessionDialog: {
          ...defaultNewSessionDialog(),
          open: true,
          pluginId: defaultPlugin?.id ?? '',
          probedOptions: defaultPlugin?.options ?? [],
          options: defaultPlugin ? buildDefaultOptionsMap(defaultPlugin.options) : {},
        },
      }))
      if (defaultPlugin?.capabilities.configOptions) {
        void probeNewSessionOptions(defaultPlugin.id, '.')
      }
      if (snap.health.status === 'connected' && !snap.pluginsLoading) {
        void host.refreshPlugins({ silent: true })
      }
    },

    closeNewSessionDialog(): void {
      host.setState((prev) => ({
        ...prev,
        newSessionDialog: { ...prev.newSessionDialog, open: false, error: '' },
      }))
    },

    updateNewSessionDraft(
      patch: Partial<Pick<NewSessionDialogState, 'pluginId' | 'cwd' | 'permissionPolicy' | 'options'>>,
    ): void {
      const snap = host.getState()
      const pluginChanged =
        patch.pluginId !== undefined && patch.pluginId !== snap.newSessionDialog.pluginId
      const nextPlugin = pluginChanged
        ? snap.plugins.find((p) => p.id === patch.pluginId)
        : undefined
      host.setState((prev) => ({
        ...prev,
        newSessionDialog: {
          ...prev.newSessionDialog,
          ...patch,
          probedOptions: pluginChanged
            ? (nextPlugin?.options ?? [])
            : prev.newSessionDialog.probedOptions,
          options: pluginChanged
            ? buildDefaultOptionsMap(nextPlugin?.options ?? [])
            : (patch.options ?? prev.newSessionDialog.options),
          error: '',
        },
      }))
      if (pluginChanged && nextPlugin?.capabilities.configOptions) {
        void probeNewSessionOptions(nextPlugin.id, host.getState().newSessionDialog.cwd)
      }
    },

    async createNewSession(): Promise<SessionDetail | null> {
      const draft = host.getState().newSessionDialog
      if (!draft.pluginId.trim()) {
        host.setState((prev) => ({
          ...prev,
          newSessionDialog: { ...prev.newSessionDialog, error: '请选择一个已启用的 Agent 插件' },
        }))
        return null
      }
      host.setState((prev) => ({
        ...prev,
        newSessionDialog: { ...prev.newSessionDialog, creating: true, error: '' },
      }))
      try {
        const detail = await host.createClient().createSession({
          plugin_id: draft.pluginId,
          cwd: draft.cwd.trim() || '.',
          permission_policy: draft.permissionPolicy,
          options: draft.options,
        })
        const timeline = { ...createTimelineState(detail), historyLoaded: true }
        const nextDesks = applyAddSessionToActiveDesk(host.getState().desks, detail.record.id)
        host.setState((prev) => ({
          ...prev,
          sessionsById: { ...prev.sessionsById, [detail.record.id]: timeline },
          sessionOrder: [detail.record.id, ...prev.sessionOrder.filter((id) => id !== detail.record.id)],
          activeSessionId: detail.record.id,
          desks: nextDesks,
          newSessionDialog: { ...defaultNewSessionDialog(), open: false },
        }))
        host.commitDesksPersistence(nextDesks)
        host.attachSessionStream(detail.record.id, timeline.lastSeq)
        host.notify('已创建新 Agent 会话', 'success')
        return detail
      } catch (error) {
        const msg = storeErrorText(error, '创建会话失败')
        host.setState((prev) => ({
          ...prev,
          newSessionDialog: { ...prev.newSessionDialog, creating: false, error: msg },
        }))
        return null
      }
    },
  }
}
