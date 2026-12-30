import * as React from 'react'
import { AppBar, Box, ButtonBase, IconButton, Stack, Toolbar, Tooltip, Typography } from '@mui/material'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import MenuIcon from '@mui/icons-material/Menu'
import MenuOpenIcon from '@mui/icons-material/MenuOpen'
import SettingsIcon from '@mui/icons-material/Settings'
import { DEFAULT_SIDEBAR_TOPBAR_HEIGHT } from '../components/SidebarFrame'
import type { SchedulerConnectionStatus } from '../settings/SchedulerConnectionPanel'
import { colorMixVar } from '../theme/deckMuiTheme'

export type DeckTopBarPage = 'chat' | 'workflows' | 'settings'

export type DeckTopBarProps = {
  page: DeckTopBarPage
  title: string
  subtitle?: string
  sidebarOpen?: boolean
  onToggleSidebar?: () => void
  connectionStatus?: SchedulerConnectionStatus
  connectionLabel?: string
  onClickConnection?: () => void
  onOpenSettings?: () => void
  onCloseSettings?: () => void
  extraActions?: React.ReactNode
  windowControls?: React.ReactNode
  onPointerDown?: (event: React.PointerEvent<HTMLElement>) => void
  height?: number
  topbarOpacity?: number
  topbarBlur?: number
}

const CONNECTION_META: Record<SchedulerConnectionStatus, { label: string; dotColor: string; bg: string }> = {
  connected: { label: '已连接', dotColor: 'var(--deck-success)', bg: 'var(--deck-success-soft)' },
  connecting: { label: '连接中', dotColor: 'var(--deck-warning)', bg: 'var(--deck-warning-soft)' },
  disconnected: { label: '未连接', dotColor: 'var(--deck-text-muted)', bg: 'var(--deck-surface-muted)' },
  error: { label: '连接异常', dotColor: 'var(--deck-danger)', bg: 'var(--deck-danger-soft)' },
}

function ConnectionStatusBadge(props: {
  status: SchedulerConnectionStatus
  label?: string
  onClick?: () => void
}) {
  const { status, label, onClick } = props
  const meta = CONNECTION_META[status] || CONNECTION_META.disconnected
  const text = label || meta.label

  const content = (
    <Stack
      direction="row"
      spacing={0.65}
      alignItems="center"
      data-connection-status={status}
      sx={{
        px: 1,
        py: 0.35,
        borderRadius: 999,
        bgcolor: meta.bg,
        color: 'var(--deck-text)',
      }}
    >
      <Box
        component="span"
        sx={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          bgcolor: meta.dotColor,
          flexShrink: 0,
        }}
      />
      <Typography variant="caption" sx={{ fontWeight: 800, lineHeight: 1.2 }} noWrap>
        {text}
      </Typography>
    </Stack>
  )

  if (!onClick) return content
  return (
    <Tooltip title="查看调度服务端连接设置">
      <ButtonBase
        aria-label={`调度连接状态：${text}`}
        onClick={onClick}
        sx={{ borderRadius: 999 }}
      >
        {content}
      </ButtonBase>
    </Tooltip>
  )
}

function DeckTopBarLeft(props: {
  page: DeckTopBarPage
  title: string
  subtitle?: string
  sidebarOpen: boolean
  onToggleSidebar?: () => void
  onCloseSettings?: () => void
}) {
  const { page, title, subtitle, sidebarOpen, onToggleSidebar, onCloseSettings } = props
  if (page === 'settings') {
    return (
      <>
        {onCloseSettings ? (
          <Tooltip title="返回对话">
            <IconButton size="small" aria-label="返回对话" onClick={onCloseSettings}>
              <ChevronLeftIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : null}
        <Typography variant="subtitle2" sx={{ fontWeight: 900 }} noWrap>
          {title || '设置'}
        </Typography>
      </>
    )
  }

  const sidebarLabel = sidebarOpen ? '收起侧边栏' : '展开侧边栏'
  return (
    <>
      {onToggleSidebar ? (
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
      ) : null}
      <Stack direction="row" spacing={0.75} alignItems="baseline" sx={{ minWidth: 0 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 900 }} noWrap>
          {title || 'agent-deck'}
        </Typography>
        {subtitle ? (
          <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }} noWrap>
            {subtitle}
          </Typography>
        ) : null}
      </Stack>
    </>
  )
}

// agent-deck 顶栏：展示当前页面/会话标题、侧边栏切换、设置入口、调度连接徽章与独立窗口控制槽。
export function DeckTopBar(props: DeckTopBarProps) {
  const {
    page,
    title,
    subtitle,
    sidebarOpen = true,
    onToggleSidebar,
    connectionStatus,
    connectionLabel,
    onClickConnection,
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
          title={title}
          subtitle={subtitle}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={onToggleSidebar}
          onCloseSettings={onCloseSettings}
        />

        <Box sx={{ flex: 1, minWidth: 8 }} />

        {connectionStatus ? (
          <ConnectionStatusBadge
            status={connectionStatus}
            label={connectionLabel}
            onClick={onClickConnection}
          />
        ) : null}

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
