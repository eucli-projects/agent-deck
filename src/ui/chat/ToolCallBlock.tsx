import * as React from 'react'
import { Box, Collapse, IconButton, Paper, Stack, Tooltip, Typography } from '@mui/material'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { CustomScrollArea } from '../components/CustomScrollArea'
import { prettyJsonText } from '../utils/text'
import { formatDurationMs } from '../utils/time'
import { ToolCallStatusDot } from './ToolCallStatusDot'
import { toolCallPhase, toolCallStatusText, toolPhaseVisual } from './toolCallState'
import type { ChatToolCallView } from './types'

const TOOL_BODY_MAX_HEIGHT_PX = 320
const FIELD_COLLAPSE_CHARS = 120
const FIELD_COLLAPSE_LINES = 3

const MONO_PRE_SX = {
  m: 0,
  fontFamily: 'ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace',
  fontSize: 12.5,
  lineHeight: 1.55,
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  wordBreak: 'break-word',
  color: 'var(--deck-text)',
} as const

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function formatFieldValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === null) return 'null'
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return prettyJsonText(value)
}

function shouldCollapseText(text: string): boolean {
  return text.length > FIELD_COLLAPSE_CHARS || text.split('\n').length > FIELD_COLLAPSE_LINES
}

function ToolInputFieldRow(props: { name: string; value: unknown }) {
  const text = formatFieldValue(props.value)
  const collapsible = shouldCollapseText(text)
  const [expanded, setExpanded] = React.useState(false)
  const clamped = collapsible && !expanded

  return (
    <Box
      data-tool-field={props.name}
      sx={{
        display: 'grid',
        gridTemplateColumns: '124px minmax(0, 1fr)',
        gap: 1.25,
        px: 1,
        py: 0.65,
        borderRadius: 1.5,
        '&:nth-of-type(odd)': { bgcolor: 'var(--deck-surface-muted)' },
      }}
    >
      <Typography
        component="span"
        variant="caption"
        sx={{ color: 'var(--deck-text-muted)', fontWeight: 700, overflowWrap: 'anywhere' }}
      >
        {props.name}
      </Typography>
      <Box sx={{ minWidth: 0 }}>
        <Box
          component="pre"
          sx={{
            ...MONO_PRE_SX,
            ...(clamped
              ? {
                  display: '-webkit-box',
                  WebkitLineClamp: FIELD_COLLAPSE_LINES,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }
              : null),
          }}
        >
          {text}
        </Box>
        {collapsible ? (
          <Box
            component="button"
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? `收起字段 ${props.name}` : `展开字段 ${props.name}`}
            onClick={() => setExpanded((current) => !current)}
            sx={{
              mt: 0.25,
              p: 0,
              border: 0,
              background: 'none',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 12,
              fontWeight: 700,
              color: 'var(--deck-accent)',
            }}
          >
            {expanded ? '收起' : '展开'}
          </Box>
        ) : null}
      </Box>
    </Box>
  )
}

function ToolInputSection(props: { input: unknown }) {
  if (props.input === undefined || props.input === null) return null
  if (isPlainRecord(props.input)) {
    const entries = Object.entries(props.input)
    if (!entries.length) return null
    return (
      <Stack spacing={0.35}>
        <Typography variant="caption" sx={{ fontWeight: 800, color: 'var(--deck-text-muted)' }}>
          输入参数
        </Typography>
        <Box>
          {entries.map(([key, value]) => (
            <ToolInputFieldRow key={key} name={key} value={value} />
          ))}
        </Box>
      </Stack>
    )
  }
  const formatted = prettyJsonText(props.input)
  if (!formatted) return null
  return (
    <Stack spacing={0.35}>
      <Typography variant="caption" sx={{ fontWeight: 800, color: 'var(--deck-text-muted)' }}>
        输入参数
      </Typography>
      <Box sx={{ p: 1, borderRadius: 2, bgcolor: 'var(--deck-surface-muted)' }}>
        <Box component="pre" sx={MONO_PRE_SX}>
          {formatted}
        </Box>
      </Box>
    </Stack>
  )
}

function ToolTextBlock(props: {
  label: string
  content?: string
  tone?: 'default' | 'danger'
  testId?: string
}) {
  if (!props.content) return null
  const isDanger = props.tone === 'danger'
  return (
    <Stack spacing={0.35} data-testid={props.testId}>
      <Typography
        variant="caption"
        sx={{
          fontWeight: 800,
          color: isDanger ? 'var(--deck-danger)' : 'var(--deck-text-muted)',
        }}
      >
        {props.label}
      </Typography>
      <Box
        sx={{
          p: 1,
          borderRadius: 2,
          bgcolor: isDanger ? 'var(--deck-danger-soft)' : 'var(--deck-surface-muted)',
        }}
      >
        <Box
          component="pre"
          sx={{
            ...MONO_PRE_SX,
            color: isDanger ? 'var(--deck-danger)' : 'var(--deck-text)',
          }}
        >
          {props.content}
        </Box>
      </Box>
    </Stack>
  )
}

function buildCopyPayload(toolCall: ChatToolCallView): string {
  const parts: string[] = []
  if (toolCall.input !== undefined && toolCall.input !== null) {
    parts.push(prettyJsonText(toolCall.input))
  }
  if (toolCall.streamOutput) parts.push(toolCall.streamOutput)
  if (toolCall.output) parts.push(toolCall.output)
  if (toolCall.error) parts.push(toolCall.error)
  return parts.filter(Boolean).join('\n\n')
}

