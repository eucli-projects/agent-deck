import * as React from 'react'
import { Box, Button, Checkbox, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined'
import RefreshIcon from '@mui/icons-material/Refresh'
import SaveIcon from '@mui/icons-material/Save'
import StorefrontIcon from '@mui/icons-material/Storefront'
import { CustomScrollArea } from '../components/CustomScrollArea'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'
import { matchesSearchQuery } from '../utils/text'
import { ConfigFieldsForm } from './ConfigFieldsForm'
import { cloneConfigObject, removeConfigValueAtPath, setConfigValueAtPath } from './configFieldModel'
import {
  isPluginInstallBusy,
  pluginInstallStageLabel,
  type InstalledPluginHealthStatus,
  type InstalledPluginView,
  type PluginInstallStateView,
} from './pluginTypes'
import {
  SettingsHeading,
  SettingsPill,
  SettingsSaveBadge,
  SettingsSection,
  SettingsSurface,
  type SettingsSurfaceTone,
} from './SettingsSurfaces'

export type InstalledPluginsPanelProps = {
  plugins: readonly InstalledPluginView[]
  selectedPluginId: string
  installStates?: Readonly<Record<string, PluginInstallStateView>>
  loading?: boolean
  saving?: boolean
  togglingPluginId?: string
  error?: string
  onSelectPlugin: (pluginId: string) => void
  onToggleEnabled: (pluginId: string, enabled: boolean) => void | Promise<void>
  onSaveConfig: (pluginId: string, config: Record<string, unknown>) => void | Promise<void>
  onUninstall?: (pluginId: string, options: { purgeData: boolean }) => void | Promise<void>
  onOpenStore?: () => void
  onImportZip?: () => void | Promise<void>
  onRefresh?: () => void | Promise<void>
}

const HEALTH_LABEL: Record<InstalledPluginHealthStatus, { label: string; tone: SettingsSurfaceTone }> = {
  ready: { label: '就绪', tone: 'selected' },
  disabled: { label: '已停用', tone: 'muted' },
  unavailable: { label: '不可用', tone: 'danger' },
}

function stableJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? {})
  } catch {
    return ''
  }
}

type DraftConfigState = {
  pluginId: string
  baselineSig: string
  config: Record<string, unknown>
}

function PluginInstallNotice(props: { state: PluginInstallStateView | undefined }) {
  const { state } = props
  if (!state || state.stage === 'idle' || state.stage === 'completed') return null
  if (isPluginInstallBusy(state)) {
    return (
      <Typography variant="caption" sx={{ color: 'var(--deck-accent)' }}>
        正在处理：{pluginInstallStageLabel(state.stage)}
      </Typography>
    )
  }
  if (state.stage === 'cancelled') {
    return (
      <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
        上次安装/更新已取消
      </Typography>
    )
  }
  if (state.stage === 'failed' && state.error) {
    return (
      <Typography variant="caption" sx={{ color: 'var(--deck-danger)' }}>
        上次操作失败：{state.error}
      </Typography>
    )
  }
  return null
}

