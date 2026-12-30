// agent-deck 完整桌面可视化视窗主装配组件：
// 纯 props + useSyncExternalStore(DeckStore) 驱动，0 useEffect、0 原生定时器、0 @tauri-apps/* 直接依赖。

import * as React from 'react'
import { ThemeProvider } from '@mui/material'
import CableIcon from '@mui/icons-material/Cable'
import ExtensionOutlinedIcon from '@mui/icons-material/ExtensionOutlined'
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined'
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined'
import WallpaperOutlinedIcon from '@mui/icons-material/WallpaperOutlined'
import { NewSessionDialog } from './app/NewSessionDialog'
import { OverviewSettingsPanel } from './app/OverviewSettingsPanel'
import {
  StandaloneWindowControls,
  TopbarOverrideBadgeButton,
  type WindowControlActions,
} from './app/WindowControls'
import {
  ChatEmptyWelcome,
  SessionComposerToolbarStart,
  SessionComposerTopSlot,
  SidebarHeaderActions,
} from './app/WorkspaceChrome'
import { AppFeedback, useToast } from './feedback'
import {
  buildTopbarOverrideBadge,
  canPickDataDirInRuntime,
  collectActiveOverrides,
} from './launchOverrides'
import { copyTextToClipboard } from './render/copy'
import { createDefaultRenderCapabilities } from './render/types'
import { createUnifiedAssistantRenderEngine } from './render/unified/engine'
import type { DeckStore, DeckStoreSnapshot } from './scheduler/deckStore'
import { isSessionRunning, isSessionTerminal } from './scheduler/eventReducer'
import {
  deriveSessionTitle,
  formatSessionStateLabel,
  mapPluginSummaryToView,
  mapSessionToDeskView,
} from './scheduler/mappers'
import { OverlayScrollbarViewport } from './scrollbar'
import {
  ColorThemeSettings,
  ThemeStyle,
  resolveColorThemePreview,
  type ColorThemeDraft,
  type ColorThemeSettingsModel,
} from './theme'
import type {
  BackendPhase,
  DataDirStatus,
  DirectClient,
  DisplayOverrideEntry,
  FwLaunchInfo,
} from './types'
import type { ChatComposerProps } from './ui/composer/ChatComposer'
import type { ConfirmDialogProps } from './ui/dialogs/ConfirmDialog'
import type { InstalledPluginView } from './ui/settings/pluginTypes'
import type { PluginSummary } from './scheduler/types'
import type { SessionTimelineState } from './scheduler/eventReducer'
import {
  deskAllSessionIds,
  higherPriorityNoticeDot,
  resolveDeskRows,
  type DeskNoticeDotKind,
  type DeskRowView,
  type DeskSessionView,
  type DeskSpaceSummary,
} from './ui/desk'
import { PluginStoreDialog } from './ui/settings/PluginStoreDialog'
import { InstalledPluginsPanel } from './ui/settings/InstalledPluginsPanel'
import { SchedulerConnectionPanel } from './ui/settings/SchedulerConnectionPanel'
import type { SettingsNavItem, SettingsPanelEntry } from './ui/settings/SettingsPageLayout'
import { createDeckMuiTheme } from './ui/theme/deckMuiTheme'
import { AgentDeckWorkspace } from './ui/workspace/AgentDeckWorkspace'
import type { DeckTopBarPage } from './ui/workspace/DeckTopBar'
import {
  WallpaperBackdrop,
  WallpaperSettings,
  resolveActiveWallpaper,
  type WallpaperSettingsModel,
} from './wallpaper'

export type DeckSettingsTab = 'connection' | 'plugins' | 'theme' | 'wallpaper' | 'overview'

