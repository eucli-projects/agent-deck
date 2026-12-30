// 新建 Agent 调度会话弹窗：选择已启用插件、输入工作目录、权限策略与探测动态选项，零 useEffect。

import * as React from 'react'
import {
  Box,
  Button,
  CircularProgress,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import AddCommentOutlinedIcon from '@mui/icons-material/AddCommentOutlined'
import RefreshIcon from '@mui/icons-material/Refresh'
import StorefrontIcon from '@mui/icons-material/Storefront'
import type { NewSessionDialogState } from '../scheduler/storeTypes'
import type { OptionDescriptor, PermissionPolicy, PluginSummary } from '../scheduler/types'
import { DependableDialog } from '../ui/components/DependableOverlay'
import { SettingsPill, SettingsSection } from '../ui/settings/SettingsSurfaces'

const PERMISSION_POLICY_OPTIONS: Array<{ value: PermissionPolicy; label: string; hint: string }> = [
  { value: 'manual', label: '手动逐项审批', hint: '危险工具与变更操作均弹卡确认' },
  { value: 'auto_approve_reads', label: '自动放行只读', hint: '只读操作自动放行，写入与执行需审批' },
  { value: 'auto_approve', label: '全部自动放行', hint: '信任当前工作区，自动允许全部权限请求' },
  { value: 'auto_deny', label: '全部自动拒绝', hint: '严格只读沙箱，自动拒绝任何需权限操作' },
]

export type NewSessionDialogProps = {
  state: NewSessionDialogState
  plugins: readonly PluginSummary[]
  pluginsLoading?: boolean
  onClose: () => void
  onChangeDraft: (
    patch: Partial<Pick<NewSessionDialogState, 'pluginId' | 'cwd' | 'permissionPolicy' | 'options'>>,
  ) => void
  onProbeOptions: (pluginId: string, cwd: string) => void | Promise<void>
  onSubmit: () => void | Promise<void>
  onOpenStore?: () => void
}

function DynamicOptionControl(props: {
  descriptor: OptionDescriptor
  value: unknown
  disabled: boolean
  onChange: (next: unknown) => void
}) {
  const { descriptor, value, disabled, onChange } = props

  if (descriptor.option_type === 'boolean') {
    const checked = typeof value === 'boolean' ? value : Boolean(descriptor.default_value)
    return (
      <Box sx={{ px: 1.25, py: 0.75, borderRadius: 2, bgcolor: 'var(--deck-surface)' }}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {descriptor.name}
            </Typography>
            {descriptor.description ? (
              <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
                {descriptor.description}
              </Typography>
            ) : null}
          </Box>
          <FormControlLabel
            sx={{ mr: 0 }}
            control={
              <Switch
                size="small"
                checked={checked}
                disabled={disabled}
                onChange={(event) => onChange(event.target.checked)}
                slotProps={{ input: { 'aria-label': descriptor.name } }}
              />
            }
            label={checked ? '开启' : '关闭'}
          />
        </Stack>
      </Box>
    )
  }

  if (descriptor.option_type === 'select' && (descriptor.choices?.length ?? 0) > 0) {
    const strVal = typeof value === 'string' ? value : String(descriptor.default_value ?? '')
    const labelId = `new-session-opt-${descriptor.id}`
    return (
      <FormControl size="small" fullWidth disabled={disabled}>
        <InputLabel id={labelId}>{descriptor.name}</InputLabel>
        <Select
          labelId={labelId}
          label={descriptor.name}
          value={strVal}
          onChange={(event) => onChange(String(event.target.value))}
          inputProps={{ 'aria-label': descriptor.name }}
        >
          {(descriptor.choices ?? []).map((choice) => (
            <MenuItem key={choice.value} value={choice.value}>
              {choice.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
    )
  }

  return (
    <TextField
      size="small"
      fullWidth
      disabled={disabled}
      label={descriptor.name}
      helperText={descriptor.description ?? undefined}
      value={typeof value === 'string' ? value : String(value ?? '')}
      onChange={(event) => onChange(event.target.value)}
      slotProps={{ htmlInput: { 'aria-label': descriptor.name } }}
    />
  )
}

function DynamicOptionsSection(props: {
  pluginId: string
  cwd: string
  options: Record<string, unknown>
  probedOptions: readonly OptionDescriptor[]
  probing: boolean
  disabled: boolean
  onProbe: (pluginId: string, cwd: string) => void
  onChangeOption: (id: string, value: unknown) => void
}) {
  const { pluginId, cwd, options, probedOptions, probing, disabled, onProbe, onChangeOption } = props
  return (
    <SettingsSection tone="default" sx={{ bgcolor: 'var(--deck-surface-muted)' }}>
      <Stack spacing={1.75}>
        <Stack direction="row" spacing={1} alignItems="center">
          <Typography variant="body2" sx={{ fontWeight: 900, flex: 1 }}>
            插件运行选项
          </Typography>
          <Button
            size="small"
            variant="text"
            startIcon={probing ? <CircularProgress size={14} /> : <RefreshIcon fontSize="small" />}
            disabled={disabled || probing || !pluginId}
            onClick={() => onProbe(pluginId, cwd)}
          >
            {probing ? '探测中…' : '探测选项'}
          </Button>
        </Stack>

        {probedOptions.length > 0 ? (
          <Stack spacing={1.75}>
            {probedOptions.map((desc) => (
              <DynamicOptionControl
                key={desc.id}
                descriptor={desc}
                value={options[desc.id]}
                disabled={disabled}
                onChange={(val) => onChangeOption(desc.id, val)}
              />
            ))}
          </Stack>
        ) : (
          <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
            当前插件未返回可定制会话选项，或可点击「探测选项」向调度服务端实时获取。
          </Typography>
        )}
      </Stack>
    </SettingsSection>
  )
}

export function NewSessionDialog(props: NewSessionDialogProps) {
  const {
    state,
    plugins,
    pluginsLoading = false,
    onClose,
    onChangeDraft,
    onProbeOptions,
    onSubmit,
    onOpenStore,
  } = props
  const enabledPlugins = React.useMemo(
    () => plugins.filter((p) => p.enabled && p.health.status === 'ready'),
    [plugins],
  )
  const selectedPlugin = plugins.find((p) => p.id === state.pluginId) ?? null
  const canCreate = Boolean(state.pluginId.trim()) && !state.creating && Boolean(selectedPlugin?.enabled)

  const handleFormSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (canCreate) void Promise.resolve(onSubmit())
  }

  return (
    <DependableDialog open={state.open} onClose={onClose} fullWidth maxWidth="sm">
      <Box component="form" noValidate onSubmit={handleFormSubmit} data-testid="new-session-dialog">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <AddCommentOutlinedIcon fontSize="small" />
          <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 17 }}>
            新建 Agent 会话
          </Typography>
        </DialogTitle>

        <DialogContent>
          <Stack spacing={2}>
            {enabledPlugins.length === 0 ? (
              pluginsLoading ? (
                <SettingsSection sx={{ bgcolor: 'var(--deck-surface)' }}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <CircularProgress size={16} />
                    <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
                      正在同步已安装插件…
                    </Typography>
                  </Stack>
                </SettingsSection>
              ) : (
                <SettingsSection sx={{ bgcolor: 'var(--deck-warning-soft)' }}>
                  <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                    <Typography variant="body2" sx={{ color: 'var(--deck-text)' }}>
                      当前没有可用的已启用 Agent 插件，请先在插件管理中启用或从插件商店安装。
                    </Typography>
                    {onOpenStore ? (
                      <Button
                        size="small"
                        variant="contained"
                        startIcon={<StorefrontIcon fontSize="small" />}
                        onClick={() => {
                          onClose()
                          onOpenStore()
                        }}
                      >
                        插件商店
                      </Button>
                    ) : null}
                  </Stack>
                </SettingsSection>
              )
            ) : null}

            <FormControl size="small" fullWidth disabled={state.creating}>
              <InputLabel id="new-session-plugin-label">Agent 插件</InputLabel>
              <Select
                labelId="new-session-plugin-label"
                label="Agent 插件"
                value={state.pluginId}
                onChange={(event) => onChangeDraft({ pluginId: String(event.target.value) })}
                inputProps={{ 'aria-label': 'Agent 插件' }}
              >
                {plugins.map((plugin) => (
                  <MenuItem key={plugin.id} value={plugin.id} disabled={!plugin.enabled || plugin.health.status !== 'ready'}>
                    <Stack direction="row" spacing={0.75} alignItems="center" sx={{ width: '100%' }}>
                      <Typography variant="body2" sx={{ fontWeight: 700, flex: 1 }} noWrap>
                        {plugin.name || plugin.id}
                      </Typography>
                      <SettingsPill tone={plugin.enabled && plugin.health.status === 'ready' ? 'selected' : 'muted'}>
                        v{plugin.version}
                      </SettingsPill>
                    </Stack>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <TextField
              size="small"
              fullWidth
              label="工作目录（cwd）"
              placeholder="例如 E:/workspace/my-project 或 ."
              value={state.cwd}
              disabled={state.creating}
              onChange={(event) => onChangeDraft({ cwd: event.target.value })}
              slotProps={{ htmlInput: { 'aria-label': '工作目录' } }}
            />

            <FormControl size="small" fullWidth disabled={state.creating}>
              <InputLabel id="new-session-policy-label">权限审批策略</InputLabel>
              <Select
                labelId="new-session-policy-label"
                label="权限审批策略"
                value={state.permissionPolicy}
                onChange={(event) => onChangeDraft({ permissionPolicy: event.target.value as PermissionPolicy })}
                inputProps={{ 'aria-label': '权限审批策略' }}
              >
                {PERMISSION_POLICY_OPTIONS.map((opt) => (
                  <MenuItem key={opt.value} value={opt.value}>
                    <Stack spacing={0.1}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        {opt.label}
                      </Typography>
                      <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
                        {opt.hint}
                      </Typography>
                    </Stack>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>

            <DynamicOptionsSection
              pluginId={state.pluginId}
              cwd={state.cwd}
              options={state.options}
              probedOptions={state.probedOptions}
              probing={state.probingOptions}
              disabled={state.creating}
              onProbe={(pid, cwd) => void Promise.resolve(onProbeOptions(pid, cwd))}
              onChangeOption={(id, val) => onChangeDraft({ options: { ...state.options, [id]: val } })}
            />

            {state.error ? (
              <Box
                role="alert"
                sx={{ px: 1.25, py: 0.85, borderRadius: 2, bgcolor: 'var(--deck-danger-soft)', color: 'var(--deck-danger)' }}
              >
                <Typography variant="caption" sx={{ fontWeight: 700 }}>
                  {state.error}
                </Typography>
              </Box>
            ) : null}
          </Stack>
        </DialogContent>

        <DialogActions>
          <Button onClick={onClose} disabled={state.creating}>
            取消
          </Button>
          <Button type="submit" variant="contained" disabled={!canCreate}>
            {state.creating ? '创建中…' : '创建会话'}
          </Button>
        </DialogActions>
      </Box>
    </DependableDialog>
  )
}
