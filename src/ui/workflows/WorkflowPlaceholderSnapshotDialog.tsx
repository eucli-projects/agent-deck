// 全局产出占位符快照模态窗：去冗余嵌套盒，直接在弹窗内平铺左侧极简条目侧栏与右侧值展示区，零 useEffect。

import * as React from 'react'
import { Box, Button, DialogContent, DialogTitle, IconButton, Stack, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DataObjectOutlinedIcon from '@mui/icons-material/DataObjectOutlined'
import { DependableDialog } from '../components/DependableOverlay'
import { DESK_ROW_RADIUS } from '../desk/DeskSessionRowParts'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'
import { SettingsPill } from '../settings/SettingsSurfaces'
import { colorMixVar } from '../theme/deckMuiTheme'

export type WorkflowPlaceholderSnapshotDialogProps = {
  open: boolean
  placeholders: Readonly<Record<string, string>>
  onClose: () => void
  onCopyText: (text: string) => void
}

function PlaceholderEntryRow(props: {
  name: string
  length: number
  selected: boolean
  onSelect: () => void
}) {
  const { name, length, selected, onSelect } = props
  return (
    <Box
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        onSelect()
      }}
      data-placeholder-item={name}
      aria-current={selected ? 'true' : undefined}
      sx={{
        width: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        px: 1.1,
        py: 0.85,
        borderRadius: DESK_ROW_RADIUS,
        cursor: 'pointer',
        userSelect: 'none',
        bgcolor: selected ? colorMixVar('--deck-accent', 12) : 'transparent',
        '&:hover': { bgcolor: colorMixVar('--deck-accent', selected ? 16 : 6) },
      }}
    >
      <Typography
        variant="body2"
        sx={{
          fontFamily: 'var(--deck-mono-font)',
          fontWeight: selected ? 900 : 600,
          fontSize: 12.5,
          color: selected ? 'var(--deck-accent)' : 'var(--deck-text)',
          minWidth: 0,
          flex: 1,
        }}
        noWrap
      >
        {`{{${name}}}`}
      </Typography>
      <Typography
        variant="caption"
        sx={{ color: 'var(--deck-text-muted)', fontSize: 11, flexShrink: 0, whiteSpace: 'nowrap' }}
      >
        {length} 字
      </Typography>
    </Box>
  )
}

function PlaceholderSnapshotContent(props: {
  entries: readonly [string, string][]
  onCopyText: (text: string) => void
}) {
  const { entries, onCopyText } = props
  const [selectedKey, setSelectedKey] = React.useState(() => entries[0]?.[0] ?? '')
  const activeEntry = entries.find(([k]) => k === selectedKey) ?? entries[0] ?? null

  if (entries.length === 0) {
    return (
      <Box sx={{ py: 6, textAlign: 'center' }}>
        <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
          当前运行尚未产出任何显式注册的全局占位符。
        </Typography>
      </Box>
    )
  }

  const [activeKey, activeValue] = activeEntry!
  return (
    <Box
      data-testid="placeholder-snapshot-split"
      sx={{
        display: 'flex',
        flexDirection: { xs: 'column', sm: 'row' },
        gap: 2,
        height: { xs: 440, sm: 500 },
        maxHeight: '70vh',
        minHeight: 0,
      }}
    >
      {/* 左侧条目侧栏：直接平铺，无多余嵌套卡片壳 */}
      <Box
        sx={{
          width: { xs: '100%', sm: 216 },
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          pr: { sm: 1.5 },
          borderRight: { sm: '1px solid color-mix(in srgb, var(--deck-text-muted) 14%, transparent)' },
        }}
      >
        <Typography variant="caption" sx={{ px: 1, pb: 0.75, fontWeight: 800, color: 'var(--deck-text-muted)' }}>
          已注册占位符（{entries.length}）
        </Typography>
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', ...customScrollbarHiddenSx }}>
          <Stack spacing={0.35}>
            {entries.map(([key, value]) => (
              <PlaceholderEntryRow
                key={key}
                name={key}
                length={value.length}
                selected={key === activeKey}
                onSelect={() => setSelectedKey(key)}
              />
            ))}
          </Stack>
        </Box>
      </Box>

      {/* 右侧正文区：直接展示头栏与内容文本，零多层套盒 */}
      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 1.25,
        }}
      >
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between" sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
          <Stack direction="row" spacing={0.75} alignItems="center">
            <SettingsPill tone="selected" sx={{ fontFamily: 'var(--deck-mono-font)' }}>
              {`{{${activeKey}}}`}
            </SettingsPill>
            <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
              共 {activeValue.length} 字符
            </Typography>
          </Stack>
          <Button
            size="small"
            variant="contained"
            startIcon={<ContentCopyIcon fontSize="small" />}
            onClick={() => onCopyText(activeValue)}
          >
            复制值
          </Button>
        </Stack>

        <Box
          data-testid="placeholder-snapshot-value"
          sx={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            p: 0.5,
            fontFamily: 'var(--deck-mono-font)',
            fontSize: 13,
            lineHeight: 1.65,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            color: 'var(--deck-text)',
          }}
        >
          {activeValue || '（空字符串）'}
        </Box>
      </Box>
    </Box>
  )
}

export function WorkflowPlaceholderSnapshotDialog(props: WorkflowPlaceholderSnapshotDialogProps) {
  const { open, placeholders, onClose, onCopyText } = props
  const entries = React.useMemo(() => Object.entries(placeholders ?? {}), [placeholders])

  return (
    <DependableDialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <Box data-testid="placeholder-snapshot-dialog">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <DataObjectOutlinedIcon fontSize="small" color="primary" />
          <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 17, flex: 1 }}>
            全局产出占位符快照
          </Typography>
          <IconButton size="small" aria-label="关闭" onClick={onClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          {open ? (
            <PlaceholderSnapshotContent
              key={entries.map(([k]) => k).join(',')}
              entries={entries}
              onCopyText={onCopyText}
            />
          ) : null}
        </DialogContent>
      </Box>
    </DependableDialog>
  )
}
