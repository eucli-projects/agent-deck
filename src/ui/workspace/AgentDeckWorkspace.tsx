import * as React from 'react'
import { Box, GlobalStyles } from '@mui/material'
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import ChatBubbleOutlineRoundedIcon from '@mui/icons-material/ChatBubbleOutlineRounded'
import { ChatMessageList, type ChatMessageListProps } from '../chat/ChatMessageList'
import { DEFAULT_SIDEBAR_TOPBAR_HEIGHT, SidebarFrame } from '../components/SidebarFrame'
import { SidebarTabsHeader, type SidebarTabItem } from '../components/SidebarTabsHeader'
import { ChatComposer, type ChatComposerProps } from '../composer/ChatComposer'
import { DeskSidebarPanel, type DeskSidebarPanelProps } from '../desk/DeskSidebarPanel'
import { ConfirmDialog, type ConfirmDialogProps } from '../dialogs/ConfirmDialog'
import { ImageDialog, type ImageDialogProps } from '../dialogs/ImageDialog'
import { MermaidDialog, type MermaidDialogProps } from '../dialogs/MermaidDialog'
import { SettingsPageLayout, type SettingsPageLayoutProps } from '../settings/SettingsPageLayout'
import { createDeckRenderGlobalStyles } from '../theme/deckRenderStyles'
import { DeckTopBar, type DeckTopBarPage, type DeckTopBarProps } from './DeckTopBar'

const DEFAULT_SIDEBAR_WIDTH = 272
const FLOATING_COMPOSER_BOTTOM_GAP = 16
const FLOATING_COMPOSER_FALLBACK_HEIGHT = 160
const FLOATING_COMPOSER_LIST_CLEARANCE = 32
const FLOATING_COMPOSER_BACK_TO_BOTTOM_CLEARANCE = 28

