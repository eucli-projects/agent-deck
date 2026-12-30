import * as React from 'react'
import { Box, CircularProgress, Stack, Typography } from '@mui/material'
import type { RenderSafetyPolicy } from '../../render/types'
import type { UnifiedRenderEngine } from '../../render/unified/engine'
import { CustomScrollArea } from '../components/CustomScrollArea'
import type { ImageViewerItem } from '../dialogs/ImageDialog'
import { ChatMessageRow } from './ChatMessageRow'
import type { ChatMessageView, ChatReasoningDisplayMode, ElicitationAnswerValue } from './types'

export type ChatMessageListProps = {
  messages: readonly ChatMessageView[]
  sessionKey?: string
  engine?: Pick<UnifiedRenderEngine, 'renderAssistantInto'> | null
  renderSafetyPolicy?: RenderSafetyPolicy
  reasoningDisplayMode?: ChatReasoningDisplayMode
  reasoningRenderMarkdown?: boolean
  loading?: boolean
  autoScroll?: boolean
  topPaddingPx?: number
  bottomPaddingPx?: number
  backToBottomOffsetPx?: number
  emptyState?: React.ReactNode
  submittingPermissionMap?: Readonly<Record<string, string>>
  submittingElicitationIds?: ReadonlySet<string>
  onOpenImage?: (items: readonly ImageViewerItem[], index: number) => void
  onOpenMermaid?: (block: HTMLElement) => void
  onCopyText?: (text: string) => void
  onRespondPermission?: (requestId: string, optionId: string) => void | Promise<void>
  onSubmitElicitation?: (requestId: string, answers: Record<string, ElicitationAnswerValue>) => void | Promise<void>
  onCancelElicitation?: (requestId: string) => void | Promise<void>
}

function collectProseImageItems(container: Element, target: HTMLImageElement): {
  items: ImageViewerItem[]
  index: number
} {
  const images = Array.from(container.querySelectorAll<HTMLImageElement>('.prose img'))
  const items: ImageViewerItem[] = []
  let targetIndex = -1
  for (const img of images) {
    const src = img.getAttribute('src') || img.src || ''
    if (!src) continue
    if (img === target) targetIndex = items.length
    items.push({ src, alt: img.alt || '图片' })
  }
  if (targetIndex < 0) {
    const src = target.getAttribute('src') || target.src || ''
    return { items: src ? [{ src, alt: target.alt || '图片' }] : [], index: 0 }
  }
  return { items, index: targetIndex }
}

// 对话消息流视窗：复用 CustomScrollArea（内置 useStickToBottom 贴底与回底按钮）并统一代理富文本图片点击。
export const ChatMessageList = React.memo(function ChatMessageList(props: ChatMessageListProps) {
  const {
    messages,
    sessionKey = '',
    engine = null,
    renderSafetyPolicy = 'original',
    reasoningDisplayMode = 'collapse-when-done',
    reasoningRenderMarkdown = true,
    loading = false,
    autoScroll = true,
    topPaddingPx = 16,
    bottomPaddingPx = 24,
    backToBottomOffsetPx = 12,
    emptyState,
    submittingPermissionMap,
    submittingElicitationIds,
    onOpenImage,
    onOpenMermaid,
    onCopyText,
    onRespondPermission,
    onSubmitElicitation,
    onCancelElicitation,
  } = props

  const handleViewportClick = React.useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (!onOpenImage) return
      const target = event.target
      if (!(target instanceof HTMLImageElement)) return
      if (target.dataset.deckImg === '1') return
      if (!target.closest('.prose')) return
      const { items, index } = collectProseImageItems(event.currentTarget, target)
      if (items.length > 0) onOpenImage(items, index)
    },
    [onOpenImage],
  )

  return (
    <CustomScrollArea
      key={sessionKey}
      axis="y"
      stickToBottom={autoScroll}
      backToBottom={autoScroll}
      backToBottomOffsetPx={backToBottomOffsetPx}
      onClick={handleViewportClick}
      hostSx={{ flex: 1, minHeight: 0, width: '100%' }}
      scrollSx={{ height: '100%' }}
      contentSx={{
        maxWidth: 960,
        width: '100%',
        mx: 'auto',
        px: { xs: 1.5, sm: 2.5 },
        pt: `${Math.max(12, topPaddingPx)}px`,
        pb: `${Math.max(16, bottomPaddingPx)}px`,
      }}
    >
      {messages.length === 0 ? (
        loading ? (
          <Stack spacing={1} alignItems="center" justifyContent="center" sx={{ py: 8 }}>
            <CircularProgress size={22} />
            <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
              正在加载会话消息…
            </Typography>
          </Stack>
        ) : (
          emptyState || (
            <Box sx={{ py: 8, textAlign: 'center' }}>
              <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
                发送一条消息以开始新的 Agent 调度会话
              </Typography>
            </Box>
          )
        )
      ) : (
        <Stack spacing={1.5} data-testid="chat-message-list">
          {messages.map((message) => (
            <ChatMessageRow
              key={message.id}
              message={message}
              engine={engine}
              renderSafetyPolicy={renderSafetyPolicy}
              reasoningDisplayMode={reasoningDisplayMode}
              reasoningRenderMarkdown={reasoningRenderMarkdown}
              cacheScope={sessionKey}
              submittingPermissionMap={submittingPermissionMap}
              submittingElicitationIds={submittingElicitationIds}
              onOpenImage={onOpenImage}
              onOpenMermaid={onOpenMermaid}
              onCopyText={onCopyText}
              onRespondPermission={onRespondPermission}
              onSubmitElicitation={onSubmitElicitation}
              onCancelElicitation={onCancelElicitation}
            />
          ))}
        </Stack>
      )}
    </CustomScrollArea>
  )
})
