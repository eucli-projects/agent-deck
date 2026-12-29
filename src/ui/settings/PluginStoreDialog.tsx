import * as React from 'react'
import {
  Box,
  Button,
  CircularProgress,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  LinearProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import CancelIcon from '@mui/icons-material/Cancel'
import CloseIcon from '@mui/icons-material/Close'
import DownloadIcon from '@mui/icons-material/Download'
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined'
import RefreshIcon from '@mui/icons-material/Refresh'
import StorefrontIcon from '@mui/icons-material/Storefront'
import UpdateIcon from '@mui/icons-material/Update'
import { DependableDialog } from '../components/DependableOverlay'
import { matchesSearchQuery } from '../utils/text'
import {
  formatByteSize,
  isPluginInstallBusy,
  pluginInstallStageLabel,
  type PluginInstallStateView,
  type StorePluginView,
} from './pluginTypes'
import { SettingsPill, SettingsSection } from './SettingsSurfaces'

export type PluginStoreDialogProps = {
  open: boolean
  title?: string
  indexUrl?: string
  plugins: readonly StorePluginView[]
  installStates: Readonly<Record<string, PluginInstallStateView>>
  loading?: boolean
  error?: string
  onClose: () => void
  onRefresh?: () => void | Promise<void>
  onInstall: (pluginId: string, version?: string) => void | Promise<void>
  onUpdate: (pluginId: string, version?: string) => void | Promise<void>
  onCancel?: (pluginId: string) => void | Promise<void>
  onImportZip?: () => void | Promise<void>
}

function StoreInstallProgress(props: { state: PluginInstallStateView }) {
  const { state } = props
  const label = pluginInstallStageLabel(state.stage)
  const total = Number(state.totalBytes || 0)
  const received = Number(state.receivedBytes || 0)

  if (state.stage === 'downloading' && total > 0) {
    const percent = Math.max(0, Math.min(100, Math.round((received / total) * 100)))
    return (
      <Stack spacing={0.4} sx={{ pt: 0.25 }} data-testid="plugin-install-progress">
        <LinearProgress variant="determinate" value={percent} />
        <Typography variant="caption" sx={{ color: 'var(--deck-accent)' }}>
          {label} {percent}%（{formatByteSize(received)} / {formatByteSize(total)}）
        </Typography>
      </Stack>
    )
  }

  return (
    <Stack spacing={0.4} sx={{ pt: 0.25 }} data-testid="plugin-install-progress">
      <LinearProgress />
      <Typography variant="caption" sx={{ color: 'var(--deck-accent)' }}>
        {label}
      </Typography>
    </Stack>
  )
}

function resolvePluginPrimaryAction(
  plugin: StorePluginView,
  busy: boolean,
): 'install' | 'update' | 'up-to-date' | 'none' {
  const installed = Boolean(plugin.installedVersion)
  if (!plugin.compatible) return 'none'
  if (!installed) return plugin.latestVersion ? 'install' : 'none'
  if (plugin.updateAvailable) return 'update'
  return busy ? 'none' : 'up-to-date'
}

function StorePluginActions(props: {
  plugin: StorePluginView
  busy: boolean
  canCancel: boolean
  cancelling: boolean
  onInstall: (pluginId: string, version?: string) => void
  onUpdate: (pluginId: string, version?: string) => void
  onCancel?: (pluginId: string) => void
}) {
  const { plugin, busy, canCancel, cancelling, onInstall, onUpdate, onCancel } = props
  const installed = Boolean(plugin.installedVersion)
  const primaryAction = resolvePluginPrimaryAction(plugin, busy)

  return (
    <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
      <SettingsPill tone={installed ? 'selected' : 'info'}>{installed ? '已安装' : '未安装'}</SettingsPill>
      {primaryAction === 'install' ? (
        <Button
          size="small"
          variant="contained"
          startIcon={<DownloadIcon fontSize="small" />}
          disabled={busy}
          onClick={() => onInstall(plugin.id, plugin.latestVersion)}
        >
          {busy ? '处理中…' : '安装'}
        </Button>
      ) : null}
      {primaryAction === 'update' ? (
        <Button
          size="small"
          variant="contained"
          startIcon={<UpdateIcon fontSize="small" />}
          disabled={busy}
          onClick={() => onUpdate(plugin.id, plugin.latestVersion)}
        >
          {busy ? '处理中…' : '更新'}
        </Button>
      ) : null}
      {canCancel ? (
        <Button
          size="small"
          variant="text"
          color="warning"
          startIcon={<CancelIcon fontSize="small" />}
          disabled={cancelling}
          onClick={() => onCancel?.(plugin.id)}
          sx={{ bgcolor: 'var(--deck-warning-soft)' }}
        >
          {cancelling ? '取消中…' : '取消'}
        </Button>
      ) : null}
      {primaryAction === 'up-to-date' ? <SettingsPill>已是最新版</SettingsPill> : null}
    </Stack>
  )
}

function StorePluginMeta(props: { plugin: StorePluginView }) {
  const { plugin } = props
  const sizeText = formatByteSize(plugin.downloadSizeBytes)
  return (
    <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
      <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
        当前版本：
        <Box component="span" sx={{ color: 'var(--deck-text)', fontWeight: 800 }}>
          {plugin.installedVersion || '未安装'}
        </Box>
      </Typography>
      <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
        可用版本：
        <Box component="span" sx={{ color: 'var(--deck-text)', fontWeight: 800 }}>
          {plugin.latestVersion || '暂无'}
        </Box>
      </Typography>
      {sizeText ? (
        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
          包体大小：
          <Box component="span" sx={{ color: 'var(--deck-text)', fontWeight: 800 }}>
            {sizeText}
          </Box>
        </Typography>
      ) : null}
      {plugin.upstreamCompatibility ? (
        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
          上游范围：
          <Box component="span" sx={{ color: 'var(--deck-text)', fontWeight: 800 }}>
            {plugin.upstreamCompatibility}
          </Box>
        </Typography>
      ) : null}
    </Stack>
  )
}

function StorePluginFeedback(props: {
  plugin: StorePluginView
  installState: PluginInstallStateView | null
  busy: boolean
}) {
  const { plugin, installState, busy } = props
  return (
    <>
      {!plugin.compatible ? (
        <Typography variant="caption" sx={{ color: 'var(--deck-danger)' }}>
          {plugin.incompatibleReason || '与当前调度服务端版本不兼容'}
        </Typography>
      ) : null}
      {installState && !busy && installState.stage === 'cancelled' ? (
        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
          上次安装/更新操作已取消。
        </Typography>
      ) : null}
      {installState && !busy && installState.stage === 'failed' && installState.error ? (
        <Typography variant="caption" sx={{ color: 'var(--deck-danger)', overflowWrap: 'anywhere' }}>
          上次操作失败：{installState.error}
        </Typography>
      ) : null}
      {plugin.releaseNotes ? (
        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', whiteSpace: 'pre-wrap' }}>
          {plugin.releaseNotes}
        </Typography>
      ) : null}
      {busy && installState ? <StoreInstallProgress state={installState} /> : null}
    </>
  )
}

function StorePluginCard(props: {
  plugin: StorePluginView
  installState: PluginInstallStateView | null
  cancelling: boolean
  onInstall: (pluginId: string, version?: string) => void
  onUpdate: (pluginId: string, version?: string) => void
  onCancel?: (pluginId: string) => void
}) {
  const { plugin, installState, cancelling, onInstall, onUpdate, onCancel } = props
  const busy = isPluginInstallBusy(installState)
  const canCancel = Boolean(onCancel && installState && busy && installState.cancellable)

  return (
    <SettingsSection tone="default" sx={{ bgcolor: 'var(--deck-surface)' }}>
      <Stack spacing={0.75} data-store-plugin-id={plugin.id}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={0.75} alignItems={{ xs: 'flex-start', sm: 'center' }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 900, color: 'var(--deck-text)', overflowWrap: 'anywhere' }}>
              {plugin.name || plugin.id}
            </Typography>
            <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
              {plugin.id}
            </Typography>
          </Box>
          <StorePluginActions
            plugin={plugin}
            busy={busy}
            canCancel={canCancel}
            cancelling={cancelling}
            onInstall={onInstall}
            onUpdate={onUpdate}
            onCancel={onCancel}
          />
        </Stack>

        {plugin.description ? (
          <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
            {plugin.description}
          </Typography>
        ) : null}

        <StorePluginMeta plugin={plugin} />
        <StorePluginFeedback plugin={plugin} installState={installState} busy={busy} />
      </Stack>
    </SettingsSection>
  )
}

