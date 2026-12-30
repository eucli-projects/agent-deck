import * as React from 'react'
import { Box, Button, IconButton, Stack, Tooltip, Typography } from '@mui/material'
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined'
import CloseIcon from '@mui/icons-material/Close'
import { colorMixVar } from '../theme/deckMuiTheme'
import { ComposerInterjectionQueue } from './ComposerInterjectionQueue'
import {
  COMPOSER_ACTION_BUTTON_GAP,
  COMPOSER_ACTION_BUTTON_HEIGHT,
  COMPOSER_ACTION_BUTTON_WIDTH,
  COMPOSER_ACTION_COLUMN_HEIGHT,
} from './composerMetrics'
import { FillTextarea } from './FillTextarea'
import type { ComposerImageAttachment, ComposerInterjectionItem } from './types'

const ACTION_BUTTON_SX = {
  width: COMPOSER_ACTION_BUTTON_WIDTH,
  minWidth: COMPOSER_ACTION_BUTTON_WIDTH,
  height: COMPOSER_ACTION_BUTTON_HEIGHT,
  px: 0,
  flexShrink: 0,
  borderRadius: '999px',
  fontWeight: 800,
  boxShadow: 'none',
} as const

function extractPastedImages(clipboard: DataTransfer | null | undefined): File[] {
  if (!clipboard) return []
  const files: File[] = []
  if (clipboard.items && clipboard.items.length > 0) {
    for (const item of Array.from(clipboard.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) files.push(file)
      }
    }
  }
  if (files.length === 0 && clipboard.files && clipboard.files.length > 0) {
    for (const file of Array.from(clipboard.files)) {
      if (file.type.startsWith('image/')) files.push(file)
    }
  }
  return files
}

function AttachmentStrip(props: {
  attachments: readonly ComposerImageAttachment[]
  disabled: boolean
  onRemove?: (attachmentId: string) => void
  onPreview?: (attachments: readonly ComposerImageAttachment[], index: number) => void
}) {
  const { attachments, disabled, onRemove, onPreview } = props
  if (!attachments.length) return null

  return (
    <Stack direction="row" spacing={1} data-testid="composer-attachments" sx={{ flexWrap: 'wrap', rowGap: 1 }}>
      {attachments.map((item, index) => (
        <Box
          key={item.id}
          data-composer-attachment-id={item.id}
          sx={{
            position: 'relative',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.75,
            pr: onRemove ? 3.5 : 1,
            pl: 0.5,
            py: 0.5,
            borderRadius: 2,
            bgcolor: 'var(--deck-surface-muted)',
            boxShadow: 'var(--deck-shadow-soft)',
            maxWidth: 220,
          }}
        >
          <Box
            component="img"
            src={item.src}
            alt={item.name || '图片'}
            onClick={() => onPreview?.(attachments, index)}
            sx={{
              width: 44,
              height: 44,
              objectFit: 'cover',
              borderRadius: 1.5,
              flexShrink: 0,
              cursor: onPreview ? 'zoom-in' : 'default',
            }}
          />
          <Typography variant="caption" sx={{ color: 'var(--deck-text)', fontWeight: 700 }} noWrap>
            {item.name || '图片'}
          </Typography>
          {onRemove ? (
            <IconButton
              size="small"
              disabled={disabled}
              aria-label={`移除附件 ${item.name || '图片'}`}
              onClick={() => onRemove(item.id)}
              sx={{
                position: 'absolute',
                top: 4,
                right: 4,
                p: 0.25,
                bgcolor: 'var(--deck-surface)',
                color: 'var(--deck-text-muted)',
                '&:hover': { color: 'var(--deck-danger)' },
              }}
            >
              <CloseIcon sx={{ fontSize: 14 }} />
            </IconButton>
          ) : null}
        </Box>
      ))}
    </Stack>
  )
}

