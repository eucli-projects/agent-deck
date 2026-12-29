import * as React from 'react'
import { Box, Button, IconButton, InputAdornment, Stack, TextField, Tooltip, Typography } from '@mui/material'
import CableIcon from '@mui/icons-material/Cable'
import NetworkCheckIcon from '@mui/icons-material/NetworkCheck'
import SaveIcon from '@mui/icons-material/Save'
import VisibilityIcon from '@mui/icons-material/Visibility'
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { colorMixVar } from '../theme/deckMuiTheme'
import { SettingsHeading, SettingsPill, SettingsSaveBadge, SettingsSection, SettingsSurface, type SettingsSurfaceTone } from './SettingsSurfaces'

export type SchedulerConnectionStatus = 'connected' | 'connecting' | 'disconnected' | 'error'

export type SchedulerConnectionTarget = {
  url: string
  apiKey: string
}

export type SchedulerHealthView = {
  status: SchedulerConnectionStatus
  serverVersion?: string
  clientVersion?: string
  latencyMs?: number
  message?: string
  checkedAtText?: string
}

export type SchedulerConnectionPanelProps = {
  url: string
  apiKey: string
  health: SchedulerHealthView
  editable?: boolean
  saving?: boolean
  testing?: boolean
  disconnecting?: boolean
  onSave?: (next: SchedulerConnectionTarget) => void | Promise<void>
  onTest?: (target: SchedulerConnectionTarget) => void | Promise<void>
  onDisconnect?: () => void | Promise<void>
}

const HEALTH_META: Record<SchedulerConnectionStatus, { label: string; tone: SettingsSurfaceTone }> = {
  connected: { label: '已连接', tone: 'selected' },
  connecting: { label: '连接中…', tone: 'info' },
  disconnected: { label: '未连接', tone: 'muted' },
  error: { label: '连接异常', tone: 'danger' },
}

function HealthFact(props: { label: string; value: string }) {
  return (
    <Box sx={{ minWidth: { xs: 0, sm: 160 }, flex: '1 1 160px' }}>
      <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
        {props.label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 800, overflowWrap: 'anywhere', color: 'var(--deck-text)' }}>
        {props.value}
      </Typography>
    </Box>
  )
}

type ConnectionDraftState = {
  baselineUrl: string
  baselineKey: string
  url: string
  apiKey: string
}

function ConnectionActionRow(props: {
  editable: boolean
  dirty: boolean
  busy: boolean
  saving: boolean
  testing: boolean
  disconnecting: boolean
  hasUrl: boolean
  canDisconnect: boolean
  onSave?: () => void
  onTest?: () => void
  onRequestDisconnect?: () => void
}) {
  const {
    editable,
    dirty,
    busy,
    saving,
    testing,
    disconnecting,
    hasUrl,
    canDisconnect,
    onSave,
    onTest,
    onRequestDisconnect,
  } = props

  return (
    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
      {editable && onSave ? (
        <SettingsSaveBadge dirty={dirty}>
          <Button
            size="small"
            variant="contained"
            startIcon={<SaveIcon fontSize="small" />}
            disabled={busy || !dirty || !hasUrl}
            onClick={onSave}
          >
            {saving ? '保存中…' : '保存配置'}
          </Button>
        </SettingsSaveBadge>
      ) : null}
      {onTest ? (
        <Button
          size="small"
          variant="text"
          startIcon={<NetworkCheckIcon fontSize="small" />}
          disabled={busy || !hasUrl}
          onClick={onTest}
          sx={{ bgcolor: 'var(--deck-surface)', boxShadow: 'var(--deck-shadow-soft)' }}
        >
          {testing ? '测试中…' : '测试连接'}
        </Button>
      ) : null}
      {onRequestDisconnect ? (
        <Button
          size="small"
          color="error"
          variant="text"
          disabled={busy || !canDisconnect}
          onClick={onRequestDisconnect}
          sx={{ bgcolor: 'var(--deck-danger-soft)' }}
        >
          {disconnecting ? '断开中…' : '断开连接'}
        </Button>
      ) : null}
    </Stack>
  )
}

