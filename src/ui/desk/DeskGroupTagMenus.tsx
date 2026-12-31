import * as React from 'react'
import { Box, Button, DialogContent, DialogTitle, Divider, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import { DependableDialog, DependableMenu } from '../components/DependableOverlay'
import { DESK_GROUP_NAME_MAX, DESK_GROUP_PRESET_COLORS } from './model'
import type { DeskGroupDisbandPlan, DeskGroupView, DeskSpaceSummary } from './types'

export type DeskGroupTagMenuState = {
  mouseX: number
  mouseY: number
  group: DeskGroupView
} | null

const SWATCH_PX = 20

export function DeskGroupTagMenu(props: {
  state: DeskGroupTagMenuState
  itemLabel?: string
  otherDesks?: readonly DeskSpaceSummary[]
  onClose: () => void
  onRename: (group: DeskGroupView) => void
  onSetColor: (groupId: string, color: string) => void
  onMoveToDesk?: (group: DeskGroupView, toDeskId: string) => void
  onDissolve: (group: DeskGroupView) => void
  onRemoveWithSessions: (group: DeskGroupView) => void
}) {
  const {
    state,
    itemLabel = '会话',
    otherDesks = [],
    onClose,
    onRename,
    onSetColor,
    onMoveToDesk,
    onDissolve,
    onRemoveWithSessions,
  } = props
  const group = state?.group

  return (
    <DependableMenu
      open={Boolean(state)}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={state ? { top: state.mouseY, left: state.mouseX } : undefined}
      slotProps={{ paper: { sx: { minWidth: 200, py: 0.5 } } }}
    >
      <MenuItem
        onClick={() => {
          onClose()
          if (group) onRename(group)
        }}
        sx={{ fontSize: 13 }}
      >
        改名…
      </MenuItem>

      <Box sx={{ px: 1.5, py: 1, display: 'grid', gridTemplateColumns: `repeat(5, ${SWATCH_PX}px)`, gap: 0.75 }}>
        {DESK_GROUP_PRESET_COLORS.map((color) => {
          const selected = group?.color === color
          const apply = () => {
            if (!group) return
            onSetColor(group.id, color)
            onClose()
          }
          return (
            <Box
              key={color}
              role="button"
              tabIndex={0}
              aria-label={`分组颜色 ${color}`}
              aria-pressed={selected}
              onClick={apply}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                apply()
              }}
              sx={{
                width: SWATCH_PX,
                height: SWATCH_PX,
                borderRadius: 1.5,
                bgcolor: color,
                cursor: 'pointer',
                boxShadow: selected
                  ? (theme) => `0 0 0 2px ${theme.palette.background.paper}, 0 0 0 4px ${color}`
                  : 'var(--deck-shadow-soft)',
                transition: 'transform 120ms ease, filter 120ms ease',
                '&:hover': { transform: 'translateY(-1px) scale(1.06)', filter: 'brightness(1.06)' },
              }}
            />
          )
        })}
      </Box>

      {otherDesks.length > 0 && onMoveToDesk ? (
        <>
          <Divider sx={{ my: 0.5 }} />
          <Typography sx={{ px: 1.5, pt: 0.25, pb: 0.25, fontSize: 11, fontWeight: 600, color: 'text.disabled' }}>
            移到其他桌面
          </Typography>
          <Box sx={{ maxHeight: 168, overflowY: 'auto' }}>
            {otherDesks.map((target) => (
              <MenuItem
                key={target.id}
                onClick={() => {
                  onClose()
                  if (group) onMoveToDesk(group, target.id)
                }}
                sx={{ fontSize: 13, gap: 1 }}
              >
                <Box
                  aria-hidden="true"
                  sx={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    flexShrink: 0,
                    bgcolor: target.color || 'primary.main',
                  }}
                />
                <Typography component="span" noWrap sx={{ fontSize: 13 }}>
                  {target.name}
                </Typography>
              </MenuItem>
            ))}
          </Box>
          <Divider sx={{ my: 0.5 }} />
        </>
      ) : null}

      <MenuItem
        onClick={() => {
          onClose()
          if (group) onDissolve(group)
        }}
        sx={{ fontSize: 13 }}
      >
        仅解散分组
      </MenuItem>
      <MenuItem
        onClick={() => {
          onClose()
          if (group) onRemoveWithSessions(group)
        }}
        sx={{ fontSize: 13, color: 'error.main' }}
      >
        连同组内{itemLabel}移出桌面
      </MenuItem>
    </DependableMenu>
  )
}

function DeskGroupTagRenameForm(props: {
  group: DeskGroupView
  onClose: () => void
  onSubmit: (groupId: string, name: string) => void
}) {
  const { group, onClose, onSubmit } = props
  const [name, setName] = React.useState(() => String(group.name || ''))
  const trimmed = name.trim()

  const submit = () => {
    if (!trimmed) return
    onSubmit(group.id, trimmed)
    onClose()
  }

  return (
    <>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 16.5, flex: 1 }}>
          重命名分组
        </Typography>
        <Button size="small" variant="contained" onClick={submit} disabled={!trimmed}>
          保存
        </Button>
        <IconButton size="small" aria-label="关闭" onClick={onClose}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <TextField
          autoFocus
          size="small"
          label="分组名"
          value={name}
          onChange={(event) => setName(event.target.value)}
          inputProps={{ maxLength: DESK_GROUP_NAME_MAX }}
          fullWidth
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            submit()
          }}
        />
      </DialogContent>
    </>
  )
}

export function DeskGroupTagRenameDialog(props: {
  group: DeskGroupView | null
  onClose: () => void
  onSubmit: (groupId: string, name: string) => void
}) {
  const { group, onClose, onSubmit } = props
  return (
    <DependableDialog open={Boolean(group)} onClose={onClose} maxWidth="xs" fullWidth>
      {group ? <DeskGroupTagRenameForm key={group.id} group={group} onClose={onClose} onSubmit={onSubmit} /> : null}
    </DependableDialog>
  )
}

export function DeskGroupTagRemoveDialog(props: {
  plan: DeskGroupDisbandPlan | null
  itemLabel?: string
  onClose: () => void
  onConfirm: (groupId: string) => void
}) {
  const { plan, itemLabel = '会话', onClose, onConfirm } = props
  return (
    <DependableDialog open={Boolean(plan)} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 16.5, flex: 1 }}>
          移出桌面？
        </Typography>
        <IconButton size="small" aria-label="关闭" onClick={onClose}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <Box sx={{ fontSize: 13, color: 'text.secondary', lineHeight: 1.8 }}>
          分组「{plan?.groupName || ''}」会从工作桌面移除。
          {plan && plan.leavingSessions > 0
            ? `里面的 ${plan.leavingSessions} 条${itemLabel}也会一起移出桌面（不会删除原${itemLabel}记录）。`
            : `分组里没有${itemLabel}，不会带走任何东西。`}
        </Box>
        <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 2 }}>
          <Button size="small" onClick={onClose}>取消</Button>
          <Button
            size="small"
            color="error"
            variant="contained"
            onClick={() => {
              if (!plan) return
              onConfirm(plan.groupId)
              onClose()
            }}
          >
            移出
          </Button>
        </Stack>
      </DialogContent>
    </DependableDialog>
  )
}