function hasToolCallDetail(toolCall: ChatToolCallView): boolean {
  if (toolCall.input !== undefined && toolCall.input !== null) return true
  return Boolean(toolCall.streamOutput || toolCall.output || toolCall.error)
}

function ToolCallHeader(props: {
  toolCall: ChatToolCallView
  expanded: boolean
  hasDetail: boolean
  copyPayload: string
  onToggle: () => void
  onCopyText?: (text: string) => void
}) {
  const { toolCall, expanded, hasDetail, copyPayload, onToggle, onCopyText } = props
  const visual = toolPhaseVisual(toolCallPhase(toolCall.status))
  const statusLabel = toolCallStatusText(toolCall.status)
  const durationText = formatDurationMs(toolCall.durationMs)
  const ariaLabel = hasDetail
    ? expanded
      ? `收起工具 ${toolCall.title}`
      : `展开工具 ${toolCall.title}`
    : undefined

  return (
    <Stack
      direction="row"
      spacing={1}
      alignItems="center"
      role={hasDetail ? 'button' : undefined}
      tabIndex={hasDetail ? 0 : undefined}
      aria-expanded={hasDetail ? expanded : undefined}
      aria-label={ariaLabel}
      onClick={onToggle}
      onKeyDown={(event) => {
        if (!hasDetail) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onToggle()
        }
      }}
      sx={{
        px: 1.25,
        py: 0.95,
        minWidth: 0,
        cursor: hasDetail ? 'pointer' : 'default',
        userSelect: 'none',
        '&:hover': hasDetail ? { bgcolor: 'var(--deck-hover-bg)' } : undefined,
      }}
    >
      <ToolCallStatusDot status={toolCall.status} />
      <Stack spacing={0.15} sx={{ minWidth: 0, flex: 1 }}>
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 900, color: 'var(--deck-text)' }} noWrap>
            {toolCall.title}
          </Typography>
          {toolCall.toolKind ? (
            <Box
              component="span"
              sx={{
                px: 0.75,
                py: 0.15,
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 700,
                bgcolor: 'var(--deck-surface-muted)',
                color: 'var(--deck-text-muted)',
                flexShrink: 0,
              }}
            >
              {toolCall.toolKind}
            </Box>
          ) : null}
        </Stack>
        <Typography variant="caption" sx={{ color: visual.color, fontWeight: 700 }} noWrap>
          {statusLabel}
        </Typography>
      </Stack>

      {durationText ? (
        <Typography
          variant="caption"
          sx={{ color: 'var(--deck-text-muted)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}
        >
          {durationText}
        </Typography>
      ) : null}

      {onCopyText && copyPayload ? (
        <Tooltip title="复制工具详情">
          <IconButton
            size="small"
            aria-label={`复制工具 ${toolCall.title} 详情`}
            onClick={(event) => {
              event.stopPropagation()
              onCopyText(copyPayload)
            }}
          >
            <ContentCopyIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
      ) : null}

      {hasDetail ? (
        expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />
      ) : null}
    </Stack>
  )
}

export type ToolCallBlockProps = {
  toolCall: ChatToolCallView
  defaultExpanded?: boolean
  onCopyText?: (text: string) => void
}

// 工具调用块：状态圆、标题、耗时与可折叠参数/实时输出/返回结果（统一复用 CustomScrollArea）。
export function ToolCallBlock(props: ToolCallBlockProps) {
  const { toolCall, defaultExpanded = false, onCopyText } = props
  const [expanded, setExpanded] = React.useState(defaultExpanded)
  const hasDetail = hasToolCallDetail(toolCall)
  const copyPayload = buildCopyPayload(toolCall)

  const toggle = () => {
    if (hasDetail) setExpanded((current) => !current)
  }

  return (
    <Paper
      elevation={0}
      data-tool-call-id={toolCall.id}
      data-tool-status={toolCall.status}
      sx={{
        borderRadius: 3,
        bgcolor: 'var(--deck-surface)',
        boxShadow: 'var(--deck-shadow-soft)',
        overflow: 'hidden',
      }}
    >
      <ToolCallHeader
        toolCall={toolCall}
        expanded={expanded}
        hasDetail={hasDetail}
        copyPayload={copyPayload}
        onToggle={toggle}
        onCopyText={onCopyText}
      />

      {hasDetail ? (
        <Collapse in={expanded} timeout={160} unmountOnExit>
          <Box sx={{ px: 1.25, pb: 1.15 }}>
            <CustomScrollArea
              axis="y"
              stickToBottom={toolCall.status === 'running'}
              hostSx={{ maxHeight: TOOL_BODY_MAX_HEIGHT_PX }}
              scrollSx={{ maxHeight: TOOL_BODY_MAX_HEIGHT_PX, pr: 1.25 }}
            >
              <Stack spacing={1}>
                <ToolInputSection input={toolCall.input} />
                <ToolTextBlock label="实时输出" content={toolCall.streamOutput} testId="tool-stream-output" />
                <ToolTextBlock label="返回结果" content={toolCall.output} testId="tool-output" />
                <ToolTextBlock label="错误信息" content={toolCall.error} tone="danger" testId="tool-error" />
              </Stack>
            </CustomScrollArea>
          </Box>
        </Collapse>
      ) : null}
    </Paper>
  )
}
