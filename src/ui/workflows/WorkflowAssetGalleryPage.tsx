// ComfyUI 风格卡片式调度任务资产库全页视图：
// 将每个调度任务视作可复用的工作流资产卡片展示（含迷你拓扑缩略图、节点与占位符摘要、运行态、
// 桌面挂载状态、一键挂回侧栏工作桌面、点击进入编排以及 ConfirmDialog 二次确认永久删除）；零 useEffect。

import * as React from 'react'
import {
  Box,
  Button,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import GridViewRoundedIcon from '@mui/icons-material/GridViewRounded'
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded'
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined'
import RefreshIcon from '@mui/icons-material/Refresh'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import type { WorkflowDefinition, WorkflowRunRecord } from '../../scheduler/types'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'
import { SettingsPill } from '../settings/SettingsSurfaces'
import { colorMixVar } from '../theme/deckMuiTheme'
import { WorkflowMiniGraphPreview } from './WorkflowMiniGraphPreview'
import { countWorkflowNodes, formatShortTime, WORKFLOW_RUN_STATUS_META } from './workflowGraph'

export type WorkflowAssetFilterKey = 'all' | 'on_desk' | 'off_desk' | 'running'

export type WorkflowAssetGalleryPageProps = {
  connected: boolean
  topbarHeight?: number
  workflows: readonly WorkflowDefinition[]
  runsByWorkflowId: Readonly<Record<string, readonly WorkflowRunRecord[]>>
  onDeskWorkflowIds: ReadonlySet<string>
  canReturnToCanvas: boolean
  returnLabel?: string
  loading?: boolean
  onBackToCanvas: () => void
  onNewWorkflow: () => void
  onRefresh: () => void
  onOpenWorkflow: (workflowId: string) => void
  onPinWorkflow: (workflowId: string) => void
  onQuickRunWorkflow?: (workflowId: string) => void | Promise<unknown>
  onDeleteWorkflow: (workflowId: string) => void | Promise<unknown>
}

type EnrichedWorkflowAsset = {
  workflow: WorkflowDefinition
  latestRun?: WorkflowRunRecord
  onDesk: boolean
  running: boolean
  nodeSummary: string
  placeholders: string[]
  updatedLabel: string
  searchText: string
}

const ASSET_FILTER_OPTIONS: readonly { key: WorkflowAssetFilterKey; label: string }[] = [
  { key: 'all', label: '全部资产' },
  { key: 'on_desk', label: '已在桌面' },
  { key: 'off_desk', label: '未在桌面' },
  { key: 'running', label: '运行中' },
]

function enrichWorkflowAssets(
  workflows: readonly WorkflowDefinition[],
  runsByWorkflowId: Readonly<Record<string, readonly WorkflowRunRecord[]>>,
  onDeskIds: ReadonlySet<string>,
): EnrichedWorkflowAsset[] {
  return workflows.map((workflow) => {
    const latestRun = (runsByWorkflowId[workflow.id] ?? [])[0]
    const { agentCount, programCount } = countWorkflowNodes(workflow.nodes)
    const summaryParts: string[] = []
    if (agentCount > 0) summaryParts.push(`${agentCount} Agent`)
    if (programCount > 0) summaryParts.push(`${programCount} 程序`)
    const nodeSummary = summaryParts.length > 0 ? summaryParts.join(' · ') : '空白画布'
    const placeholders = Array.from(
      new Set(
        workflow.nodes
          .map((n) => n.register_output_as?.trim() || '')
          .filter((name) => name.length > 0),
      ),
    )
    const running = latestRun?.status === 'running' || latestRun?.status === 'pending'
    const updatedLabel = formatShortTime(workflow.updated_at || workflow.created_at)
    const searchText = [
      workflow.name,
      workflow.description,
      workflow.id,
      ...workflow.nodes.map((n) => `${n.name} ${n.id}`),
      ...placeholders,
    ]
      .join(' ')
      .toLowerCase()
    return {
      workflow,
      latestRun,
      onDesk: onDeskIds.has(workflow.id),
      running,
      nodeSummary,
      placeholders,
      updatedLabel,
      searchText,
    }
  })
}

function filterWorkflowAssets(
  assets: readonly EnrichedWorkflowAsset[],
  filter: WorkflowAssetFilterKey,
  query: string,
): EnrichedWorkflowAsset[] {
  const q = query.trim().toLowerCase()
  return assets.filter((item) => {
    if (filter === 'on_desk' && !item.onDesk) return false
    if (filter === 'off_desk' && item.onDesk) return false
    if (filter === 'running' && !item.running) return false
    if (!q) return true
    return item.searchText.includes(q)
  })
}

function WorkflowAssetCard(props: {
  asset: EnrichedWorkflowAsset
  connected: boolean
  onOpen: () => void
  onPin: () => void
  onQuickRun?: () => void
  onRequestDelete: () => void
}) {
  const { asset, connected, onOpen, onPin, onQuickRun, onRequestDelete } = props
  const { workflow, latestRun, onDesk, nodeSummary, placeholders, updatedLabel } = asset
  const runMeta = latestRun ? WORKFLOW_RUN_STATUS_META[latestRun.status] : null
  const previewSubline =
    workflow.description.trim() ||
    (workflow.nodes.length > 0
      ? workflow.nodes.slice(0, 3).map((n) => n.name || n.id).join(' → ')
      : '尚未添加节点，点击卡片进入自由画布编排')

  return (
    <Box
      role="button"
      tabIndex={0}
      data-workflow-asset-card={workflow.id}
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
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
        borderRadius: 3,
        overflow: 'hidden',
        bgcolor: 'var(--deck-surface)',
        boxShadow: 'var(--deck-card-shadow)',
        cursor: 'pointer',
        userSelect: 'none',
        transition: 'transform 140ms ease, box-shadow 140ms ease',
        '&:hover': {
          transform: 'translateY(-2px)',
          boxShadow: 'var(--deck-shadow-strong)',
        },
      }}
    >
      <Box sx={{ position: 'relative' }}>
        <WorkflowMiniGraphPreview workflowId={workflow.id} nodes={workflow.nodes} />

        {onDesk ? (
          <Box sx={{ position: 'absolute', top: 10, left: 10 }}>
            <SettingsPill
              tone="selected"
              sx={{
                minHeight: 22,
                px: 0.9,
                fontSize: 11,
                backdropFilter: 'blur(6px)',
              }}
            >
              已在桌面
            </SettingsPill>
          </Box>
        ) : null}

        {runMeta ? (
          <Box sx={{ position: 'absolute', top: 10, right: 10 }}>
            <SettingsPill
              tone={runMeta.tone}
              sx={{
                minHeight: 22,
                px: 0.9,
                fontSize: 11,
                backdropFilter: 'blur(6px)',
              }}
            >
              {runMeta.label}
            </SettingsPill>
          </Box>
        ) : null}
      </Box>

      <Box sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 0.85, flex: 1 }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography
            noWrap
            title={workflow.name}
            sx={{ fontSize: 15, fontWeight: 900, color: 'var(--deck-text)', lineHeight: 1.35 }}
          >
            {workflow.name}
          </Typography>
          <Typography
            variant="caption"
            sx={{
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
              color: 'var(--deck-text-muted)',
              mt: 0.35,
              minHeight: 34,
              lineHeight: 1.45,
            }}
          >
            {previewSubline}
          </Typography>
        </Box>

        {placeholders.length > 0 ? (
          <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
            {placeholders.slice(0, 3).map((token) => (
              <SettingsPill
                key={token}
                tone="muted"
                sx={{
                  minHeight: 20,
                  px: 0.75,
                  fontSize: 10.5,
                  fontFamily: 'var(--deck-mono-font)',
                }}
              >
                {`{{${token}}}`}
              </SettingsPill>
            ))}
            {placeholders.length > 3 ? (
              <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', fontSize: 11 }}>
                +{placeholders.length - 3}
              </Typography>
            ) : null}
          </Stack>
        ) : null}

        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          spacing={1}
          sx={{ mt: 'auto', pt: 0.5 }}
        >
          <Stack direction="row" spacing={0.85} alignItems="center" sx={{ minWidth: 0 }}>
            <Typography variant="caption" noWrap sx={{ color: 'var(--deck-text-muted)', fontWeight: 700 }}>
              {nodeSummary}
            </Typography>
            {updatedLabel ? (
              <Typography
                variant="caption"
                noWrap
                sx={{
                  color: 'var(--deck-text-muted)',
                  opacity: 0.78,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {updatedLabel}
              </Typography>
            ) : null}
          </Stack>

          <Stack direction="row" spacing={0.25} alignItems="center" sx={{ flexShrink: 0 }}>
            {onQuickRun && workflow.nodes.length > 0 ? (
              <Tooltip title="打开并立即运行">
                <span>
                  <IconButton
                    size="small"
                    disabled={!connected}
                    aria-label={`运行任务 ${workflow.name}`}
                    data-asset-run={workflow.id}
                    onClick={(event) => {
                      event.stopPropagation()
                      onQuickRun()
                    }}
                  >
                    <PlayArrowRoundedIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            ) : null}

            <Tooltip title={onDesk ? '已在当前工作桌面' : '挂到当前侧栏工作桌面'}>
              <span>
                <IconButton
                  size="small"
                  disabled={onDesk}
                  aria-label={`挂到桌面 ${workflow.name}`}
                  data-asset-pin={workflow.id}
                  onClick={(event) => {
                    event.stopPropagation()
                    onPin()
                  }}
                >
                  {onDesk ? (
                    <CheckRoundedIcon fontSize="small" color="primary" />
                  ) : (
                    <PushPinOutlinedIcon fontSize="small" />
                  )}
                </IconButton>
              </span>
            </Tooltip>

            <Tooltip title="彻底删除调度任务">
              <IconButton
                size="small"
                color="error"
                aria-label={`彻底删除 ${workflow.name}`}
                data-asset-delete={workflow.id}
                onClick={(event) => {
                  event.stopPropagation()
                  onRequestDelete()
                }}
              >
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Stack>
        </Stack>
      </Box>
    </Box>
  )
}

