// 工作流运行监控左右分栏视图：左侧为运行记录侧边栏，右侧为顶部状态/全局占位符快照入口栏 + 节点执行明细流，零 useEffect。

import * as React from 'react'
import { Box, Button, Collapse, IconButton, Paper, Stack, Tooltip, Typography } from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DataObjectOutlinedIcon from '@mui/icons-material/DataObjectOutlined'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded'
import PlayCircleOutlineRoundedIcon from '@mui/icons-material/PlayCircleOutlineRounded'
import RefreshIcon from '@mui/icons-material/Refresh'
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined'
import type { WorkflowNodeLiveOutput } from '../../scheduler/workflowEventReducer'
import { isWorkflowRunTerminal } from '../../scheduler/workflowEventReducer'
import type {
  WorkflowNodeRunRecord,
  WorkflowRunDetail,
  WorkflowRunRecord,
} from '../../scheduler/types'
import { CustomScrollArea } from '../components/CustomScrollArea'
import {
  DESK_ICON_RADIUS,
  DESK_ICON_SIZE,
  DESK_ROW_HEIGHT,
  DESK_ROW_RADIUS,
} from '../desk/DeskSessionRowParts'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'
import { SettingsPill, SettingsSection, SettingsSurface } from '../settings/SettingsSurfaces'
import { colorMixVar } from '../theme/deckMuiTheme'
import {
  formatShortTime,
  WORKFLOW_NODE_STATUS_META,
  WORKFLOW_RUN_STATUS_META,
} from './workflowGraph'
import { WorkflowPlaceholderSnapshotDialog } from './WorkflowPlaceholderSnapshotDialog'

export type WorkflowRunMonitorViewProps = {
  runs: readonly WorkflowRunRecord[]
  activeRunId: string
  activeDetail: WorkflowRunDetail | null
  liveOutputByNode: Readonly<Record<string, WorkflowNodeLiveOutput>>
  unreadRunIds?: ReadonlySet<string>
  cancellingRunId: string
  onSelectRun: (runId: string) => void
  onRefreshRuns: () => void
  onCancelRun: (runId: string) => void
  onOpenSession: (sessionId: string) => void
  onCopyText: (text: string) => void
}

const AUTO_EXPAND_STATUSES = new Set(['running', 'failed', 'completed'])
const WAITING_HUMAN_STATUSES = new Set(['waiting_permission', 'waiting_input'])

function RunHistoryRow(props: {
  run: WorkflowRunRecord
  selected: boolean
  unread: boolean
  onSelect: () => void
}) {
  const { run, selected, unread, onSelect } = props
  const meta = WORKFLOW_RUN_STATUS_META[run.status]
  const isRunning = run.status === 'running' || run.status === 'pending'

  return (
    <Box
      role="button"
      tabIndex={0}
      data-run-history-row={run.id}
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onSelect()
      }}
      sx={{
        width: '100%',
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        px: 0.75,
        py: 0.5,
        minHeight: DESK_ROW_HEIGHT,
        boxSizing: 'border-box',
        borderRadius: DESK_ROW_RADIUS,
        userSelect: 'none',
        outline: 'none',
        cursor: 'pointer',
        bgcolor: selected ? colorMixVar('--deck-accent', 10) : 'transparent',
        '&:hover': { bgcolor: colorMixVar('--deck-accent', selected ? 14 : 6) },
      }}
    >
      <Box
        sx={{
          width: DESK_ICON_SIZE,
          height: DESK_ICON_SIZE,
          flex: '0 0 auto',
          borderRadius: DESK_ICON_RADIUS,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: colorMixVar('--deck-accent', selected ? 18 : 12),
          color: meta.dotColor,
        }}
      >
        <PlayCircleOutlineRoundedIcon sx={{ fontSize: Math.round(DESK_ICON_SIZE * 0.62) }} />
      </Box>

      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '1px' }}>
        <Typography
          noWrap
          sx={{
            fontSize: 12,
            lineHeight: '14px',
            fontFamily: 'var(--deck-mono-font)',
            fontWeight: selected ? 900 : 600,
            color: selected ? 'text.primary' : 'text.secondary',
          }}
        >
          #{run.id.slice(0, 8)}
        </Typography>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0 }}>
          <Typography
            noWrap
            sx={{
              fontSize: 10,
              lineHeight: '12px',
              fontWeight: 600,
              color: selected ? 'text.secondary' : 'text.disabled',
            }}
          >
            {meta.label} · {formatShortTime(run.created_at)}
          </Typography>
          {isRunning ? (
            <Box
              sx={{
                flex: '0 0 auto',
                height: 11,
                px: '4px',
                borderRadius: '3px',
                bgcolor: colorMixVar('--deck-accent', 14),
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <Typography sx={{ fontSize: 9, lineHeight: '11px', fontWeight: 800, color: 'primary.main' }}>
                running...
              </Typography>
            </Box>
          ) : null}
        </Box>
      </Box>

      {unread && !selected ? (
        <Box
          component="span"
          data-run-unread-dot="1"
          title="未读运行结果"
          sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: meta.dotColor, flexShrink: 0, mr: 0.25 }}
        />
      ) : null}
    </Box>
  )
}