function ConnectionHealthSection(props: {
  health: SchedulerHealthView
  healthMeta: { label: string; tone: SettingsSurfaceTone }
}) {
  const { health, healthMeta } = props
  const latencyText =
    typeof health.latencyMs === 'number' && Number.isFinite(health.latencyMs)
      ? `${Math.round(health.latencyMs)} ms`
      : '—'

  return (
    <SettingsSection tone="muted">
      <Stack spacing={1}>
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ flexWrap: 'wrap' }}>
          <Typography sx={{ fontWeight: 900 }}>健康状态</Typography>
          <SettingsPill tone={healthMeta.tone}>{healthMeta.label}</SettingsPill>
        </Stack>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25} sx={{ flexWrap: 'wrap' }}>
          <HealthFact label="调度服务版本" value={health.serverVersion || '未知'} />
          <HealthFact label="视窗客户端版本" value={health.clientVersion || '未知'} />
          <HealthFact label="探活延迟" value={latencyText} />
          {health.checkedAtText ? <HealthFact label="最近检查" value={health.checkedAtText} /> : null}
        </Stack>
        {health.message ? (
          <Typography
            variant="caption"
            sx={{
              color: health.status === 'error' ? 'var(--deck-danger)' : 'var(--deck-text-muted)',
              overflowWrap: 'anywhere',
            }}
          >
            {health.message}
          </Typography>
        ) : null}
      </Stack>
    </SettingsSection>
  )
}

