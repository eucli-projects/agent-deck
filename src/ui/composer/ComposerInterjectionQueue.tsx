import * as React from 'react'
import { Box, Button, Chip, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined'
import type { ComposerInterjectionAttachmentSummary, ComposerInterjectionItem } from './types'

function formatAttachmentLabel(attachments?: readonly ComposerInterjectionAttachmentSummary[]): string {
  if (!attachments || !attachments.length) return ''
  if (attachments.length === 1) return attachments[0]?.name || '图片'
  return `${attachments.length} 张图片`
}

export type ComposerInterjectionQueueProps = {
  items: readonly ComposerInterjectionItem[]
  disabled?: boolean
  onRemove: (interjectionId: string) => void
  onClear: () => void
}

// 运行中待发送插话队列：无线条视觉，纯 --deck-* 主题令牌。
export const ComposerInterjectionQueue = React.memo(function ComposerInterjectionQueue(
  props: ComposerInterjectionQueueProps,
) {
  const { items, disabled = false, onRemove, onClear } = props
  if (!items.length) return null

  return (
    <Box
      data-testid="interjection-queue"
      sx={{
        borderRadius: 2.5,
        bgcolor: 'var(--deck-surface-muted)',
        px: 1.25,
        py: 0.85,
      }}
    >
      <Stack spacing={0.6}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          <Typography variant="caption" sx={{ fontWeight: 700, color: 'var(--deck-text-muted)' }}>
            排队待插话（{items.length}）· 当前回合完成后按序发送
          </Typography>
          <Button
            size="small"
            color="inherit"
            disabled={disabled}
            data-testid="interjection-clear-btn"
            onClick={onClear}
            sx={{
              minWidth: 0,
              px: 0.75,
              py: 0.15,
              fontSize: 12,
              lineHeight: 1.4,
              color: 'var(--deck-text-muted)',
              borderRadius: 1.5,
              '&:hover': { bgcolor: 'var(--deck-hover-bg)', color: 'var(--deck-text)' },
            }}
          >
            清空
          </Button>
        </Box>

        <Stack spacing={0.5} sx={{ maxHeight: 140, overflowY: 'auto' }}>
          {items.map((item, index) => {
            const attachmentLabel = formatAttachmentLabel(item.attachments)
            const hasText = item.text.length > 0
            return (
              <Box
                key={item.id}
                data-testid="interjection-item"
                data-interjection-id={item.id}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.75,
                  px: 1,
                  py: 0.55,
                  borderRadius: 2,
                  bgcolor: 'var(--deck-surface)',
                }}
              >
                <Typography
                  variant="caption"
                  sx={{ minWidth: 16, fontWeight: 700, color: 'var(--deck-text-muted)', flexShrink: 0 }}
                >
                  {index + 1}.
                </Typography>

                <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                  {hasText ? (
                    <Typography
                      variant="body2"
                      sx={{
                        fontSize: 13,
                        lineHeight: 1.35,
                        color: 'var(--deck-text)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        maxWidth: '100%',
                      }}
                    >
                      {item.text}
                    </Typography>
                  ) : null}

                  {attachmentLabel ? (
                    <Chip
                      size="small"
                      icon={<ImageOutlinedIcon sx={{ fontSize: 14 }} />}
                      label={attachmentLabel}
                      sx={{
                        height: 20,
                        fontSize: 11,
                        bgcolor: 'var(--deck-accent-soft)',
                        color: 'var(--deck-text)',
                        '& .MuiChip-label': { px: 0.75 },
                      }}
                    />
                  ) : null}
                </Box>

                <Tooltip title="撤销此条插话" placement="top">
                  <span>
                    <IconButton
                      size="small"
                      disabled={disabled}
                      aria-label="撤销此条插话"
                      data-testid="interjection-remove-btn"
                      onClick={() => onRemove(item.id)}
                      sx={{
                        p: 0.25,
                        color: 'var(--deck-text-muted)',
                        '&:hover': { color: 'var(--deck-danger)' },
                      }}
                    >
                      <CloseIcon sx={{ fontSize: 15 }} />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
            )
          })}
        </Stack>
      </Stack>
    </Box>
  )
})