function RunHistorySidebar(props: {
  runs: readonly WorkflowRunRecord[]
  activeRunId: string
  unreadRunIds?: ReadonlySet<string>
  onSelectRun: (runId: string) => void
  onRefreshRuns: () => void
}) {
  const { runs, activeRunId, unreadRunIds, onSelectRun, onRefreshRuns } = props
  return (
    <Paper
      component="aside"
      aria-label="运行记录列表"
      data-testid="run-history-sidebar"
      elevation={0}
      sx={{
        width: { xs: 196, sm: 248 },
        height: '100%',
        flexShrink: 0,
        p: 1,
        borderRadius: 3,
        bgcolor: 'var(--deck-surface)',
        boxShadow: 'var(--deck-card-shadow)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="space-between" sx={{ px: 0.75, pb: 0.75 }}>
        <Typography variant="body2" sx={{ fontWeight: 900, color: 'var(--deck-text)' }} noWrap>
          运行记录（{runs.length}）
        </Typography>
        <Tooltip title="刷新运行状态">
          <IconButton size="small" aria-label="刷新运行状态" onClick={onRefreshRuns}>
            <RefreshIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>

      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', ...customScrollbarHiddenSx }}>
        <Stack spacing={0.65}>
          {runs.map((run) => (
            <RunHistoryRow
              key={run.id}
              run={run}
              selected={run.id === activeRunId}
              unread={Boolean(unreadRunIds?.has(run.id))}
              onSelect={() => onSelectRun(run.id)}
            />
          ))}
        </Stack>
      </Box>
    </Paper>
  )
}

function RunDetailTopBar(props: {
  run: WorkflowRunRecord
  placeholderCount: number
  cancelling: boolean
  onOpenPlaceholders: () => void
  onCancelRun: () => void
}) {
  const { run, placeholderCount, cancelling, onOpenPlaceholders, onCancelRun } = props
  const meta = WORKFLOW_RUN_STATUS_META[run.status]
  const running = !isWorkflowRunTerminal(run.status)

  return (
    <Paper
      elevation={0}
      data-testid="run-detail-topbar"
      sx={{
        px: 1.5,
        py: 1,
        borderRadius: 2.5,
        bgcolor: 'var(--deck-surface)',
        boxShadow: 'var(--deck-card-shadow)',
        flexShrink: 0,
      }}
    >
      <Stack spacing={0.75}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
          <Stack direction="row" spacing={0.85} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
            <Typography sx={{ fontWeight: 900, fontFamily: 'var(--deck-mono-font)' }}>
              运行 #{run.id.slice(0, 8)}
            </Typography>
            <SettingsPill tone={meta.tone}>{meta.label}</SettingsPill>
            <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
              开始：{formatShortTime(run.started_at || run.created_at)}
            </Typography>
            <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
              结束：{formatShortTime(run.finished_at)}
            </Typography>
          </Stack>

          <Stack direction="row" spacing={0.75} alignItems="center">
            <Button
              size="small"
              variant="text"
              startIcon={<DataObjectOutlinedIcon fontSize="small" />}
              onClick={onOpenPlaceholders}
              data-testid="open-placeholder-snapshot-btn"
              sx={{ bgcolor: 'var(--deck-accent-soft)', color: 'var(--deck-accent)', fontWeight: 800 }}
            >
              全局占位符快照（{placeholderCount}）
            </Button>
            {running ? (
              <Button
                size="small"
                color="error"
                variant="contained"
                startIcon={<StopCircleOutlinedIcon fontSize="small" />}
                disabled={cancelling}
                onClick={onCancelRun}
              >
                {cancelling ? '中止中…' : '中止运行'}
              </Button>
            ) : null}
          </Stack>
        </Stack>

        {run.error ? (
          <Typography variant="caption" sx={{ color: 'var(--deck-danger)', fontWeight: 700 }}>
            错误：{run.error}
          </Typography>
        ) : null}
      </Stack>
    </Paper>
  )
}

function NodeRunHeaderRow(props: {
  node: WorkflowNodeRunRecord
  isWaitingHuman: boolean
  hasOutput: boolean
  expanded: boolean
  onToggleExpand: () => void
  onOpenSession: (sessionId: string) => void
}) {
  const { node, isWaitingHuman, hasOutput, expanded, onToggleExpand, onOpenSession } = props
  const statusMeta = WORKFLOW_NODE_STATUS_META[node.status]
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" justifyContent="space-between" sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
        <Box
          component="span"
          sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: statusMeta.dotColor, flexShrink: 0 }}
        />
        <Typography sx={{ fontWeight: 900, color: 'var(--deck-text)' }}>
          {node.node_name || node.node_id}
        </Typography>
        <SettingsPill tone="muted" sx={{ fontFamily: 'var(--deck-mono-font)', fontSize: 11 }}>
          {node.node_id}
        </SettingsPill>
        <SettingsPill tone={statusMeta.tone}>{statusMeta.label}</SettingsPill>
        {node.registered_placeholder ? (
          <SettingsPill tone="selected" sx={{ fontFamily: 'var(--deck-mono-font)' }}>
            {`{{${node.registered_placeholder}}}`}
          </SettingsPill>
        ) : null}
        {typeof node.exit_code === 'number' ? (
          <SettingsPill tone={node.exit_code === 0 ? 'muted' : 'danger'}>
            退出码 {node.exit_code}
          </SettingsPill>
        ) : null}
      </Stack>

      <Stack direction="row" spacing={0.5} alignItems="center">
        {node.session_id ? (
          <Button
            size="small"
            variant={isWaitingHuman ? 'contained' : 'text'}
            color={isWaitingHuman ? 'warning' : 'primary'}
            endIcon={<OpenInNewRoundedIcon sx={{ fontSize: 14 }} />}
            onClick={() => onOpenSession(node.session_id!)}
            sx={{ minHeight: 26, borderRadius: 999 }}
          >
            {isWaitingHuman ? '前往会话处理' : '查看关联会话'}
          </Button>
        ) : null}
        {hasOutput ? (
          <Button
            size="small"
            variant="text"
            endIcon={expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
            onClick={onToggleExpand}
            sx={{ minHeight: 26 }}
          >
            {expanded ? '收起输出' : '查看输出'}
          </Button>
        ) : null}
      </Stack>
    </Stack>
  )
}