const SETTINGS_NAV_ITEMS: readonly SettingsNavItem<DeckSettingsTab>[] = [
  { value: 'connection', label: '调度连接', icon: <CableIcon fontSize="small" /> },
  { value: 'plugins', label: 'Agent 插件与商店', icon: <ExtensionOutlinedIcon fontSize="small" /> },
  { value: 'theme', label: '颜色主题', icon: <PaletteOutlinedIcon fontSize="small" /> },
  { value: 'wallpaper', label: '壁纸外观', icon: <WallpaperOutlinedIcon fontSize="small" /> },
  { value: 'overview', label: '运行概览与数据', icon: <TuneOutlinedIcon fontSize="small" /> },
]

export type AgentDeckAppProps = {
  store: DeckStore
  launchInfo: FwLaunchInfo
  initialCommand: string | null
  runtimeCommand: string | null
  status: DataDirStatus | null
  sidecarHealth: Record<string, unknown> | null
  sidecarClient: DirectClient | null
  phase: BackendPhase
  busy: boolean
  connectionError: string | null
  tauriRuntime: boolean
  themeSettings: ColorThemeSettingsModel
  themeDraft: ColorThemeDraft | null
  wallpaperSettings: WallpaperSettingsModel
  onThemeDraftChange: (draft: ColorThemeDraft | null) => void
  onCommitThemeSettings: (next: ColorThemeSettingsModel, toastMessage: string) => Promise<void> | void
  onPreviewWallpaperSettings: (next: WallpaperSettingsModel) => void
  onCommitWallpaperSettings: (next: WallpaperSettingsModel, toastMessage?: string) => Promise<void> | void
  onPickDataDir: () => Promise<void> | void
  onRestartBackend: () => Promise<void> | void
  onDismissConnectionError: () => void
  onStartDragging?: () => Promise<void> | void
  windowActions?: WindowControlActions
}

async function copyPngDataUrlToClipboard(pngDataUrl: string): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    throw new Error('当前运行环境不支持写入图像剪贴板')
  }
  const response = await fetch(pngDataUrl)
  const blob = await response.blob()
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
}

function deriveDeskViews(snap: DeckStoreSnapshot): {
  desks: DeskSpaceSummary[]
  rows: DeskRowView[]
} {
  const pluginNames = new Map(snap.plugins.map((p) => [p.id, p.name || p.id]))
  const sessionViewMap = new Map<string, DeskSessionView>()
  for (const timeline of Object.values(snap.sessionsById)) {
    const pluginName = pluginNames.get(timeline.record.plugin_id) ?? timeline.record.plugin_id
    sessionViewMap.set(
      timeline.sessionId,
      mapSessionToDeskView(timeline, pluginName, snap.unreadCompletedIds.has(timeline.sessionId)),
    )
  }

  const desks: DeskSpaceSummary[] = snap.desks.spaces.desks.map((space) => {
    const ids = deskAllSessionIds(space)
    let noticeDot: DeskNoticeDotKind | '' = ''
    let count = 0
    for (const sid of ids) {
      const view = sessionViewMap.get(sid)
      if (!view) continue
      count += 1
      noticeDot = higherPriorityNoticeDot(noticeDot, view.noticeDot || '')
    }
    return { id: space.id, name: space.name, color: space.color, itemCount: count, noticeDot }
  })

  const activeSpace =
    snap.desks.spaces.desks.find((d) => d.id === snap.desks.activeDeskId) ?? snap.desks.spaces.desks[0]
  const rows = activeSpace ? resolveDeskRows(activeSpace, sessionViewMap) : []
  return { desks, rows }
}

function isInteractiveTopbarTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest('button, a, input, textarea, select, [role="button"], [data-window-controls="true"]'),
  )
}

function sanitizeSettingsNavOrder(order: readonly string[]): DeckSettingsTab[] {
  const valid = new Set<DeckSettingsTab>(['connection', 'plugins', 'theme', 'wallpaper', 'overview'])
  return order.filter((item): item is DeckSettingsTab => valid.has(item as DeckSettingsTab))
}

