import * as React from 'react'
import { Button, DialogContent, DialogTitle, IconButton, Stack, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import { DependableDialog } from '../components/DependableOverlay'

export type ConfirmDialogTone = 'primary' | 'warning' | 'error'

export type ConfirmDialogProps = {
  open: boolean
  title: string
  description?: React.ReactNode
  detail?: React.ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone?: ConfirmDialogTone
  confirmDisabled?: boolean
  onCancel: () => void
  onConfirm: () => void
}

// 通用确认弹窗：完全通过纯 props 驱动，零外部业务控制器耦合，无底部栏。
export const ConfirmDialog = React.memo(
  function ConfirmDialog(props: ConfirmDialogProps) {
    const {
      open,
      title,
      description,
      detail,
      confirmLabel = '确认',
      cancelLabel = '取消',
      tone = 'error',
      confirmDisabled = false,
      onCancel,
      onConfirm,
    } = props

    return (
      <DependableDialog open={open} onClose={onCancel} fullWidth maxWidth="xs">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 16.5, minWidth: 0 }}>
            {title}
          </Typography>
          <IconButton size="small" aria-label="关闭" onClick={onCancel} sx={{ flexShrink: 0 }}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          {description ? (
            typeof description === 'string' ? (
              <Typography variant="body2">{description}</Typography>
            ) : (
              description
            )
          ) : null}
          {detail ? (
            typeof detail === 'string' ? (
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                {detail}
              </Typography>
            ) : (
              detail
            )
          ) : null}
          <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 2 }}>
            <Button size="small" onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button size="small" color={tone} variant="contained" disabled={confirmDisabled} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </Stack>
        </DialogContent>
      </DependableDialog>
    )
  },
  (prev, next) => !prev.open && !next.open,
)
