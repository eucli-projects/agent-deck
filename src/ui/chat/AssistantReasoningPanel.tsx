import * as React from 'react'
import { Box, Collapse, Paper, Stack, Typography } from '@mui/material'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { AssistantMessageHost } from '../../render/AssistantMessageHost'
import type { RenderSafetyPolicy } from '../../render/types'
import type { UnifiedRenderEngine } from '../../render/unified/engine'
import { CustomScrollArea } from '../components/CustomScrollArea'
import { useStickFollow } from '../scroll/useStickFollow'
import { formatDurationMs } from '../utils/time'
import type { ChatReasoningDisplayMode } from './types'

const REASONING_MAX_HEIGHT_PX = 320

export type AssistantReasoningPanelProps = {
  id: string
  text: string
  active?: boolean
  durationMs?: number
  displayMode?: ChatReasoningDisplayMode
  renderMarkdown?: boolean
  engine?: Pick<UnifiedRenderEngine, 'renderAssistantInto'> | null
  renderSafetyPolicy?: RenderSafetyPolicy
  cacheScope?: string
  onOpenMermaid?: (block: HTMLElement) => void
}

function deriveAutoExpanded(
  displayMode: ChatReasoningDisplayMode,
  active: boolean,
  everActive: boolean,
): boolean {
  if (displayMode === 'never-expand') return false
  if (active) return true
  if (displayMode === 'stay-expanded' && everActive) return true
  return false
}

function ReasoningHeader(props: {
  active: boolean
  expanded: boolean
  durationText: string
  onToggle: () => void
}) {
  const { active, expanded, durationText, onToggle } = props
  return (
    <Stack
      direction="row"
      alignItems="center"
      spacing={0.75}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      aria-label={expanded ? '收起思考过程' : '展开思考过程'}
      onClick={onToggle}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onToggle()
        }
      }}
      sx={{
        px: 1.25,
        py: 0.85,
        cursor: 'pointer',
        userSelect: 'none',
        '&:hover': { bgcolor: 'var(--deck-hover-bg)' },
      }}
    >
      <Typography
        variant="caption"
        sx={{ fontWeight: 900, color: 'var(--deck-text)', letterSpacing: '.04em' }}
      >
        {active ? '思考中…' : '思考过程'}
      </Typography>
      <Box sx={{ flex: 1 }} />
      {durationText ? (
        <Typography
          variant="caption"
          sx={{ color: 'var(--deck-text-muted)', fontVariantNumeric: 'tabular-nums' }}
        >
          {durationText}
        </Typography>
      ) : null}
      {expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
    </Stack>
  )
}

function ReasoningContent(props: {
  id: string
  text: string
  active: boolean
  renderMarkdown: boolean
  engine: Pick<UnifiedRenderEngine, 'renderAssistantInto'> | null
  renderSafetyPolicy: RenderSafetyPolicy
  cacheScope: string
  onOpenMermaid?: (block: HTMLElement) => void
}) {
  const { id, text, active, renderMarkdown, engine, renderSafetyPolicy, cacheScope, onOpenMermaid } = props
  if (renderMarkdown && engine) {
    return (
      <AssistantMessageHost
        engine={engine}
        className="prose"
        text={text}
        messageId={`${id}:reasoning`}
        renderSafetyPolicy={renderSafetyPolicy}
        streaming={active}
        cacheScope={cacheScope}
        onOpenMermaid={onOpenMermaid}
      />
    )
  }
  return (
    <Typography
      component="pre"
      sx={{
        m: 0,
        fontFamily: 'inherit',
        fontSize: 13,
        lineHeight: 1.6,
        color: 'var(--deck-text-muted)',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        wordBreak: 'break-word',
      }}
    >
      {text}
    </Typography>
  )
}

// 可折叠思考过程面板：零 useEffect，手动开合优先于自动策略，流式输出期由 useStickFollow 平滑跟底。
export function AssistantReasoningPanel(props: AssistantReasoningPanelProps) {
  const {
    id,
    text,
    active = false,
    durationMs = 0,
    displayMode = 'collapse-when-done',
    renderMarkdown = true,
    engine = null,
    renderSafetyPolicy = 'original',
    cacheScope = '',
    onOpenMermaid,
  } = props

  const [everActive, setEverActive] = React.useState(active)
  if (active && !everActive) {
    setEverActive(true)
  }

  const [manualExpanded, setManualExpanded] = React.useState<boolean | null>(null)
  const expanded = manualExpanded ?? deriveAutoExpanded(displayMode, active, everActive)

  const scrollRef = React.useRef<HTMLDivElement | null>(null)
  const wasExpandedRef = React.useRef(false)
  const { followingRef, setFollowing, schedulePin, cancelPin } = useStickFollow({
    scrollRef,
    enabled: expanded,
  })

  React.useLayoutEffect(() => {
    const justExpanded = expanded && !wasExpandedRef.current
    wasExpandedRef.current = expanded
    if (!expanded) return
    if (justExpanded) setFollowing(active)
    if (!followingRef.current) return
    schedulePin()
    return cancelPin
  }, [text, expanded, active, followingRef, setFollowing, schedulePin, cancelPin])

  if (!String(text || '').trim()) return null

  return (
    <Paper
      elevation={0}
      data-reasoning-panel={id}
      sx={{
        borderRadius: 3,
        bgcolor: 'var(--deck-surface-muted)',
        boxShadow: 'var(--deck-shadow-soft)',
        overflow: 'hidden',
      }}
    >
      <ReasoningHeader
        active={active}
        expanded={expanded}
        durationText={formatDurationMs(durationMs)}
        onToggle={() => setManualExpanded(!expanded)}
      />

      <Collapse in={expanded} timeout={160} unmountOnExit>
        <Box sx={{ px: 1.25, pb: 1.1 }}>
          <CustomScrollArea
            ref={scrollRef}
            axis="y"
            hostSx={{ maxHeight: REASONING_MAX_HEIGHT_PX }}
            scrollSx={{ maxHeight: REASONING_MAX_HEIGHT_PX, pr: 1.25 }}
          >
            <ReasoningContent
              id={id}
              text={text}
              active={active}
              renderMarkdown={renderMarkdown}
              engine={engine}
              renderSafetyPolicy={renderSafetyPolicy}
              cacheScope={cacheScope}
              onOpenMermaid={onOpenMermaid}
            />
          </CustomScrollArea>
        </Box>
      </Collapse>
    </Paper>
  )
}
