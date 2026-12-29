import * as React from 'react'
import { createRoot } from 'react-dom/client'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { AgentDeckApp } from './App'
import { createDirectClient, isTauriRuntime, readDevEndpoint } from './directClient'
import { installExternalLinkGuard } from './externalLinkGuard'
import { ToastProvider, useToast } from './feedback'
import { isDataDirLockedByOverride } from './launchOverrides'
import { createDeckStore } from './scheduler/deckStore'
import type { PersistedDesksState, SchedulerConnectionConfig } from './scheduler/types'
import { installOverlayScrollbar } from './scrollbar'
import {
  defaultColorThemeSettings,
  normalizeColorThemeSettings,
  type ColorThemeDraft,
  type ColorThemeSettingsModel,
} from './theme'
import type {
  BackendPhase,
  DataDirStatus,
  DirectClient,
  FwLaunchInfo,
  ReferenceSettings,
} from './types'
import { DEFAULT_LAUNCH_INFO } from './types'
import {
  defaultWallpaperSettings,
  normalizeWallpaperSettings,
  preloadWallpaperPresets,
  type WallpaperSettingsModel,
} from './wallpaper'
import './styles.css'

function currentAppWindow() {
  return isTauriRuntime() ? getCurrentWindow() : null
}

function errorMessage(error: unknown, fallback: string): string {
  return String((error as { message?: string })?.message || error || fallback)
}

