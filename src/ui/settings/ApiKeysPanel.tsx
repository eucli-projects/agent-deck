// 调度服务端多密钥管理面板：支持签发分权客户端密钥、一次性明文保管复制、作用域/插件范围查看与安全吊销，零 useEffect。

import * as React from 'react'
import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import RefreshIcon from '@mui/icons-material/Refresh'
import VpnKeyOutlinedIcon from '@mui/icons-material/VpnKeyOutlined'
import type { ApiKeyRecord, ApiScope, CreateApiKeyParams, PluginSummary } from '../../scheduler/types'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { colorMixVar } from '../theme/deckMuiTheme'
import {
  SettingsHeading,
  SettingsListItem,
  SettingsPill,
  SettingsSection,
  SettingsSurface,
} from './SettingsSurfaces'

export type ApiKeysPanelProps = {
  connected: boolean
  keys: readonly ApiKeyRecord[]
  plugins: readonly PluginSummary[]
  loading?: boolean
  creating?: boolean
  revokingKeyId?: string
  error?: string
  latestCreatedKey: { key: string; record: ApiKeyRecord } | null
  onRefresh: () => void | Promise<void>
  onCreateKey: (params: CreateApiKeyParams) => Promise<{ key: string; record: ApiKeyRecord } | null>
  onRevokeKey: (keyId: string) => void | Promise<unknown>
  onDismissCreatedKey: () => void
  onCopyText: (text: string) => void | Promise<unknown>
}

const SCOPE_META: readonly { value: ApiScope; label: string; hint: string }[] = [
  { value: 'own_sessions', label: '自有会话与任务', hint: '仅读写该密钥名下创建的会话与调度工作流' },
  { value: 'all_sessions', label: '全部会话与任务', hint: '可跨密钥查看并操控服务端全部会话与工作流' },
  { value: 'manage_plugins', label: '管理插件与商店', hint: '允许安装、更新、启停和修改插件配置' },
  { value: 'manage_keys', label: '管理访问密钥', hint: '允许签发、查询与吊销其他外部客户端密钥' },
]

function scopeLabel(scope: ApiScope): string {
  return SCOPE_META.find((item) => item.value === scope)?.label ?? scope
}

