// 主工作区插槽视图：侧边栏新建会话栏、空态欢迎页、已停止会话恢复横幅与输入框元信息条。

import { Box, Button, ButtonBase, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded'
import CableIcon from '@mui/icons-material/Cable'
import GridViewRoundedIcon from '@mui/icons-material/GridViewRounded'
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded'
import MemoryRoundedIcon from '@mui/icons-material/MemoryRounded'
import RefreshIcon from '@mui/icons-material/Refresh'
import StorefrontIcon from '@mui/icons-material/Storefront'
import { formatContextUsageLabel, formatUsageSummary, type SessionTimelineState } from '../scheduler/eventReducer'
import type { PluginSummary, UpdateSessionParams } from '../scheduler/types'
import { SettingsPill } from '../ui/settings/SettingsSurfaces'
import type { SchedulerConnectionStatus } from '../ui/settings/SchedulerConnectionPanel'
import { colorMixVar } from '../ui/theme/deckMuiTheme'
import { SessionHotControls } from './SessionHotControls'

export function SidebarHeaderActions(props: {
  disabled: boolean
  historyCount?: number
  offDeskCount?: number
  onNewSession: () => void
  onOpenHistory?: () => void
  onRefreshSessions: () => void
}) {
  const { disabled, historyCount = 0, offDeskCount = 0, onNewSession, onOpenHistory, onRefreshSessions } = props
  return (
    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ px: 1, pt: 1, pb: 0.5, flexShrink: 0 }}>
      <Button
        size="small"
        variant="contained"
        startIcon={<AddIcon fontSize="small" />}
        disabled={disabled}
        onClick={onNewSession}
        fullWidth
        sx={{ borderRadius: 2, fontWeight: 800, boxShadow: 'none', textTransform: 'none' }}
      >
        新建会话
      </Button>
      {onOpenHistory ? (
        <Tooltip title={`会话历史记录（共 ${historyCount} 条${offDeskCount > 0 ? `，${offDeskCount} 条未在当前桌面` : ''}）`}>
          <span>
            <IconButton
              size="small"
              aria-label="会话历史记录"
              data-testid="open-session-history-btn"
              disabled={disabled}
              onClick={onOpenHistory}
              sx={{ bgcolor: 'var(--deck-surface-muted)' }}
            >
              <HistoryRoundedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      ) : null}
      <Tooltip title="刷新会话列表">
        <span>
          <IconButton
            size="small"
            aria-label="刷新会话列表"
            disabled={disabled}
            onClick={onRefreshSessions}
          >
            <RefreshIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  )
}

export function TopbarNavHistoryControls(props: {
  canBack: boolean
  canForward: boolean
  onBack: () => void
  onForward: () => void
}) {
  const { canBack, canForward, onBack, onForward } = props
  return (
    <Stack
      direction="row"
      spacing={0.25}
      alignItems="center"
      sx={{
        height: 32,
        px: 0.35,
        borderRadius: 999,
        bgcolor: 'var(--deck-surface-muted)',
      }}
    >
      <Tooltip title="后退到上一页面">
        <span>
          <IconButton
            size="small"
            aria-label="后退"
            data-testid="nav-back-btn"
            disabled={!canBack}
            onClick={onBack}
            sx={{ width: 26, height: 26 }}
          >
            <ArrowBackRoundedIcon sx={{ fontSize: 17 }} />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="前进到下一页面">
        <span>
          <IconButton
            size="small"
            aria-label="前进"
            data-testid="nav-forward-btn"
            disabled={!canForward}
            onClick={onForward}
            sx={{ width: 26, height: 26 }}
          >
            <ArrowForwardRoundedIcon sx={{ fontSize: 17 }} />
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  )
}

