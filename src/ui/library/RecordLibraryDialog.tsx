// 通用全量记录总库弹窗（服务「会话历史记录」与「全部调度任务」）：
// 与工作桌面索引职责严格解耦：支持搜索、状态/桌面筛选、一键挂回当前桌面、点击打开，
// 以及带 ConfirmDialog 二次确认的真正服务端永久删除；零 useEffect、平铺无多层套盒。

import * as React from 'react'
import {
  Box,
  Button,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import CloseIcon from '@mui/icons-material/Close'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded'
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined'
import RefreshIcon from '@mui/icons-material/Refresh'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined'
import { DependableDialog } from '../components/DependableOverlay'
import { DESK_ICON_RADIUS, DESK_ROW_RADIUS } from '../desk/DeskSessionRowParts'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'
import { SettingsPill, type SettingsSurfaceTone } from '../settings/SettingsSurfaces'
import { colorMixVar } from '../theme/deckMuiTheme'

export type LibraryFilterKey = 'all' | 'off_desk' | 'running'

export type LibraryRecordItem = {
  id: string
  title: string
  subtitle?: string
  metaText?: string
  timeText?: string
  statusLabel?: string
  statusTone?: SettingsSurfaceTone
  iconKind: 'session' | 'workflow'
  onActiveDesk: boolean
  running: boolean
  searchText: string
}

export type RecordLibraryDialogProps = {
  open: boolean
  kind: 'session' | 'workflow'
  title: string
  subtitle: string
  searchPlaceholder: string
  emptyText: string
  deleteTitlePrefix: string
  deleteDescription: string
  items: readonly LibraryRecordItem[]
  loading?: boolean
  testId: string
  onClose: () => void
  onRefresh: () => void
  onOpenItem: (id: string) => void
  onPinToActiveDesk: (id: string) => void
  onDeletePermanently: (id: string) => void | Promise<unknown>
}

const FILTER_OPTIONS: readonly { key: LibraryFilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'off_desk', label: '未在当前桌面' },
  { key: 'running', label: '运行中' },
]

function filterLibraryItems(
  items: readonly LibraryRecordItem[],
  filter: LibraryFilterKey,
  query: string,
): LibraryRecordItem[] {
  const q = query.trim().toLowerCase()
  return items.filter((item) => {
    if (filter === 'off_desk' && item.onActiveDesk) return false
    if (filter === 'running' && !item.running) return false
    if (!q) return true
    return item.searchText.toLowerCase().includes(q)
  })
}

