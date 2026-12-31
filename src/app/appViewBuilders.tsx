// AgentDeckApp 纯视图派生与面板/输入区属性装配辅助函数：
// 与主装配组件职责解耦，保持主入口紧凑清晰且全部函数低复杂度、无副作用。

import CableIcon from '@mui/icons-material/Cable'
import ExtensionOutlinedIcon from '@mui/icons-material/ExtensionOutlined'
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined'
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined'
import VpnKeyOutlinedIcon from '@mui/icons-material/VpnKeyOutlined'
import WallpaperOutlinedIcon from '@mui/icons-material/WallpaperOutlined'
import { OverviewSettingsPanel } from './OverviewSettingsPanel'
import type { WindowControlActions } from './WindowControls'
import { SessionComposerToolbarStart, SessionComposerTopSlot } from './WorkspaceChrome'
import type { DeckStore, DeckStoreSnapshot } from '../scheduler/deckStore'
import { isSessionRunning, isSessionTerminal, type SessionTimelineState } from '../scheduler/eventReducer'
import {
  deriveSessionTitle,
  formatSessionStateLabel,
  mapSessionToDeskView,
  mapWorkflowToDeskView,
} from '../scheduler/mappers'
import type { PluginSummary, WorkflowDefinition } from '../scheduler/types'
import {
  ColorThemeSettings,
  type ColorThemeDraft,
  type ColorThemeSettingsModel,
} from '../theme'
import type {
  BackendPhase,
  DataDirStatus,
  DirectClient,
  DisplayOverrideEntry,
  FwLaunchInfo,
} from '../types'
import type { ChatComposerProps } from '../ui/composer/ChatComposer'
import {
  deskAllSessionIds,
  higherPriorityNoticeDot,
  resolveDeskRows,
  type DeskNoticeDotKind,
  type DeskRowView,
  type DeskSessionView,
  type DeskSpaceSummary,
} from '../ui/desk'
import { ApiKeysPanel } from '../ui/settings/ApiKeysPanel'
import { InstalledPluginsPanel } from '../ui/settings/InstalledPluginsPanel'
import type { InstalledPluginView } from '../ui/settings/pluginTypes'
import { SchedulerConnectionPanel } from '../ui/settings/SchedulerConnectionPanel'
import type { SettingsNavItem, SettingsPanelEntry } from '../ui/settings/SettingsPageLayout'
import type { DeckTopBarPage } from '../ui/workspace/DeckTopBar'
import { WallpaperSettings, type WallpaperSettingsModel } from '../wallpaper'

export type DeckSettingsTab = 'connection' | 'keys' | 'plugins' | 'theme' | 'wallpaper' | 'overview'

export const SETTINGS_NAV_ITEMS: readonly SettingsNavItem<DeckSettingsTab>[] = [
  { value: 'connection', label: '调度连接', icon: <CableIcon fontSize="small" /> },
  { value: 'keys', label: '密钥管理', icon: <VpnKeyOutlinedIcon fontSize="small" /> },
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

export async function copyPngDataUrlToClipboard(pngDataUrl: string): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    throw new Error('当前运行环境不支持写入图像剪贴板')
  }
  const response = await fetch(pngDataUrl)
  const blob = await response.blob()
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
}

function deriveSpaceViewsFromMap(
  spaces: readonly DeckStoreSnapshot['desks']['spaces']['desks'][number][],
  activeDeskId: string,
  viewMap: ReadonlyMap<string, DeskSessionView>,
): { desks: DeskSpaceSummary[]; rows: DeskRowView[] } {
  const desks: DeskSpaceSummary[] = spaces.map((space) => {
    const ids = deskAllSessionIds(space)
    let noticeDot: DeskNoticeDotKind | '' = ''
    let count = 0
    for (const id of ids) {
      const view = viewMap.get(id)
      if (!view) continue
      count += 1
      noticeDot = higherPriorityNoticeDot(noticeDot, view.noticeDot || '')
    }
    return { id: space.id, name: space.name, color: space.color, itemCount: count, noticeDot }
  })
  const activeSpace = spaces.find((d) => d.id === activeDeskId) ?? spaces[0]
  const rows = activeSpace ? resolveDeskRows(activeSpace, viewMap) : []
  return { desks, rows }
}

export function deriveDeskViews(snap: DeckStoreSnapshot): {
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
  return deriveSpaceViewsFromMap(snap.desks.spaces.desks, snap.desks.activeDeskId, sessionViewMap)
}

export function deriveWorkflowDeskViews(snap: DeckStoreSnapshot): {
  desks: DeskSpaceSummary[]
  rows: DeskRowView[]
} {
  const workflowViewMap = new Map<string, DeskSessionView>()
  for (const wf of snap.workflows) {
    const wfRuns = snap.runsByWorkflowId[wf.id] ?? []
    const hasUnread = wfRuns.some((r) => snap.unreadWorkflowRunIds.has(r.id))
    workflowViewMap.set(wf.id, mapWorkflowToDeskView(wf, wfRuns[0], hasUnread))
  }
  return deriveSpaceViewsFromMap(
    snap.desks.workflowSpaces.spaces.desks,
    snap.desks.workflowSpaces.activeDeskId,
    workflowViewMap,
  )
}

export function isInteractiveTopbarTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest('button, a, input, textarea, select, [role="button"], [data-window-controls="true"]'),
  )
}

export function sanitizeSettingsNavOrder(order: readonly string[]): DeckSettingsTab[] {
  const valid = new Set<DeckSettingsTab>(['connection', 'keys', 'plugins', 'theme', 'wallpaper', 'overview'])
  return order.filter((item): item is DeckSettingsTab => valid.has(item as DeckSettingsTab))
}