function formatIsoTime(raw?: string | null): string {
  if (!raw) return '从未'
  const d = new Date(raw)
  if (Number.isNaN(d.getTime())) return raw
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function CreatedSecretBanner(props: {
  created: { key: string; record: ApiKeyRecord }
  onCopy: (text: string) => void
  onDismiss: () => void
}) {
  const { created, onCopy, onDismiss } = props
  return (
    <SettingsSection tone="selected" data-testid="created-api-key-banner">
      <Stack spacing={1.25}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" sx={{ flexWrap: 'wrap' }}>
          <Typography sx={{ fontWeight: 900, color: 'var(--deck-accent)' }}>
            新密钥「{created.record.name}」已签发（明文仅展示这一次）
          </Typography>
          <SettingsPill tone="selected">{created.record.key_prefix}…</SettingsPill>
        </Stack>

        <Box
          sx={{
            p: 1.25,
            borderRadius: 2,
            bgcolor: 'var(--deck-surface)',
            fontFamily: 'var(--deck-mono-font)',
            fontSize: 13,
            fontWeight: 700,
            wordBreak: 'break-all',
            userSelect: 'all',
            color: 'var(--deck-text)',
          }}
        >
          {created.key}
        </Box>

        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
          服务端仅保存该密钥的不可逆摘要，关闭此提示后将无法再次查看完整明文。请立即复制并填入目标客户端。
        </Typography>

        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="contained"
            startIcon={<ContentCopyIcon fontSize="small" />}
            onClick={() => onCopy(created.key)}
          >
            复制明文密钥
          </Button>
          <Button
            size="small"
            variant="text"
            onClick={onDismiss}
            sx={{ bgcolor: 'var(--deck-surface)', boxShadow: 'var(--deck-shadow-soft)' }}
          >
            我已妥善保存，关闭
          </Button>
        </Stack>
      </Stack>
    </SettingsSection>
  )
}

function CreateKeyFormCard(props: {
  plugins: readonly PluginSummary[]
  creating: boolean
  onCancel: () => void
  onSubmit: (params: CreateApiKeyParams) => Promise<void>
}) {
  const { plugins, creating, onCancel, onSubmit } = props
  const [name, setName] = React.useState('')
  const [scopes, setScopes] = React.useState<ApiScope[]>(['own_sessions'])
  const [restrictPlugins, setRestrictPlugins] = React.useState(false)
  const [selectedPlugins, setSelectedPlugins] = React.useState<string[]>([])

  const toggleScope = (scope: ApiScope) => {
    setScopes((prev) => (prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope]))
  }

  const togglePlugin = (pluginId: string) => {
    setSelectedPlugins((prev) =>
      prev.includes(pluginId) ? prev.filter((item) => item !== pluginId) : [...prev, pluginId],
    )
  }

  const canSubmit =
    !creating &&
    Boolean(name.trim()) &&
    scopes.length > 0 &&
    (!restrictPlugins || selectedPlugins.length > 0)

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (!canSubmit) return
    void onSubmit({
      name: name.trim(),
      scopes,
      allowed_plugins: restrictPlugins ? selectedPlugins : null,
    })
  }

  return (
    <SettingsSection tone="muted" data-testid="create-api-key-form">
      <Box component="form" noValidate onSubmit={handleSubmit}>
        <Stack spacing={1.75}>
          <Typography sx={{ fontWeight: 900 }}>签发新的客户端访问密钥</Typography>

          <TextField
            size="small"
            fullWidth
            label="密钥名称"
            placeholder="例如：外部自动化脚本 / 另一台桌面客户端"
            value={name}
            disabled={creating}
            onChange={(event) => setName(event.target.value)}
            slotProps={{ htmlInput: { 'aria-label': '密钥名称' } }}
          />

          <Stack spacing={0.5}>
            <Typography variant="caption" sx={{ fontWeight: 800, color: 'var(--deck-text-muted)' }}>
              权限作用域（至少勾选一项）
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
                gap: 0.75,
              }}
            >
              {SCOPE_META.map((item) => {
                const checked = scopes.includes(item.value)
                return (
                  <Box
                    key={item.value}
                    onClick={() => !creating && toggleScope(item.value)}
                    sx={{
                      p: 1,
                      borderRadius: 2,
                      cursor: creating ? 'default' : 'pointer',
                      bgcolor: checked ? 'var(--deck-accent-soft)' : 'var(--deck-surface)',
                      boxShadow: checked ? '0 0 0 1.5px var(--deck-accent-ring)' : 'var(--deck-shadow-soft)',
                      transition: 'background-color .15s ease',
                    }}
                  >
                    <Stack direction="row" spacing={0.75} alignItems="flex-start">
                      <Checkbox
                        size="small"
                        checked={checked}
                        disabled={creating}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleScope(item.value)}
                        sx={{ p: 0.25 }}
                        slotProps={{ input: { 'aria-label': item.label } }}
                      />
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 800, lineHeight: 1.3 }}>
                          {item.label}
                        </Typography>
                        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', display: 'block' }}>
                          {item.hint}
                        </Typography>
                      </Box>
                    </Stack>
                  </Box>
                )
              })}
            </Box>
          </Stack>

          <Stack spacing={0.75}>
            <FormControlLabel
              sx={{ ml: 0 }}
              control={
                <Switch
                  size="small"
                  checked={restrictPlugins}
                  disabled={creating || plugins.length === 0}
                  onChange={(event) => setRestrictPlugins(event.target.checked)}
                />
              }
              label={
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  限制可用 Agent 插件范围（默认允许全部插件）
                </Typography>
              }
            />
            {restrictPlugins ? (
              <Stack direction="row" spacing={0.75} sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
                {plugins.map((plugin) => {
                  const chosen = selectedPlugins.includes(plugin.id)
                  return (
                    <Chip
                      key={plugin.id}
                      size="small"
                      label={plugin.name || plugin.id}
                      color={chosen ? 'primary' : 'default'}
                      variant={chosen ? 'filled' : 'outlined'}
                      onClick={() => !creating && togglePlugin(plugin.id)}
                    />
                  )
                })}
                {selectedPlugins.length === 0 ? (
                  <Typography variant="caption" sx={{ color: 'var(--deck-warning)', width: '100%' }}>
                    请至少选择一个允许使用的插件
                  </Typography>
                ) : null}
              </Stack>
            ) : null}
          </Stack>

          <Stack direction="row" spacing={1}>
            <Button type="submit" size="small" variant="contained" disabled={!canSubmit}>
              {creating ? '签发中…' : '立即签发'}
            </Button>
            <Button size="small" variant="text" disabled={creating} onClick={onCancel}>
              取消
            </Button>
          </Stack>
        </Stack>
      </Box>
    </SettingsSection>
  )
}

