// 运行进程总览与手动关停模态窗：
// 严格遵循「模态窗定高内滚动 + 仅顶部栏零底部栏」与「无线条空气感」规范；
// 按插件分组呈现两层账本（插件适配器进程 + 插件上报的共享单进程/会话独享 Agent 子进程），
// 展示进程号、实时内存占用与承载会话，并经 ConfirmDialog 二次确认支持一键停止释放资源；零 useEffect。

import * as React from 'react'
import {
  Box,
  Button,
  CircularProgress,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import MemoryRoundedIcon from '@mui/icons-material/MemoryRounded'
import PowerSettingsNewRoundedIcon from '@mui/icons-material/PowerSettingsNewRounded'
import RefreshIcon from '@mui/icons-material/Refresh'
import StopCircleOutlinedIcon from '@mui/icons-material/StopCircleOutlined'
import { agentProcessStopKey, hostProcessStopKey } from '../../scheduler/processOps'
import { shortenDirectoryPath } from '../../scheduler/mappers'
import type { ManagedProcessSummary, PluginProcessGroup } from '../../scheduler/types'
import { DependableDialog } from '../components/DependableOverlay'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'
import { SettingsPill } from '../settings/SettingsSurfaces'
import { colorMixVar } from '../theme/deckMuiTheme'
import { formatShortTime } from '../workflows/workflowGraph'

export type ProcessMonitorDialogProps = {
  open: boolean
  connected: boolean
  groups: readonly PluginProcessGroup[]
  totals: { hostProcesses: number; agentProcesses: number; memoryBytes: number }
  loading: boolean
  error: string
  stoppingKeys: ReadonlySet<string>
  sessionTitlesById: Readonly<Record<string, string>>
  onClose: () => void
  onRefresh: () => void
  onStopPluginHost: (pluginId: string) => Promise<boolean> | void
  onStopManagedProcess: (pluginId: string, processId: string) => Promise<boolean> | void
  onOpenSession: (sessionId: string) => void
}

type PendingStopTarget =
  | {
      kind: 'host'
      pluginId: string
      pluginName: string
      sessionCount: number
    }
  | {
      kind: 'agent'
      pluginId: string
      pluginName: string
      process: ManagedProcessSummary
    }

export function formatMemoryBytes(bytes?: number | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—'
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`
  if (mb >= 100) return `${Math.round(mb)} MB`
  return `${mb.toFixed(1)} MB`
}

function ManagedProcessRow(props: {
  pluginId: string
  process: ManagedProcessSummary
  stopping: boolean
  sessionTitlesById: Readonly<Record<string, string>>
  onOpenSession: (sessionId: string) => void
  onRequestStop: () => void
}) {
  const { process, stopping, sessionTitlesById, onOpenSession, onRequestStop } = props
  const isShared = process.kind === 'shared'
  const cwdShort = process.cwd ? shortenDirectoryPath(process.cwd) : ''
  const startedLabel = formatShortTime(process.started_at)

  return (
    <Box
      data-managed-process={`${props.pluginId}:${process.process_id}`}
      sx={{
        p: 1.25,
        borderRadius: 2.5,
        bgcolor: 'var(--deck-surface)',
        display: 'flex',
        flexDirection: 'column',
        gap: 0.85,
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0, flexWrap: 'wrap', rowGap: 0.5 }}>
          <SettingsPill tone={isShared ? 'selected' : 'muted'} sx={{ minHeight: 20, px: 0.8, fontSize: 11 }}>
            {isShared ? '共享单进程' : '会话独享'}
          </SettingsPill>
          <Typography
            noWrap
            sx={{
              fontSize: 13,
              fontWeight: 800,
              color: 'var(--deck-text)',
              fontFamily: 'var(--deck-mono-font)',
            }}
          >
            {process.command}
          </Typography>
          {process.pid ? (
            <Typography
              variant="caption"
              sx={{ color: 'var(--deck-text-muted)', fontFamily: 'var(--deck-mono-font)', fontSize: 11.5 }}
            >
              PID {process.pid}
            </Typography>
          ) : null}
          {process.memory_bytes ? (
            <SettingsPill tone="muted" sx={{ minHeight: 20, px: 0.75, fontSize: 11 }}>
              {formatMemoryBytes(process.memory_bytes)}
            </SettingsPill>
          ) : null}
        </Stack>

        <Button
          size="small"
          color="error"
          variant="text"
          disabled={stopping}
          startIcon={<StopCircleOutlinedIcon fontSize="small" />}
          data-stop-agent-process={`${props.pluginId}:${process.process_id}`}
          onClick={onRequestStop}
          sx={{
            flexShrink: 0,
            borderRadius: 2,
            px: 1.1,
            bgcolor: 'var(--deck-danger-soft)',
          }}
        >
          {stopping ? '停止中…' : '停止进程'}
        </Button>
      </Stack>

      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
        {cwdShort ? (
          <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', fontSize: 11.5 }}>
            目录：{cwdShort}
          </Typography>
        ) : null}
        {startedLabel ? (
          <Typography
            variant="caption"
            sx={{ color: 'var(--deck-text-muted)', fontSize: 11.5, fontVariantNumeric: 'tabular-nums' }}
          >
            启动于 {startedLabel}
          </Typography>
        ) : null}
      </Stack>

      {process.session_ids.length > 0 ? (
        <Stack direction="row" spacing={0.6} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 0.6 }}>
          <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', fontWeight: 700, fontSize: 11.5 }}>
            承载 {process.session_ids.length} 个会话：
          </Typography>
          {process.session_ids.map((sid) => {
            const label = sessionTitlesById[sid] || sid.slice(0, 8)
            return (
              <Button
                key={sid}
                size="small"
                variant="text"
                data-process-session-link={sid}
                onClick={() => onOpenSession(sid)}
                sx={{
                  minHeight: 22,
                  py: 0.15,
                  px: 0.9,
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 700,
                  bgcolor: colorMixVar('--deck-accent', 10),
                  color: 'var(--deck-accent)',
                  textTransform: 'none',
                  '&:hover': { bgcolor: colorMixVar('--deck-accent', 18) },
                }}
              >
                {label}
              </Button>
            )
          })}
        </Stack>
      ) : (
        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', fontSize: 11.5 }}>
          待命共享进程（当前未挂载活跃会话）
        </Typography>
      )}
    </Box>
  )
}

function PluginProcessGroupSection(props: {
  group: PluginProcessGroup
  stoppingKeys: ReadonlySet<string>
  sessionTitlesById: Readonly<Record<string, string>>
  onOpenSession: (sessionId: string) => void
  onRequestStopHost: () => void
  onRequestStopAgent: (process: ManagedProcessSummary) => void
}) {
  const { group, stoppingKeys, sessionTitlesById, onOpenSession, onRequestStopHost, onRequestStopAgent } = props
  const hostStopping = stoppingKeys.has(hostProcessStopKey(group.plugin_id))
  const hostStarted = group.host_started_at ? formatShortTime(group.host_started_at) : ''

  return (
    <Box
      data-process-plugin-group={group.plugin_id}
      sx={{
        p: 1.5,
        borderRadius: 3,
        bgcolor: 'var(--deck-surface-muted)',
        display: 'flex',
        flexDirection: 'column',
        gap: 1.1,
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
        <Stack direction="row" spacing={0.85} alignItems="center" sx={{ minWidth: 0, flexWrap: 'wrap', rowGap: 0.5 }}>
          <Typography noWrap sx={{ fontSize: 14.5, fontWeight: 900, color: 'var(--deck-text)' }}>
            {group.plugin_name || group.plugin_id}
          </Typography>
          <SettingsPill tone="info" sx={{ minHeight: 20, px: 0.8, fontSize: 11 }}>
            插件适配器
          </SettingsPill>
          {group.host_pid ? (
            <Typography
              variant="caption"
              sx={{ color: 'var(--deck-text-muted)', fontFamily: 'var(--deck-mono-font)', fontSize: 11.5 }}
            >
              PID {group.host_pid}
            </Typography>
          ) : null}
          {group.host_memory_bytes ? (
            <SettingsPill tone="muted" sx={{ minHeight: 20, px: 0.75, fontSize: 11 }}>
              {formatMemoryBytes(group.host_memory_bytes)}
            </SettingsPill>
          ) : null}
          {hostStarted ? (
            <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', fontSize: 11.5 }}>
              启动于 {hostStarted}
            </Typography>
          ) : null}
        </Stack>

        {group.running ? (
          <Button
            size="small"
            color="error"
            variant="text"
            disabled={hostStopping}
            startIcon={<PowerSettingsNewRoundedIcon fontSize="small" />}
            data-stop-plugin-host={group.plugin_id}
            onClick={onRequestStopHost}
            sx={{ flexShrink: 0, borderRadius: 2, px: 1.1 }}
          >
            {hostStopping ? '停止中…' : '停止插件'}
          </Button>
        ) : null}
      </Stack>

      {group.processes.length > 0 ? (
        <Stack spacing={0.85}>
          {group.processes.map((proc) => (
            <ManagedProcessRow
              key={proc.process_id}
              pluginId={group.plugin_id}
              process={proc}
              stopping={stoppingKeys.has(agentProcessStopKey(group.plugin_id, proc.process_id))}
              sessionTitlesById={sessionTitlesById}
              onOpenSession={onOpenSession}
              onRequestStop={() => onRequestStopAgent(proc)}
            />
          ))}
        </Stack>
      ) : (
        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', pl: 0.5 }}>
          当前无独立托管的底层 Agent 子进程（可能是待命状态或直接连接远端服务）。
        </Typography>
      )}
    </Box>
  )
}

function resolveStopConfirmCopy(target: PendingStopTarget | null): { title: string; description: string } {
  if (!target) return { title: '确认停止进程', description: '' }
  if (target.kind === 'host') {
    const suffix =
      target.sessionCount > 0
        ? `当前挂载在其上的 ${target.sessionCount} 个活跃会话将随之停止（聊天记录保留，下次发消息自动唤醒）。`
        : '停止后不会禁用该插件，下次发起会话时会自动重新拉起。'
    return {
      title: `停止插件「${target.pluginName}」？`,
      description: `将关闭该插件适配器及其托管的全部底层 Agent 进程以释放内存。${suffix}`,
    }
  }
  const count = target.process.session_ids.length
  const scope = target.process.kind === 'shared' ? '共享单进程' : '独享进程'
  const impact =
    count > 0
      ? `该进程当前承载 ${count} 个会话，停止后这些会话的聊天记录会完整保留，下次直接发消息会自动重新拉起续聊。`
      : '该进程当前处于待命状态，停止后可立即释放系统内存。'
  return {
    title: `停止 ${target.pluginName} 的${scope}？`,
    description: impact,
  }
}

function ProcessMonitorBody(props: ProcessMonitorDialogProps) {
  const {
    connected,
    groups,
    totals,
    loading,
    error,
    stoppingKeys,
    sessionTitlesById,
    onClose,
    onRefresh,
    onStopPluginHost,
    onStopManagedProcess,
    onOpenSession,
  } = props
  const [stopTarget, setStopTarget] = React.useState<PendingStopTarget | null>(null)
  const confirmCopy = resolveStopConfirmCopy(stopTarget)

  return (
    <Box data-testid="process-monitor-dialog">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, pb: 1.25 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0, flexWrap: 'wrap', rowGap: 0.5 }}>
          <MemoryRoundedIcon fontSize="small" color="primary" />
          <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 17 }}>
            运行进程
          </Typography>
          <SettingsPill tone="muted">插件 {totals.hostProcesses}</SettingsPill>
          <SettingsPill tone="selected">Agent 进程 {totals.agentProcesses}</SettingsPill>
          {totals.memoryBytes > 0 ? (
            <SettingsPill tone="muted">总内存 {formatMemoryBytes(totals.memoryBytes)}</SettingsPill>
          ) : null}
        </Stack>

        <Stack direction="row" spacing={0.5} alignItems="center" sx={{ flexShrink: 0 }}>
          <Tooltip title="刷新运行进程">
            <span>
              <IconButton size="small" aria-label="刷新运行进程" disabled={!connected || loading} onClick={onRefresh}>
                <RefreshIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <IconButton size="small" aria-label="关闭运行进程窗口" onClick={onClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
      </DialogTitle>

      <DialogContent sx={{ pt: '12px !important' }}>
        <Box
          sx={{
            height: { xs: 440, sm: 500 },
            maxHeight: '70vh',
            overflowY: 'auto',
            overflowX: 'hidden',
            pr: 0.25,
            ...customScrollbarHiddenSx,
          }}
        >
          {error ? (
            <Box
              role="alert"
              sx={{ mb: 1.25, px: 1.5, py: 1, borderRadius: 2, bgcolor: 'var(--deck-danger-soft)', color: 'var(--deck-danger)' }}
            >
              <Typography variant="caption" sx={{ fontWeight: 700 }}>
                {error}
              </Typography>
            </Box>
          ) : null}

          {loading && groups.length === 0 ? (
            <Stack spacing={1.25} alignItems="center" justifyContent="center" sx={{ height: '100%' }}>
              <CircularProgress size={24} />
              <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
                正在采集运行中进程与内存占用…
              </Typography>
            </Stack>
          ) : groups.length > 0 ? (
            <Stack spacing={1.25}>
              {groups.map((group) => {
                const totalSessions = group.processes.reduce((sum, p) => sum + p.session_ids.length, 0)
                return (
                  <PluginProcessGroupSection
                    key={group.plugin_id}
                    group={group}
                    stoppingKeys={stoppingKeys}
                    sessionTitlesById={sessionTitlesById}
                    onOpenSession={(sid) => {
                      onOpenSession(sid)
                      onClose()
                    }}
                    onRequestStopHost={() =>
                      setStopTarget({
                        kind: 'host',
                        pluginId: group.plugin_id,
                        pluginName: group.plugin_name || group.plugin_id,
                        sessionCount: totalSessions,
                      })
                    }
                    onRequestStopAgent={(process) =>
                      setStopTarget({
                        kind: 'agent',
                        pluginId: group.plugin_id,
                        pluginName: group.plugin_name || group.plugin_id,
                        process,
                      })
                    }
                  />
                )
              })}
            </Stack>
          ) : (
            <Stack spacing={0.75} alignItems="center" justifyContent="center" sx={{ height: '100%', textAlign: 'center' }}>
              <Typography variant="body2" sx={{ fontWeight: 700, color: 'var(--deck-text)' }}>
                {connected ? '当前没有运行中的插件或底层 Agent 进程' : '尚未连接到调度服务端'}
              </Typography>
              <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
                {connected
                  ? '插件采用按需懒启动策略，发起会话后这里会实时显示共享单进程或独享子进程及其内存占用。'
                  : '请先在设置中连通调度服务端后再查看运行进程。'}
              </Typography>
            </Stack>
          )}
        </Box>
      </DialogContent>

      <ConfirmDialog
        open={Boolean(stopTarget)}
        title={confirmCopy.title}
        description={confirmCopy.description}
        confirmLabel="确认停止"
        tone="error"
        onCancel={() => setStopTarget(null)}
        onConfirm={() => {
          if (!stopTarget) return
          const target = stopTarget
          setStopTarget(null)
          if (target.kind === 'host') {
            void onStopPluginHost(target.pluginId)
          } else {
            void onStopManagedProcess(target.pluginId, target.process.process_id)
          }
        }}
      />
    </Box>
  )
}

export function ProcessMonitorDialog(props: ProcessMonitorDialogProps) {
  return (
    <DependableDialog open={props.open} onClose={props.onClose} fullWidth maxWidth="md">
      {props.open ? <ProcessMonitorBody {...props} /> : null}
    </DependableDialog>
  )
}
