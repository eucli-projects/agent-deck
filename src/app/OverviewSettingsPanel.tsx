// 设置页「运行概览与数据」分区：完整保留非默认启动覆写可见性、数据目录管理与 Go 侧车状态。

import * as React from 'react'
import { Box, Button, Stack, Typography } from '@mui/material'
import FolderOpenOutlinedIcon from '@mui/icons-material/FolderOpenOutlined'
import RestartAltIcon from '@mui/icons-material/RestartAlt'
import { dataDirLockMessage, formatOverrideSource } from '../launchOverrides'
import type { BackendPhase, DataDirStatus, DisplayOverrideEntry, FwLaunchInfo } from '../types'
import {
  SettingsHeading,
  SettingsPill,
  SettingsSection,
  SettingsSurface,
  type SettingsSurfaceTone,
} from '../ui/settings/SettingsSurfaces'

export type OverviewSettingsPanelProps = {
  launchInfo: FwLaunchInfo
  activeOverrides: readonly DisplayOverrideEntry[]
  initialCommand: string | null
  runtimeCommand: string | null
  status: DataDirStatus | null
  health: Record<string, unknown> | null
  phase: BackendPhase
  busy: boolean
  canPickDataDir: boolean
  onPickDataDir: () => Promise<void> | void
  onRestartBackend: () => Promise<void> | void
}

function FactRow(props: { label: string; value: React.ReactNode }) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 0.25, sm: 1.5 }} alignItems={{ sm: 'baseline' }}>
      <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', minWidth: 112, fontWeight: 700 }}>
        {props.label}
      </Typography>
      <Box sx={{ flex: 1, minWidth: 0, color: 'var(--deck-text)', fontSize: 13, overflowWrap: 'anywhere' }}>
        {props.value}
      </Box>
    </Stack>
  )
}

function formatWritable(status: DataDirStatus | null): string {
  if (status?.writable) return '可写'
  if (status?.error) return `不可写（${status.error}）`
  return '读取中'
}

function backendPhaseMeta(phase: BackendPhase): { label: string; tone: SettingsSurfaceTone } {
  if (phase === 'ready') return { label: '侧车就绪', tone: 'selected' }
  if (phase === 'failed') return { label: '连接异常', tone: 'danger' }
  return { label: '启动中…', tone: 'info' }
}

function ActiveOverridesSection({ overrides }: { overrides: readonly DisplayOverrideEntry[] }) {
  if (overrides.length === 0) return null
  return (
    <Box data-launch-overrides-panel="true">
      <SettingsSection sx={{ bgcolor: 'var(--deck-warning-soft)' }}>
        <Stack spacing={1}>
          <Stack direction="row" spacing={1} alignItems="center">
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 900 }}>
                当前生效的非默认覆写
              </Typography>
              <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
                本次启动存在非默认配置覆写（如 --instance / --data-dir / --backend-port / --cdp-port）；以下各项均覆盖了默认运行行为。
              </Typography>
            </Box>
            <SettingsPill tone="info" sx={{ bgcolor: 'var(--deck-surface)', color: 'var(--deck-warning)' }}>
              {overrides.length} 项覆写
            </SettingsPill>
          </Stack>

          <Stack spacing={0.75}>
            {overrides.map((item) => (
              <FactRow
                key={item.key}
                label={item.label}
                value={
                  <Stack
                    direction="row"
                    spacing={0.75}
                    alignItems="center"
                    sx={{ flexWrap: 'wrap', rowGap: 0.5 }}
                    data-override-key={item.key}
                    data-override-source={item.source}
                  >
                    <Box component="code" className="reference-override-value">
                      {item.value}
                    </Box>
                    <SettingsPill tone="info" sx={{ bgcolor: 'var(--deck-surface)', color: 'var(--deck-warning)' }}>
                      {formatOverrideSource(item.source)}
                    </SettingsPill>
                  </Stack>
                }
              />
            ))}
          </Stack>
        </Stack>
      </SettingsSection>
    </Box>
  )
}