function PluginListPane(props: {
  plugins: readonly InstalledPluginView[]
  selectedPluginId: string
  query: string
  togglingPluginId: string
  onQueryChange: (next: string) => void
  onSelectPlugin: (pluginId: string) => void
  onToggleEnabled: (pluginId: string, enabled: boolean) => void
}) {
  const { plugins, selectedPluginId, query, togglingPluginId, onQueryChange, onSelectPlugin, onToggleEnabled } = props

  return (
    <SettingsSection
      tone="muted"
      sx={{
        p: 1,
        width: { xs: 210, sm: 264, lg: 300 },
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      <Stack spacing={1} sx={{ flex: 1, minHeight: 0 }}>
        <TextField
          size="small"
          placeholder="搜索已安装插件…"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          fullWidth
          slotProps={{ htmlInput: { 'aria-label': '搜索已安装插件' } }}
        />

        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', ...customScrollbarHiddenSx }}>
          <Stack spacing={0.75}>
            {plugins.length > 0 ? (
              plugins.map((plugin) => {
                const selected = plugin.id === selectedPluginId
                const healthMeta = HEALTH_LABEL[plugin.healthStatus] || HEALTH_LABEL.ready
                const toggling = togglingPluginId === plugin.id
                return (
                  <Stack
                    key={plugin.id}
                    direction="row"
                    spacing={0.5}
                    alignItems="center"
                    data-installed-plugin-row={plugin.id}
                    sx={{
                      p: 0.5,
                      borderRadius: 2,
                      bgcolor: selected ? 'var(--deck-accent-soft)' : 'var(--deck-surface)',
                    }}
                  >
                    <Button
                      size="small"
                      variant="text"
                      color={plugin.healthStatus === 'unavailable' ? 'error' : selected ? 'primary' : 'inherit'}
                      onClick={() => onSelectPlugin(plugin.id)}
                      sx={{
                        flex: 1,
                        minWidth: 0,
                        justifyContent: 'flex-start',
                        textTransform: 'none',
                        fontWeight: selected ? 800 : 600,
                      }}
                    >
                      <Box sx={{ minWidth: 0, textAlign: 'left' }}>
                        <Typography variant="body2" sx={{ fontWeight: 800 }} noWrap>
                          {plugin.name || plugin.id}
                        </Typography>
                        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }} noWrap>
                          v{plugin.version} · {healthMeta.label}
                        </Typography>
                      </Box>
                    </Button>
                    <Switch
                      size="small"
                      checked={plugin.enabled}
                      disabled={toggling}
                      onChange={(event) => onToggleEnabled(plugin.id, event.target.checked)}
                      slotProps={{ input: { 'aria-label': `${plugin.name || plugin.id} 启用开关` } }}
                    />
                  </Stack>
                )
              })
            ) : (
              <Typography variant="body2" sx={{ p: 1, color: 'var(--deck-text-muted)' }}>
                {query.trim() ? '没有匹配的已安装插件。' : '暂无已安装插件，可从插件商店安装或导入离线 ZIP。'}
              </Typography>
            )}
          </Stack>
        </Box>
      </Stack>
    </SettingsSection>
  )
}

function PluginDetailPane(props: {
  plugin: InstalledPluginView | null
  installState: PluginInstallStateView | undefined
  configDraft: Record<string, unknown>
  busy: boolean
  unavailable: boolean
  togglingPluginId: string
  onToggleEnabled: (pluginId: string, enabled: boolean) => void
  onRequestUninstall?: (plugin: InstalledPluginView) => void
  onSetConfigValue: (path: string[], value: unknown) => void
  onRemoveConfigValue: (path: string[]) => void
}) {
  const {
    plugin,
    installState,
    configDraft,
    busy,
    unavailable,
    togglingPluginId,
    onToggleEnabled,
    onRequestUninstall,
    onSetConfigValue,
    onRemoveConfigValue,
  } = props

  if (!plugin) {
    return (
      <SettingsSection sx={{ p: 2 }}>
        <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
          在左侧选择一个已安装插件以查看详情并编辑配置。
        </Typography>
      </SettingsSection>
    )
  }

  const healthMeta = HEALTH_LABEL[plugin.healthStatus] || HEALTH_LABEL.ready
  const displayName = plugin.name || plugin.id

  return (
    <Stack spacing={1.25} data-testid="installed-plugin-detail">
      <SettingsSection>
        <Stack spacing={0.75}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
            <Typography sx={{ fontWeight: 900 }}>{displayName}</Typography>
            <SettingsPill tone={healthMeta.tone}>{healthMeta.label}</SettingsPill>
            {plugin.running ? <SettingsPill tone="info">运行中</SettingsPill> : null}
            <Box sx={{ flex: 1 }} />
            <Stack direction="row" alignItems="center" spacing={0.5}>
              <Switch
                size="small"
                checked={plugin.enabled}
                disabled={busy || togglingPluginId === plugin.id}
                onChange={(event) => onToggleEnabled(plugin.id, event.target.checked)}
                slotProps={{ input: { 'aria-label': `启用插件 ${displayName}` } }}
              />
              <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
                {plugin.enabled ? '已启用' : '已停用'}
              </Typography>
            </Stack>
            {onRequestUninstall ? (
              <Button
                size="small"
                color="error"
                variant="text"
                startIcon={<DeleteOutlineIcon fontSize="small" />}
                disabled={busy}
                onClick={() => onRequestUninstall(plugin)}
                sx={{ bgcolor: 'var(--deck-danger-soft)' }}
              >
                卸载
              </Button>
            ) : null}
          </Stack>

          {plugin.description ? (
            <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
              {plugin.description}
            </Typography>
          ) : null}

          <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
            标识：{plugin.id} · 版本：v{plugin.version}
            {plugin.source ? ` · 来源：${plugin.source}` : ''}
          </Typography>

          {plugin.capabilities && plugin.capabilities.length > 0 ? (
            <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
              {plugin.capabilities.map((cap) => (
                <SettingsPill key={cap} tone="muted">
                  {cap}
                </SettingsPill>
              ))}
            </Stack>
          ) : null}

          {plugin.healthReason ? (
            <Typography variant="caption" sx={{ color: 'var(--deck-danger)' }}>
              诊断原因：{plugin.healthReason}
            </Typography>
          ) : null}

          <PluginInstallNotice state={installState} />
        </Stack>
      </SettingsSection>

      <SettingsSection>
        <Stack spacing={1}>
          <Typography variant="body2" sx={{ fontWeight: 900 }}>
            插件配置
          </Typography>
          <ConfigFieldsForm
            schema={plugin.configSchema}
            defaultConfig={plugin.defaultConfig}
            draftConfig={configDraft}
            disabled={busy || unavailable}
            emptyText="该插件当前没有声明可编辑的配置字段。"
            onSetValue={onSetConfigValue}
            onRemoveValue={onRemoveConfigValue}
          />
        </Stack>
      </SettingsSection>
    </Stack>
  )
}