function LibraryRecordRow(props: {
  item: LibraryRecordItem
  onOpen: () => void
  onPin: () => void
  onRequestDelete: () => void
}) {
  const { item, onOpen, onPin, onRequestDelete } = props
  return (
    <Box
      role="button"
      tabIndex={0}
      data-library-item={item.id}
      onClick={(event) => {
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault()
          onPin()
          return
        }
        onOpen()
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onOpen()
      }}
      sx={{
        width: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        px: 1.25,
        py: 1,
        borderRadius: DESK_ROW_RADIUS,
        cursor: 'pointer',
        userSelect: 'none',
        bgcolor: 'var(--deck-surface-muted)',
        transition: 'background-color 120ms ease',
        '&:hover': { bgcolor: colorMixVar('--deck-accent', 8) },
      }}
    >
      <Box
        sx={{
          width: 32,
          height: 32,
          flexShrink: 0,
          borderRadius: DESK_ICON_RADIUS,
          display: 'grid',
          placeItems: 'center',
          bgcolor: colorMixVar('--deck-accent', item.onActiveDesk ? 16 : 10),
          color: 'var(--deck-accent)',
        }}
      >
        {item.iconKind === 'workflow' ? (
          <AccountTreeOutlinedIcon sx={{ fontSize: 18 }} />
        ) : (
          <SmartToyOutlinedIcon sx={{ fontSize: 18 }} />
        )}
      </Box>

      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.3 }}>
        <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
          <Typography
            noWrap
            sx={{ fontSize: 13, fontWeight: 800, color: 'var(--deck-text)', flex: '0 1 auto', minWidth: 0 }}
          >
            {item.title}
          </Typography>
          {item.statusLabel ? (
            <SettingsPill tone={item.statusTone ?? 'muted'} sx={{ minHeight: 19, px: 0.75, fontSize: 10.5, flexShrink: 0 }}>
              {item.statusLabel}
            </SettingsPill>
          ) : null}
          {item.onActiveDesk ? (
            <SettingsPill tone="selected" sx={{ minHeight: 19, px: 0.75, fontSize: 10.5, flexShrink: 0 }}>
              已在当前桌面
            </SettingsPill>
          ) : null}
        </Stack>

        <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
          {item.subtitle ? (
            <Typography noWrap variant="caption" sx={{ color: 'var(--deck-text-muted)', minWidth: 0 }}>
              {item.subtitle}
            </Typography>
          ) : null}
          {item.metaText ? (
            <Typography noWrap variant="caption" sx={{ color: 'var(--deck-text-muted)', opacity: 0.85, minWidth: 0 }}>
              {item.metaText}
            </Typography>
          ) : null}
        </Stack>
      </Box>

      {item.timeText ? (
        <Typography
          variant="caption"
          sx={{
            color: 'var(--deck-text-muted)',
            fontSize: 11,
            flexShrink: 0,
            whiteSpace: 'nowrap',
            fontVariantNumeric: 'tabular-nums',
            display: { xs: 'none', sm: 'block' },
          }}
        >
          {item.timeText}
        </Typography>
      ) : null}

      <Stack direction="row" spacing={0.25} alignItems="center" sx={{ flexShrink: 0 }}>
        <Tooltip title={item.onActiveDesk ? '已在当前工作桌面' : '挂到当前工作桌面（不关闭弹窗）'}>
          <span>
            <IconButton
              size="small"
              disabled={item.onActiveDesk}
              aria-label={`挂到桌面 ${item.title}`}
              data-library-pin={item.id}
              onClick={(event) => {
                event.stopPropagation()
                onPin()
              }}
            >
              {item.onActiveDesk ? (
                <CheckRoundedIcon fontSize="small" color="primary" />
              ) : (
                <PushPinOutlinedIcon fontSize="small" />
              )}
            </IconButton>
          </span>
        </Tooltip>

        <Tooltip title="从服务端彻底删除">
          <IconButton
            size="small"
            color="error"
            aria-label={`彻底删除 ${item.title}`}
            data-library-delete={item.id}
            onClick={(event) => {
              event.stopPropagation()
              onRequestDelete()
            }}
          >
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
    </Box>
  )
}