export type ChatComposerProps = {
  value: string
  onChange: (next: string) => void
  onSend: () => void
  onStop?: () => void
  running?: boolean
  canInterject?: boolean
  disabled?: boolean
  sending?: boolean
  placeholder?: string
  minRows?: number
  maxRows?: number
  radius?: number
  surfaceOpacity?: number
  surfaceBlur?: number
  canAttachImages?: boolean
  attachments?: readonly ComposerImageAttachment[]
  onAddFiles?: (files: readonly File[]) => void
  onRemoveAttachment?: (attachmentId: string) => void
  onPreviewAttachment?: (attachments: readonly ComposerImageAttachment[], index: number) => void
  interjections?: readonly ComposerInterjectionItem[]
  onRemoveInterjection?: (interjectionId: string) => void
  onClearInterjections?: () => void
  /** 顶部插槽：可承载 Agent 选择、工作目录或运行态选项条。 */
  topSlot?: React.ReactNode
  /** 底栏左侧插槽：可承载动态选项、权限模式或用量读数。 */
  toolbarStart?: React.ReactNode
  inputRef?: React.MutableRefObject<HTMLTextAreaElement | HTMLInputElement | null>
}

function ComposerToolbarRow(props: {
  disabled: boolean
  canAttachImages: boolean
  onAddFiles?: (files: readonly File[]) => void
  toolbarStart?: React.ReactNode
  running: boolean
  isInterjectMode: boolean
  sendDisabled: boolean
  onStop?: () => void
  onSend: () => void
}) {
  const {
    disabled,
    canAttachImages,
    onAddFiles,
    toolbarStart,
    running,
    isInterjectMode,
    sendDisabled,
    onStop,
    onSend,
  } = props
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)

  const handleFileInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files ? Array.from(event.target.files) : []
    event.target.value = ''
    if (selected.length > 0 && onAddFiles) onAddFiles(selected)
  }

  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 0.75, flexWrap: 'wrap', px: 0.25 }}>
      <Box
        data-area="composer-toolbar"
        sx={{
          display: 'flex',
          alignItems: 'center',
          alignContent: 'flex-end',
          gap: 0.65,
          rowGap: 0.65,
          flexWrap: 'wrap',
          flex: 1,
          minWidth: 0,
          minHeight: `${COMPOSER_ACTION_COLUMN_HEIGHT}px`,
        }}
      >
        {canAttachImages && onAddFiles ? (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              aria-hidden="true"
              data-testid="composer-file-input"
              onChange={handleFileInputChange}
            />
            <Tooltip title="添加图片附件">
              <span>
                <IconButton
                  size="small"
                  disabled={disabled}
                  aria-label="添加图片附件"
                  onClick={() => fileInputRef.current?.click()}
                  sx={{
                    borderRadius: 2,
                    bgcolor: 'var(--deck-surface-muted)',
                    color: 'var(--deck-text-muted)',
                    '&:hover': { bgcolor: 'var(--deck-hover-bg)', color: 'var(--deck-text)' },
                  }}
                >
                  <AddPhotoAlternateOutlinedIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </>
        ) : null}
        {toolbarStart}
      </Box>

      <Box
        data-area="composer-actions"
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: `${COMPOSER_ACTION_BUTTON_GAP}px`,
          flexShrink: 0,
        }}
      >
        {running && onStop ? (
          <Button
            variant="contained"
            color="error"
            onClick={onStop}
            disabled={disabled}
            sx={ACTION_BUTTON_SX}
          >
            停止
          </Button>
        ) : null}

        <Button
          variant="contained"
          color="primary"
          onClick={onSend}
          disabled={sendDisabled}
          data-send-mode={isInterjectMode ? 'interject' : 'send'}
          title={isInterjectMode ? '排入插话队列（当前回合完成后按序发送）' : '发送消息'}
          sx={ACTION_BUTTON_SX}
        >
          {isInterjectMode ? '插话' : '发送'}
        </Button>
      </Box>
    </Box>
  )
}

function defaultComposerPlaceholder(isInterjectMode: boolean): string {
  return isInterjectMode
    ? '运行中可继续输入插话，当前回合完成后按序发送…（Enter 排队 / Shift+Enter 换行）'
    : '输入消息…（Enter 发送 / Shift+Enter 换行；支持粘贴图片）'
}