export function syncDataForSettingsTab(
  store: DeckStore,
  tab: DeckSettingsTab,
  status: DeckStoreSnapshot['health']['status'],
): void {
  if (status !== 'connected') return
  if (tab === 'plugins') void store.refreshPlugins({ silent: true })
  if (tab === 'keys') void store.refreshKeys({ silent: true })
}

export function resolveTopBarMeta(args: {
  page: DeckTopBarPage
  activeSession: SessionTimelineState | null
  activePlugin: PluginSummary | null
  activeWorkflow: WorkflowDefinition | null
  workflowGalleryOpen?: boolean
  workflowTotalCount?: number
}): { title: string; subtitle?: string } {
  if (args.page === 'settings') return { title: '设置' }
  if (args.page === 'workflows') {
    if (args.workflowGalleryOpen) {
      return {
        title: '任务资产库',
        subtitle: `共 ${args.workflowTotalCount ?? 0} 个调度工作流资产`,
      }
    }
    if (!args.activeWorkflow) return { title: '调度任务' }
    return {
      title: args.activeWorkflow.name,
      subtitle: `调度工作流 · ${args.activeWorkflow.nodes.length} 个节点`,
    }
  }
  if (!args.activeSession) return { title: 'agent-deck' }
  return {
    title: deriveSessionTitle(args.activeSession),
    subtitle: `${args.activePlugin?.name || args.activeSession.record.plugin_id} · ${formatSessionStateLabel(args.activeSession.snapshot.state)}`,
  }
}

export function buildComposerProps(args: {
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
  const canAutoResume =
    activeSession.snapshot.state === 'stopped' && (activePlugin?.capabilities.resume ?? true)
  const composerDisabled = (terminal && !canAutoResume) || snap.health.status !== 'connected'
  return {
    value: snap.draftBySessionId[sid] ?? '',
    onChange: (next) => store.setComposerDraft(sid, next),
    onSend: () => void store.sendMessage(sid),
    onStop: () => void store.cancelActiveTurn(sid),
    running,
    canInterject: activePlugin?.capabilities.steering ?? true,
    disabled: composerDisabled,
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
    topSlot: <SessionComposerTopSlot timeline={activeSession} plugin={activePlugin} />,
    toolbarStart: (
      <SessionComposerToolbarStart
        timeline={activeSession}
        plugin={activePlugin}
        controlsDisabled={composerDisabled}
        updating={snap.updatingSessionIds.has(sid)}
        onUpdateSession={(patch) => store.updateSessionConfig(sid, patch)}
      />
    ),
  }
}

export function buildSettingsPanels(args: {
  props: AgentDeckAppProps
  snap: DeckStoreSnapshot
  installedPluginViews: readonly InstalledPluginView[]
  activeOverrides: readonly DisplayOverrideEntry[]
  canPickDataDir: boolean
  triggerZipImport: () => void
  onCopyText: (text: string) => Promise<boolean>
}): SettingsPanelEntry<DeckSettingsTab>[] {
  const {
    props,
    snap,
    installedPluginViews,
    activeOverrides,
    canPickDataDir,
    triggerZipImport,
    onCopyText,
  } = args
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
      value: 'keys',
      content: (
        <ApiKeysPanel
          connected={snap.health.status === 'connected'}
          keys={snap.apiKeys}
          plugins={snap.plugins}
          loading={snap.apiKeysLoading}
          creating={snap.apiKeyCreating}
          revokingKeyId={snap.revokingKeyId}
          error={snap.apiKeysError}
          latestCreatedKey={snap.latestCreatedKey}
          onRefresh={() => store.refreshKeys()}
          onCreateKey={(params) => store.createKey(params)}
          onRevokeKey={(id) => store.revokeKey(id)}
          onDismissCreatedKey={store.dismissCreatedKeySecret}
          onCopyText={(text) => onCopyText(text)}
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

function deriveActiveWorkflowSelection(snap: DeckStoreSnapshot) {
  const activeWorkflow = snap.selectedWorkflowId
    ? (snap.workflows.find((w) => w.id === snap.selectedWorkflowId) ?? null)
    : null
  if (!activeWorkflow) {
    return {
      activeWorkflow: null,
      activeWorkflowRuns: [],
      activeWorkflowRunId: '',
      activeWorkflowRunDetail: null,
      activeWorkflowLiveOutput: {},
      activeValidationReport: null,
      startingActiveRun: false,
    }
  }
  const activeWorkflowRunId = snap.activeRunIdByWorkflowId[activeWorkflow.id] ?? ''
  return {
    activeWorkflow,
    activeWorkflowRuns: snap.runsByWorkflowId[activeWorkflow.id] ?? [],
    activeWorkflowRunId,
    activeWorkflowRunDetail: activeWorkflowRunId ? (snap.runDetailsById[activeWorkflowRunId] ?? null) : null,
    activeWorkflowLiveOutput: activeWorkflowRunId ? (snap.liveNodeOutputByRunId[activeWorkflowRunId] ?? {}) : {},
    activeValidationReport: snap.validationByWorkflowId[activeWorkflow.id] ?? null,
    startingActiveRun: snap.startingRunWorkflowId === activeWorkflow.id,
  }
}

export function deriveActiveSelections(snap: DeckStoreSnapshot) {
  const activeSession = snap.activeSessionId ? (snap.sessionsById[snap.activeSessionId] ?? null) : null
  const activePlugin = activeSession
    ? (snap.plugins.find((p) => p.id === activeSession.record.plugin_id) ?? null)
    : null
  return {
    activeSession,
    activePlugin,
    ...deriveActiveWorkflowSelection(snap),
  }
}
