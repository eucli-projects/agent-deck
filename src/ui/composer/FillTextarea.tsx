import * as React from 'react'
import { Box, TextField } from '@mui/material'
import { CustomScrollbarThumbs, useCustomScrollbar } from '../scroll/CustomScrollbar'
import { customScrollbarHiddenSx, customScrollbarRevealSx } from '../scroll/customScrollbars'

const FILL_HOST_SX = {
  flex: '1 1 0',
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
} as const

const FILL_INPUT_SX = {
  flex: '1 1 auto',
  minWidth: 0,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  '& .MuiOutlinedInput-root': {
    flex: '1 1 auto',
    minHeight: 0,
    alignItems: 'stretch',
  },
  '& .MuiInputBase-inputMultiline': {
    flex: '1 1 auto',
    minWidth: 0,
    minHeight: 0,
    height: 'auto !important',
    overflowY: 'auto !important',
    resize: 'none',
  },
} as const

const IME_PROCESSING_KEY_CODE = 229

function buildOutlinedInputSx(radius: number, embedded: boolean) {
  if (embedded) {
    return {
      borderRadius: `${radius}px`,
      bgcolor: 'transparent',
      color: 'var(--deck-text)',
      boxShadow: 'none',
      px: 1.25,
      py: 0.75,
      '&:hover': { bgcolor: 'transparent', boxShadow: 'none' },
      '&.Mui-focused': { bgcolor: 'transparent', boxShadow: 'none' },
    }
  }
  return {
    borderRadius: `${radius}px`,
    bgcolor: 'var(--deck-input-bg)',
    color: 'var(--deck-text)',
    transition: 'background-color 140ms ease, box-shadow 140ms ease',
    '&:hover': { bgcolor: 'var(--deck-hover-bg)' },
    '&.Mui-focused': {
      bgcolor: 'var(--deck-input-focus-bg)',
      boxShadow: '0 0 0 2px var(--deck-accent-ring)',
    },
  }
}

function isImeComposingKeyEvent(
  event: React.KeyboardEvent,
  composingFlag: boolean,
): boolean {
  if (composingFlag) return true
  const nativeEvent = event.nativeEvent as KeyboardEvent & { keyCode?: number }
  if (nativeEvent.isComposing) return true
  return nativeEvent.keyCode === IME_PROCESSING_KEY_CODE || event.key === 'Process'
}

export type FillTextareaProps = {
  value: string
  onChange?: (next: string) => void
  label?: string
  ariaLabel?: string
  placeholder?: string
  minRows?: number
  maxRows?: number
  radius?: number
  fill?: boolean
  /** 嵌入悬浮输入栏外壳时透明铺底，避免双层框线与底色遮挡磨砂通透感。 */
  embedded?: boolean
  disabled?: boolean
  readOnly?: boolean
  inputRef?: React.MutableRefObject<HTMLTextAreaElement | HTMLInputElement | null>
  /** 非组合态单按 Enter 时触发；未传或按 Shift+Enter 时保留原生换行。 */
  onSubmit?: () => void
  onPaste?: (event: React.ClipboardEvent<HTMLDivElement>) => void
}

const FILL_TEXTAREA_DEFAULTS = {
  minRows: 2,
  maxRows: 8,
  radius: 16,
  fill: false,
  embedded: false,
  disabled: false,
  readOnly: false,
}

// 自适应高度（或撑满父级）的多行文本域：内建自定义滚动条与中文输入法组合态防误触 Enter。
export function FillTextarea(props: FillTextareaProps) {
  const {
    value,
    onChange,
    label,
    ariaLabel,
    placeholder,
    minRows,
    maxRows,
    radius,
    fill,
    embedded,
    disabled,
    readOnly,
    inputRef,
    onSubmit,
    onPaste,
  } = { ...FILL_TEXTAREA_DEFAULTS, ...props }

  const boxRef = React.useRef<HTMLDivElement | null>(null)
  const localRef = React.useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
  const composingRef = React.useRef(false)

  const setTextareaRef = React.useCallback(
    (node: HTMLTextAreaElement | HTMLInputElement | null) => {
      localRef.current = node
      if (inputRef) inputRef.current = node
    },
    [inputRef],
  )

  const { metrics, viewport, dragging, beginDrag, updateMetrics } = useCustomScrollbar({
    scrollRef: localRef,
    containerRef: boxRef,
    axis: 'y',
  })

  React.useLayoutEffect(() => {
    updateMetrics()
  }, [value, updateMetrics])

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!onSubmit || disabled || readOnly) return
      if (isImeComposingKeyEvent(event, composingRef.current)) return
      if (event.key !== 'Enter') return
      if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
      event.preventDefault()
      onSubmit()
    },
    [onSubmit, disabled, readOnly],
  )

  return (
    <Box
      ref={boxRef}
      sx={[
        { position: 'relative', minWidth: 0, ...customScrollbarRevealSx },
        fill ? FILL_HOST_SX : null,
      ]}
    >
      <TextField
        fullWidth
        multiline
        label={label}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        minRows={fill ? undefined : minRows}
        maxRows={fill ? undefined : Math.max(minRows, maxRows)}
        inputRef={setTextareaRef}
        onChange={onChange ? (event) => onChange(event.target.value) : undefined}
        onKeyDown={handleKeyDown}
        onPaste={onPaste}
        slotProps={{
          input: {
            readOnly,
          },
          htmlInput: {
            'aria-label': ariaLabel || label || placeholder || '消息输入框',
            onCompositionStart: () => {
              composingRef.current = true
            },
            onCompositionEnd: () => {
              composingRef.current = false
            },
          },
        }}
        sx={[
          {
            '& .MuiOutlinedInput-root': buildOutlinedInputSx(radius, embedded),
            '& .MuiOutlinedInput-root textarea': customScrollbarHiddenSx,
            '& .MuiOutlinedInput-notchedOutline': { border: 0 },
            '&:hover .MuiOutlinedInput-notchedOutline': { border: 0 },
            '& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline': { border: 0 },
          },
          fill ? FILL_INPUT_SX : null,
        ]}
      />
      <CustomScrollbarThumbs metrics={metrics} dragging={dragging} onBeginDrag={beginDrag} viewport={viewport} />
    </Box>
  )
}