function NodeRunOutputBlocks(props: {
  error?: string | null
  stdoutText: string
  stderrText: string
  onCopyText: (text: string) => void
}) {
  const { error, stdoutText, stderrText, onCopyText } = props
  return (
    <Stack spacing={0.75} sx={{ pt: 0.5 }}>
      {error ? (
        <Box
          sx={{
            p: 1,
            borderRadius: 1.75,
            bgcolor: 'var(--deck-danger-soft)',
            color: 'var(--deck-danger)',
            fontFamily: 'var(--deck-mono-font)',
            fontSize: 12,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {error}
        </Box>
      ) : null}

      {stdoutText ? (
        <Box sx={{ position: 'relative' }}>
          <Box
            sx={{
              p: 1,
              pr: 5,
              borderRadius: 1.75,
              bgcolor: 'var(--deck-surface)',
              fontFamily: 'var(--deck-mono-font)',
              fontSize: 12,
              maxHeight: 240,
              overflowY: 'auto',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              color: 'var(--deck-text)',
            }}
          >
            {stdoutText}
          </Box>
          <Button
            size="small"
            variant="text"
            onClick={() => onCopyText(stdoutText)}
            sx={{ position: 'absolute', top: 4, right: 4, minWidth: 28, p: 0.5 }}
            aria-label="复制节点输出"
          >
            <ContentCopyIcon sx={{ fontSize: 14 }} />
          </Button>
        </Box>
      ) : null}

      {stderrText ? (
        <Box
          sx={{
            p: 1,
            borderRadius: 1.75,
            bgcolor: 'var(--deck-danger-soft)',
            color: 'var(--deck-danger)',
            fontFamily: 'var(--deck-mono-font)',
            fontSize: 11.5,
            maxHeight: 160,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          [stderr] {stderrText}
        </Box>
      ) : null}
    </Stack>
  )
}

function NodeRunCard(props: {
  node: WorkflowNodeRunRecord
  live?: WorkflowNodeLiveOutput
  onOpenSession: (sessionId: string) => void
  onCopyText: (text: string) => void
}) {
  const { node, live, onOpenSession, onCopyText } = props
  const stdoutText = node.output_text || live?.stdout || ''
  const stderrText = node.stderr_text || live?.stderr || ''
  const hasOutput = Boolean(stdoutText || stderrText || node.error)
  const [expanded, setExpanded] = React.useState(AUTO_EXPAND_STATUSES.has(node.status))
  const isWaitingHuman = WAITING_HUMAN_STATUSES.has(node.status)
  const cardTone = isWaitingHuman || node.status === 'failed' ? 'danger' : 'muted'

  return (
    <SettingsSection tone={cardTone} sx={{ p: 1.25 }}>
      <Stack spacing={0.85}>
        <NodeRunHeaderRow
          node={node}
          isWaitingHuman={isWaitingHuman}
          hasOutput={hasOutput}
          expanded={expanded}
          onToggleExpand={() => setExpanded((prev) => !prev)}
          onOpenSession={onOpenSession}
        />

        {isWaitingHuman && live?.pendingTitle ? (
          <Typography variant="caption" sx={{ color: 'var(--deck-danger)', fontWeight: 800 }}>
            待确认事项：{live.pendingTitle}
          </Typography>
        ) : null}

        <Collapse in={expanded && hasOutput} unmountOnExit>
          <NodeRunOutputBlocks
            error={node.error}
            stdoutText={stdoutText}
            stderrText={stderrText}
            onCopyText={onCopyText}
          />
        </Collapse>
      </Stack>
    </SettingsSection>
  )
}

export function WorkflowRunMonitorView(props: WorkflowRunMonitorViewProps) {
  const {
    runs,
    activeRunId,
    activeDetail,
    liveOutputByNode,
    unreadRunIds,
    cancellingRunId,
    onSelectRun,
    onRefreshRuns,
    onCancelRun,
    onOpenSession,
    onCopyText,
  } = props
  const [snapshotOpen, setSnapshotOpen] = React.useState(false)

  if (runs.length === 0) {
    return (
      <Box sx={{ px: 1.5, pb: 2 }}>
        <SettingsSurface>
          <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
            该调度任务尚未运行过。点击上方「立即运行」，即可实时观察所有节点并行推进与占位符交接。
          </Typography>
        </SettingsSurface>
      </Box>
    )
  }

  const activeRun = activeDetail?.run ?? runs.find((r) => r.id === activeRunId) ?? runs[0]
  const placeholderCount = Object.keys(activeRun.placeholders ?? {}).length

  return (
    <Box
      data-testid="workflow-run-monitor-view"
      sx={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        height: '100%',
        display: 'flex',
        gap: 1.5,
        px: 1.5,
        pb: 1.5,
        overflow: 'hidden',
      }}
    >
      <RunHistorySidebar
        runs={runs}
        activeRunId={activeRun.id}
        unreadRunIds={unreadRunIds}
        onSelectRun={onSelectRun}
        onRefreshRuns={onRefreshRuns}
      />

      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 1.25,
          overflow: 'hidden',
        }}
      >
        <RunDetailTopBar
          run={activeRun}
          placeholderCount={placeholderCount}
          cancelling={cancellingRunId === activeRun.id}
          onOpenPlaceholders={() => setSnapshotOpen(true)}
          onCancelRun={() => onCancelRun(activeRun.id)}
        />

        <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <CustomScrollArea
            axis="y"
            hostSx={{ height: '100%', minHeight: 0 }}
            scrollSx={{ height: '100%' }}
            contentSx={{ pb: 2 }}
          >
            <Stack spacing={1.25}>
              {(activeDetail?.nodes ?? []).map((node) => (
                <NodeRunCard
                  key={node.node_id}
                  node={node}
                  live={liveOutputByNode[node.node_id]}
                  onOpenSession={onOpenSession}
                  onCopyText={onCopyText}
                />
              ))}
            </Stack>
          </CustomScrollArea>
        </Box>
      </Box>

      <WorkflowPlaceholderSnapshotDialog
        open={snapshotOpen}
        placeholders={activeRun.placeholders ?? {}}
        onClose={() => setSnapshotOpen(false)}
        onCopyText={onCopyText}
      />
    </Box>
  )
}
