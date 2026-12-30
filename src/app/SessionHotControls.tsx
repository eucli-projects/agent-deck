// 会话底栏高频热切换控件：在当前对话输入框底栏提供权限审批策略与动态 select 选项的实时切换菜单，零 useEffect。

import * as React from 'react'
import { Box, ButtonBase, CircularProgress, MenuItem, Stack, Tooltip, Typography } from '@mui/material'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import KeyboardArrowDownRoundedIcon from '@mui/icons-material/KeyboardArrowDownRounded'
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined'
import type { SessionTimelineState } from '../scheduler/eventReducer'
import type { OptionDescriptor, PermissionPolicy, PluginSummary, UpdateSessionParams } from '../scheduler/types'
import { DependableMenu } from '../ui/components/DependableOverlay'

export type PermissionPolicyOption = {
  value: PermissionPolicy
  label: string
  shortLabel: string
  hint: string
}

export const PERMISSION_POLICY_OPTIONS: readonly PermissionPolicyOption[] = [
  { value: 'manual', label: '手动逐项审批', shortLabel: '手动审批', hint: '危险工具与变更操作均弹卡确认' },
  { value: 'auto_approve_reads', label: '自动放行只读', shortLabel: '放行只读', hint: '只读操作自动放行，写入与执行需审批' },
  { value: 'auto_approve', label: '全部自动放行', shortLabel: '全部放行', hint: '信任当前工作区，自动允许全部权限请求' },
  { value: 'auto_deny', label: '全部自动拒绝', shortLabel: '全部拒绝', hint: '严格只读沙箱，自动拒绝任何需权限操作' },
]

const EXCLUSIVE_OPTION_CATEGORIES = new Set(['model', 'effort', 'mode'])

function isSelectableOption(opt: OptionDescriptor): boolean {
  return opt.option_type === 'select' && (opt.choices?.length ?? 0) > 0
}

export function resolveSelectableRuntimeOptions(
  timeline: SessionTimelineState,
  plugin: PluginSummary | null,
): OptionDescriptor[] {
  const snapshotOpts = timeline.snapshot.options
  const source = snapshotOpts && snapshotOpts.length > 0 ? snapshotOpts : (plugin?.options ?? [])
  const seenIds = new Set<string>()
  const seenCategories = new Set<string>()
  return source.filter((opt) => {
    if (!isSelectableOption(opt) || seenIds.has(opt.id)) return false
    const category = opt.category?.trim() ?? ''
    if (EXCLUSIVE_OPTION_CATEGORIES.has(category) && seenCategories.has(category)) return false
    seenIds.add(opt.id)
    if (category) seenCategories.add(category)
    return true
  })
}

function resolveCurrentOptionValue(
  descriptor: OptionDescriptor,
  recordOptions: Record<string, unknown>,
): string {
  const fromRecord = recordOptions[descriptor.id]
  if (fromRecord !== undefined && fromRecord !== null && String(fromRecord).trim() !== '') {
    return String(fromRecord)
  }
  if (
    descriptor.current_value !== undefined &&
    descriptor.current_value !== null &&
    String(descriptor.current_value).trim() !== ''
  ) {
    return String(descriptor.current_value)
  }
  if (
    descriptor.default_value !== undefined &&
    descriptor.default_value !== null &&
    String(descriptor.default_value).trim() !== ''
  ) {
    return String(descriptor.default_value)
  }
  return descriptor.choices?.[0]?.value ?? ''
}

const HOT_MENU_SLOT_PROPS = {
  paper: {
    sx: {
      minWidth: 220,
      maxWidth: 320,
      borderRadius: 2.5,
      p: 0.5,
      '& .MuiMenuItem-root': {
        borderRadius: 1.75,
        px: 1.25,
        py: 0.85,
      },
    },
  },
} as const

function pillButtonSx(open: boolean) {
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 0.45,
    minHeight: 26,
    maxWidth: 230,
    px: 1,
    borderRadius: 999,
    bgcolor: open ? 'var(--deck-accent-soft)' : 'var(--deck-surface-muted)',
    color: open ? 'var(--deck-accent)' : 'var(--deck-text)',
    fontSize: 12,
    fontWeight: 700,
    lineHeight: 1,
    transition: 'background-color .14s ease, color .14s ease',
    '&:hover': { bgcolor: open ? 'var(--deck-accent-soft)' : 'var(--deck-hover-bg)' },
    '&.Mui-disabled': { opacity: 0.55, cursor: 'default' },
  } as const
}