export function TopbarProcessMonitorButton(props: {
  runningCount: number
  disabled?: boolean
  onClick: () => void
}) {
  const { runningCount, disabled = false, onClick } = props
  const tooltipText =
    runningCount > 0 ? `查看当前运行中的 ${runningCount} 个进程` : '查看运行中的插件与底层 Agent 进程'
  return (
    <Tooltip title={tooltipText}>
      <span>
        <ButtonBase
          aria-label="运行进程"
          data-testid="open-process-monitor-btn"
          disabled={disabled}
          onClick={onClick}
          sx={{
            height: 32,
            px: 1.4,
            borderRadius: 999,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.7,
            bgcolor: 'var(--deck-surface-muted)',
            color: 'var(--deck-text)',
            opacity: disabled ? 0.5 : 1,
            transition: 'none',
            '&:hover': {
              bgcolor: colorMixVar('--deck-accent', 12),
            },
          }}
        >
          <MemoryRoundedIcon sx={{ fontSize: 18 }} />
          <Typography sx={{ fontSize: 13.5, fontWeight: 800, lineHeight: 1.2 }} noWrap>
            运行进程
          </Typography>
          <Typography
            sx={{
              fontSize: 12,
              fontWeight: 800,
              lineHeight: 1.2,
              opacity: 0.74,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {runningCount}
          </Typography>
        </ButtonBase>
      </span>
    </Tooltip>
  )
}

export function TopbarWorkflowGalleryButton(props: {
  active: boolean
  totalCount: number
  offDeskCount: number
  onClick: () => void
}) {
  const { active, totalCount, offDeskCount, onClick } = props
  const tooltipText = active
    ? '点击返回上一页面'
    : `打开任务资产库（共 ${totalCount} 个${offDeskCount > 0 ? `，${offDeskCount} 个未在当前桌面` : ''}）`
  return (
    <Tooltip title={tooltipText}>
      <ButtonBase
        aria-label="任务资产库"
        aria-pressed={active}
        data-testid="open-workflow-gallery-btn"
        onClick={onClick}
        sx={{
          height: 32,
          px: 1.5,
          borderRadius: 999,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.75,
          bgcolor: active ? 'primary.main' : 'var(--deck-surface-muted)',
          color: active ? 'primary.contrastText' : 'var(--deck-text)',
          transition: 'none',
          '&:hover': {
            bgcolor: active ? 'primary.main' : colorMixVar('--deck-accent', 12),
          },
        }}
      >
        <GridViewRoundedIcon sx={{ fontSize: 18 }} />
        <Typography sx={{ fontSize: 13.5, fontWeight: 800, lineHeight: 1.2 }} noWrap>
          任务资产库
        </Typography>
        <Typography
          sx={{
            fontSize: 12,
            fontWeight: 800,
            lineHeight: 1.2,
            opacity: active ? 0.92 : 0.74,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {totalCount}
        </Typography>
      </ButtonBase>
    </Tooltip>
  )
}

export function SidebarEmptyLibraryAction(props: {
  count: number
  kind: 'session' | 'workflow'
  onClick: () => void
}) {
  const { count, kind, onClick } = props
  if (count <= 0) return null
  return (
    <Button
      size="small"
      variant="text"
      startIcon={
        kind === 'workflow' ? (
          <GridViewRoundedIcon fontSize="small" />
        ) : (
          <HistoryRoundedIcon fontSize="small" />
        )
      }
      onClick={onClick}
      sx={{ borderRadius: 2, bgcolor: 'var(--deck-surface-muted)' }}
    >
      {kind === 'workflow' ? `浏览任务资产库（${count}）` : `打开历史记录（${count}）`}
    </Button>
  )
}

export function WorkflowSidebarHeaderActions(props: {
  disabled: boolean
  loading?: boolean
  onNewWorkflow: () => void
  onRefreshWorkflows: () => void
}) {
  const { disabled, loading, onNewWorkflow, onRefreshWorkflows } = props
  return (
    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ px: 1, pt: 1, pb: 0.5, flexShrink: 0 }}>
      <Button
        size="small"
        variant="contained"
        startIcon={<AddIcon fontSize="small" />}
        disabled={disabled}
        onClick={onNewWorkflow}
        fullWidth
        sx={{ borderRadius: 2, fontWeight: 800, boxShadow: 'none', textTransform: 'none' }}
      >
        新建调度任务
      </Button>
      <Tooltip title="刷新调度任务列表">
        <span>
          <IconButton
            size="small"
            aria-label="刷新调度任务列表"
            disabled={disabled || loading}
            onClick={onRefreshWorkflows}
          >
            <RefreshIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  )
}

export function ChatEmptyWelcome(props: {
  connectionStatus: SchedulerConnectionStatus
  hasEnabledPlugins: boolean
  historyCount?: number
  onNewSession: () => void
  onOpenHistory?: () => void
  onOpenConnectionSettings: () => void
  onOpenPluginsSettings: () => void
}) {
  const {
    connectionStatus,
    hasEnabledPlugins,
    historyCount = 0,
    onNewSession,
    onOpenHistory,
    onOpenConnectionSettings,
    onOpenPluginsSettings,
  } = props
  const connected = connectionStatus === 'connected'

  return (
    <Stack spacing={2} alignItems="center" justifyContent="center" sx={{ py: 10, px: 2, textAlign: 'center' }}>
      <Typography variant="h6" sx={{ fontWeight: 900, color: 'var(--deck-text)' }}>
        Agent Deck 调度视窗
      </Typography>
      <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)', maxWidth: 460 }}>
        {!connected
          ? '尚未连接到 eucli-agent-scheduler。请先配置调度服务端地址与 Bearer 访问密钥。'
          : hasEnabledPlugins
            ? historyCount > 0
              ? '当前工作桌面没有打开的会话，可新建会话或从历史记录中重新打开。'
              : '选择一个现有会话，或点击下方按钮创建新的 Agent 调度会话。'
            : '已连接调度服务端，请先安装并启用至少一个 Agent 插件后再发起会话。'}
      </Typography>
      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', justifyContent: 'center', rowGap: 1 }}>
        {connected && hasEnabledPlugins ? (
          <Button variant="contained" startIcon={<AddIcon fontSize="small" />} onClick={onNewSession}>
            新建 Agent 会话
          </Button>
        ) : null}
        {connected && historyCount > 0 && onOpenHistory ? (
          <Button
            variant="text"
            startIcon={<HistoryRoundedIcon fontSize="small" />}
            onClick={onOpenHistory}
            sx={{ bgcolor: 'var(--deck-surface)', boxShadow: 'var(--deck-shadow-soft)' }}
          >
            会话历史记录（{historyCount}）
          </Button>
        ) : null}
        <Button
          variant={connected ? 'text' : 'contained'}
          startIcon={<CableIcon fontSize="small" />}
          onClick={onOpenConnectionSettings}
          sx={connected ? { bgcolor: 'var(--deck-surface)', boxShadow: 'var(--deck-shadow-soft)' } : undefined}
        >
          调度连接设置
        </Button>
        <Button
          variant="text"
          startIcon={<StorefrontIcon fontSize="small" />}
          onClick={onOpenPluginsSettings}
          sx={{ bgcolor: 'var(--deck-surface)', boxShadow: 'var(--deck-shadow-soft)' }}
        >
          插件与商店
        </Button>
      </Stack>
    </Stack>
  )
}

export function SessionComposerTopSlot(props: {
  timeline: SessionTimelineState
  plugin: PluginSummary | null
}) {
  const { timeline, plugin } = props
  if (timeline.snapshot.state !== 'stopped') return null
  if (!plugin || plugin.capabilities.resume) return null

  return (
    <Box sx={{ px: 1.25, py: 0.65, borderRadius: 2, bgcolor: 'var(--deck-surface-muted)' }}>
      <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', fontWeight: 700 }}>
        当前会话已停止（该插件不支持历史会话续聊，请新建会话继续）。
      </Typography>
    </Box>
  )
}

export function SessionComposerToolbarStart(props: {
  timeline: SessionTimelineState
  plugin: PluginSummary | null
  controlsDisabled?: boolean
  updating?: boolean
  onUpdateSession?: (patch: UpdateSessionParams) => void | Promise<unknown>
}) {
  const { timeline, plugin, controlsDisabled = false, updating = false, onUpdateSession } = props
  const contextLabel = formatContextUsageLabel(timeline.snapshot.usage)
  const fullUsageText = formatUsageSummary(timeline.snapshot.usage)

  return (
    <>
      {onUpdateSession ? (
        <SessionHotControls
          timeline={timeline}
          plugin={plugin}
          disabled={controlsDisabled}
          updating={updating}
          onUpdateSession={onUpdateSession}
        />
      ) : null}
      {contextLabel ? (
        <Tooltip title={fullUsageText || contextLabel}>
          <Box component="span" data-testid="composer-context-pill" sx={{ display: 'inline-flex' }}>
            <SettingsPill
              tone="muted"
              sx={{
                minHeight: 26,
                fontWeight: 700,
                fontVariantNumeric: 'tabular-nums',
                color: 'var(--deck-text-muted)',
              }}
            >
              {contextLabel}
            </SettingsPill>
          </Box>
        </Tooltip>
      ) : null}
    </>
  )
}
