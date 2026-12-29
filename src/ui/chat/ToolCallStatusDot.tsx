import * as React from 'react'
import { Box } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import PauseIcon from '@mui/icons-material/Pause'
import { toolCallPhase, toolPhaseVisual, type ToolPhaseVisual } from './toolCallState'
import type { ChatToolCallStatus } from './types'

const PHASE_GLYPHS: Record<ToolPhaseVisual['glyph'], React.ReactNode> = {
  check: <CheckIcon sx={{ fontSize: 14 }} />,
  cross: <CloseIcon sx={{ fontSize: 14 }} />,
  pause: <PauseIcon sx={{ fontSize: 13 }} />,
  dot: <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: 'currentColor' }} />,
}

export type ToolCallStatusDotProps = {
  status: ChatToolCallStatus
}

// 状态圆：淡色底 + 同色系符号，遵循无线条视觉，颜色全部来自 --deck-* 语义令牌。
export function ToolCallStatusDot(props: ToolCallStatusDotProps) {
  const phase = toolCallPhase(props.status)
  const visual = toolPhaseVisual(phase)

  return (
    <Box
      role="img"
      aria-label={visual.label}
      data-tool-phase={phase}
      sx={{
        width: 20,
        height: 20,
        flexShrink: 0,
        borderRadius: '50%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: visual.bgcolor,
        color: visual.color,
      }}
    >
      {PHASE_GLYPHS[visual.glyph]}
    </Box>
  )
}
