// agent-deck 完整桌面可视化视窗主装配组件：
// 纯 props + useSyncExternalStore(DeckStore) 驱动，0 useEffect、0 原生定时器、0 @tauri-apps/* 直接依赖。

import * as React from 'react'
import { ThemeProvider } from '@mui/material'
import {
  SETTINGS_NAV_ITEMS,
  buildComposerProps,
  buildSettingsPanels,
  copyPngDataUrlToClipboard,
  deriveActiveSelections,
  deriveDeskViews,
  deriveWorkflowDeskViews,
  isInteractiveTopbarTarget,
  resolveTopBarMeta,
  sanitizeSettingsNavOrder,
  type AgentDeckAppProps,
  type DeckSettingsTab,
} from './app/appViewBuilders'
import { buildSessionLibraryItems } from './app/libraryMappers'
import { NewSessionDialog } from './app/NewSessionDialog'
import { useDeckNavigation } from './app/useDeckNavigation'
import { StandaloneWindowControls, TopbarOverrideBadgeButton } from './app/WindowControls'
import {
  ChatEmptyWelcome,
  SidebarEmptyLibraryAction,
  SidebarHeaderActions,
  TopbarNavHistoryControls,
  TopbarProcessMonitorButton,
  TopbarWorkflowGalleryButton,
  WorkflowSidebarHeaderActions,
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
import { activeWorkflowDeskItemIds } from './scheduler/deskActions'
import { deriveSessionTitle, mapPluginSummaryToView } from './scheduler/mappers'
import { OverlayScrollbarViewport } from './scrollbar'
import { ThemeStyle, resolveColorThemePreview } from './theme'
import { DeskSidebarPanel } from './ui/desk'
import { RecordLibraryDialog } from './ui/library'
import { ProcessMonitorDialog } from './ui/processes'
import { PluginStoreDialog } from './ui/settings/PluginStoreDialog'
import { createDeckMuiTheme } from './ui/theme/deckMuiTheme'
import { WorkflowAssetGalleryPage, WorkflowWorkbench } from './ui/workflows'
import { AgentDeckWorkspace, type WorkspaceMainMode } from './ui/workspace/AgentDeckWorkspace'
import type { DeckTopBarPage } from './ui/workspace/DeckTopBar'
import { WallpaperBackdrop, resolveActiveWallpaper } from './wallpaper'

export type { AgentDeckAppProps, DeckSettingsTab }

function TopbarRightActionsSlot(props: {
  canBack: boolean
  canForward: boolean
  onBack: () => void
  onForward: () => void
  workflowGalleryOpen: boolean
  workflowTotalCount: number
  offDeskWorkflowCount: number
  onToggleWorkflowGallery: () => void
  runningProcessCount: number
  processMonitorDisabled: boolean
  onOpenProcessMonitor: () => void
  overrideBadge: ReturnType<typeof buildTopbarOverrideBadge>
  onOpenOverview: () => void
}) {
  return (
    <>
      <TopbarNavHistoryControls
        canBack={props.canBack}
        canForward={props.canForward}
        onBack={props.onBack}
        onForward={props.onForward}
      />
      <TopbarWorkflowGalleryButton
        active={props.workflowGalleryOpen}
        totalCount={props.workflowTotalCount}
        offDeskCount={props.offDeskWorkflowCount}
        onClick={props.onToggleWorkflowGallery}
      />
      <TopbarProcessMonitorButton
        runningCount={props.runningProcessCount}
        disabled={props.processMonitorDisabled}
        onClick={props.onOpenProcessMonitor}
      />
      {props.overrideBadge ? (
        <TopbarOverrideBadgeButton
          badge={props.overrideBadge}
          onClick={props.onOpenOverview}
        />
      ) : null}
    </>
  )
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
  // 左侧侧边栏标签页与右侧主视窗完全解耦；主视窗所有页面（会话/任务画布/资产库/设置）统一走单条前进/后退导航轴。
  const [sidebarTab, setSidebarTab] = React.useState<WorkspaceMainMode>('chat')
  const nav = useDeckNavigation(store)
  const [sidebarResizing, setSidebarResizing] = React.useState(false)
  const [sessionHistoryOpen, setSessionHistoryOpen] = React.useState(false)
  const [processMonitorOpen, setProcessMonitorOpen] = React.useState(false)
  const zipInputRef = React.useRef<HTMLInputElement | null>(null)
  const currentNav = nav.current
  const settingsOpen = currentNav.kind === 'settings'
  const workflowGalleryOpen = currentNav.kind === 'workflow-gallery'
  const creatingWorkflowDraft = currentNav.kind === 'workflow-draft'
  const workflowDraftNonce = currentNav.kind === 'workflow-draft' ? currentNav.draftNonce : 0
  const mainMode: WorkspaceMainMode = currentNav.kind === 'chat' ? 'chat' : 'workflows'
  const page: DeckTopBarPage = settingsOpen ? 'settings' : mainMode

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

  const handleChangeSidebarTab = React.useCallback(
    (nextTab: WorkspaceMainMode) => {
      setSidebarTab(nextTab)
      if (nextTab === 'workflows' && snap.health.status === 'connected') {
        void store.refreshWorkflows({ silent: true })
      }
    },
    [snap.health.status, store],
  )

  const handleOpenWorkflowSession = React.useCallback(
    (sessionId: string) => {
      void store.openSessionById(sessionId).then((ok) => {
        if (ok) nav.navigateTo({ kind: 'chat', sessionId })
      })
    },
    [nav, store],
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
  const workflowDeskViews = React.useMemo(() => deriveWorkflowDeskViews(snap), [snap])
  const sessionLibraryItems = React.useMemo(() => buildSessionLibraryItems(snap), [snap])
  const onDeskWorkflowIds = React.useMemo(
    () => new Set(activeWorkflowDeskItemIds(snap.desks)),
    [snap.desks],
  )
  const offDeskSessionCount = React.useMemo(
    () => sessionLibraryItems.filter((item) => !item.onActiveDesk).length,
    [sessionLibraryItems],
  )
  const offDeskWorkflowCount = React.useMemo(
    () => snap.workflows.filter((wf) => !onDeskWorkflowIds.has(wf.id)).length,
    [snap.workflows, onDeskWorkflowIds],
  )
  const openSessionHistory = React.useCallback(() => {
    setSessionHistoryOpen(true)
    if (snap.health.status === 'connected') void store.refreshSessions()
  }, [snap.health.status, store])
  const openProcessMonitor = React.useCallback(() => {
    setProcessMonitorOpen(true)
    if (snap.health.status === 'connected') void store.refreshProcesses()
  }, [snap.health.status, store])
  const sessionTitlesById = React.useMemo(() => {
    const out: Record<string, string> = {}
    for (const [sid, timeline] of Object.entries(snap.sessionsById)) {
      out[sid] = deriveSessionTitle(timeline)
    }
    return out
  }, [snap.sessionsById])
  const runningProcessCount =
    snap.processTotals.hostProcesses + snap.processTotals.agentProcesses
  const handleCloseSessionFromDesk = React.useCallback(
    (sessionId: string) => {
      store.closeSessionFromActiveDesk(sessionId)
      if (currentNav.kind === 'chat') {
        nav.replaceCurrent({ kind: 'chat', sessionId: store.getSnapshot().activeSessionId })
      }
    },
    [currentNav.kind, nav, store],
  )
  const handleCloseWorkflowFromDesk = React.useCallback(
    (workflowId: string) => {
      store.closeWorkflowFromActiveDesk(workflowId)
      if (currentNav.kind === 'workflow') {
        nav.replaceCurrent({ kind: 'workflow', workflowId: store.getSnapshot().selectedWorkflowId })
      }
    },
    [currentNav.kind, nav, store],
  )
  const handleDeleteSessionPermanently = React.useCallback(
    async (sessionId: string) => {
      await store.deleteSession(sessionId, { purge: true })
      nav.pruneDeleted('chat', sessionId)
    },
    [nav, store],
  )
  const handleDeleteWorkflowPermanently = React.useCallback(
    async (workflowId: string) => {
      const ok = await store.deleteWorkflow(workflowId)
      if (ok) nav.pruneDeleted('workflow', workflowId)
    },
    [nav, store],
  )
  const installedPluginViews = React.useMemo(
    () => snap.plugins.map((p) => mapPluginSummaryToView(p, snap.pluginSchemasById[p.id])),
    [snap.plugins, snap.pluginSchemasById],
  )
  const hasEnabledPlugins = React.useMemo(
    () => snap.plugins.some((p) => p.enabled && p.health.status === 'ready'),
    [snap.plugins],
  )

  const {
    activeSession,
    activePlugin,
    activeWorkflow,
    activeWorkflowRuns,
    activeWorkflowRunId,
    activeWorkflowRunDetail,
    activeWorkflowLiveOutput,
    activeValidationReport,
    startingActiveRun,
  } = deriveActiveSelections(snap)
  const activeOverrides = collectActiveOverrides(launchInfo, status)
  const overrideBadge = buildTopbarOverrideBadge(activeOverrides)
  const canPickDataDir = canPickDataDirInRuntime(tauriRuntime, status)
  const topbarOpacity = wallpaperSettings.surface.topbarOpacity
  const topbarBlur = wallpaperSettings.surface.topbarBlur
  const composerOpacity = wallpaperSettings.surface.composerOpacity
  const composerBlur = wallpaperSettings.surface.composerBlur
  const topBarMeta = resolveTopBarMeta({
    page,
    activeSession,
    activePlugin,
    activeWorkflow,
    workflowGalleryOpen,
    workflowTotalCount: snap.workflows.length,
  })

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
    onCopyText: handleCopyText,
  })
  const composerProps = buildComposerProps({
    snap,
    store,
    activeSession,
    activePlugin,
    surfaceOpacity: composerOpacity,
    surfaceBlur: composerBlur,
  })

  return (
    <ThemeProvider theme={muiTheme}>
      <ThemeStyle preset={activeThemePreset} />
      <main
        className="reference-app"
        style={appStyle}
        data-backend-phase={phase}
        data-connection-status={snap.health.status}
        data-theme-preset={activeThemePreset.id}
        data-theme-mode={activeThemePreset.mode}
        data-wallpaper-active={String(Boolean(activeWallpaper))}
      >
        <WallpaperBackdrop settings={wallpaperSettings} />

        <div className="reference-content" data-area="content">
          <AgentDeckWorkspace<DeckSettingsTab>
            page={page}
            mainMode={mainMode}
            sidebarTab={sidebarTab}
            onChangeSidebarTab={handleChangeSidebarTab}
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
              onToggleSidebar: store.toggleSidebar,
              onOpenSettings: () => nav.openSettingsAt(),
              onCloseSettings: nav.closeSettings,
              onPointerDown: handleTopbarPointerDown,
              extraActions: (
                <TopbarRightActionsSlot
                  canBack={nav.canBack}
                  canForward={nav.canForward}
                  onBack={nav.goBack}
                  onForward={nav.goForward}
                  workflowGalleryOpen={workflowGalleryOpen}
                  workflowTotalCount={snap.workflows.length}
                  offDeskWorkflowCount={offDeskWorkflowCount}
                  onToggleWorkflowGallery={nav.toggleWorkflowGallery}
                  runningProcessCount={runningProcessCount}
                  processMonitorDisabled={snap.health.status !== 'connected'}
                  onOpenProcessMonitor={openProcessMonitor}
                  overrideBadge={overrideBadge}
                  onOpenOverview={() => nav.openSettingsAt('overview')}
                />
              ),
              windowControls:
                launchInfo.standalone && windowActions ? (
                  <StandaloneWindowControls actions={windowActions} />
                ) : null,
            }}
            sidebarHeader={
              <SidebarHeaderActions
                disabled={snap.health.status !== 'connected'}
                historyCount={sessionLibraryItems.length}
                offDeskCount={offDeskSessionCount}
                onNewSession={() => store.openNewSessionDialog()}
                onOpenHistory={openSessionHistory}
                onRefreshSessions={() => void store.refreshSessions()}
              />
            }
            sidebar={{
              desks,
              activeDeskId: snap.desks.activeDeskId,
              rows,
              activeSessionId: currentNav.kind === 'chat' ? snap.activeSessionId : '',
              itemLabel: '会话',
              emptyText: '当前工作桌面没有打开的会话。',
              emptyAction: (
                <SidebarEmptyLibraryAction
                  kind="session"
                  count={sessionLibraryItems.length}
                  onClick={openSessionHistory}
                />
              ),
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
              onOpenSession: (session) => {
                nav.navigateTo({ kind: 'chat', sessionId: session.sessionId })
                void store.selectSession(session.sessionId)
              },
              onRemoveSession: (session) => handleCloseSessionFromDesk(session.sessionId),
              onDismissNotice: (session) => store.dismissSessionNotice(session.sessionId),
            }}
            workflowSidebarHeader={
              <WorkflowSidebarHeaderActions
                disabled={snap.health.status !== 'connected'}
                loading={snap.workflowsLoading}
                onNewWorkflow={nav.startNewWorkflowDraft}
                onRefreshWorkflows={() => void store.refreshWorkflows()}
              />
            }
            workflowSidebar={
              <DeskSidebarPanel
                desks={workflowDeskViews.desks}
                activeDeskId={snap.desks.workflowSpaces.activeDeskId}
                rows={workflowDeskViews.rows}
                activeSessionId={currentNav.kind === 'workflow' ? snap.selectedWorkflowId : ''}
                itemLabel="调度任务"
                emptyText="当前工作桌面没有打开的调度任务。"
                emptyAction={
                  <SidebarEmptyLibraryAction
                    kind="workflow"
                    count={snap.workflows.length}
                    onClick={nav.openWorkflowGallery}
                  />
                }
                onSelectDesk={store.workflowDesks.selectDesk}
                onCreateDesk={store.workflowDesks.createDesk}
                onRenameDesk={store.workflowDesks.renameDesk}
                onSetDeskColor={store.workflowDesks.setDeskColor}
                onReorderDesks={store.workflowDesks.reorderDesks}
                onDeleteDesk={store.workflowDesks.deleteDesk}
                onCollapseAllGroups={store.workflowDesks.collapseAllGroups}
                onCreateGroup={store.workflowDesks.createGroup}
                onRenameGroup={store.workflowDesks.renameGroup}
                onSetGroupColor={store.workflowDesks.setGroupColor}
                onMoveGroupToDesk={store.workflowDesks.moveGroupToDesk}
                onDissolveGroup={store.workflowDesks.dissolveGroup}
                onRemoveGroupWithSessions={store.workflowDesks.removeGroupWithItems}
                onToggleGroupCollapsed={store.workflowDesks.toggleGroupCollapsed}
                onMoveUnit={store.workflowDesks.moveUnit}
                onMoveUnitToGroupEnd={store.workflowDesks.moveUnitToGroupEnd}
                onOpenSession={(item) => {
                  nav.navigateTo({ kind: 'workflow', workflowId: item.sessionId })
                  void store.selectWorkflow(item.sessionId)
                }}
                onRemoveSession={(item) => handleCloseWorkflowFromDesk(item.sessionId)}
                onDismissNotice={(item) => store.dismissWorkflowUnread(item.sessionId)}
              />
            }
            workflowWorkbench={
              workflowGalleryOpen ? (
                <WorkflowAssetGalleryPage
                  connected={snap.health.status === 'connected'}
                  workflows={snap.workflows}
                  runsByWorkflowId={snap.runsByWorkflowId}
                  onDeskWorkflowIds={onDeskWorkflowIds}
                  canReturnToCanvas={nav.canBack}
                  returnLabel="返回上一页"
                  loading={snap.workflowsLoading}
                  onBackToCanvas={nav.goBack}
                  onNewWorkflow={nav.startNewWorkflowDraft}
                  onRefresh={() => void store.refreshWorkflows()}
                  onOpenWorkflow={(wid) => {
                    nav.navigateTo({ kind: 'workflow', workflowId: wid })
                    void store.openWorkflowFromLibrary(wid)
                  }}
                  onPinWorkflow={(wid) => store.pinWorkflowToActiveDesk(wid)}
                  onQuickRunWorkflow={async (wid) => {
                    nav.navigateTo({ kind: 'workflow', workflowId: wid })
                    await store.openWorkflowFromLibrary(wid)
                    await store.startWorkflowRun(wid)
                  }}
                  onDeleteWorkflow={handleDeleteWorkflowPermanently}
                />
              ) : (
                <WorkflowWorkbench
                  connected={snap.health.status === 'connected'}
                  active={page === 'workflows' && !workflowGalleryOpen}
                  creatingDraft={creatingWorkflowDraft}
                  libraryCount={snap.workflows.length}
                  workflow={activeWorkflow}
                  plugins={snap.plugins}
                  saving={snap.workflowSaving}
                  validationReport={activeValidationReport}
                  validating={snap.workflowValidating}
                  startingRun={startingActiveRun}
                  runs={activeWorkflowRuns}
                  activeRunId={activeWorkflowRunId}
                  activeRunDetail={activeWorkflowRunDetail}
                  liveOutputByNode={activeWorkflowLiveOutput}
                  unreadRunIds={snap.unreadWorkflowRunIds}
                  cancellingRunId={snap.cancellingRunId}
                  draftNonce={workflowDraftNonce}
                  onNewWorkflow={nav.startNewWorkflowDraft}
                  onOpenLibrary={nav.openWorkflowGallery}
                  onSaveWorkflow={async (input, existingId) => {
                    const saved = existingId
                      ? await store.replaceWorkflow(existingId, input)
                      : await store.createWorkflow(input)
                    if (saved && !existingId) {
                      nav.replaceCurrent({ kind: 'workflow', workflowId: saved.id })
                    }
                    return saved
                  }}
                  onDeleteWorkflow={handleDeleteWorkflowPermanently}
                  onValidateWorkflow={(id) => store.validateWorkflow(id)}
                  onStartRun={(id) => store.startWorkflowRun(id)}
                  onSelectRun={(runId) => {
                    if (activeWorkflow) void store.selectWorkflowRun(activeWorkflow.id, runId)
                  }}
                  onMarkRunRead={(runId) => store.markWorkflowRunRead(runId)}
                  onRefreshRuns={(wfId) => void store.refreshWorkflowRuns(wfId)}
                  onCancelRun={(runId) => void store.cancelWorkflowRun(runId)}
                  onOpenSession={handleOpenWorkflowSession}
                  onCopyText={(text) => void handleCopyText(text)}
                  onNotify={(msg, kind) => toast.show(msg, kind ?? 'info')}
                />
              )
            }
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
                  historyCount={sessionLibraryItems.length}
                  onNewSession={() => store.openNewSessionDialog()}
                  onOpenHistory={openSessionHistory}
                  onOpenConnectionSettings={() => nav.openSettingsAt('connection')}
                  onOpenPluginsSettings={() => nav.openSettingsAt('plugins')}
                />
              ),
            }}
            composer={composerProps}
            settings={{
              value: nav.settingsTab,
              items: SETTINGS_NAV_ITEMS,
              panels: settingsPanels,
              onChange: (tab) => nav.openSettingsAt(tab),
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
            overlays={
              <>
                <ProcessMonitorDialog
                  open={processMonitorOpen}
                  connected={snap.health.status === 'connected'}
                  groups={snap.processGroups}
                  totals={snap.processTotals}
                  loading={snap.processesLoading}
                  error={snap.processesError}
                  stoppingKeys={snap.stoppingProcessKeys}
                  sessionTitlesById={sessionTitlesById}
                  onClose={() => setProcessMonitorOpen(false)}
                  onRefresh={() => void store.refreshProcesses()}
                  onStopPluginHost={(pid) => store.stopPluginHost(pid)}
                  onStopManagedProcess={(pid, procId) => store.stopManagedProcess(pid, procId)}
                  onOpenSession={(sid) => {
                    nav.navigateTo({ kind: 'chat', sessionId: sid })
                    void store.openSessionFromHistory(sid)
                  }}
                />
                <RecordLibraryDialog
                  open={sessionHistoryOpen}
                  kind="session"
                  testId="session-history-dialog"
                  title="会话历史记录"
                  subtitle="服务端保存的全部会话记录；工作桌面仅作为当前标签页索引，关闭桌面标签不会删记录。"
                  searchPlaceholder="搜索会话标题、插件、工作目录…"
                  emptyText="服务端暂无任何会话历史记录。"
                  deleteTitlePrefix="彻底删除会话"
                  deleteDescription="此操作将向调度服务端停止并永久删除该会话及其历史记录，同时从全部工作桌面清理引用，不可恢复。"
                  items={sessionLibraryItems}
                  onClose={() => setSessionHistoryOpen(false)}
                  onRefresh={() => void store.refreshSessions()}
                  onOpenItem={(sid) => {
                    nav.navigateTo({ kind: 'chat', sessionId: sid })
                    void store.openSessionFromHistory(sid)
                  }}
                  onPinToActiveDesk={(sid) => store.pinSessionToActiveDesk(sid)}
                  onDeletePermanently={handleDeleteSessionPermanently}
                />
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
                    const created = await store.createNewSession()
                    if (created) {
                      if (currentNav.kind === 'chat' && !currentNav.sessionId) {
                        nav.replaceCurrent({ kind: 'chat', sessionId: created.record.id })
                      } else {
                        nav.navigateTo({ kind: 'chat', sessionId: created.record.id })
                      }
                    }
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
