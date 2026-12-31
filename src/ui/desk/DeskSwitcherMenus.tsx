import * as React from 'react'
import { Box, Button, DialogContent, DialogTitle, Divider, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import { DependableDialog, DependableMenu } from '../components/DependableOverlay'
import { DESK_GROUP_PRESET_COLORS, DESK_NAME_MAX } from './model'
import type { DeskSpaceDeletePlan, DeskSpaceSummary } from './types'

export type DeskSpaceMenuState = {
  mouseX: number
  mouseY: number
  desk: DeskSpaceSummary
  canDelete: boolean
} | null

const SWATCH_PX = 20

export function DeskSpaceMenu(props: {
  state: DeskSpaceMenuState
  onClose: () => void
  onRename: (desk: DeskSpaceSummary) => void
  onSetColor: (deskId: string, color: string) => void
  onDelete: (desk: DeskSpaceSummary) => void
}) {
  const { state, onClose, onRename, onSetColor, onDelete } = props
  const desk = state?.desk

  return (
    <DependableMenu
      open={Boolean(state)}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={state ? { top: state.mouseY, left: state.mouseX } : undefined}
      slotProps={{ paper: { sx: { minWidth: 204, py: 0.5 } } }}
    >
      <MenuItem
        onClick={() => {
          onClose()
          if (desk) onRename(desk)
        }}
        sx={{ fontSize: 13 }}
      >
        改名…
      </MenuItem>

      <Box sx={{ px: 1.5, py: 1, display: 'grid', gridTemplateColumns: `repeat(5, ${SWATCH_PX}px)`, gap: 0.75 }}>
        {DESK_GROUP_PRESET_COLORS.map((color) => {
          const selected = desk?.color === color
          const apply = () => {
            if (!desk) return
            onSetColor(desk.id, selected ? '' : color)
            onClose()
          }
          return (
            <Box
              key={color}
              role="button"
              tabIndex={0}
              aria-label={`桌面颜色 ${color}`}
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

      <Divider sx={{ my: 0.5 }} />

      <MenuItem
        disabled={!state?.canDelete}
        onClick={() => {
          onClose()
          if (desk && state?.canDelete) onDelete(desk)
        }}
        sx={{ fontSize: 13, color: state?.canDelete ? 'error.main' : 'text.disabled' }}
      >
        {state?.canDelete ? '删除桌面' : '删除桌面（至少保留一张）'}
      </MenuItem>
    </DependableMenu>
  )
}

function DeskSpaceRenameForm(props: {
  desk: DeskSpaceSummary
  onClose: () => void
  onSubmit: (deskId: string, name: string) => void
}) {
  const { desk, onClose, onSubmit } = props
  const [name, setName] = React.useState(() => String(desk.name || ''))
  const trimmed = name.trim()

  const submit = () => {
    if (!trimmed) return
    onSubmit(desk.id, trimmed)
    onClose()
  }

  return (
    <>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 16.5, flex: 1 }}>
          重命名桌面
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
          label="桌面名称"
          value={name}
          onChange={(event) => setName(event.target.value)}
          inputProps={{ maxLength: DESK_NAME_MAX }}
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

export function DeskSpaceRenameDialog(props: {
  desk: DeskSpaceSummary | null
  onClose: () => void
  onSubmit: (deskId: string, name: string) => void
}) {
  const { desk, onClose, onSubmit } = props
  return (
    <DependableDialog open={Boolean(desk)} onClose={onClose} maxWidth="xs" fullWidth>
      {desk ? <DeskSpaceRenameForm key={desk.id} desk={desk} onClose={onClose} onSubmit={onSubmit} /> : null}
    </DependableDialog>
  )
}

export function DeskSpaceDeleteDialog(props: {
  plan: DeskSpaceDeletePlan | null
  itemLabel?: string
  onClose: () => void
  onConfirm: (deskId: string) => void
}) {
  const { plan, itemLabel = '会话', onClose, onConfirm } = props
  return (
    <DependableDialog open={Boolean(plan)} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 16.5, flex: 1 }}>
          删除桌面？
        </Typography>
        <IconButton size="small" aria-label="关闭" onClick={onClose}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>
      <DialogContent>
        <Box sx={{ fontSize: 13, color: 'text.secondary', lineHeight: 1.8 }}>
          桌面「{plan?.deskName || ''}」将被移除。
          {plan && plan.leavingSessions > 0
            ? `上面的 ${plan.leavingSessions} 条${itemLabel}会从工作桌面移出（不会删除原${itemLabel}记录）。`
            : ''}
        </Box>
        <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 2 }}>
          <Button size="small" onClick={onClose}>取消</Button>
          <Button
            size="small"
            color="error"
            variant="contained"
            onClick={() => {
              if (!plan) return
              onConfirm(plan.deskId)
              onClose()
            }}
          >
            删除
          </Button>
        </Stack>
      </DialogContent>
    </DependableDialog>
  )
}