function useMeasuredElementHeight(active: boolean) {
  const nodeRef = React.useRef<HTMLDivElement | null>(null)
  const [height, setHeight] = React.useState(0)

  React.useLayoutEffect(() => {
    if (!active) {
      setHeight(0)
      return
    }
    const el = nodeRef.current
    if (!el) return
    const sync = () => {
      const next = Math.round(el.getBoundingClientRect().height)
      if (next > 0) setHeight((prev) => (prev === next ? prev : next))
    }
    sync()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [active])

  return { nodeRef, height }
}

export type WorkspaceMainMode = 'chat' | 'workflows'

const MAIN_SIDEBAR_TABS: readonly SidebarTabItem<WorkspaceMainMode>[] = [
  { value: 'chat', label: '会话', icon: ChatBubbleOutlineRoundedIcon },
  { value: 'workflows', label: '调度任务', icon: AccountTreeOutlinedIcon },
]

export type AgentDeckWorkspaceProps<TSettingsTab extends string = string> = {
  page: DeckTopBarPage
  mainMode?: WorkspaceMainMode
  sidebarTab?: WorkspaceMainMode
  onChangeSidebarTab?: (tab: WorkspaceMainMode) => void
  onChangeMainMode?: (mode: WorkspaceMainMode) => void
  topBar: Omit<DeckTopBarProps, 'page' | 'height' | 'topbarOpacity' | 'topbarBlur'>
  topbarHeight?: number
  topbarOpacity?: number
  topbarBlur?: number
  transparentBackground?: boolean
  includeRenderStyles?: boolean
  sidebarOpen?: boolean
  sidebarWidth?: number
  sidebarResizing?: boolean
  onSidebarSplitterPointerDown?: (event: React.PointerEvent) => void
  sidebarHeader?: React.ReactNode
  sidebar?: DeskSidebarPanelProps | null
  workflowSidebarHeader?: React.ReactNode
  workflowSidebar?: React.ReactNode
  workflowWorkbench?: React.ReactNode
  chatList: ChatMessageListProps
  composer?: ChatComposerProps | null
  settings?: Omit<SettingsPageLayoutProps<TSettingsTab>, 'topbarHeight' | 'transparentBackground'> | null
  imageDialog?: ImageDialogProps | null
  mermaidDialog?: MermaidDialogProps | null
  confirmDialog?: ConfirmDialogProps | null
  /** 附加浮层槽（如插件商店弹窗、全局连接提示条）。 */
  overlays?: React.ReactNode
}

function resolveChatClearances(args: {
  chatList: ChatMessageListProps
  topbarHeight: number
  hasComposer: boolean
  measuredComposerHeight: number
}): {
  effectiveComposerHeight: number
  listTopPaddingPx: number
  listBottomPaddingPx: number
  backToBottomOffsetPx: number
} {
  const { chatList, topbarHeight, hasComposer, measuredComposerHeight } = args
  const effectiveComposerHeight = hasComposer
    ? measuredComposerHeight > 0
      ? measuredComposerHeight
      : FLOATING_COMPOSER_FALLBACK_HEIGHT
    : 0
  return {
    effectiveComposerHeight,
    listTopPaddingPx: chatList.topPaddingPx ?? topbarHeight + 16,
    listBottomPaddingPx:
      chatList.bottomPaddingPx ??
      (hasComposer ? effectiveComposerHeight + FLOATING_COMPOSER_LIST_CLEARANCE : 24),
    backToBottomOffsetPx:
      chatList.backToBottomOffsetPx ??
      (hasComposer ? effectiveComposerHeight + FLOATING_COMPOSER_BACK_TO_BOTTOM_CLEARANCE : 12),
  }
}

function WorkspaceSidebarSlot(props: {
  sidebarTab: WorkspaceMainMode
  onChangeSidebarTab?: (tab: WorkspaceMainMode) => void
  sidebar: DeskSidebarPanelProps | null
  workflowSidebar?: React.ReactNode
  sidebarOpen: boolean
  sidebarWidth: number
  sidebarResizing: boolean
  onSidebarSplitterPointerDown?: (event: React.PointerEvent) => void
  sidebarHeader?: React.ReactNode
  workflowSidebarHeader?: React.ReactNode
  topbarHeight: number
  topbarOpacity: number
  topbarBlur: number
}) {
  const {
    sidebarTab,
    onChangeSidebarTab,
    sidebar,
    workflowSidebar,
    sidebarOpen,
    sidebarWidth,
    sidebarResizing,
    onSidebarSplitterPointerDown,
    sidebarHeader,
    workflowSidebarHeader,
    topbarHeight,
    topbarOpacity,
    topbarBlur,
  } = props
  if (!sidebarOpen || (!sidebar && !workflowSidebar)) return null
  const isWorkflowSidebar = sidebarTab === 'workflows' && Boolean(workflowSidebar)
  const showSidebarTabs = Boolean(onChangeSidebarTab && workflowSidebar)
  const header = (
    <>
      {showSidebarTabs ? (
        <Box sx={{ px: 1, pt: 1, pb: 0.25, flexShrink: 0 }} data-testid="workspace-mode-tabs">
          <SidebarTabsHeader
            ariaLabel="工作桌面标签栏切换"
            tabs={MAIN_SIDEBAR_TABS}
            value={sidebarTab}
            onChange={onChangeSidebarTab!}
            variant="pill"
          />
        </Box>
      ) : null}
      {isWorkflowSidebar ? workflowSidebarHeader : sidebarHeader}
    </>
  )
  return (
    <SidebarFrame
      sidebarId="left"
      ariaLabel={isWorkflowSidebar ? '调度任务工作桌面' : '会话工作桌面'}
      side="left"
      width={sidebarWidth}
      resizing={sidebarResizing}
      onSplitterPointerDown={onSidebarSplitterPointerDown}
      topbarHeight={topbarHeight}
      topbarOpacity={topbarOpacity}
      topbarBlur={topbarBlur}
      header={header}
    >
      {isWorkflowSidebar ? workflowSidebar : sidebar ? <DeskSidebarPanel {...sidebar} /> : null}
    </SidebarFrame>
  )
}

function WorkspaceChatPane(props: {
  hidden: boolean
  mainMode: WorkspaceMainMode
  sidebarTab: WorkspaceMainMode
  onChangeSidebarTab?: (tab: WorkspaceMainMode) => void
  sidebar: DeskSidebarPanelProps | null
  workflowSidebar?: React.ReactNode
  workflowWorkbench?: React.ReactNode
  sidebarOpen: boolean
  sidebarWidth: number
  sidebarResizing: boolean
  onSidebarSplitterPointerDown?: (event: React.PointerEvent) => void
  sidebarHeader?: React.ReactNode
  workflowSidebarHeader?: React.ReactNode
  topbarHeight: number
  topbarOpacity: number
  topbarBlur: number
  chatList: ChatMessageListProps
  composer: ChatComposerProps | null
}) {
  const { hidden, mainMode, sidebarTab, workflowWorkbench, topbarHeight, chatList, composer } = props
  const isWorkflowMain = mainMode === 'workflows' && Boolean(workflowWorkbench)
  const hasComposer = Boolean(composer) && !isWorkflowMain
  const { nodeRef: composerHostRef, height: measuredComposerHeight } = useMeasuredElementHeight(hasComposer)
  const {
    effectiveComposerHeight,
    listTopPaddingPx,
    listBottomPaddingPx,
    backToBottomOffsetPx,
  } = resolveChatClearances({ chatList, topbarHeight, hasComposer, measuredComposerHeight })

  React.useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    if (hidden || !hasComposer) {
      document.documentElement.style.removeProperty('--deck-toast-bottom')
      return
    }
    document.documentElement.style.setProperty(
      '--deck-toast-bottom',
      `${effectiveComposerHeight + FLOATING_COMPOSER_LIST_CLEARANCE}px`,
    )
    return () => {
      document.documentElement.style.removeProperty('--deck-toast-bottom')
    }
  }, [hidden, hasComposer, effectiveComposerHeight])

  return (
    <Box
      data-workspace-view="chat"
      aria-hidden={hidden ? true : undefined}
      sx={{
        position: 'relative',
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: 'flex',
        visibility: hidden ? 'hidden' : 'visible',
        pointerEvents: hidden ? 'none' : 'auto',
      }}
    >
      <WorkspaceSidebarSlot
        sidebarTab={sidebarTab}
        onChangeSidebarTab={props.onChangeSidebarTab}
        sidebar={props.sidebar}
        workflowSidebar={props.workflowSidebar}
        sidebarOpen={props.sidebarOpen}
        sidebarWidth={props.sidebarWidth}
        sidebarResizing={props.sidebarResizing}
        onSidebarSplitterPointerDown={props.onSidebarSplitterPointerDown}
        sidebarHeader={props.sidebarHeader}
        workflowSidebarHeader={props.workflowSidebarHeader}
        topbarHeight={topbarHeight}
        topbarOpacity={props.topbarOpacity}
        topbarBlur={props.topbarBlur}
      />

      <Box
        sx={{
          position: 'relative',
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <Box
          component="main"
          data-area="chat-main"
          aria-hidden={isWorkflowMain ? true : undefined}
          sx={{
            position: 'relative',
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            display: isWorkflowMain ? 'none' : 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <ChatMessageList
            {...chatList}
            topPaddingPx={listTopPaddingPx}
            bottomPaddingPx={listBottomPaddingPx}
            backToBottomOffsetPx={backToBottomOffsetPx}
          />
          {composer ? (
            <Box
              data-area="floating-composer-layer"
              sx={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: `${FLOATING_COMPOSER_BOTTOM_GAP}px`,
                zIndex: 12,
                pointerEvents: 'none',
                px: { xs: 1.5, sm: 2.5 },
              }}
            >
              <Box
                ref={composerHostRef}
                sx={{
                  width: '100%',
                  maxWidth: 960,
                  mx: 'auto',
                  pointerEvents: 'auto',
                }}
              >
                <ChatComposer {...composer} />
              </Box>
            </Box>
          ) : null}
        </Box>

        {workflowWorkbench ? (
          <Box
            data-area="workflow-main-host"
            aria-hidden={isWorkflowMain ? undefined : true}
            sx={{
              position: 'relative',
              flex: 1,
              minWidth: 0,
              minHeight: 0,
              display: isWorkflowMain ? 'flex' : 'none',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            {workflowWorkbench}
          </Box>
        ) : null}
      </Box>
    </Box>
  )
}

function WorkspaceSettingsPane<TSettingsTab extends string>(props: {
  visible: boolean
  settings: Omit<SettingsPageLayoutProps<TSettingsTab>, 'topbarHeight' | 'transparentBackground'>
  topbarHeight: number
  transparentBackground: boolean
}) {
  const { visible, settings, topbarHeight, transparentBackground } = props
  return (
    <Box
      data-workspace-view="settings"
      aria-hidden={visible ? undefined : true}
      sx={{
        position: 'absolute',
        inset: 0,
        zIndex: 5,
        display: 'flex',
        flexDirection: 'column',
        visibility: visible ? 'visible' : 'hidden',
        pointerEvents: visible ? 'auto' : 'none',
      }}
    >
      <SettingsPageLayout
        {...settings}
        topbarHeight={topbarHeight}
        transparentBackground={transparentBackground}
      />
    </Box>
  )
}

function WorkspaceDialogs(props: {
  imageDialog: ImageDialogProps | null
  mermaidDialog: MermaidDialogProps | null
  confirmDialog: ConfirmDialogProps | null
  overlays?: React.ReactNode
}) {
  return (
    <>
      {props.imageDialog ? <ImageDialog {...props.imageDialog} /> : null}
      {props.mermaidDialog ? <MermaidDialog {...props.mermaidDialog} /> : null}
      {props.confirmDialog ? <ConfirmDialog {...props.confirmDialog} /> : null}
      {props.overlays}
    </>
  )
}

const WORKSPACE_DEFAULTS = {
  topbarHeight: DEFAULT_SIDEBAR_TOPBAR_HEIGHT,
  topbarOpacity: 100,
  topbarBlur: 0,
  transparentBackground: false,
  includeRenderStyles: true,
  sidebarOpen: true,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  sidebarResizing: false,
  sidebar: null as DeskSidebarPanelProps | null,
  composer: null as ChatComposerProps | null,
  imageDialog: null as ImageDialogProps | null,
  mermaidDialog: null as MermaidDialogProps | null,
  confirmDialog: null as ConfirmDialogProps | null,
}

// agent-deck 可组合主视窗装配骨架：纯 props 聚合顶栏、多桌面侧边栏、消息流、多模态输入栏、设置页与通用弹窗。
export function AgentDeckWorkspace<TSettingsTab extends string = string>(
  props: AgentDeckWorkspaceProps<TSettingsTab>,
) {
  const opts = { ...WORKSPACE_DEFAULTS, ...props }
  const renderGlobalStyles = React.useMemo(
    () => (opts.includeRenderStyles ? createDeckRenderGlobalStyles() : null),
    [opts.includeRenderStyles],
  )
  const isSettings = opts.page === 'settings'

  return (
    <Box
      data-area="agent-deck-workspace"
      data-workspace-page={opts.page}
      sx={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minWidth: 0,
        minHeight: 0,
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        color: 'var(--deck-text)',
        bgcolor: opts.transparentBackground ? 'transparent' : 'var(--deck-canvas)',
      }}
    >
      {renderGlobalStyles ? <GlobalStyles styles={renderGlobalStyles} /> : null}

      <DeckTopBar
        {...opts.topBar}
        page={opts.page}
        sidebarOpen={opts.sidebarOpen}
        height={opts.topbarHeight}
        topbarOpacity={opts.topbarOpacity}
        topbarBlur={opts.topbarBlur}
      />

      <WorkspaceChatPane
        hidden={isSettings}
        mainMode={opts.mainMode ?? (opts.page === 'workflows' ? 'workflows' : 'chat')}
        sidebarTab={opts.sidebarTab ?? opts.mainMode ?? (opts.page === 'workflows' ? 'workflows' : 'chat')}
        onChangeSidebarTab={opts.onChangeSidebarTab ?? opts.onChangeMainMode}
        sidebar={opts.sidebar}
        workflowSidebar={opts.workflowSidebar}
        workflowWorkbench={opts.workflowWorkbench}
        sidebarOpen={opts.sidebarOpen}
        sidebarWidth={opts.sidebarWidth}
        sidebarResizing={opts.sidebarResizing}
        onSidebarSplitterPointerDown={opts.onSidebarSplitterPointerDown}
        sidebarHeader={opts.sidebarHeader}
        workflowSidebarHeader={opts.workflowSidebarHeader}
        topbarHeight={opts.topbarHeight}
        topbarOpacity={opts.topbarOpacity}
        topbarBlur={opts.topbarBlur}
        chatList={opts.chatList}
        composer={opts.composer}
      />

      {opts.settings ? (
        <WorkspaceSettingsPane
          visible={isSettings}
          settings={opts.settings}
          topbarHeight={opts.topbarHeight}
          transparentBackground={opts.transparentBackground}
        />
      ) : null}

      <WorkspaceDialogs
        imageDialog={opts.imageDialog}
        mermaidDialog={opts.mermaidDialog}
        confirmDialog={opts.confirmDialog}
        overlays={opts.overlays}
      />
    </Box>
  )
}