function RecordLibraryBody(props: RecordLibraryDialogProps) {
  const {
    kind,
    title,
    subtitle,
    searchPlaceholder,
    emptyText,
    deleteTitlePrefix,
    deleteDescription,
    items,
    loading = false,
    testId,
    onClose,
    onRefresh,
    onOpenItem,
    onPinToActiveDesk,
    onDeletePermanently,
  } = props

  const [query, setQuery] = React.useState('')
  const [filter, setFilter] = React.useState<LibraryFilterKey>('all')
  const [deleteTarget, setDeleteTarget] = React.useState<LibraryRecordItem | null>(null)

  const offDeskCount = React.useMemo(() => items.filter((item) => !item.onActiveDesk).length, [items])
  const runningCount = React.useMemo(() => items.filter((item) => item.running).length, [items])
  const filtered = React.useMemo(() => filterLibraryItems(items, filter, query), [items, filter, query])

  const filterBadgeCount = (key: LibraryFilterKey): number => {
    if (key === 'all') return items.length
    if (key === 'off_desk') return offDeskCount
    return runningCount
  }

  return (
    <Box data-testid={testId}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, pb: 1 }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0 }}>
          {kind === 'workflow' ? (
            <AccountTreeOutlinedIcon fontSize="small" color="primary" />
          ) : (
            <HistoryRoundedIcon fontSize="small" color="primary" />
          )}
          <Box sx={{ minWidth: 0 }}>
            <Stack direction="row" spacing={0.75} alignItems="center">
              <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 17 }} noWrap>
                {title}
              </Typography>
              <SettingsPill tone="muted">共 {items.length} 条</SettingsPill>
            </Stack>
            <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', display: 'block' }} noWrap>
              {subtitle}
            </Typography>
          </Box>
        </Stack>

        <Stack direction="row" spacing={0.5} alignItems="center" sx={{ flexShrink: 0 }}>
          <Tooltip title="从服务端刷新">
            <span>
              <IconButton size="small" aria-label="刷新记录库" disabled={loading} onClick={onRefresh}>
                <RefreshIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
          <IconButton size="small" aria-label="关闭窗口" onClick={onClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
      </DialogTitle>

      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, pt: '8px !important' }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }}>
          <TextField
            size="small"
            fullWidth
            value={query}
            placeholder={searchPlaceholder}
            onChange={(event) => setQuery(event.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchRoundedIcon fontSize="small" sx={{ color: 'var(--deck-text-muted)' }} />
                  </InputAdornment>
                ),
              },
              htmlInput: { 'aria-label': searchPlaceholder },
            }}
            sx={{
              '& .MuiOutlinedInput-root': {
                borderRadius: 2,
                bgcolor: 'var(--deck-input-bg)',
                '& .MuiOutlinedInput-notchedOutline': { border: 0 },
              },
            }}
          />

          <Stack direction="row" spacing={0.5} sx={{ flexShrink: 0 }}>
            {FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.key
              return (
                <Button
                  key={opt.key}
                  size="small"
                  variant="text"
                  data-library-filter={opt.key}
                  aria-pressed={active}
                  onClick={() => setFilter(opt.key)}
                  sx={{
                    borderRadius: 999,
                    boxShadow: 'none',
                    whiteSpace: 'nowrap',
                    px: 1.5,
                    fontWeight: active ? 800 : 600,
                    bgcolor: active ? 'primary.main' : 'var(--deck-surface-muted)',
                    color: active ? 'primary.contrastText' : 'var(--deck-text)',
                    transition: 'none',
                    '&:hover': {
                      bgcolor: active ? 'primary.main' : colorMixVar('--deck-accent', 10),
                    },
                  }}
                >
                  {opt.label}（{filterBadgeCount(opt.key)}）
                </Button>
              )
            })}
          </Stack>
        </Stack>

        <Box
          sx={{
            height: { xs: 360, sm: 420 },
            overflowY: 'auto',
            overflowX: 'hidden',
            pr: 0.25,
            ...customScrollbarHiddenSx,
          }}
        >
          {filtered.length > 0 ? (
            <Stack spacing={0.75}>
              {filtered.map((item) => (
                <LibraryRecordRow
                  key={item.id}
                  item={item}
                  onOpen={() => {
                    onOpenItem(item.id)
                    onClose()
                  }}
                  onPin={() => onPinToActiveDesk(item.id)}
                  onRequestDelete={() => setDeleteTarget(item)}
                />
              ))}
            </Stack>
          ) : (
            <Box sx={{ py: 8, textAlign: 'center' }}>
              <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
                {query.trim() || filter !== 'all' ? '没有匹配的记录。' : emptyText}
              </Typography>
            </Box>
          )}
        </Box>
      </DialogContent>

      <DialogActions sx={{ justifyContent: 'space-between', px: 3, pb: 2 }}>
        <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
          提示：点击条目打开并挂回当前桌面；按住 Ctrl 点击或点图钉仅挂回桌面。
        </Typography>
        <Button onClick={onClose}>关闭</Button>
      </DialogActions>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `${deleteTitlePrefix}「${deleteTarget.title}」` : deleteTitlePrefix}
        description={deleteDescription}
        confirmLabel="确认彻底删除"
        tone="error"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return
          const targetId = deleteTarget.id
          setDeleteTarget(null)
          void Promise.resolve(onDeletePermanently(targetId))
        }}
      />
    </Box>
  )
}

export function RecordLibraryDialog(props: RecordLibraryDialogProps) {
  return (
    <DependableDialog open={props.open} onClose={props.onClose} fullWidth maxWidth="md">
      {props.open ? <RecordLibraryBody {...props} /> : null}
    </DependableDialog>
  )
}