function DataDirSection(props: {
  status: DataDirStatus | null
  busy: boolean
  canPickDataDir: boolean
  onPickDataDir: () => Promise<void> | void
}) {
  const { status, busy, canPickDataDir, onPickDataDir } = props
  const lockMessage = dataDirLockMessage(status)
  return (
    <SettingsSection tone="muted">
      <Stack spacing={0.85}>
        <Typography variant="body2" sx={{ fontWeight: 900 }}>
          本地数据目录
        </Typography>
        <FactRow label="当前目录" value={status?.dataDir || '读取中'} />
        <FactRow label="默认目录" value={status?.defaultDataDir || '读取中'} />
        {status?.dataDirOverride ? (
          <FactRow
            label="启动覆写"
            value={
              <Stack direction="row" spacing={0.75} alignItems="center" data-data-dir-override="true">
                <Box component="code" className="reference-override-value">
                  {status.dataDirOverride}
                </Box>
                {status.dataDirOverrideSource ? (
                  <SettingsPill tone="info" sx={{ bgcolor: 'var(--deck-warning-soft)', color: 'var(--deck-warning)' }}>
                    {formatOverrideSource(status.dataDirOverrideSource)}
                  </SettingsPill>
                ) : null}
              </Stack>
            }
          />
        ) : null}
        {status?.configuredDataDir && !status.dataDirOverride ? (
          <FactRow label="用户配置" value={status.configuredDataDir} />
        ) : null}
        <FactRow label="可写状态" value={formatWritable(status)} />

        <Stack direction="row" spacing={1} sx={{ pt: 0.5 }}>
          <Button
            size="small"
            variant="text"
            startIcon={<FolderOpenOutlinedIcon fontSize="small" />}
            disabled={busy || !canPickDataDir}
            title={lockMessage ?? undefined}
            onClick={() => void Promise.resolve(onPickDataDir())}
            sx={{ bgcolor: 'var(--deck-surface)', boxShadow: 'var(--deck-shadow-soft)' }}
          >
            选择数据目录
          </Button>
        </Stack>

        {lockMessage ? (
          <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }} data-data-dir-locked-hint="true">
            {lockMessage}
          </Typography>
        ) : null}
      </Stack>
    </SettingsSection>
  )
}

function SidecarHealthSection(props: {
  health: Record<string, unknown> | null
  phase: BackendPhase
  busy: boolean
  onRestartBackend: () => Promise<void> | void
}) {
  const phaseMeta = backendPhaseMeta(props.phase)
  return (
    <SettingsSection tone="muted">
      <Stack spacing={0.85}>
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="body2" sx={{ fontWeight: 900, flex: 1 }}>
            本地侧车状态（Go Sidecar）
          </Typography>
          <SettingsPill tone={phaseMeta.tone}>{phaseMeta.label}</SettingsPill>
        </Stack>

        <Box
          component="pre"
          sx={{
            m: 0,
            p: 1.25,
            borderRadius: 2,
            bgcolor: 'var(--deck-surface)',
            color: 'var(--deck-text)',
            fontFamily: 'var(--deck-font-mono)',
            fontSize: 12,
            overflowX: 'auto',
          }}
        >
          {props.health ? JSON.stringify(props.health, null, 2) : '侧车连接中…'}
        </Box>

        <Stack direction="row" spacing={1}>
          <Button
            size="small"
            variant="text"
            startIcon={<RestartAltIcon fontSize="small" />}
            disabled={props.busy}
            onClick={() => void Promise.resolve(props.onRestartBackend())}
            sx={{ bgcolor: 'var(--deck-surface)', boxShadow: 'var(--deck-shadow-soft)' }}
          >
            重启本地侧车
          </Button>
        </Stack>
      </Stack>
    </SettingsSection>
  )
}

export function OverviewSettingsPanel(props: OverviewSettingsPanelProps) {
  const {
    launchInfo,
    activeOverrides,
    initialCommand,
    runtimeCommand,
    status,
    health,
    phase,
    busy,
    canPickDataDir,
    onPickDataDir,
    onRestartBackend,
  } = props

  return (
    <SettingsSurface>
      <Stack spacing={1.5} data-testid="overview-settings-panel">
        <SettingsHeading
          title="运行概览与数据"
          description="查看当前视窗启动形态、非默认启动覆写、本地数据目录与 Go 侧车运行健康。"
          descriptionVariant="body2"
        />

        <ActiveOverridesSection overrides={activeOverrides} />

        <SettingsSection tone="muted">
          <Stack spacing={0.85}>
            <Typography variant="body2" sx={{ fontWeight: 900 }}>
              启动信息
            </Typography>
            <FactRow label="启动来源" value={launchInfo.launched ? 'FW launched' : 'Standalone'} />
            <FactRow label="窗口模式" value={launchInfo.mode} />
            <FactRow label="初始命令" value={initialCommand || '无'} />
            <FactRow label="运行中命令" value={runtimeCommand || '无'} />
          </Stack>
        </SettingsSection>

        <DataDirSection
          status={status}
          busy={busy}
          canPickDataDir={canPickDataDir}
          onPickDataDir={onPickDataDir}
        />

        <SidecarHealthSection
          health={health}
          phase={phase}
          busy={busy}
          onRestartBackend={onRestartBackend}
        />
      </Stack>
    </SettingsSurface>
  )
}