function PermissionPolicyPill(props: {
  policy: PermissionPolicy
  disabled: boolean
  onSelect: (next: PermissionPolicy) => void
}) {
  const { policy, disabled, onSelect } = props
  const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null)
  const open = Boolean(anchorEl)
  const current =
    PERMISSION_POLICY_OPTIONS.find((item) => item.value === policy) ?? PERMISSION_POLICY_OPTIONS[0]

  const handleChoose = (next: PermissionPolicy) => {
    setAnchorEl(null)
    if (next !== policy) onSelect(next)
  }

  return (
    <>
      <Tooltip title={`权限审批策略：${current.label}（点击切换）`}>
        <span>
          <ButtonBase
            disabled={disabled}
            aria-label="切换权限审批策略"
            aria-haspopup="menu"
            aria-expanded={open}
            data-hot-control="permission-policy"
            data-permission-policy={policy}
            onClick={(event) => setAnchorEl(event.currentTarget)}
            sx={pillButtonSx(open)}
          >
            <ShieldOutlinedIcon sx={{ fontSize: 14, opacity: 0.85, flexShrink: 0 }} />
            <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {current.shortLabel}
            </Box>
            <KeyboardArrowDownRoundedIcon sx={{ fontSize: 15, opacity: 0.72, flexShrink: 0 }} />
          </ButtonBase>
        </span>
      </Tooltip>

      <DependableMenu
        open={open}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={HOT_MENU_SLOT_PROPS}
      >
        {PERMISSION_POLICY_OPTIONS.map((opt) => {
          const selected = opt.value === policy
          return (
            <MenuItem
              key={opt.value}
              selected={selected}
              data-policy-option={opt.value}
              onClick={() => handleChoose(opt.value)}
            >
              <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '100%' }}>
                <Stack spacing={0.15} sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" sx={{ fontWeight: selected ? 800 : 700 }}>
                    {opt.label}
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', whiteSpace: 'normal' }}>
                    {opt.hint}
                  </Typography>
                </Stack>
                {selected ? <CheckRoundedIcon fontSize="small" sx={{ color: 'var(--deck-accent)', flexShrink: 0 }} /> : null}
              </Stack>
            </MenuItem>
          )
        })}
      </DependableMenu>
    </>
  )
}

function RuntimeOptionPill(props: {
  descriptor: OptionDescriptor
  currentValue: string
  disabled: boolean
  onSelect: (optionId: string, value: string) => void
}) {
  const { descriptor, currentValue, disabled, onSelect } = props
  const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null)
  const open = Boolean(anchorEl)
  const choices = descriptor.choices ?? []
  const currentChoice = choices.find((item) => item.value === currentValue)
  const displayLabel = currentChoice?.label || currentValue || '未设置'
  const tooltipText = descriptor.description
    ? `${descriptor.name}：${descriptor.description}`
    : `切换 ${descriptor.name}`

  const handleChoose = (nextValue: string) => {
    setAnchorEl(null)
    if (nextValue !== currentValue) onSelect(descriptor.id, nextValue)
  }

  return (
    <>
      <Tooltip title={tooltipText}>
        <span>
          <ButtonBase
            disabled={disabled}
            aria-label={`切换 ${descriptor.name}`}
            aria-haspopup="menu"
            aria-expanded={open}
            data-hot-control="runtime-option"
            data-hot-option-id={descriptor.id}
            data-hot-option-value={currentValue}
            onClick={(event) => setAnchorEl(event.currentTarget)}
            sx={pillButtonSx(open)}
          >
            <Box
              component="span"
              sx={{ color: open ? 'var(--deck-accent)' : 'var(--deck-text-muted)', fontWeight: 600, flexShrink: 0 }}
            >
              {descriptor.name}
            </Box>
            <Box component="span" sx={{ fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {displayLabel}
            </Box>
            <KeyboardArrowDownRoundedIcon sx={{ fontSize: 15, opacity: 0.72, flexShrink: 0 }} />
          </ButtonBase>
        </span>
      </Tooltip>

      <DependableMenu
        open={open}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={HOT_MENU_SLOT_PROPS}
      >
        {choices.map((choice) => {
          const selected = choice.value === currentValue
          return (
            <MenuItem
              key={choice.value}
              selected={selected}
              data-option-id={descriptor.id}
              data-option-choice-value={choice.value}
              onClick={() => handleChoose(choice.value)}
            >
              <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '100%' }}>
                <Stack spacing={0.15} sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" sx={{ fontWeight: selected ? 800 : 700 }}>
                    {choice.label}
                  </Typography>
                  {choice.description ? (
                    <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', whiteSpace: 'normal' }}>
                      {choice.description}
                    </Typography>
                  ) : null}
                </Stack>
                {selected ? <CheckRoundedIcon fontSize="small" sx={{ color: 'var(--deck-accent)', flexShrink: 0 }} /> : null}
              </Stack>
            </MenuItem>
          )
        })}
      </DependableMenu>
    </>
  )
}

export type SessionHotControlsProps = {
  timeline: SessionTimelineState
  plugin: PluginSummary | null
  disabled: boolean
  updating: boolean
  onUpdateSession: (patch: UpdateSessionParams) => void | Promise<unknown>
}

export function SessionHotControls(props: SessionHotControlsProps) {
  const { timeline, plugin, disabled, updating, onUpdateSession } = props
  const effectiveDisabled = disabled || updating
  const selectableOptions = resolveSelectableRuntimeOptions(timeline, plugin)

  const handlePolicySelect = (next: PermissionPolicy) => {
    void Promise.resolve(onUpdateSession({ permission_policy: next }))
  }

  const handleOptionSelect = (optionId: string, value: string) => {
    void Promise.resolve(onUpdateSession({ options: { [optionId]: value } }))
  }

  return (
    <>
      <PermissionPolicyPill
        policy={timeline.record.permission_policy}
        disabled={effectiveDisabled}
        onSelect={handlePolicySelect}
      />
      {selectableOptions.map((descriptor) => (
        <RuntimeOptionPill
          key={descriptor.id}
          descriptor={descriptor}
          currentValue={resolveCurrentOptionValue(descriptor, timeline.record.options)}
          disabled={effectiveDisabled}
          onSelect={handleOptionSelect}
        />
      ))}
      {updating ? <CircularProgress size={13} thickness={5} aria-label="正在更新会话配置" /> : null}
    </>
  )
}
