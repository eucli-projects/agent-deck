import * as React from 'react'
import { Button, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material'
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

// 通用确认弹窗：完全通过纯 props 驱动，零外部业务控制器耦合。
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
        <DialogTitle>{title}</DialogTitle>
        <DialogContent dividers>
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
        </DialogContent>
        <DialogActions>
          <Button onClick={onCancel}>{cancelLabel}</Button>
          <Button color={tone} variant="contained" disabled={confirmDisabled} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </DialogActions>
      </DependableDialog>
    )
  },
  (prev, next) => !prev.open && !next.open,
)
