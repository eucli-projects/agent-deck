import * as React from 'react'
import { AppBar, Box, IconButton, Toolbar, Tooltip } from '@mui/material'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import MenuIcon from '@mui/icons-material/Menu'
import MenuOpenIcon from '@mui/icons-material/MenuOpen'
import SettingsIcon from '@mui/icons-material/Settings'
import { DEFAULT_SIDEBAR_TOPBAR_HEIGHT } from '../components/SidebarFrame'
import { colorMixVar } from '../theme/deckMuiTheme'

export type DeckTopBarPage = 'chat' | 'workflows' | 'settings'

export type DeckTopBarProps = {
  page: DeckTopBarPage
  sidebarOpen?: boolean
  onToggleSidebar?: () => void
  onOpenSettings?: () => void
  onCloseSettings?: () => void
  extraActions?: React.ReactNode
  windowControls?: React.ReactNode
  onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void
  height?: number
  topbarOpacity?: number
  topbarBlur?: number
}

function DeckTopBarLeft(props: {
  page: DeckTopBarPage
  sidebarOpen: boolean
  onToggleSidebar?: () => void
  onCloseSettings?: () => void
}) {
  const { page, sidebarOpen, onToggleSidebar, onCloseSettings } = props
  if (page === 'settings') {
    return onCloseSettings ? (
      <Tooltip title="退出设置">
        <IconButton size="small" aria-label="返回对话" onClick={onCloseSettings}>
          <ChevronLeftIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    ) : null
  }

  const sidebarLabel = sidebarOpen ? '收起侧边栏' : '展开侧边栏'
  return onToggleSidebar ? (
    <Tooltip title={sidebarLabel}>
      <IconButton
        size="small"
        aria-label={sidebarLabel}
        aria-pressed={sidebarOpen}
        onClick={onToggleSidebar}
      >
        {sidebarOpen ? <MenuOpenIcon fontSize="small" /> : <MenuIcon fontSize="small" />}
      </IconButton>
    </Tooltip>
  ) : null
}

// agent-deck 顶栏：仅保留左侧导航图标按钮、空白拖拽区、右侧全局导航与资产/进程入口、设置按钮与独立窗口控制槽。
export function DeckTopBar(props: DeckTopBarProps) {
  const {
    page,
    sidebarOpen = true,
    onToggleSidebar,
    onOpenSettings,
    onCloseSettings,
    extraActions,
    windowControls,
    onPointerDown,
    height = DEFAULT_SIDEBAR_TOPBAR_HEIGHT,
    topbarOpacity = 100,
    topbarBlur = 0,
  } = props

  const backdrop = topbarBlur > 0 ? `blur(${topbarBlur}px)` : 'none'

  return (
    <AppBar
      position="absolute"
      elevation={0}
      data-area="deck-topbar"
      sx={{
        top: 0,
        left: 0,
        right: 0,
        zIndex: 10,
        bgcolor: colorMixVar('--deck-topbar-bg', topbarOpacity),
        color: 'var(--deck-text)',
        borderBottom: 'none',
        backdropFilter: backdrop,
        WebkitBackdropFilter: backdrop,
      }}
    >
      <Toolbar
        variant="dense"
        onPointerDown={onPointerDown}
        sx={{
          gap: 0.75,
          minHeight: height,
          height,
          px: 1,
          '&.MuiToolbar-root': { minHeight: height },
        }}
      >
        <DeckTopBarLeft
          page={page}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={onToggleSidebar}
          onCloseSettings={onCloseSettings}
        />

        <Box sx={{ flex: 1, minWidth: 8 }} />

        {extraActions}

        {page !== 'settings' && onOpenSettings ? (
          <Tooltip title="打开设置">
            <IconButton size="small" aria-label="打开设置" onClick={onOpenSettings}>
              <SettingsIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : null}

        {windowControls}
      </Toolbar>
    </AppBar>
  )
}