const COMPOSER_DEFAULTS = {
  running: false,
  canInterject: true,
  disabled: false,
  sending: false,
  minRows: 2,
  maxRows: 8,
  radius: 20,
  surfaceOpacity: 86,
  surfaceBlur: 10,
  canAttachImages: true,
  attachments: [] as readonly ComposerImageAttachment[],
  interjections: [] as readonly ComposerInterjectionItem[],
}

function resolveComposerDerived(
  value: string,
  opts: typeof COMPOSER_DEFAULTS & Pick<ChatComposerProps, 'onRemoveInterjection' | 'onClearInterjections'>,
) {
  const isInterjectMode = opts.running && opts.canInterject
  const hasPayload = Boolean(value.trim()) || opts.attachments.length > 0
  const sendDisabled = opts.disabled || opts.sending || !hasPayload || (opts.running && !opts.canInterject)
  const showInterjections =
    opts.running &&
    opts.interjections.length > 0 &&
    Boolean(opts.onRemoveInterjection && opts.onClearInterjections)
  return { isInterjectMode, sendDisabled, showInterjections }
}

// 纯 props 多模态输入框：支持草稿、图片粘贴/选择、运行中插话队列与可插槽化调度选项。
export function ChatComposer(props: ChatComposerProps) {
  const opts = { ...COMPOSER_DEFAULTS, ...props }
  const { isInterjectMode, sendDisabled, showInterjections } = resolveComposerDerived(opts.value, opts)

  const handlePaste = React.useCallback(
    (event: React.ClipboardEvent<HTMLDivElement>) => {
      if (!opts.canAttachImages || !opts.onAddFiles || opts.disabled) return
      const images = extractPastedImages(event.clipboardData)
      if (!images.length) return
      event.preventDefault()
      opts.onAddFiles(images)
    },
    [opts.canAttachImages, opts.onAddFiles, opts.disabled],
  )

  const triggerSend = React.useCallback(() => {
    if (!sendDisabled) opts.onSend()
  }, [sendDisabled, opts.onSend])

  const backdrop = opts.surfaceBlur > 0 ? `blur(${opts.surfaceBlur}px)` : 'none'

  return (
    <Box
      data-area="chat-composer"
      data-surface-opacity={String(opts.surfaceOpacity)}
      data-surface-blur={String(opts.surfaceBlur)}
      sx={{
        p: 1.5,
        borderRadius: `${opts.radius}px`,
        border: `1px solid ${colorMixVar('--deck-border', 75)}`,
        bgcolor: colorMixVar('--deck-surface', opts.surfaceOpacity),
        boxShadow: 'var(--deck-shadow-strong)',
        backdropFilter: backdrop,
        WebkitBackdropFilter: backdrop,
      }}
    >
      <Stack spacing={1}>
        {opts.topSlot}

        {showInterjections ? (
          <ComposerInterjectionQueue
            items={opts.interjections}
            disabled={opts.disabled}
            onRemove={opts.onRemoveInterjection!}
            onClear={opts.onClearInterjections!}
          />
        ) : null}

        <AttachmentStrip
          attachments={opts.attachments}
          disabled={opts.disabled}
          onRemove={opts.onRemoveAttachment}
          onPreview={opts.onPreviewAttachment}
        />

        <FillTextarea
          value={opts.value}
          onChange={opts.onChange}
          placeholder={opts.placeholder ?? defaultComposerPlaceholder(isInterjectMode)}
          minRows={opts.minRows}
          maxRows={opts.maxRows}
          radius={Math.max(12, opts.radius - 4)}
          embedded
          disabled={opts.disabled}
          inputRef={opts.inputRef}
          onSubmit={triggerSend}
          onPaste={handlePaste}
        />

        <ComposerToolbarRow
          disabled={opts.disabled}
          canAttachImages={opts.canAttachImages}
          onAddFiles={opts.onAddFiles}
          toolbarStart={opts.toolbarStart}
          running={opts.running}
          isInterjectMode={isInterjectMode}
          sendDisabled={sendDisabled}
          onStop={opts.onStop}
          onSend={triggerSend}
        />
      </Stack>
    </Box>
  )
}