function AppShell() {
  const toast = useToast()
  const [launchInfo, setLaunchInfo] = React.useState<FwLaunchInfo>(DEFAULT_LAUNCH_INFO)
  const [initialCommand, setInitialCommand] = React.useState<string | null>(null)
  const [runtimeCommand, setRuntimeCommand] = React.useState<string | null>(null)
  const [status, setStatus] = React.useState<DataDirStatus | null>(null)
  const [themeSettings, setThemeSettings] = React.useState<ColorThemeSettingsModel>(
    defaultColorThemeSettings,
  )
  const [themeDraft, setThemeDraft] = React.useState<ColorThemeDraft | null>(null)
  const [wallpaperSettings, setWallpaperSettings] = React.useState<WallpaperSettingsModel>(
    defaultWallpaperSettings,
  )
  const [health, setHealth] = React.useState<Record<string, unknown> | null>(null)
  const [client, setClient] = React.useState<DirectClient | null>(null)
  const [phase, setPhase] = React.useState<BackendPhase>('starting')
  const [busy, setBusy] = React.useState(false)
  const [connectionError, setConnectionError] = React.useState<string | null>(null)
  const clientRef = React.useRef<DirectClient | null>(null)
  const readyRef = React.useRef(false)

  const [store] = React.useState(() =>
    createDeckStore({
      notify: (msg, kind) => toast.show(msg, kind ?? 'info'),
      persistScheduler: async (scheduler: SchedulerConnectionConfig) => {
        if (!clientRef.current) return
        await clientRef.current.request<ReferenceSettings>('deck.settings.save', { scheduler })
      },
      persistDesks: async (desks: PersistedDesksState) => {
        if (!clientRef.current) return
        await clientRef.current.request<ReferenceSettings>('deck.settings.save', { desks })
      },
    }),
  )

  const markAppReady = React.useCallback(() => {
    if (readyRef.current) return
    readyRef.current = true
    if (!isTauriRuntime()) return
    void invoke('app_ready').catch(() => {
      // 宿主就绪信号重复触发时静默忽略
    })
  }, [])

  const refreshStatus = React.useCallback(async () => {
    if (!isTauriRuntime()) {
      const endpoint = await readDevEndpoint().catch(() => null)
      const next: DataDirStatus | null = endpoint
        ? {
            dataDir: endpoint.dataDir,
            defaultDataDir: endpoint.dataDir,
            configuredDataDir: null,
            dataDirOverride: null,
            dataDirOverrideSource: null,
            writable: true,
            error: null,
          }
        : null
      setStatus(next)
      return next
    }
    const next = await invoke<DataDirStatus>('data_dir_status').catch(() => null)
    setStatus(next)
    return next
  }, [])

  const applyLoadedSettings = React.useCallback(
    (nextSettings: ReferenceSettings, activeClient: DirectClient | null) => {
      const normalizedTheme = normalizeColorThemeSettings(nextSettings.theme)
      const normalizedWallpaper = normalizeWallpaperSettings(nextSettings.wallpaper)
      setThemeSettings(normalizedTheme)
      setThemeDraft(null)
      setWallpaperSettings(normalizedWallpaper)
      preloadWallpaperPresets(activeClient, normalizedWallpaper.presets)
      store.hydrateFromPersisted({
        scheduler: nextSettings.scheduler,
        desks: nextSettings.desks,
      })
    },
    [store],
  )

  const connect = React.useCallback(
    async (options?: { restartBackend?: boolean; successMessage?: string }) => {
      setBusy(true)
      setConnectionError(null)
      setPhase('starting')
      clientRef.current?.close()
      clientRef.current = null
      setClient(null)
      try {
        if (options?.restartBackend && isTauriRuntime()) await invoke('restart_backend')
        const nextClient = await createDirectClient()
        const [nextSettings, nextHealth] = await Promise.all([
          nextClient.request<ReferenceSettings>('deck.settings.get'),
          nextClient.request<Record<string, unknown>>('deck.health'),
        ])
        clientRef.current = nextClient
        setClient(nextClient)
        applyLoadedSettings(nextSettings, nextClient)
        setHealth(nextHealth)
        setPhase('ready')
        await refreshStatus()
        if (options?.successMessage) toast.show(options.successMessage, 'success')
      } catch (e) {
        setPhase('failed')
        setConnectionError(errorMessage(e, '启动 agent-deck 本地 Go 侧车失败'))
        await refreshStatus()
      } finally {
        setBusy(false)
      }
    },
    [applyLoadedSettings, refreshStatus, toast],
  )

  React.useEffect(() => {
    markAppReady()
  }, [markAppReady])

  React.useEffect(() => {
    let cancelled = false
    void (async () => {
      const [nextLaunchInfo, nextInitialCommand] = isTauriRuntime()
        ? await Promise.all([
            invoke<FwLaunchInfo>('fw_launch_info').catch(() => DEFAULT_LAUNCH_INFO),
            invoke<string | null>('fw_initial_command').catch(() => null),
          ])
        : [DEFAULT_LAUNCH_INFO, null]
      if (cancelled) return
      setLaunchInfo(nextLaunchInfo)
      setInitialCommand(nextInitialCommand)
      await refreshStatus()
      if (!cancelled) await connect()
    })()
    return () => {
      cancelled = true
    }
  }, [])

  React.useEffect(() => {
    if (!isTauriRuntime()) return
    let unlisten: (() => void) | null = null
    let cancelled = false
    void listen<{ command?: string }>('fw-app-command', (event) => {
      const command = String(event.payload?.command || '').trim()
      if (command) setRuntimeCommand(command)
    })
      .then((nextUnlisten) => {
        if (cancelled) nextUnlisten()
        else unlisten = nextUnlisten
      })
      .catch(() => {
        // 事件通道尚未就绪时忽略
      })
    return () => {
      cancelled = true
      unlisten?.()
    }
  }, [])

  React.useEffect(
    () => () => {
      clientRef.current?.close()
      clientRef.current = null
      store.dispose()
    },
    [store],
  )

  const commitThemeSettings = React.useCallback(
    async (nextTheme: ColorThemeSettingsModel, toastMessage: string) => {
      const normalized = normalizeColorThemeSettings(nextTheme)
      setThemeSettings(normalized)
      if (!clientRef.current) {
        toast.show(toastMessage, 'success')
        return
      }
      try {
        const saved = await clientRef.current.request<ReferenceSettings>('deck.settings.save', {
          theme: normalized,
        })
        setThemeSettings(normalizeColorThemeSettings(saved.theme))
        toast.show(toastMessage, 'success')
      } catch (e) {
        toast.show(errorMessage(e, '保存配色主题失败'), 'error')
      }
    },
    [toast],
  )

  const commitWallpaperSettings = React.useCallback(
    async (nextWallpaper: WallpaperSettingsModel, toastMessage?: string) => {
      const normalized = normalizeWallpaperSettings(nextWallpaper)
      setWallpaperSettings(normalized)
      if (!clientRef.current) {
        if (toastMessage) toast.show(toastMessage, 'success')
        return
      }
      try {
        const saved = await clientRef.current.request<ReferenceSettings>('deck.settings.save', {
          wallpaper: normalized,
        })
        setWallpaperSettings(normalizeWallpaperSettings(saved.wallpaper))
        if (toastMessage) toast.show(toastMessage, 'success')
      } catch (e) {
        toast.show(errorMessage(e, '保存壁纸设置失败'), 'error')
      }
    },
    [toast],
  )

  const pickDataDir = React.useCallback(async () => {
    if (!isTauriRuntime() || isDataDirLockedByOverride(status)) return
    setBusy(true)
    try {
      const next = await invoke<DataDirStatus | null>('pick_data_dir')
      if (!next) return
      setStatus(next)
      await connect({ successMessage: '已切换数据目录并重新连接侧车' })
    } catch (e) {
      setPhase('failed')
      setConnectionError(errorMessage(e, '切换数据目录失败'))
      await refreshStatus()
    } finally {
      setBusy(false)
    }
  }, [connect, refreshStatus, status])

  const restartBackend = React.useCallback(
    () => connect({ restartBackend: true, successMessage: '本地侧车已重启并重新连接' }),
    [connect],
  )

  return (
    <AgentDeckApp
      store={store}
      launchInfo={launchInfo}
      initialCommand={initialCommand}
      runtimeCommand={runtimeCommand}
      status={status}
      sidecarHealth={health}
      sidecarClient={client}
      phase={phase}
      busy={busy}
      connectionError={connectionError}
      tauriRuntime={isTauriRuntime()}
      themeSettings={themeSettings}
      themeDraft={themeDraft}
      wallpaperSettings={wallpaperSettings}
      onThemeDraftChange={setThemeDraft}
      onCommitThemeSettings={commitThemeSettings}
      onPreviewWallpaperSettings={setWallpaperSettings}
      onCommitWallpaperSettings={commitWallpaperSettings}
      onPickDataDir={pickDataDir}
      onRestartBackend={restartBackend}
      onDismissConnectionError={() => setConnectionError(null)}
      onStartDragging={() => currentAppWindow()?.startDragging()}
      windowActions={{
        minimize: () => currentAppWindow()?.minimize(),
        toggleMaximize: () => currentAppWindow()?.toggleMaximize(),
        closeToTray: () => (isTauriRuntime() ? invoke('hide_to_tray') : undefined),
      }}
    />
  )
}

function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  )
}

const host = document.getElementById('app')
if (host) {
  installExternalLinkGuard()
  installOverlayScrollbar()
  createRoot(host).render(<App />)
}