// 调度服务插件商店弹窗：浏览、安装/更新/取消进度、离线 ZIP 导入入口，零 useEffect。
export function PluginStoreDialog(props: PluginStoreDialogProps) {
  const {
    open,
    title = 'Agent 插件商店',
    indexUrl,
    plugins,
    installStates,
    loading = false,
    error,
    onClose,
    onRefresh,
    onInstall,
    onUpdate,
    onCancel,
    onImportZip,
  } = props

  const [query, setQuery] = React.useState('')
  const [cancellingIds, setCancellingIds] = React.useState<ReadonlySet<string>>(() => new Set())

  const filteredPlugins = React.useMemo(
    () =>
      plugins
        .filter((plugin) => matchesSearchQuery(query, [plugin.id, plugin.name, plugin.description]))
        .slice()
        .sort((a, b) => a.id.localeCompare(b.id)),
    [plugins, query],
  )

  const handleCancel = React.useCallback(
    (pluginId: string) => {
      if (!onCancel) return
      setCancellingIds((prev) => new Set([...prev, pluginId]))
      void Promise.resolve(onCancel(pluginId)).finally(() => {
        setCancellingIds((prev) => {
          const next = new Set(prev)
          next.delete(pluginId)
          return next
        })
      })
    },
    [onCancel],
  )

  return (
    <DependableDialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <StorefrontIcon fontSize="small" />
        <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 17 }}>
          {title}
        </Typography>
        <Box sx={{ flex: 1 }} />
        {onImportZip ? (
          <Button
            size="small"
            variant="text"
            startIcon={<FileUploadOutlinedIcon fontSize="small" />}
            onClick={() => void Promise.resolve(onImportZip())}
            sx={{ bgcolor: 'var(--deck-surface-muted)' }}
          >
            导入离线 ZIP
          </Button>
        ) : null}
        {onRefresh ? (
          <Button
            size="small"
            variant="text"
            startIcon={<RefreshIcon fontSize="small" />}
            disabled={loading}
            onClick={() => void Promise.resolve(onRefresh())}
          >
            {loading ? '刷新中…' : '刷新'}
          </Button>
        ) : null}
        <IconButton size="small" aria-label="关闭商店" onClick={onClose}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ bgcolor: 'var(--deck-surface-muted)' }}>
        <Stack spacing={1.25} sx={{ pt: 0.5 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
            <TextField
              size="small"
              placeholder="搜索插件名称或标识…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              fullWidth
              slotProps={{ htmlInput: { 'aria-label': '搜索商店插件' } }}
            />
            {loading ? <CircularProgress size={18} sx={{ flexShrink: 0 }} /> : null}
          </Stack>

          {indexUrl ? (
            <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', overflowWrap: 'anywhere' }}>
              商店索引：{indexUrl}
            </Typography>
          ) : null}

          {error ? (
            <Box
              role="alert"
              sx={{ px: 1.25, py: 0.85, borderRadius: 2, bgcolor: 'var(--deck-danger-soft)', color: 'var(--deck-danger)' }}
            >
              <Typography variant="caption" sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>
                {error}
              </Typography>
            </Box>
          ) : null}

          {filteredPlugins.length > 0 ? (
            filteredPlugins.map((plugin) => (
              <StorePluginCard
                key={plugin.id}
                plugin={plugin}
                installState={installStates[plugin.id] ?? null}
                cancelling={cancellingIds.has(plugin.id)}
                onInstall={(id, version) => void Promise.resolve(onInstall(id, version))}
                onUpdate={(id, version) => void Promise.resolve(onUpdate(id, version))}
                onCancel={onCancel ? handleCancel : undefined}
              />
            ))
          ) : loading ? (
            <Stack spacing={1} alignItems="center" sx={{ py: 4 }}>
              <CircularProgress size={22} />
              <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
                正在获取商店插件清单…
              </Typography>
            </Stack>
          ) : (
            <Typography variant="body2" sx={{ py: 3, textAlign: 'center', color: 'var(--deck-text-muted)' }}>
              {query.trim() ? '没有匹配的插件。' : '当前商店暂无可显示的插件。'}
            </Typography>
          )}
        </Stack>
      </DialogContent>

      <DialogActions>
        <Typography variant="caption" sx={{ mr: 'auto', pl: 1, color: 'var(--deck-text-muted)' }}>
          安装与原子激活在调度服务端后台执行，进入版本切换阶段前可随时取消。
        </Typography>
        <Button onClick={onClose}>关闭</Button>
      </DialogActions>
    </DependableDialog>
  )
}