function ApiKeyRowCard(props: {
  record: ApiKeyRecord
  pluginNames: ReadonlyMap<string, string>
  revoking: boolean
  onRequestRevoke: (record: ApiKeyRecord) => void
}) {
  const { record, pluginNames, revoking, onRequestRevoke } = props
  const revoked = Boolean(record.revoked_at)
  const pluginLabel =
    !record.allowed_plugins || record.allowed_plugins.length === 0
      ? '全部插件'
      : record.allowed_plugins.map((id) => pluginNames.get(id) ?? id).join('、')

  return (
    <SettingsListItem
      tone={revoked ? 'muted' : 'default'}
      data-api-key-row={record.id}
      sx={{ opacity: revoked ? 0.72 : 1 }}
    >
      <Stack spacing={1}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0, flexWrap: 'wrap', rowGap: 0.5 }}>
            <Typography sx={{ fontWeight: 900, color: 'var(--deck-text)' }}>{record.name}</Typography>
            <SettingsPill tone="info" sx={{ fontFamily: 'var(--deck-mono-font)' }}>
              {record.key_prefix}…
            </SettingsPill>
            <SettingsPill tone={revoked ? 'danger' : 'selected'}>
              {revoked ? '已吊销' : '生效中'}
            </SettingsPill>
          </Stack>

          {!revoked ? (
            <Button
              size="small"
              color="error"
              variant="text"
              startIcon={<DeleteOutlineIcon fontSize="small" />}
              disabled={revoking}
              onClick={() => onRequestRevoke(record)}
              sx={{ bgcolor: 'var(--deck-danger-soft)' }}
            >
              {revoking ? '吊销中…' : '吊销密钥'}
            </Button>
          ) : null}
        </Stack>

        <Stack direction="row" spacing={0.65} sx={{ flexWrap: 'wrap', rowGap: 0.65 }}>
          {record.scopes.map((scope) => (
            <SettingsPill key={scope} tone="muted">
              {scopeLabel(scope)}
            </SettingsPill>
          ))}
          <SettingsPill tone="muted">插件范围：{pluginLabel}</SettingsPill>
        </Stack>

        <Stack direction="row" spacing={2} sx={{ flexWrap: 'wrap', rowGap: 0.4 }}>
          <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
            创建时间：{formatIsoTime(record.created_at)}
          </Typography>
          <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
            最近使用：{formatIsoTime(record.last_used_at)}
          </Typography>
          {record.revoked_at ? (
            <Typography variant="caption" sx={{ color: 'var(--deck-danger)' }}>
              吊销时间：{formatIsoTime(record.revoked_at)}
            </Typography>
          ) : null}
        </Stack>
      </Stack>
    </SettingsListItem>
  )
}

function ApiKeysHeader(props: {
  connected: boolean
  loading: boolean
  activeCount: number
  revokedCount: number
  onRefresh: () => void
  onToggleCreate: () => void
}) {
  const { connected, loading, activeCount, revokedCount, onRefresh, onToggleCreate } = props
  return (
    <Stack direction="row" spacing={1.25} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 1 }}>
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
        <VpnKeyOutlinedIcon fontSize="small" />
      </Box>
      <SettingsHeading
        title="访问密钥管理"
        description="为多个外部客户端或脚本签发独立作用域的 Bearer 密钥，支持按插件白名单授权与随时吊销。"
        descriptionVariant="body2"
      />
      <Stack direction="row" spacing={0.75} alignItems="center">
        <SettingsPill tone="selected">生效 {activeCount}</SettingsPill>
        {revokedCount > 0 ? <SettingsPill tone="muted">已吊销 {revokedCount}</SettingsPill> : null}
        <Button
          size="small"
          variant="text"
          startIcon={<RefreshIcon fontSize="small" />}
          disabled={!connected || loading}
          onClick={onRefresh}
          sx={{ bgcolor: 'var(--deck-surface-muted)' }}
        >
          {loading ? '刷新中…' : '刷新'}
        </Button>
        <Button
          size="small"
          variant="contained"
          startIcon={<AddIcon fontSize="small" />}
          disabled={!connected}
          onClick={onToggleCreate}
        >
          签发新密钥
        </Button>
      </Stack>
    </Stack>
  )
}