function syncPluginsForTab(
  store: DeckStore,
  tab: DeckSettingsTab,
  status: DeckStoreSnapshot['health']['status'],
): void {
  if (tab === 'plugins' && status === 'connected') {
    void store.refreshPlugins({ silent: true })
  }
}

function resolveTopBarMeta(args: {
  page: DeckTopBarPage
  activeSession: SessionTimelineState | null
  activePlugin: PluginSummary | null
}): { title: string; subtitle?: string } {
  if (args.page === 'settings') return { title: '设置' }
  if (!args.activeSession) return { title: 'agent-deck' }
  return {
    title: deriveSessionTitle(args.activeSession),
    subtitle: `${args.activePlugin?.name || args.activeSession.record.plugin_id} · ${formatSessionStateLabel(args.activeSession.snapshot.state)}`,
  }
}

function buildComposerProps(args: {
  snap: DeckStoreSnapshot
  store: DeckStore
  activeSession: SessionTimelineState | null
  activePlugin: PluginSummary | null
  surfaceOpacity: number
  surfaceBlur: number
}): ChatComposerProps | null {
  const { snap, store, activeSession, activePlugin, surfaceOpacity, surfaceBlur } = args
  if (!activeSession) return null
  const sid = activeSession.sessionId
  const running = isSessionRunning(activeSession.snapshot.state)
  const terminal = isSessionTerminal(activeSession.snapshot.state)
  return {
    value: snap.draftBySessionId[sid] ?? '',
    onChange: (next) => store.setComposerDraft(sid, next),
    onSend: () => void store.sendMessage(sid),
    onStop: () => void store.cancelActiveTurn(sid),
    running,
    canInterject: activePlugin?.capabilities.steering ?? true,
    disabled: terminal || snap.health.status !== 'connected',
    sending: snap.sendingSessionIds.has(sid),
    surfaceOpacity,
    surfaceBlur,
    canAttachImages: activePlugin?.capabilities.multimodalImage ?? true,
    attachments: snap.attachmentsBySessionId[sid] ?? [],
    onAddFiles: (files) => void store.addComposerFiles(sid, files),
    onRemoveAttachment: (attId) => store.removeComposerAttachment(sid, attId),
    onPreviewAttachment: (items, index) =>
      store.openImageViewer(items.map((a) => ({ src: a.src, alt: a.name })), index),
    interjections: snap.interjectionsBySessionId[sid] ?? [],
    onRemoveInterjection: (id) => store.removeInterjection(sid, id),
    onClearInterjections: () => store.clearInterjections(sid),
    topSlot: (
      <SessionComposerTopSlot
        timeline={activeSession}
        plugin={activePlugin}
        onResume={(id) => void store.resumeSession(id)}
      />
    ),
    toolbarStart: (
      <SessionComposerToolbarStart
        timeline={activeSession}
        plugin={activePlugin}
        controlsDisabled={terminal || snap.health.status !== 'connected'}
        updating={snap.updatingSessionIds.has(sid)}
        onUpdateSession={(patch) => store.updateSessionConfig(sid, patch)}
      />
    ),
  }
}

