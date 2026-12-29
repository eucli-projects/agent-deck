import * as React from 'react'
import { Box, GlobalStyles } from '@mui/material'
import { ChatMessageList, type ChatMessageListProps } from '../chat/ChatMessageList'
import { DEFAULT_SIDEBAR_TOPBAR_HEIGHT, SidebarFrame } from '../components/SidebarFrame'
import { ChatComposer, type ChatComposerProps } from '../composer/ChatComposer'
import { DeskSidebarPanel, type DeskSidebarPanelProps } from '../desk/DeskSidebarPanel'
import { ConfirmDialog, type ConfirmDialogProps } from '../dialogs/ConfirmDialog'
import { ImageDialog, type ImageDialogProps } from '../dialogs/ImageDialog'
import { MermaidDialog, type MermaidDialogProps } from '../dialogs/MermaidDialog'
import { SettingsPageLayout, type SettingsPageLayoutProps } from '../settings/SettingsPageLayout'
import { createDeckRenderGlobalStyles } from '../theme/deckRenderStyles'
import { DeckTopBar, type DeckTopBarPage, type DeckTopBarProps } from './DeckTopBar'

const DEFAULT_SIDEBAR_WIDTH = 272

export type AgentDeckWorkspaceProps<TSettingsTab extends string = string> = {
  page: DeckTopBarPage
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
  chatList: ChatMessageListProps
  composer?: ChatComposerProps | null
  settings?: Omit<SettingsPageLayoutProps<TSettingsTab>, 'topbarHeight' | 'transparentBackground'> | null
  imageDialog?: ImageDialogProps | null
  mermaidDialog?: MermaidDialogProps | null
  confirmDialog?: ConfirmDialogProps | null
  /** 附加浮层槽（如插件商店弹窗、全局连接提示条）。 */
  overlays?: React.ReactNode
}

function WorkspaceChatPane(props: {
  hidden: boolean
  sidebar: DeskSidebarPanelProps | null
  sidebarOpen: boolean
  sidebarWidth: number
  sidebarResizing: boolean
  onSidebarSplitterPointerDown?: (event: React.PointerEvent) => void
  sidebarHeader?: React.ReactNode
  topbarHeight: number
  topbarOpacity: number
  topbarBlur: number
  chatList: ChatMessageListProps
  composer: ChatComposerProps | null
}) {
  const {
    hidden,
    sidebar,
    sidebarOpen,
    sidebarWidth,
    sidebarResizing,
    onSidebarSplitterPointerDown,
    sidebarHeader,
    topbarHeight,
    topbarOpacity,
    topbarBlur,
    chatList,
    composer,
  } = props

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
      {sidebar && sidebarOpen ? (
        <SidebarFrame
          sidebarId="left"
          ariaLabel="会话工作桌面"
          side="left"
          width={sidebarWidth}
          resizing={sidebarResizing}
          onSplitterPointerDown={onSidebarSplitterPointerDown}
          topbarHeight={topbarHeight}
          topbarOpacity={topbarOpacity}
          topbarBlur={topbarBlur}
          header={sidebarHeader}
        >
          <DeskSidebarPanel {...sidebar} />
        </SidebarFrame>
      ) : null}

      <Box
        component="main"
        data-area="chat-main"
        sx={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          pt: `${topbarHeight}px`,
        }}
      >
        <ChatMessageList {...chatList} />
        {composer ? (
          <Box
            sx={{
              flexShrink: 0,
              width: '100%',
              maxWidth: 960,
              mx: 'auto',
              px: { xs: 1.5, sm: 2.5 },
              pb: 2,
              pt: 0.75,
            }}
          >
            <ChatComposer {...composer} />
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
        sidebar={opts.sidebar}
        sidebarOpen={opts.sidebarOpen}
        sidebarWidth={opts.sidebarWidth}
        sidebarResizing={opts.sidebarResizing}
        onSidebarSplitterPointerDown={opts.onSidebarSplitterPointerDown}
        sidebarHeader={opts.sidebarHeader}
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
