import * as React from 'react'
import { Box, IconButton, Tooltip, Typography } from '@mui/material'
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined'
import { colorMixVar } from '../theme/deckMuiTheme'
import { DESK_GROUP_DEFAULT_COLOR } from './model'
import type { DeskGroupView, DeskNoticeDotKind, DeskSessionView } from './types'

export const DESK_ROW_HEIGHT = 48
export const DESK_ICON_SIZE = 27
export const DESK_ROW_RADIUS = 1
export const DESK_ICON_RADIUS = 1

const NOTICE_DOT_META: Record<
  DeskNoticeDotKind,
  { color: string; palette: 'success' | 'warning' | 'error'; label: string }
> = {
  waiting_confirmation: { color: 'warning.main', palette: 'warning', label: '有操作等待确认，点击前往处理' },
  error: { color: 'error.main', palette: 'error', label: '会话异常中断，点击标记已读' },
  completed: { color: 'success.main', palette: 'success', label: '会话已完成，点击标记已读' },
}

export function deskGroupTint(color: string, percent = 22): string {
  const base = String(color || '').trim() || DESK_GROUP_DEFAULT_COLOR
  return `color-mix(in srgb, ${base} ${percent}%, var(--deck-surface))`
}

function DeskSessionAvatar(props: {
  avatarUrl?: string
  iconKind?: 'session' | 'workflow'
  active: boolean
}) {
  const hasImage = Boolean(String(props.avatarUrl || '').trim())
  const iconSize = Math.round(DESK_ICON_SIZE * 0.62)
  return (
    <Box
      sx={{
        width: DESK_ICON_SIZE,
        height: DESK_ICON_SIZE,
        flex: '0 0 auto',
        borderRadius: DESK_ICON_RADIUS,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: hasImage ? 'transparent' : colorMixVar('--deck-accent', props.active ? 18 : 12),
        color: 'primary.main',
      }}
    >
      {hasImage ? (
        <Box
          component="img"
          src={props.avatarUrl}
          alt=""
          sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : props.iconKind === 'workflow' ? (
        <AccountTreeOutlinedIcon sx={{ fontSize: iconSize }} />
      ) : (
        <SmartToyOutlinedIcon sx={{ fontSize: iconSize }} />
      )}
    </Box>
  )
}

function DeskNoticeDot(props: { kind: DeskNoticeDotKind; onActivate: () => void }) {
  const meta = NOTICE_DOT_META[props.kind]
  return (
    <IconButton
      size="small"
      title={meta.label}
      aria-label={meta.label}
      data-desk-notice-dot={props.kind}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        props.onActivate()
      }}
      sx={{ p: 0.5, minWidth: 0, color: 'inherit', '&:hover': { bgcolor: 'transparent' } }}
    >
      <Box
        component="span"
        sx={{
          display: 'block',
          width: 8,
          height: 8,
          borderRadius: '50%',
          bgcolor: meta.color,
          boxShadow: (theme) => `0 0 0 3px ${theme.palette[meta.palette].main}1f`,
        }}
      />
    </IconButton>
  )
}

export function DeskSessionBody(props: {
  session: DeskSessionView
  active: boolean
  onOpen: () => void
  onRemove: () => void
  onDismissNotice: () => void
  compact?: boolean
}) {
  const { session, active, compact = false } = props
  const noticeDot = active ? '' : session.noticeDot || ''

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flex: 1, minWidth: 0 }}>
      <DeskSessionAvatar avatarUrl={session.avatarUrl} iconKind={session.iconKind} active={active} />

      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: '1px',
        }}
      >
        <Typography
          noWrap
          sx={{
            fontSize: 12,
            lineHeight: '14px',
            fontWeight: active ? 900 : 600,
            color: active ? 'text.primary' : 'text.secondary',
          }}
        >
          {session.title}
        </Typography>

        {session.subtitle ? (
          <Typography
            noWrap
            sx={{
              fontSize: 10,
              lineHeight: '12px',
              fontWeight: 600,
              color: active ? 'text.secondary' : 'text.disabled',
            }}
          >
            {session.subtitle}
          </Typography>
        ) : null}

        {session.metaText || session.running ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, overflow: 'hidden' }}>
            {session.metaText ? (
              <Typography
                noWrap
                sx={{
                  flex: '0 1 auto',
                  minWidth: 0,
                  fontSize: 10,
                  lineHeight: '12px',
                  fontWeight: 600,
                  fontVariantNumeric: 'tabular-nums',
                  color: active ? 'text.secondary' : 'text.disabled',
                }}
              >
                {session.metaText}
              </Typography>
            ) : null}
            {session.running ? (
              <Box
                data-desk-running="1"
                sx={{
                  flex: '0 0 auto',
                  height: 11,
                  px: '4px',
                  borderRadius: '3px',
                  bgcolor: colorMixVar('--deck-accent', 14),
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <Typography
                  noWrap
                  sx={{
                    fontSize: 9,
                    lineHeight: '11px',
                    fontWeight: 800,
                    letterSpacing: '.2px',
                    color: 'primary.main',
                  }}
                >
                  running...
                </Typography>
              </Box>
            ) : null}
          </Box>
        ) : null}
      </Box>

      {noticeDot ? (
        <DeskNoticeDot
          kind={noticeDot}
          onActivate={() => {
            if (noticeDot === 'waiting_confirmation') props.onOpen()
            else props.onDismissNotice()
          }}
        />
      ) : null}

      {compact ? null : (
        <Tooltip title="从当前桌面移出（不删除记录）">
          <IconButton
            size="small"
            aria-label={`从工作桌面移除 ${session.title}`}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              props.onRemove()
            }}
            sx={{ color: 'text.disabled', '&:hover': { bgcolor: 'transparent', color: 'text.primary' } }}
          >
            <CloseRoundedIcon sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      )}
    </Box>
  )
}