function ConnectionKeyAdornment(props: {
  visible: boolean
  onToggle: () => void
}) {
  const label = props.visible ? '隐藏访问密钥' : '显示访问密钥'
  return (
    <InputAdornment position="end">
      <Tooltip title={label}>
        <IconButton
          size="small"
          aria-label={label}
          onMouseDown={(event) => event.preventDefault()}
          onClick={props.onToggle}
        >
          {props.visible ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
        </IconButton>
      </Tooltip>
    </InputAdornment>
  )
}

const CONNECTION_PANEL_DEFAULTS = {
  editable: true,
  saving: false,
  testing: false,
  disconnecting: false,
}

function ConnectionParamsSection(props: {
  url: string
  apiKey: string
  editable: boolean
  busy: boolean
  dirty: boolean
  saving: boolean
  testing: boolean
  disconnecting: boolean
  canDisconnect: boolean
  keyVisible: boolean
  onToggleKeyVisible: () => void
  onChangeUrl: (next: string) => void
  onChangeApiKey: (next: string) => void
  onSave?: () => void
  onTest?: () => void
  onRequestDisconnect?: () => void
}) {
  const {
    url,
    apiKey,
    editable,
    busy,
    dirty,
    saving,
    testing,
    disconnecting,
    canDisconnect,
    keyVisible,
    onToggleKeyVisible,
    onChangeUrl,
    onChangeApiKey,
    onSave,
    onTest,
    onRequestDisconnect,
  } = props

  return (
    <SettingsSection tone="muted">
      <Stack spacing={1.25}>
        <Typography sx={{ fontWeight: 900 }}>连接参数</Typography>
        <TextField
          size="small"
          label="调度服务端地址"
          placeholder="http://127.0.0.1:9380"
          value={url}
          onChange={editable ? (event) => onChangeUrl(event.target.value) : undefined}
          disabled={busy}
          fullWidth
          slotProps={{
            input: { readOnly: !editable },
            htmlInput: { 'aria-label': '调度服务端地址' },
          }}
        />
        <TextField
          size="small"
          label="访问密钥（Bearer Key）"
          placeholder="输入调度服务端的访问密钥"
          value={apiKey}
          onChange={editable ? (event) => onChangeApiKey(event.target.value) : undefined}
          disabled={busy}
          fullWidth
          type={apiKey && !keyVisible ? 'password' : 'text'}
          slotProps={{
            htmlInput: { 'aria-label': '访问密钥' },
            input: {
              readOnly: !editable,
              endAdornment: apiKey ? (
                <ConnectionKeyAdornment visible={keyVisible} onToggle={onToggleKeyVisible} />
              ) : null,
            },
          }}
        />
        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
          断开连接仅暂停与调度服务端的实时通信，地址、密钥以及本地外观和桌面布局配置均会完整保留。
        </Typography>
        <ConnectionActionRow
          editable={editable}
          dirty={dirty}
          busy={busy}
          saving={saving}
          testing={testing}
          disconnecting={disconnecting}
          hasUrl={Boolean(url.trim())}
          canDisconnect={canDisconnect}
          onSave={onSave}
          onTest={onTest}
          onRequestDisconnect={onRequestDisconnect}
        />
      </Stack>
    </SettingsSection>
  )
}

// 调度服务端连接面板：支持服务端地址与密钥的编辑/显隐、连通性测试、健康状态呈现与断开确认，零 useEffect。
export function SchedulerConnectionPanel(props: SchedulerConnectionPanelProps) {
  const opts = { ...CONNECTION_PANEL_DEFAULTS, ...props }
  const [draft, setDraft] = React.useState<ConnectionDraftState>(() => ({
    baselineUrl: opts.url,
    baselineKey: opts.apiKey,
    url: opts.url,
    apiKey: opts.apiKey,
  }))
  const [keyVisible, setKeyVisible] = React.useState(false)
  const [disconnectOpen, setDisconnectOpen] = React.useState(false)

  const aligned = draft.baselineUrl === opts.url && draft.baselineKey === opts.apiKey
  const currentUrl = aligned ? draft.url : opts.url
  const currentKey = aligned ? draft.apiKey : opts.apiKey
  const dirty = opts.editable && (currentUrl.trim() !== opts.url.trim() || currentKey !== opts.apiKey)
  const busy = opts.saving || opts.testing || opts.disconnecting

  const updateDraft = (patch: Partial<SchedulerConnectionTarget>) => {
    setDraft({
      baselineUrl: opts.url,
      baselineKey: opts.apiKey,
      url: patch.url ?? currentUrl,
      apiKey: patch.apiKey ?? currentKey,
    })
  }

  const submitTarget = (handler?: (target: SchedulerConnectionTarget) => void | Promise<void>) => {
    if (!handler || busy || !currentUrl.trim()) return
    void Promise.resolve(handler({ url: currentUrl.trim(), apiKey: currentKey.trim() }))
  }

  const handleConfirmDisconnect = () => {
    if (!opts.onDisconnect || opts.disconnecting) return
    setDisconnectOpen(false)
    void Promise.resolve(opts.onDisconnect())
  }

  const healthMeta = HEALTH_META[opts.health.status] || HEALTH_META.disconnected
  const canDisconnect = Boolean(opts.onDisconnect && opts.url.trim() && opts.health.status !== 'disconnected')

  return (
    <SettingsSurface>
      <Stack spacing={1.5} data-testid="scheduler-connection-panel">
        <Stack direction="row" spacing={1.25} alignItems="center" sx={{ minWidth: 0 }}>
          <Box
            sx={{
              width: 42,
              height: 42,
              flexShrink: 0,
              borderRadius: 2,
              bgcolor: colorMixVar('--deck-accent', 14),
              color: 'var(--deck-accent)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <CableIcon fontSize="small" />
          </Box>
          <SettingsHeading
            title="调度服务端连接"
            description="配置 eucli-agent-scheduler 地址与 Bearer 访问密钥，并检查实时连通性。"
            descriptionVariant="body2"
          />
          <SettingsPill tone={healthMeta.tone}>{healthMeta.label}</SettingsPill>
        </Stack>

        <ConnectionParamsSection
          url={currentUrl}
          apiKey={currentKey}
          editable={opts.editable}
          busy={busy}
          dirty={dirty}
          saving={opts.saving}
          testing={opts.testing}
          disconnecting={opts.disconnecting}
          canDisconnect={canDisconnect}
          keyVisible={keyVisible}
          onToggleKeyVisible={() => setKeyVisible((v) => !v)}
          onChangeUrl={(next) => updateDraft({ url: next })}
          onChangeApiKey={(next) => updateDraft({ apiKey: next })}
          onSave={opts.onSave ? () => submitTarget(opts.onSave) : undefined}
          onTest={opts.onTest ? () => submitTarget(opts.onTest) : undefined}
          onRequestDisconnect={opts.onDisconnect ? () => setDisconnectOpen(true) : undefined}
        />

        <ConnectionHealthSection health={opts.health} healthMeta={healthMeta} />
      </Stack>

      <ConfirmDialog
        open={disconnectOpen}
        title="断开调度服务端连接"
        description="确定断开当前与 eucli-agent-scheduler 的连接？"
        detail="服务端地址、访问密钥及视窗外观偏好均会保留，稍后可随时重新连接。"
        confirmLabel="确认断开"
        tone="error"
        confirmDisabled={opts.disconnecting}
        onCancel={() => setDisconnectOpen(false)}
        onConfirm={handleConfirmDisconnect}
      />
    </SettingsSurface>
  )
}
