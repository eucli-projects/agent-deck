import * as React from 'react'
import { Box, Button, CircularProgress, Collapse, IconButton, Paper, Stack, Tooltip, Typography } from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { AssistantMessageHost } from '../../render/AssistantMessageHost'
import type { RenderSafetyPolicy } from '../../render/types'
import type { UnifiedRenderEngine } from '../../render/unified/engine'
import type { ImageViewerItem } from '../dialogs/ImageDialog'
import { AssistantReasoningPanel } from './AssistantReasoningPanel'
import { ElicitationFormCard } from './ElicitationFormCard'
import { PermissionApprovalCard } from './PermissionApprovalCard'
import { ToolCallBlock } from './ToolCallBlock'
import type {
  ChatImageAttachment,
  ChatMessageBlock,
  ChatMessageError,
  ChatMessageView,
  ChatReasoningDisplayMode,
  ElicitationAnswerValue,
} from './types'

export type ChatMessageRowProps = {
  message: ChatMessageView
  engine?: Pick<UnifiedRenderEngine, 'renderAssistantInto'> | null
  renderSafetyPolicy?: RenderSafetyPolicy
  reasoningDisplayMode?: ChatReasoningDisplayMode
  reasoningRenderMarkdown?: boolean
  cacheScope?: string
  submittingPermissionMap?: Readonly<Record<string, string>>
  submittingElicitationIds?: ReadonlySet<string>
  onOpenImage?: (items: readonly ImageViewerItem[], index: number) => void
  onOpenMermaid?: (block: HTMLElement) => void
  onCopyText?: (text: string) => void
  onRespondPermission?: (requestId: string, optionId: string) => void | Promise<void>
  onSubmitElicitation?: (requestId: string, answers: Record<string, ElicitationAnswerValue>) => void | Promise<void>
  onCancelElicitation?: (requestId: string) => void | Promise<void>
}

function collectCopyableText(message: ChatMessageView): string {
  if (message.blocks && message.blocks.length > 0) {
    const textParts = message.blocks
      .filter((block): block is Extract<ChatMessageBlock, { kind: 'text' }> => block.kind === 'text')
      .map((block) => block.text.trim())
      .filter(Boolean)
    if (textParts.length > 0) return textParts.join('\n\n')
  }
  return String(message.text || '').trim()
}

function MessageAttachmentsStrip(props: {
  attachments: readonly ChatImageAttachment[]
  onOpenImage?: (items: readonly ImageViewerItem[], index: number) => void
}) {
  const { attachments, onOpenImage } = props
  if (!attachments.length) return null

  const viewerItems: ImageViewerItem[] = attachments.map((item) => ({
    src: item.src,
    alt: item.name || '图片',
  }))

  return (
    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', rowGap: 1 }}>
      {attachments.map((item, index) => (
        <Box
          key={item.id}
          component="img"
          data-deck-img="1"
          src={item.src}
          alt={item.name || '图片'}
          onClick={() => onOpenImage?.(viewerItems, index)}
          sx={{
            width: 148,
            height: 104,
            objectFit: 'cover',
            borderRadius: 2,
            bgcolor: 'var(--deck-surface-muted)',
            boxShadow: 'var(--deck-shadow-soft)',
            cursor: onOpenImage ? 'zoom-in' : 'default',
          }}
        />
      ))}
    </Stack>
  )
}

