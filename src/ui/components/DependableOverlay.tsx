import * as React from 'react'
import {
  Dialog,
  Menu,
  Popover,
  type DialogProps,
  type MenuProps,
  type PopoverProps,
  type SxProps,
  type Theme,
} from '@mui/material'
import { scheduleTimeoutTask } from '../scheduling/frameBudget'
import { OVERLAY_UNMOUNT_DELAY_MS } from '../theme/overlayTransition'

// 弹层关闭后确定性卸载守卫：关闭瞬间禁用指针交互，在固定退场时长后强制卸下，
// 防止底层过渡回调悬空导致模态遮罩永久拦截点击。
function useDependableOverlayPresence(open: boolean): boolean {
  const [unmountReady, setUnmountReady] = React.useState(false)

  React.useEffect(() => {
    if (open) {
      setUnmountReady(false)
      return
    }
    const task = scheduleTimeoutTask(() => setUnmountReady(true), OVERLAY_UNMOUNT_DELAY_MS)
    return () => task.cancel()
  }, [open])

  return open || !unmountReady
}

const CLOSING_INTERACTION_GUARD = { pointerEvents: 'none' } as const

function overlaySx(sx: SxProps<Theme> | undefined, open: boolean): SxProps<Theme> | undefined {
  if (open) return sx
  if (sx == null) return CLOSING_INTERACTION_GUARD
  return [...(Array.isArray(sx) ? sx : [sx]), CLOSING_INTERACTION_GUARD]
}

export function DependablePopover(props: PopoverProps) {
  const { open = false, sx, ...rest } = props
  const present = useDependableOverlayPresence(Boolean(open))
  if (!present) return null
  return <Popover open={open} sx={overlaySx(sx, Boolean(open))} {...rest} />
}

export function DependableMenu(props: MenuProps) {
  const { open = false, sx, ...rest } = props
  const present = useDependableOverlayPresence(Boolean(open))
  if (!present) return null
  return <Menu open={open} sx={overlaySx(sx, Boolean(open))} {...rest} />
}

export function DependableDialog(props: DialogProps) {
  const { open = false, sx, ...rest } = props
  const present = useDependableOverlayPresence(Boolean(open))
  if (!present) return null
  return <Dialog open={open} sx={overlaySx(sx, Boolean(open))} {...rest} />
}