export function DeskGroupChildren(props: {
  group: Pick<DeskGroupView, 'color'>
  empty?: boolean
  emptyHint?: string
  setBodyRef?: (node: HTMLElement | null) => void
  children?: React.ReactNode
}) {
  const color = String(props.group.color || '').trim() || DESK_GROUP_DEFAULT_COLOR
  return (
    <Box
      ref={props.setBodyRef}
      sx={{
        position: 'relative',
        pl: '4px',
        pt: props.empty ? 0 : '2px',
        pb: props.empty ? 0 : '2px',
        display: 'flex',
        flexDirection: 'column',
        gap: 0.25,
        minHeight: props.empty ? DESK_ROW_HEIGHT : undefined,
        '&::before': {
          content: '""',
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: props.empty ? 'auto' : '9px',
          height: props.empty ? '100%' : undefined,
          width: '2px',
          borderRadius: '2px',
          bgcolor: color,
          opacity: 0.55,
          zIndex: 2,
          pointerEvents: 'none',
        },
      }}
    >
      {props.empty ? (
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            px: 0.75,
            fontSize: 11,
            color: 'text.disabled',
            userSelect: 'none',
          }}
        >
          {props.emptyHint || '拖到这里收纳'}
        </Box>
      ) : (
        props.children
      )}
    </Box>
  )
}

export function SessionDragOverlay(props: { session: DeskSessionView }) {
  return (
    <Box
      sx={{
        width: '100%',
        bgcolor: 'var(--deck-surface)',
        borderRadius: DESK_ROW_RADIUS,
        boxShadow: 'var(--deck-shadow-strong)',
        px: 0.75,
        py: 0.5,
        minHeight: DESK_ROW_HEIGHT,
        display: 'flex',
        alignItems: 'center',
        opacity: props.session.isDraft ? 0.75 : 1,
      }}
    >
      <DeskSessionBody
        session={props.session}
        active={false}
        onOpen={() => {}}
        onRemove={() => {}}
        onDismissNotice={() => {}}
        compact
      />
    </Box>
  )
}

export function GroupDragOverlay(props: { group: DeskGroupView }) {
  const { group } = props
  const color = String(group.color || '').trim() || DESK_GROUP_DEFAULT_COLOR
  return (
    <Box
      sx={{
        width: '100%',
        bgcolor: 'var(--deck-surface)',
        borderRadius: DESK_ROW_RADIUS,
        boxShadow: 'var(--deck-shadow-strong)',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 0.75,
          py: 0.5,
          minHeight: 29,
          borderRadius: DESK_ROW_RADIUS,
          bgcolor: deskGroupTint(color),
        }}
      >
        <ChevronRightRoundedIcon
          sx={{
            fontSize: 16,
            flex: '0 0 auto',
            color: 'text.secondary',
            transform: group.collapsed ? 'rotate(0deg)' : 'rotate(90deg)',
          }}
        />
        <Typography noWrap sx={{ flex: 1, minWidth: 0, fontSize: 12, lineHeight: '16px', fontWeight: 900 }}>
          {group.name}
        </Typography>
        {group.sessions.length ? (
          <Box
            component="span"
            sx={{
              fontSize: 10,
              lineHeight: '14px',
              fontWeight: 800,
              bgcolor: `color-mix(in srgb, var(--deck-surface) 78%, ${color} 22%)`,
              px: '5px',
              borderRadius: '5px',
            }}
          >
            {group.sessions.length}
          </Box>
        ) : null}
      </Box>

      {group.collapsed ? null : (
        <DeskGroupChildren group={group}>
          {group.sessions.map((session) => (
            <Box
              key={session.sessionId}
              sx={{
                display: 'flex',
                alignItems: 'center',
                px: 0.75,
                py: 0.5,
                minHeight: DESK_ROW_HEIGHT,
                opacity: session.isDraft ? 0.65 : 1,
              }}
            >
              <DeskSessionBody
                session={session}
                active={false}
                onOpen={() => {}}
                onRemove={() => {}}
                onDismissNotice={() => {}}
                compact
              />
            </Box>
          ))}
        </DeskGroupChildren>
      )}
    </Box>
  )
}