function MessageErrorBar(props: { error: ChatMessageError }) {
  const { error } = props
  const [expanded, setExpanded] = React.useState(false)
  const hasDetail = Boolean(error.detail && error.detail.trim())

  return (
    <Box
      role="alert"
      data-testid="message-error-bar"
      sx={{
        px: 1.25,
        py: 1,
        borderRadius: 2.5,
        bgcolor: 'var(--deck-danger-soft)',
        color: 'var(--deck-danger)',
      }}
    >
      <Stack direction="row" spacing={0.85} alignItems="flex-start">
        <ErrorOutlineIcon fontSize="small" sx={{ mt: 0.15, flexShrink: 0 }} />
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="body2" sx={{ fontWeight: 800, overflowWrap: 'anywhere' }}>
            {error.message}
          </Typography>
          {error.code ? (
            <Typography variant="caption" sx={{ color: 'var(--deck-danger)', opacity: 0.85 }}>
              错误码：{error.code}
            </Typography>
          ) : null}
        </Box>
        {hasDetail ? (
          <Button
            size="small"
            color="error"
            variant="text"
            aria-expanded={expanded}
            endIcon={expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
            onClick={() => setExpanded((current) => !current)}
            sx={{ minWidth: 0, px: 0.75, borderRadius: 2 }}
          >
            详情
          </Button>
        ) : null}
      </Stack>
      {hasDetail ? (
        <Collapse in={expanded} timeout={160} unmountOnExit>
          <Box
            component="pre"
            sx={{
              m: 0,
              mt: 0.75,
              p: 1,
              borderRadius: 2,
              bgcolor: 'var(--deck-surface)',
              color: 'var(--deck-text)',
              fontFamily: 'ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace',
              fontSize: 12,
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
            }}
          >
            {error.detail}
          </Box>
        </Collapse>
      ) : null}
    </Box>
  )
}

function renderTextContent(args: {
  key?: string
  messageId: string
  text: string
  streaming: boolean
  rich: boolean
  engine?: Pick<UnifiedRenderEngine, 'renderAssistantInto'> | null
  renderSafetyPolicy: RenderSafetyPolicy
  cacheScope: string
  onOpenMermaid?: (block: HTMLElement) => void
}): React.ReactNode {
  if (!args.text) return null
  if (args.rich && args.engine) {
    return (
      <AssistantMessageHost
        key={args.key}
        engine={args.engine}
        className="prose"
        text={args.text}
        messageId={args.messageId}
        renderSafetyPolicy={args.renderSafetyPolicy}
        streaming={args.streaming}
        cacheScope={args.cacheScope}
        onOpenMermaid={args.onOpenMermaid}
      />
    )
  }
  return (
    <Typography
      key={args.key}
      variant="body2"
      sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word', lineHeight: 1.65 }}
    >
      {args.text}
    </Typography>
  )
}

function renderAssistantBlock(
  block: ChatMessageBlock,
  props: ChatMessageRowProps,
): React.ReactNode {
  const renderSafetyPolicy = props.renderSafetyPolicy ?? 'original'
  const cacheScope = props.cacheScope ?? ''

  if (block.kind === 'text') {
    return renderTextContent({
      key: block.id,
      messageId: `${props.message.id}:${block.id}`,
      text: block.text,
      streaming: Boolean(props.message.streaming),
      rich: true,
      engine: props.engine,
      renderSafetyPolicy,
      cacheScope,
      onOpenMermaid: props.onOpenMermaid,
    })
  }

  if (block.kind === 'reasoning') {
    return (
      <AssistantReasoningPanel
        key={block.id}
        id={`${props.message.id}:${block.id}`}
        text={block.text}
        active={block.active ?? Boolean(props.message.streaming)}
        durationMs={block.durationMs}
        displayMode={props.reasoningDisplayMode ?? 'collapse-when-done'}
        renderMarkdown={props.reasoningRenderMarkdown ?? true}
        engine={props.engine}
        renderSafetyPolicy={renderSafetyPolicy}
        cacheScope={cacheScope}
        onOpenMermaid={props.onOpenMermaid}
      />
    )
  }

  if (block.kind === 'tool_call') {
    return <ToolCallBlock key={block.id} toolCall={block.toolCall} onCopyText={props.onCopyText} />
  }

  if (block.kind === 'permission') {
    const reqId = block.permission.requestId
    return (
      <PermissionApprovalCard
        key={block.id}
        request={block.permission}
        submittingOptionId={props.submittingPermissionMap?.[reqId] || ''}
        onRespond={props.onRespondPermission}
      />
    )
  }

  return (
    <ElicitationFormCard
      key={block.id}
      request={block.elicitation}
      submitting={props.submittingElicitationIds?.has(block.elicitation.requestId) ?? false}
      onSubmit={props.onSubmitElicitation}
      onCancel={props.onCancelElicitation}
    />
  )
}

const SENDER_LAYOUT = {
  user: {
    justify: 'flex-end' as const,
    defaultAuthor: '你',
    bg: 'var(--deck-accent-soft)',
    boxShadow: 'var(--deck-shadow-soft)',
    borderRadius: '14px',
    px: 1.75,
    py: 1.15,
    fullWidth: false,
    surface: 'card' as const,
  },
  system: {
    justify: 'center' as const,
    defaultAuthor: '系统',
    bg: 'var(--deck-surface-muted)',
    boxShadow: 'none',
    borderRadius: '14px',
    px: 1.75,
    py: 1.15,
    fullWidth: true,
    surface: 'card' as const,
  },
  assistant: {
    justify: 'flex-start' as const,
    defaultAuthor: 'Agent',
    bg: 'transparent',
    boxShadow: 'none',
    borderRadius: 0,
    px: 0.5,
    py: 0.5,
    fullWidth: true,
    surface: 'transparent' as const,
  },
}

function MessageBodyContent(props: ChatMessageRowProps) {
  const { message, engine, renderSafetyPolicy = 'original', cacheScope = '', onOpenMermaid } = props
  if (message.blocks && message.blocks.length > 0) {
    return (
      <Stack spacing={1} sx={{ minWidth: 0 }}>
        {message.blocks.map((block) => renderAssistantBlock(block, props))}
      </Stack>
    )
  }
  return renderTextContent({
    messageId: message.id,
    text: message.text || '',
    streaming: Boolean(message.streaming),
    rich: message.sender === 'assistant',
    engine,
    renderSafetyPolicy,
    cacheScope,
    onOpenMermaid,
  })
}

function MessageHeader(props: {
  authorLabel: string
  timestampText?: string
  metaText?: string
  streaming?: boolean
  copyableText: string
  onCopyText?: (text: string) => void
}) {
  const { authorLabel, timestampText, metaText, streaming, copyableText, onCopyText } = props
  return (
    <Stack direction="row" spacing={0.85} alignItems="center" sx={{ minWidth: 0 }}>
      <Typography variant="caption" sx={{ fontWeight: 900, color: 'var(--deck-text)' }} noWrap>
        {authorLabel}
      </Typography>
      {streaming ? <CircularProgress size={12} thickness={5} /> : null}
      {metaText ? (
        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }} noWrap>
          {metaText}
        </Typography>
      ) : null}
      <Box sx={{ flex: 1, minWidth: 4 }} />
      {timestampText ? (
        <Typography
          variant="caption"
          sx={{ color: 'var(--deck-text-muted)', fontVariantNumeric: 'tabular-nums' }}
          noWrap
        >
          {timestampText}
        </Typography>
      ) : null}
      {onCopyText && copyableText ? (
        <Tooltip title="复制消息">
          <IconButton
            size="small"
            aria-label="复制消息"
            onClick={() => onCopyText(copyableText)}
            sx={{ p: 0.35, color: 'var(--deck-text-muted)' }}
          >
            <ContentCopyIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
      ) : null}
    </Stack>
  )
}