function ApiKeysListSection(props: {
  keys: readonly ApiKeyRecord[]
  visibleKeys: readonly ApiKeyRecord[]
  revokedCount: number
  showRevoked: boolean
  pluginNames: ReadonlyMap<string, string>
  revokingKeyId: string
  onToggleShowRevoked: (next: boolean) => void
  onRequestRevoke: (record: ApiKeyRecord) => void
}) {
  const {
    keys,
    visibleKeys,
    revokedCount,
    showRevoked,
    pluginNames,
    revokingKeyId,
    onToggleShowRevoked,
    onRequestRevoke,
  } = props
  return (
    <SettingsSection tone="muted">
      <Stack spacing={1.25}>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
          <Typography sx={{ fontWeight: 900 }}>已签发密钥列表</Typography>
          <FormControlLabel
            sx={{ mr: 0 }}
            control={
              <Switch
                size="small"
                checked={showRevoked}
                onChange={(event) => onToggleShowRevoked(event.target.checked)}
              />
            }
            label={<Typography variant="caption">显示已吊销（{revokedCount}）</Typography>}
          />
        </Stack>

        {visibleKeys.length > 0 ? (
          <Stack spacing={1}>
            {visibleKeys.map((record) => (
              <ApiKeyRowCard
                key={record.id}
                record={record}
                pluginNames={pluginNames}
                revoking={revokingKeyId === record.id}
                onRequestRevoke={onRequestRevoke}
              />
            ))}
          </Stack>
        ) : (
          <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)', py: 1 }}>
            {keys.length === 0
              ? '当前尚未签发额外的客户端密钥。主密钥可直接连接，若需分发给其他应用可点击右上角「签发新密钥」。'
              : '当前无生效中的客户端密钥，可打开右上角开关查看已吊销历史。'}
          </Typography>
        )}
      </Stack>
    </SettingsSection>
  )
}

export function ApiKeysPanel(props: ApiKeysPanelProps) {
  const {
    connected,
    keys,
    plugins,
    loading = false,
    creating = false,
    revokingKeyId = '',
    error = '',
    latestCreatedKey,
    onRefresh,
    onCreateKey,
    onRevokeKey,
    onDismissCreatedKey,
    onCopyText,
  } = props

  const [showCreateForm, setShowCreateForm] = React.useState(false)
  const [showRevoked, setShowRevoked] = React.useState(false)
  const [revokeTarget, setRevokeTarget] = React.useState<ApiKeyRecord | null>(null)

  const pluginNames = React.useMemo(() => new Map(plugins.map((p) => [p.id, p.name || p.id])), [plugins])
  const activeCount = React.useMemo(() => keys.filter((k) => !k.revoked_at).length, [keys])
  const revokedCount = keys.length - activeCount
  const visibleKeys = React.useMemo(
    () => (showRevoked ? keys : keys.filter((k) => !k.revoked_at)),
    [keys, showRevoked],
  )

  const handleCreateSubmit = async (params: CreateApiKeyParams) => {
    const created = await onCreateKey(params)
    if (created) setShowCreateForm(false)
  }

  return (
    <SettingsSurface>
      <Stack spacing={1.5} data-testid="api-keys-panel">
        <ApiKeysHeader
          connected={connected}
          loading={loading}
          activeCount={activeCount}
          revokedCount={revokedCount}
          onRefresh={() => void Promise.resolve(onRefresh())}
          onToggleCreate={() => setShowCreateForm((prev) => !prev)}
        />

        {!connected ? (
          <SettingsSection tone="muted">
            <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
              尚未连接到调度服务端。请先在「调度连接」中连通服务端后再管理多客户端访问密钥。
            </Typography>
          </SettingsSection>
        ) : null}

        {error ? (
          <SettingsSection tone="danger">
            <Typography role="alert" variant="body2" sx={{ color: 'var(--deck-danger)', fontWeight: 700 }}>
              {error}
            </Typography>
          </SettingsSection>
        ) : null}

        {latestCreatedKey ? (
          <CreatedSecretBanner
            created={latestCreatedKey}
            onCopy={(secret) => void Promise.resolve(onCopyText(secret))}
            onDismiss={onDismissCreatedKey}
          />
        ) : null}

        {connected && showCreateForm ? (
          <CreateKeyFormCard
            plugins={plugins}
            creating={creating}
            onCancel={() => setShowCreateForm(false)}
            onSubmit={handleCreateSubmit}
          />
        ) : null}

        {connected ? (
          <ApiKeysListSection
            keys={keys}
            visibleKeys={visibleKeys}
            revokedCount={revokedCount}
            showRevoked={showRevoked}
            pluginNames={pluginNames}
            revokingKeyId={revokingKeyId}
            onToggleShowRevoked={setShowRevoked}
            onRequestRevoke={setRevokeTarget}
          />
        ) : null}
      </Stack>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={revokeTarget ? `吊销密钥「${revokeTarget.name}」` : '吊销密钥'}
        description="吊销后该密钥立即失效，使用该密钥的外部客户端将无法继续访问调度服务端。"
        detail={revokeTarget ? `密钥前缀：${revokeTarget.key_prefix}…（操作不可撤销）` : undefined}
        confirmLabel="确认吊销"
        tone="error"
        confirmDisabled={Boolean(revokeTarget && revokingKeyId === revokeTarget.id)}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (!revokeTarget) return
          const targetId = revokeTarget.id
          setRevokeTarget(null)
          void Promise.resolve(onRevokeKey(targetId))
        }}
      />
    </SettingsSurface>
  )
}
