import * as React from 'react'
import { Box, Button, Collapse, Paper, Stack, Typography } from '@mui/material'
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import DoneAllIcon from '@mui/icons-material/DoneAll'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined'
import { CustomScrollArea } from '../components/CustomScrollArea'
import { prettyJsonText } from '../utils/text'
import type { PermissionOption, PermissionRequestStatus, PermissionRequestView } from './types'

const RAW_INPUT_MAX_HEIGHT_PX = 240

const STATUS_META: Record<PermissionRequestStatus, { label: string; bg: string; fg: string }> = {
  pending: { label: '等待审批', bg: 'var(--deck-warning-soft)', fg: 'var(--deck-warning)' },
  approved: { label: '已允许', bg: 'var(--deck-success-soft)', fg: 'var(--deck-success)' },
  rejected: { label: '已拒绝', bg: 'var(--deck-danger-soft)', fg: 'var(--deck-danger)' },
  cancelled: { label: '已取消', bg: 'var(--deck-surface-strong)', fg: 'var(--deck-text-muted)' },
  expired: { label: '已过期', bg: 'var(--deck-surface-strong)', fg: 'var(--deck-text-muted)' },
}

function isRejectKind(kind: string): boolean {
  return kind.startsWith('reject') || kind === 'deny' || kind === 'cancel'
}

function optionIcon(kind: string): React.ReactNode {
  if (kind === 'allow_always') return <DoneAllIcon fontSize="small" />
  if (kind === 'allow_once' || kind.startsWith('allow')) return <CheckCircleOutlineIcon fontSize="small" />
  if (isRejectKind(kind)) return <BlockOutlinedIcon fontSize="small" />
  return null
}

function optionButtonStyle(option: PermissionOption, selected: boolean) {
  if (option.kind === 'allow_always') {
    return {
      variant: 'contained' as const,
      color: 'warning' as const,
      sx: { borderRadius: 2, fontWeight: 800, boxShadow: 'none' },
    }
  }
  if (option.kind === 'allow_once' || option.kind.startsWith('allow')) {
    return {
      variant: 'contained' as const,
      color: 'primary' as const,
      sx: { borderRadius: 2, fontWeight: 800, boxShadow: 'none' },
    }
  }
  return {
    variant: 'text' as const,
    color: isRejectKind(option.kind) ? ('error' as const) : ('inherit' as const),
    sx: {
      borderRadius: 2,
      fontWeight: 700,
      bgcolor: selected ? 'var(--deck-accent-soft)' : 'var(--deck-surface)',
      boxShadow: 'var(--deck-shadow-soft)',
      '&:hover': { bgcolor: 'var(--deck-hover-bg)' },
    },
  }
}

export type PermissionApprovalCardProps = {
  request: PermissionRequestView
  disabled?: boolean
  submittingOptionId?: string
  onRespond?: (requestId: string, optionId: string) => void | Promise<void>
}