// 单条对话消息行：区分用户 / 助手 / 系统视图，整合富文本块、思考、工具、审批、提问与错误条。
export const ChatMessageRow = React.memo(function ChatMessageRow(props: ChatMessageRowProps) {
  const { message, onOpenImage, onCopyText } = props
  const layout = SENDER_LAYOUT[message.sender]
  const copyableText = collectCopyableText(message)
  const attachments = message.attachments ?? []

  return (
    <Stack
      direction="row"
      justifyContent={layout.justify}
      data-message-id={message.id}
      data-message-sender={message.sender}
    >
      <Paper
        elevation={0}
        data-message-surface={layout.surface}
        sx={{
          width: layout.fullWidth ? '100%' : 'auto',
          maxWidth: layout.fullWidth ? '100%' : '82%',
          minWidth: 0,
          px: layout.px,
          py: layout.py,
          borderRadius: layout.borderRadius,
          bgcolor: layout.bg,
          backgroundImage: 'none',
          color: 'var(--deck-text)',
          boxShadow: layout.boxShadow,
        }}
      >
        <Stack spacing={1} sx={{ minWidth: 0 }}>
          <MessageHeader
            authorLabel={message.authorName || layout.defaultAuthor}
            timestampText={message.timestampText}
            metaText={message.metaText}
            streaming={message.streaming}
            copyableText={copyableText}
            onCopyText={onCopyText}
          />
          {attachments.length > 0 ? (
            <MessageAttachmentsStrip attachments={attachments} onOpenImage={onOpenImage} />
          ) : null}
          <MessageBodyContent {...props} />
          {message.error ? <MessageErrorBar error={message.error} /> : null}
        </Stack>
      </Paper>
    </Stack>
  )
})