function buildSettingsPanels(args: {
  props: AgentDeckAppProps
  snap: DeckStoreSnapshot
  installedPluginViews: readonly InstalledPluginView[]
  activeOverrides: readonly DisplayOverrideEntry[]
  canPickDataDir: boolean
  triggerZipImport: () => void
}): SettingsPanelEntry<DeckSettingsTab>[] {
  const { props, snap, installedPluginViews, activeOverrides, canPickDataDir, triggerZipImport } = args
  const { store } = props
  return [
    {
      value: 'connection',
      content: (
        <SchedulerConnectionPanel
          url={snap.connection.url}
          apiKey={snap.connection.apiKey}
          health={snap.health}
          saving={snap.connectionBusy.saving}
          testing={snap.connectionBusy.testing}
          disconnecting={snap.connectionBusy.disconnecting}
          onSave={async (target) => {
            await store.saveConnection(target)
          }}
          onTest={async (target) => {
            await store.testConnection(target)
          }}
          onDisconnect={() => store.disconnect()}
        />
      ),
    },
    {
      value: 'plugins',
      content: (
        <InstalledPluginsPanel
          plugins={installedPluginViews}
          selectedPluginId={snap.selectedPluginId}
          installStates={snap.installStates}
          loading={snap.pluginsLoading}
          saving={snap.pluginSaving}
          togglingPluginId={snap.togglingPluginId}
          error={snap.pluginsError}
          onSelectPlugin={store.selectPlugin}
          onToggleEnabled={store.togglePluginEnabled}
          onSaveConfig={store.savePluginConfig}
          onUninstall={store.uninstallPlugin}
          onOpenStore={store.openStoreDialog}
          onImportZip={triggerZipImport}
          onRefresh={store.refreshPlugins}
        />
      ),
    },
    {
      value: 'theme',
      content: (
        <ColorThemeSettings
          settings={props.themeSettings}
          draft={props.themeDraft}
          busy={props.busy}
          onDraftChange={props.onThemeDraftChange}
          onCommitSettings={props.onCommitThemeSettings}
        />
      ),
    },
    {
      value: 'wallpaper',
      content: (
        <WallpaperSettings
          settings={props.wallpaperSettings}
          client={props.sidecarClient}
          busy={props.busy}
          onPreviewSettings={props.onPreviewWallpaperSettings}
          onCommitSettings={props.onCommitWallpaperSettings}
        />
      ),
    },
    {
      value: 'overview',
      content: (
        <OverviewSettingsPanel
          launchInfo={props.launchInfo}
          activeOverrides={activeOverrides}
          initialCommand={props.initialCommand}
          runtimeCommand={props.runtimeCommand}
          status={props.status}
          health={props.sidecarHealth}
          phase={props.phase}
          busy={props.busy}
          canPickDataDir={canPickDataDir}
          onPickDataDir={props.onPickDataDir}
          onRestartBackend={props.onRestartBackend}
        />
      ),
    },
  ]
}

function buildDeleteSessionConfirm(
  target: DeskSessionView | null,
  onClear: () => void,
  onDelete: (sessionId: string) => void,
): ConfirmDialogProps | null {
  if (!target) return null
  return {
    open: true,
    title: `删除会话「${target.title}」`,
    description: '将向调度服务端停止并清理该会话记录，同时从桌面移除。',
    confirmLabel: '确认删除',
    tone: 'error',
    onCancel: onClear,
    onConfirm: () => {
      const targetId = target.sessionId
      onClear()
      onDelete(targetId)
    },
  }
}