// 权限审批卡片：面向 eucli-agent-scheduler 动态 options 列表，纯 --deck-* 无线条视觉。
export function PermissionApprovalCard(props: PermissionApprovalCardProps) {
  const { request, disabled = false, submittingOptionId = '', onRespond } = props
  const [detailsOpen, setDetailsOpen] = React.useState(false)

  const pending = request.status === 'pending'
  const statusMeta = STATUS_META[request.status] || STATUS_META.pending
  const rawInputText = prettyJsonText(request.rawInput)
  const hasDetails = Boolean(rawInputText.trim())
  const actionsDisabled = disabled || Boolean(submittingOptionId) || !pending

  const handleSelectOption = (optionId: string) => {
    if (actionsDisabled || !onRespond) return
    void Promise.resolve(onRespond(request.requestId, optionId))
  }

  return (
    <Paper
      elevation={0}
      data-permission-request-id={request.requestId}
      data-permission-status={request.status}
      sx={{
        borderRadius: 3,
        overflow: 'hidden',
        bgcolor: pending ? 'var(--deck-warning-soft)' : 'var(--deck-surface-muted)',
        boxShadow: 'var(--deck-shadow-soft)',
      }}
    >
      <Box sx={{ px: 1.5, py: 1.25 }}>
        <Stack direction="row" spacing={1.1} alignItems="center" sx={{ minWidth: 0 }}>
          <Box
            aria-hidden="true"
            sx={{
              width: 34,
              height: 34,
              flexShrink: 0,
              borderRadius: 2,
              display: 'grid',
              placeItems: 'center',
              bgcolor: statusMeta.bg,
              color: statusMeta.fg,
            }}
          >
            <ShieldOutlinedIcon fontSize="small" />
          </Box>
          <Stack spacing={0.2} sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 900, color: 'var(--deck-text)' }} noWrap>
              {request.title}
            </Typography>
            <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }} noWrap>
              {request.description || (request.kind ? `操作类型：${request.kind}` : '该操作需要您的权限确认后才能继续。')}
            </Typography>
          </Stack>
          <Box
            component="span"
            data-testid="permission-status-pill"
            sx={{
              px: 1,
              py: 0.35,
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 800,
              bgcolor: 'var(--deck-surface)',
              color: statusMeta.fg,
              flexShrink: 0,
            }}
          >
            {statusMeta.label}
          </Box>
        </Stack>

        {request.resolvedReason ? (
          <Typography
            variant="caption"
            sx={{ display: 'block', mt: 0.75, color: 'var(--deck-text-muted)' }}
          >
            处理说明：{request.resolvedReason}
          </Typography>
        ) : null}

        <Stack
          direction="row"
          spacing={0.75}
          alignItems="center"
          sx={{ mt: 1.1, flexWrap: 'wrap', rowGap: 0.75 }}
        >
          {hasDetails ? (
            <Button
              size="small"
              variant="text"
              aria-expanded={detailsOpen}
              endIcon={detailsOpen ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
              onClick={() => setDetailsOpen((current) => !current)}
              sx={{ minWidth: 0, borderRadius: 2, color: 'var(--deck-text-muted)' }}
            >
              原始输入
            </Button>
          ) : null}

          <Box sx={{ flex: 1, minWidth: 8 }} />

          {request.options.map((option) => {
            const selected = request.selectedOptionId === option.id
            const submitting = submittingOptionId === option.id
            const buttonStyle = optionButtonStyle(option, selected)
            return (
              <Button
                key={option.id}
                size="small"
                variant={buttonStyle.variant}
                color={buttonStyle.color}
                startIcon={optionIcon(option.kind)}
                disabled={actionsDisabled}
                data-permission-option-id={option.id}
                data-permission-option-selected={selected ? 'true' : undefined}
                onClick={() => handleSelectOption(option.id)}
                sx={buttonStyle.sx}
              >
                {submitting ? '提交中…' : selected ? `${option.name}（已选）` : option.name}
              </Button>
            )
          })}
        </Stack>

        {hasDetails ? (
          <Collapse in={detailsOpen} timeout={160} unmountOnExit>
            <Box sx={{ mt: 1 }}>
              <Typography
                variant="caption"
                sx={{ display: 'block', mb: 0.4, fontWeight: 800, color: 'var(--deck-text-muted)' }}
              >
                原始输入详情
              </Typography>
              <CustomScrollArea
                axis="y"
                hostSx={{ maxHeight: RAW_INPUT_MAX_HEIGHT_PX, borderRadius: 2, bgcolor: 'var(--deck-surface)' }}
                scrollSx={{ maxHeight: RAW_INPUT_MAX_HEIGHT_PX }}
              >
                <Box
                  component="pre"
                  data-testid="permission-raw-input"
                  sx={{
                    m: 0,
                    p: 1.1,
                    fontFamily: 'ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace',
                    fontSize: 12,
                    lineHeight: 1.55,
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    color: 'var(--deck-text)',
                  }}
                >
                  {rawInputText}
                </Box>
              </CustomScrollArea>
            </Box>
          </Collapse>
        ) : null}
      </Box>
    </Paper>
  )
}