export function WorkflowAssetGalleryPage(props: WorkflowAssetGalleryPageProps) {
  const {
    connected,
    topbarHeight = 40,
    workflows,
    runsByWorkflowId,
    onDeskWorkflowIds,
    canReturnToCanvas,
    returnLabel = '返回画布',
    loading = false,
    onBackToCanvas,
    onNewWorkflow,
    onRefresh,
    onOpenWorkflow,
    onPinWorkflow,
    onQuickRunWorkflow,
    onDeleteWorkflow,
  } = props

  const [query, setQuery] = React.useState('')
  const [filter, setFilter] = React.useState<WorkflowAssetFilterKey>('all')
  const [deleteTarget, setDeleteTarget] = React.useState<WorkflowDefinition | null>(null)

  const assets = React.useMemo(
    () => enrichWorkflowAssets(workflows, runsByWorkflowId, onDeskWorkflowIds),
    [workflows, runsByWorkflowId, onDeskWorkflowIds],
  )
  const onDeskCount = React.useMemo(() => assets.filter((a) => a.onDesk).length, [assets])
  const offDeskCount = assets.length - onDeskCount
  const runningCount = React.useMemo(() => assets.filter((a) => a.running).length, [assets])
  const filtered = React.useMemo(
    () => filterWorkflowAssets(assets, filter, query),
    [assets, filter, query],
  )

  const countForFilter = (key: WorkflowAssetFilterKey): number => {
    if (key === 'all') return assets.length
    if (key === 'on_desk') return onDeskCount
    if (key === 'off_desk') return offDeskCount
    return runningCount
  }

  return (
    <Box
      data-testid="workflow-asset-gallery-page"
      sx={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        overflowX: 'hidden',
        pt: `${topbarHeight + 14}px`,
        pb: 4,
        px: { xs: 2, md: 3 },
        ...customScrollbarHiddenSx,
      }}
    >
      <Stack spacing={2.25} sx={{ maxWidth: 1320, mx: 'auto' }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          alignItems={{ sm: 'center' }}
          justifyContent="space-between"
        >
          <Stack direction="row" spacing={1.25} alignItems="center" sx={{ minWidth: 0 }}>
            <Box
              sx={{
                width: 38,
                height: 38,
                borderRadius: 2.5,
                display: 'grid',
                placeItems: 'center',
                bgcolor: colorMixVar('--deck-accent', 14),
                color: 'var(--deck-accent)',
                flexShrink: 0,
              }}
            >
              <GridViewRoundedIcon fontSize="small" />
            </Box>
            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={0.85} alignItems="center">
                <Typography variant="h6" sx={{ fontWeight: 900, fontSize: 19, color: 'var(--deck-text)' }}>
                  任务资产库
                </Typography>
                <SettingsPill tone="muted">共 {assets.length} 个</SettingsPill>
              </Stack>
              <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)', display: 'block' }}>
                点击卡片打开编排并挂回当前侧栏桌面；按住 Ctrl 点击或点图钉仅挂到桌面。
              </Typography>
            </Box>
          </Stack>

          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ flexShrink: 0 }}>
            {canReturnToCanvas ? (
              <Button
                size="small"
                variant="text"
                startIcon={<ArrowBackRoundedIcon fontSize="small" />}
                onClick={onBackToCanvas}
                sx={{ borderRadius: 2, bgcolor: 'var(--deck-surface)', boxShadow: 'var(--deck-shadow-soft)' }}
              >
                {returnLabel}
              </Button>
            ) : null}
            <Tooltip title="刷新任务资产库">
              <span>
                <IconButton
                  size="small"
                  aria-label="刷新任务资产库"
                  disabled={!connected || loading}
                  onClick={onRefresh}
                  sx={{ bgcolor: 'var(--deck-surface)', boxShadow: 'var(--deck-shadow-soft)' }}
                >
                  <RefreshIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
            <Button
              size="small"
              variant="contained"
              startIcon={<AddIcon fontSize="small" />}
              disabled={!connected}
              onClick={onNewWorkflow}
              sx={{ borderRadius: 2, fontWeight: 800, boxShadow: 'none' }}
            >
              新建调度任务
            </Button>
          </Stack>
        </Stack>

        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.25} alignItems={{ md: 'center' }}>
          <TextField
            size="small"
            fullWidth
            value={query}
            placeholder="搜索任务名称、节点名、占位符或说明…"
            onChange={(event) => setQuery(event.target.value)}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchRoundedIcon fontSize="small" sx={{ color: 'var(--deck-text-muted)' }} />
                  </InputAdornment>
                ),
              },
              htmlInput: { 'aria-label': '搜索任务资产' },
            }}
            sx={{
              maxWidth: { md: 420 },
              '& .MuiOutlinedInput-root': {
                borderRadius: 2.5,
                bgcolor: 'var(--deck-surface)',
                boxShadow: 'var(--deck-shadow-soft)',
                '& .MuiOutlinedInput-notchedOutline': { border: 0 },
              },
            }}
          />

          <Stack direction="row" spacing={0.6} sx={{ flexWrap: 'wrap', rowGap: 0.6 }}>
            {ASSET_FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.key
              return (
                <Button
                  key={opt.key}
                  size="small"
                  variant="text"
                  data-asset-filter={opt.key}
                  aria-pressed={active}
                  onClick={() => setFilter(opt.key)}
                  sx={{
                    borderRadius: 999,
                    px: 1.5,
                    boxShadow: 'none',
                    whiteSpace: 'nowrap',
                    fontWeight: active ? 800 : 600,
                    bgcolor: active ? 'primary.main' : 'var(--deck-surface)',
                    color: active ? 'primary.contrastText' : 'var(--deck-text)',
                    transition: 'none',
                    '&:hover': {
                      bgcolor: active ? 'primary.main' : colorMixVar('--deck-accent', 10),
                    },
                  }}
                >
                  {opt.label}（{countForFilter(opt.key)}）
                </Button>
              )
            })}
          </Stack>
        </Stack>

        {filtered.length > 0 ? (
          <Box
            data-testid="workflow-asset-card-grid"
            sx={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(286px, 1fr))',
              gap: 2,
            }}
          >
            {filtered.map((asset) => (
              <WorkflowAssetCard
                key={asset.workflow.id}
                asset={asset}
                connected={connected}
                onOpen={() => onOpenWorkflow(asset.workflow.id)}
                onPin={() => onPinWorkflow(asset.workflow.id)}
                onQuickRun={
                  onQuickRunWorkflow ? () => void onQuickRunWorkflow(asset.workflow.id) : undefined
                }
                onRequestDelete={() => setDeleteTarget(asset.workflow)}
              />
            ))}
          </Box>
        ) : (
          <Box
            sx={{
              py: 10,
              textAlign: 'center',
              borderRadius: 3,
              bgcolor: 'var(--deck-surface)',
              boxShadow: 'var(--deck-shadow-soft)',
            }}
          >
            <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
              {query.trim() || filter !== 'all'
                ? '没有匹配的调度任务资产。'
                : '当前还没有任何调度任务资产，点击右上角「新建调度任务」开始编排。'}
            </Typography>
          </Box>
        )}
      </Stack>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `彻底删除调度任务「${deleteTarget.name}」` : '彻底删除调度任务'}
        description="此操作将从调度服务端永久删除该工作流资产定义并清理其关联运行记录，同时从全部工作桌面移出，不可恢复。"
        confirmLabel="确认彻底删除"
        tone="error"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return
          const targetId = deleteTarget.id
          setDeleteTarget(null)
          void Promise.resolve(onDeleteWorkflow(targetId))
        }}
      />
    </Box>
  )
}
