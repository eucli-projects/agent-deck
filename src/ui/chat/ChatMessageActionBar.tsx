import * as React from 'react'
import { CircularProgress, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'

// 与 MUI size="small" IconButton 的实际高度一致：底栏常驻并锁定高度，
// 悬停或键盘聚焦显隐操作按钮时不会改变消息行高度，避免滚动位置跳动。
export const MESSAGE_ROW_ACTION_BAR_HEIGHT = 28

export type ChatMessageActionBarProps = {
  revealed: boolean
  metaText: string
  streaming?: boolean
  copyableText: string
  onCopyText?: (text: string) => void
}

export const ChatMessageActionBar = React.memo(function ChatMessageActionBar(
  props: ChatMessageActionBarProps,
) {
  const { revealed, metaText, streaming = false, copyableText, onCopyText } = props
  const canCopy = Boolean(onCopyText && copyableText)

  return (
    <Stack
      direction="row"
      spacing={0.5}
      justifyContent="flex-end"
      alignItems="center"
      data-deck-message-actions={revealed ? 'revealed' : 'hidden'}
      style={{ height: MESSAGE_ROW_ACTION_BAR_HEIGHT }}
      sx={{ mt: 0.25, px: 0.5, minWidth: 0 }}
    >
      {streaming ? <CircularProgress size={12} thickness={5} /> : null}
      {metaText ? (
        <Typography
          variant="caption"
          data-deck-message-meta="true"
          sx={{
            color: 'var(--deck-text-muted)',
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            mr: canCopy && revealed ? 0.25 : 0,
          }}
        >
          {metaText}
        </Typography>
      ) : null}
      {revealed && canCopy ? (
        <Tooltip title="复制消息">
          <IconButton
            size="small"
            aria-label="复制消息"
            onClick={() => onCopyText?.(copyableText)}
            sx={{ p: 0.35, color: 'var(--deck-text-muted)', '&:hover': { color: 'var(--deck-text)' } }}
          >
            <ContentCopyIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
      ) : null}
    </Stack>
  )
})