export function AgentDeckApp(props: AgentDeckAppProps) {
  const {
    store,
    launchInfo,
    status,
    phase,
    connectionError,
    tauriRuntime,
    themeSettings,
    themeDraft,
    wallpaperSettings,
    onPickDataDir,
    onRestartBackend,
    onDismissConnectionError,
    onStartDragging,
    windowActions,
  } = props

  const toast = useToast()
  const snap = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [page, setPage] = React.useState<DeckTopBarPage>('chat')
  const [settingsTab, setSettingsTab] = React.useState<DeckSettingsTab>('connection')
  const [sidebarResizing, setSidebarResizing] = React.useState(false)
  const [deleteSessionTarget, setDeleteSessionTarget] = React.useState<DeskSessionView | null>(null)
  const zipInputRef = React.useRef<HTMLInputElement | null>(null)

  const activeThemePreset = resolveColorThemePreview(themeSettings, themeDraft)
  const muiTheme = React.useMemo(() => createDeckMuiTheme(activeThemePreset), [activeThemePreset])
  const activeWallpaper = resolveActiveWallpaper(wallpaperSettings)

  const handleCopyText = React.useCallback(
    async (text: string): Promise<boolean> => {
      const ok = await copyTextToClipboard(text)
      toast.show(ok ? '已复制到剪贴板' : '复制失败', ok ? 'success' : 'error')
      return ok
    },
    [toast],
  )

  const renderEngine = React.useMemo(
    () =>
      createUnifiedAssistantRenderEngine(
        createDefaultRenderCapabilities({
          copyText: handleCopyText,
          copyImage: copyPngDataUrlToClipboard,
          openImageViewer: store.openImageViewer,
          openMermaidViewer: store.openMermaidViewer,
          showToast: (msg, kind) => toast.show(msg, kind ?? 'info'),
        }),
      ),
    [handleCopyText, store, toast],
  )

  const selectSettingsTab = React.useCallback(
    (tab: DeckSettingsTab) => {
      setSettingsTab(tab)
      syncPluginsForTab(store, tab, snap.health.status)
    },
    [snap.health.status, store],
  )

  const openSettingsAt = React.useCallback(
    (tab: DeckSettingsTab) => {
      selectSettingsTab(tab)
      setPage('settings')
    },
    [selectSettingsTab],
  )

  const triggerZipImport = React.useCallback(() => {
    zipInputRef.current?.click()
  }, [])

  const handleZipFileChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      void file.arrayBuffer().then((buf) => store.importPluginZip(buf))
    },
    [store],
  )

  const handleSidebarSplitterPointerDown = React.useCallback(
    (event: React.PointerEvent) => {
      if (event.button !== 0) return
      event.preventDefault()
      const startX = event.clientX
      const startWidth = snap.desks.sidebarWidth
      setSidebarResizing(true)

      const onMove = (moveEvent: PointerEvent) => {
        store.setSidebarWidth(startWidth + (moveEvent.clientX - startX))
      }
      const onEnd = () => {
        setSidebarResizing(false)
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onEnd)
        window.removeEventListener('pointercancel', onEnd)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onEnd)
      window.addEventListener('pointercancel', onEnd)
    },
    [snap.desks.sidebarWidth, store],
  )

  const handleTopbarPointerDown = React.useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (event.button !== 0 || !onStartDragging || isInteractiveTopbarTarget(event.target)) return
      void Promise.resolve(onStartDragging()).catch(() => {
        // 非桌面宿主拖动可能拒绝
      })
    },
    [onStartDragging],
  )

  const { desks, rows } = React.useMemo(() => deriveDeskViews(snap), [snap])
  const installedPluginViews = React.useMemo(
    () => snap.plugins.map((p) => mapPluginSummaryToView(p, snap.pluginSchemasById[p.id])),
    [snap.plugins, snap.pluginSchemasById],
  )
  const hasEnabledPlugins = React.useMemo(
    () => snap.plugins.some((p) => p.enabled && p.health.status === 'ready'),
    [snap.plugins],
  )

  const activeSession = snap.activeSessionId ? (snap.sessionsById[snap.activeSessionId] ?? null) : null
  const activePlugin = activeSession
    ? (snap.plugins.find((p) => p.id === activeSession.record.plugin_id) ?? null)
    : null
  const activeOverrides = collectActiveOverrides(launchInfo, status)
  const overrideBadge = buildTopbarOverrideBadge(activeOverrides)
  const canPickDataDir = canPickDataDirInRuntime(tauriRuntime, status)
  const topbarOpacity = wallpaperSettings.surface.topbarOpacity
  const topbarBlur = wallpaperSettings.surface.topbarBlur
  const composerOpacity = wallpaperSettings.surface.composerOpacity
  const composerBlur = wallpaperSettings.surface.composerBlur
  const topBarMeta = resolveTopBarMeta({ page, activeSession, activePlugin })

  const appStyle = {
    '--deck-topbar-live-opacity': `${topbarOpacity}%`,
    '--deck-topbar-live-blur': `${topbarBlur}px`,
  } as React.CSSProperties

  const settingsPanels = buildSettingsPanels({
    props,
    snap,
    installedPluginViews,
    activeOverrides,
    canPickDataDir,
    triggerZipImport,
  })
  const composerProps = buildComposerProps({
    snap,
    store,
    activeSession,
    activePlugin,
    surfaceOpacity: composerOpacity,
    surfaceBlur: composerBlur,
  })
  const confirmDialogProps = buildDeleteSessionConfirm(
    deleteSessionTarget,
    () => setDeleteSessionTarget(null),
    (sid) => void store.deleteSession(sid, { purge: true }),
  )

  return (
    <ThemeProvider theme={muiTheme}>
      <ThemeStyle preset={activeThemePreset} />
      <main
        className="reference-app"
        style={appStyle}
        data-backend-phase={phase}
        data-theme-preset={activeThemePreset.id}
        data-theme-mode={activeThemePreset.mode}
        data-wallpaper-active={String(Boolean(activeWallpaper))}
      >
        <WallpaperBackdrop settings={wallpaperSettings} />

        <div className="reference-content" data-area="content">
          <AgentDeckWorkspace<DeckSettingsTab>
            page={page}
            topbarOpacity={topbarOpacity}
            topbarBlur={topbarBlur}
            transparentBackground={Boolean(activeWallpaper)}
            sidebarOpen={snap.desks.sidebarOpen}
            sidebarWidth={snap.desks.sidebarWidth}
            sidebarResizing={sidebarResizing}
            onSidebarSplitterPointerDown={handleSidebarSplitterPointerDown}
            topBar={{
              title: topBarMeta.title,
              subtitle: topBarMeta.subtitle,
              connectionStatus: snap.health.status,
              onToggleSidebar: store.toggleSidebar,
              onClickConnection: () => openSettingsAt('connection'),
              onOpenSettings: () => openSettingsAt(settingsTab),
              onCloseSettings: () => setPage('chat'),
              onPointerDown: handleTopbarPointerDown,
              extraActions: overrideBadge ? (
                <TopbarOverrideBadgeButton
                  badge={overrideBadge}
                  onClick={() => openSettingsAt('overview')}
                />
              ) : null,
              windowControls:
                launchInfo.standalone && windowActions ? (
                  <StandaloneWindowControls actions={windowActions} />
                ) : null,
            }}
            sidebarHeader={
              <SidebarHeaderActions
                disabled={snap.health.status !== 'connected'}
                onNewSession={() => store.openNewSessionDialog()}
                onRefreshSessions={() => void store.refreshSessions()}
              />
            }
            sidebar={{
              desks,
              activeDeskId: snap.desks.activeDeskId,
              rows,
              activeSessionId: snap.activeSessionId,
              emptyText: '当前桌面暂无会话，点击上方「新建会话」开始调度。',
              onSelectDesk: store.selectDesk,
              onCreateDesk: store.createDesk,
              onRenameDesk: store.renameDesk,
              onSetDeskColor: store.setDeskColor,
              onReorderDesks: store.reorderDesks,
              onDeleteDesk: store.deleteDesk,
              onCollapseAllGroups: store.collapseAllGroups,
              onCreateGroup: store.createGroup,
              onRenameGroup: store.renameGroup,
              onSetGroupColor: store.setGroupColor,
              onMoveGroupToDesk: store.moveGroupToDesk,
              onDissolveGroup: store.dissolveGroup,
              onRemoveGroupWithSessions: store.removeGroupWithSessions,
              onToggleGroupCollapsed: store.toggleGroupCollapsed,
              onMoveUnit: store.moveUnit,
              onMoveUnitToGroupEnd: store.moveUnitToGroupEnd,
              onOpenSession: (session) => void store.selectSession(session.sessionId),
              onRemoveSession: (session) => setDeleteSessionTarget(session),
              onDismissNotice: (session) => store.dismissSessionNotice(session.sessionId),
            }}
            chatList={{
              messages: activeSession?.messages ?? [],
              sessionKey: snap.activeSessionId,
              engine: renderEngine,
              loading: Boolean(activeSession && snap.loadingSessionId === activeSession.sessionId),
              submittingPermissionMap: snap.submittingPermissions,
              submittingElicitationIds: snap.submittingElicitations,
              onOpenImage: store.openImageViewer,
              onOpenMermaid: store.openMermaidFromBlock,
              onCopyText: (text) => void handleCopyText(text),
              onRespondPermission: (reqId, optId) => store.respondPermission(reqId, optId),
              onSubmitElicitation: (reqId, answers) => store.submitElicitation(reqId, answers),
              onCancelElicitation: (reqId) => store.cancelElicitation(reqId),
              emptyState: activeSession ? undefined : (
                <ChatEmptyWelcome
                  connectionStatus={snap.health.status}
                  hasEnabledPlugins={hasEnabledPlugins}
                  onNewSession={() => store.openNewSessionDialog()}
                  onOpenConnectionSettings={() => openSettingsAt('connection')}
                  onOpenPluginsSettings={() => openSettingsAt('plugins')}
                />
              ),
            }}
            composer={composerProps}
            settings={{
              value: settingsTab,
              items: SETTINGS_NAV_ITEMS,
              panels: settingsPanels,
              onChange: selectSettingsTab,
              navOrder: sanitizeSettingsNavOrder(snap.desks.settingsNavOrder),
              onNavOrderChange: store.setSettingsNavOrder,
            }}
            imageDialog={{
              open: snap.imageViewer.open,
              items: snap.imageViewer.items,
              index: snap.imageViewer.index,
              onClose: store.closeImageViewer,
              onIndexChange: store.setImageViewerIndex,
            }}
            mermaidDialog={{
              open: snap.mermaidViewer.open,
              items: snap.mermaidViewer.items,
              index: snap.mermaidViewer.index,
              onClose: store.closeMermaidViewer,
              onIndexChange: store.setMermaidViewerIndex,
              onCopyImage: copyPngDataUrlToClipboard,
              onNotify: (msg, kind) => toast.show(msg, kind),
            }}
            confirmDialog={confirmDialogProps}
            overlays={
              <>
                <input
                  ref={zipInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  hidden
                  aria-hidden="true"
                  data-testid="plugin-zip-file-input"
                  onChange={handleZipFileChange}
                />
                <PluginStoreDialog
                  open={snap.storeDialogOpen}
                  plugins={snap.storePlugins}
                  installStates={snap.installStates}
                  loading={snap.storeLoading}
                  error={snap.storeError}
                  onClose={store.closeStoreDialog}
                  onRefresh={store.refreshStore}
                  onInstall={store.installStorePlugin}
                  onUpdate={store.updateStorePlugin}
                  onCancel={store.cancelPluginOperation}
                  onImportZip={triggerZipImport}
                />
                <NewSessionDialog
                  state={snap.newSessionDialog}
                  plugins={snap.plugins}
                  pluginsLoading={snap.pluginsLoading}
                  onClose={() => store.closeNewSessionDialog()}
                  onChangeDraft={(patch) => store.updateNewSessionDraft(patch)}
                  onProbeOptions={(pid, cwd) => store.probeNewSessionOptions(pid, cwd)}
                  onSubmit={async () => {
                    await store.createNewSession()
                  }}
                  onOpenStore={store.openStoreDialog}
                />
              </>
            }
          />
        </div>

        <AppFeedback
          phase={phase}
          connectionError={connectionError}
          canPickDataDir={canPickDataDir}
          onRetry={() => void onRestartBackend()}
          onPickDataDir={() => void onPickDataDir()}
          onDismissConnectionError={onDismissConnectionError}
        />

        <OverlayScrollbarViewport />
      </main>
    </ThemeProvider>
  )
}