function InstalledPluginsHeader(props: {
  loading: boolean
  saving: boolean
  busy: boolean
  dirty: boolean
  canSave: boolean
  onOpenStore?: () => void
  onImportZip?: () => void | Promise<void>
  onRefresh?: () => void | Promise<void>
  onSave: () => void
}) {
  const { loading, saving, busy, dirty, canSave, onOpenStore, onImportZip, onRefresh, onSave } = props
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
      <SettingsHeading title="Agent 插件管理" description="管理调度服务端已安装的外部 Agent 插件、启停状态与动态用户配置。" />
      {onOpenStore ? (
        <Button size="small" startIcon={<StorefrontIcon fontSize="small" />} variant="contained" onClick={onOpenStore}>
          插件商店
        </Button>
      ) : null}
      {onImportZip ? (
        <Button
          size="small"
          startIcon={<FileUploadOutlinedIcon fontSize="small" />}
          variant="text"
          onClick={() => void Promise.resolve(onImportZip())}
          sx={{ bgcolor: 'var(--deck-surface-muted)' }}
        >
          导入离线 ZIP
        </Button>
      ) : null}
      {onRefresh ? (
        <Button
          size="small"
          startIcon={<RefreshIcon fontSize="small" />}
          variant="text"
          disabled={busy}
          onClick={() => void Promise.resolve(onRefresh())}
        >
          {loading ? '刷新中…' : '刷新'}
        </Button>
      ) : null}
      <SettingsSaveBadge dirty={dirty}>
        <Button
          size="small"
          startIcon={<SaveIcon fontSize="small" />}
          variant="contained"
          disabled={!canSave}
          onClick={onSave}
        >
          {saving ? '保存中…' : '保存配置'}
        </Button>
      </SettingsSaveBadge>
    </Stack>
  )
}

const INSTALLED_PANEL_DEFAULTS = {
  installStates: {} as Readonly<Record<string, PluginInstallStateView>>,
  loading: false,
  saving: false,
  togglingPluginId: '',
}

function usePluginConfigDraft(selectedPlugin: InstalledPluginView | null) {
  const baselineSig = selectedPlugin ? stableJson(selectedPlugin.userConfig) : ''
  const [draftState, setDraftState] = React.useState<DraftConfigState>(() => ({
    pluginId: selectedPlugin?.id ?? '',
    baselineSig,
    config: cloneConfigObject(selectedPlugin?.userConfig),
  }))

  const aligned =
    selectedPlugin !== null &&
    draftState.pluginId === selectedPlugin.id &&
    draftState.baselineSig === baselineSig
  const activeConfigDraft = aligned ? draftState.config : cloneConfigObject(selectedPlugin?.userConfig)
  const dirty = selectedPlugin !== null && stableJson(activeConfigDraft) !== baselineSig

  const mutateDraft = (updater: (current: Record<string, unknown>) => Record<string, unknown>) => {
    if (!selectedPlugin) return
    setDraftState({
      pluginId: selectedPlugin.id,
      baselineSig,
      config: updater(activeConfigDraft),
    })
  }

  return { activeConfigDraft, dirty, mutateDraft }
}

// 已安装插件管理面板：启停切换、点击进入动态配置表单、商店/离线导入与卸载确认，零 useEffect。
export function InstalledPluginsPanel(props: InstalledPluginsPanelProps) {
  const opts = { ...INSTALLED_PANEL_DEFAULTS, ...props }
  const [query, setQuery] = React.useState('')
  const [uninstallTarget, setUninstallTarget] = React.useState<InstalledPluginView | null>(null)
  const [purgeData, setPurgeData] = React.useState(false)

  const selectedPlugin = React.useMemo(
    () => opts.plugins.find((item) => item.id === opts.selectedPluginId) ?? null,
    [opts.plugins, opts.selectedPluginId],
  )
  const { activeConfigDraft, dirty, mutateDraft } = usePluginConfigDraft(selectedPlugin)

  const busy = opts.loading || opts.saving
  const unavailable = selectedPlugin?.healthStatus === 'unavailable'
  const canSave = !busy && !unavailable && selectedPlugin !== null && dirty

  const visiblePlugins = React.useMemo(
    () => opts.plugins.filter((plugin) => matchesSearchQuery(query, [plugin.id, plugin.name, plugin.description])),
    [opts.plugins, query],
  )

  const handleSave = () => {
    if (canSave && selectedPlugin) {
      void Promise.resolve(opts.onSaveConfig(selectedPlugin.id, activeConfigDraft))
    }
  }

  const handleConfirmUninstall = () => {
    if (!uninstallTarget || !opts.onUninstall) return
    const targetId = uninstallTarget.id
    const shouldPurge = purgeData
    setUninstallTarget(null)
    setPurgeData(false)
    void Promise.resolve(opts.onUninstall(targetId, { purgeData: shouldPurge }))
  }

  const uninstallLabel = uninstallTarget ? uninstallTarget.name || uninstallTarget.id : ''

  return (
    <SettingsSurface sx={{ height: '100%' }}>
      <Stack spacing={1.5} sx={{ height: '100%', minHeight: 0 }} data-testid="installed-plugins-panel">
        <InstalledPluginsHeader
          loading={opts.loading}
          saving={opts.saving}
          busy={busy}
          dirty={dirty}
          canSave={canSave}
          onOpenStore={opts.onOpenStore}
          onImportZip={opts.onImportZip}
          onRefresh={opts.onRefresh}
          onSave={handleSave}
        />

        {opts.error ? (
          <Typography variant="body2" sx={{ color: 'var(--deck-danger)' }}>
            {opts.error}
          </Typography>
        ) : null}

        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ flex: 1, minHeight: 0 }}>
          <PluginListPane
            plugins={visiblePlugins}
            selectedPluginId={opts.selectedPluginId}
            query={query}
            togglingPluginId={opts.togglingPluginId}
            onQueryChange={setQuery}
            onSelectPlugin={opts.onSelectPlugin}
            onToggleEnabled={(id, enabled) => void Promise.resolve(opts.onToggleEnabled(id, enabled))}
          />

          <Box sx={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            <CustomScrollArea axis="y" hostSx={{ height: '100%', minHeight: 0 }} scrollSx={{ height: '100%' }}>
              <PluginDetailPane
                plugin={selectedPlugin}
                installState={selectedPlugin ? opts.installStates[selectedPlugin.id] : undefined}
                configDraft={activeConfigDraft}
                busy={busy}
                unavailable={unavailable}
                togglingPluginId={opts.togglingPluginId}
                onToggleEnabled={(id, enabled) => void Promise.resolve(opts.onToggleEnabled(id, enabled))}
                onRequestUninstall={
                  opts.onUninstall
                    ? (target) => {
                        setPurgeData(false)
                        setUninstallTarget(target)
                      }
                    : undefined
                }
                onSetConfigValue={(path, value) => mutateDraft((current) => setConfigValueAtPath(current, path, value))}
                onRemoveConfigValue={(path) => mutateDraft((current) => removeConfigValueAtPath(current, path))}
              />
            </CustomScrollArea>
          </Box>
        </Stack>
      </Stack>

      <ConfirmDialog
        open={Boolean(uninstallTarget)}
        title={`卸载插件「${uninstallLabel}」`}
        description="卸载前将自动排空该插件正在运行的会话并移除插件版本文件。"
        detail={
          <FormControlLabel
            sx={{ mt: 1 }}
            control={
              <Checkbox
                size="small"
                checked={purgeData}
                onChange={(event) => setPurgeData(event.target.checked)}
                slotProps={{ input: { 'aria-label': '同时清理该插件的自治运行态数据目录' } }}
              />
            }
            label="同时清理该插件的自治运行态数据目录"
          />
        }
        confirmLabel="确认卸载"
        tone="error"
        onCancel={() => {
          setUninstallTarget(null)
          setPurgeData(false)
        }}
        onConfirm={handleConfirmUninstall}
      />
    </SettingsSurface>
  )
}
