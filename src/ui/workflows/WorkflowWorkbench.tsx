// 调度任务主工作台：以全幅 ComfyUI 风格自由节点画布为核心，配顶部撤销/前进、即时保存、校验/运行与分栏运行监控。

import * as React from 'react'
import { Box, Button, Divider, IconButton, Paper, Stack, TextField, Tooltip, Typography } from '@mui/material'
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined'
import AddIcon from '@mui/icons-material/Add'
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline'
import CloseIcon from '@mui/icons-material/Close'
import CodeOutlinedIcon from '@mui/icons-material/CodeOutlined'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import GridViewRoundedIcon from '@mui/icons-material/GridViewRounded'
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded'
import RedoRoundedIcon from '@mui/icons-material/RedoRounded'
import SaveIcon from '@mui/icons-material/Save'
import TimelineIcon from '@mui/icons-material/Timeline'
import UndoRoundedIcon from '@mui/icons-material/UndoRounded'
import type { WorkflowNodeLiveOutput } from '../../scheduler/workflowEventReducer'
import type {
  PluginSummary,
  WorkflowDefinition,
  WorkflowInput,
  WorkflowNode,
  WorkflowNodeRunRecord,
  WorkflowRunDetail,
  WorkflowRunRecord,
  WorkflowValidationReport,
} from '../../scheduler/types'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import { SettingsSaveBadge, SettingsSection } from '../settings/SettingsSurfaces'
import {
  canRedoHistory,
  canUndoHistory,
  commitCanvasSnapshot,
  commitDragSnapshot,
  createCanvasHistory,
  previewCanvasPositions,
  redoCanvasHistory,
  undoCanvasHistory,
  type CanvasHistoryState,
} from './canvasHistory'
import {
  computeAutoLayout,
  loadSavedNodePositions,
  reconcileNodePositions,
  saveNodePositions,
  type NodePosition,
} from './canvasLayout'
import { WorkflowJsonDialog } from './WorkflowJsonDialog'
import { WorkflowNodeCanvas } from './WorkflowNodeCanvas'
import { WorkflowRunMonitorView } from './WorkflowRunMonitorView'
import { canonicalWorkflowInputSignature } from './workflowGraph'

export type WorkflowWorkbenchSubTab = 'canvas' | 'runs'

export type WorkflowWorkbenchProps = {
  connected: boolean
  active?: boolean
  creatingDraft?: boolean
  libraryCount?: number
  topbarHeight?: number
  workflow: WorkflowDefinition | null
  plugins: readonly PluginSummary[]
  saving: boolean
  validationReport: WorkflowValidationReport | null
  validating: boolean
  startingRun: boolean
  runs: readonly WorkflowRunRecord[]
  activeRunId: string
  activeRunDetail: WorkflowRunDetail | null
  liveOutputByNode: Readonly<Record<string, WorkflowNodeLiveOutput>>
  unreadRunIds?: ReadonlySet<string>
  cancellingRunId: string
  draftNonce: number
  onNewWorkflow?: () => void
  onOpenLibrary?: () => void
  onSaveWorkflow: (input: WorkflowInput, existingId: string | null) => Promise<WorkflowDefinition | null>
  onDeleteWorkflow: (workflowId: string) => void | Promise<unknown>
  onValidateWorkflow: (workflowId: string) => void | Promise<unknown>
  onStartRun: (workflowId: string) => Promise<WorkflowRunDetail | null>
  onSelectRun: (runId: string) => void
  onMarkRunRead?: (runId: string) => void
  onRefreshRuns: (workflowId: string) => void
  onCancelRun: (runId: string) => void
  onOpenSession: (sessionId: string) => void
  onCopyText: (text: string) => void
  onNotify?: (message: string, kind?: 'info' | 'warning' | 'error' | 'success') => void
}

function toWorkflowInput(wf: WorkflowDefinition | null): WorkflowInput {
  if (!wf) {
    return { name: '新建调度任务', description: '', literal_placeholder_allowlist: [], nodes: [] }
  }
  return {
    name: wf.name,
    description: wf.description,
    literal_placeholder_allowlist: [...(wf.literal_placeholder_allowlist ?? [])],
    nodes: wf.nodes.map((node) => ({ ...node, depends_on: [...node.depends_on] })),
  }
}

function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable
}

type WorkbenchShortcutAction = 'save' | 'undo' | 'redo' | 'none'

function classifyWorkbenchShortcut(
  event: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'key' | 'target'>,
  ctx: { active: boolean; subTab: WorkflowWorkbenchSubTab; modalOpen: boolean },
): WorkbenchShortcutAction {
  if (!ctx.active || ctx.modalOpen) return 'none'
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return 'none'
  const key = event.key.toLowerCase()
  if (key === 's' && !event.shiftKey) return 'save'
  if (ctx.subTab !== 'canvas' || isEditableKeyboardTarget(event.target)) return 'none'
  if (key === 'z' && !event.shiftKey) return 'undo'
  if (key === 'y' || (key === 'z' && event.shiftKey)) return 'redo'
  return 'none'
}

function buildPositionsSignature(
  nodes: readonly WorkflowNode[],
  positions: Readonly<Record<string, NodePosition>>,
): string {
  return JSON.stringify(
    nodes.map((node) => {
      const pos = positions[node.id]
      return [node.id, pos ? Math.round(pos.x) : 0, pos ? Math.round(pos.y) : 0]
    }),
  )
}

// 校验通过统一走应用 Toast（不占用画布顶部常驻条）；仅当存在未通过的结构化错误时显示可手动关闭的错误提示条。
function ValidationErrorStrip(props: {
  report: WorkflowValidationReport
  onDismiss: () => void
}) {
  const { report, onDismiss } = props
  if (report.valid || report.errors.length === 0) return null
  return (
    <SettingsSection tone="danger" sx={{ py: 0.75, px: 1.25 }} data-testid="workflow-validation-errors">
      <Stack direction="row" spacing={1} alignItems="flex-start" justifyContent="space-between">
        <Stack spacing={0.35} sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="caption" sx={{ fontWeight: 900, color: 'var(--deck-danger)' }}>
            校验拦截到 {report.errors.length} 项问题：
          </Typography>
          {report.errors.slice(0, 5).map((err, idx) => (
            <Typography
              key={`${err.code}-${idx}`}
              variant="caption"
              sx={{ color: 'var(--deck-danger)', fontFamily: 'var(--deck-mono-font)', fontSize: 11.5 }}
            >
              • {err.node_id ? `[${err.node_id}] ` : ''}
              {err.message}
            </Typography>
          ))}
        </Stack>
        <IconButton size="small" aria-label="关闭校验错误提示" onClick={onDismiss} sx={{ p: 0.25 }}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </Stack>
    </SettingsSection>
  )
}

function UndoRedoControls(props: {
  canUndo: boolean
  canRedo: boolean
  onUndo: () => void
  onRedo: () => void
}) {
  const { canUndo, canRedo, onUndo, onRedo } = props
  return (
    <Stack direction="row" spacing={0.25} alignItems="center">
      <Tooltip title="撤销（Ctrl+Z）">
        <span>
          <IconButton
            size="small"
            aria-label="撤销"
            data-testid="workflow-undo-btn"
            disabled={!canUndo}
            onClick={onUndo}
          >
            <UndoRoundedIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="前进 / 重做（Ctrl+Y）">
        <span>
          <IconButton
            size="small"
            aria-label="前进"
            data-testid="workflow-redo-btn"
            disabled={!canRedo}
            onClick={onRedo}
          >
            <RedoRoundedIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
    </Stack>
  )
}

function resolveSaveButtonState(args: {
  connected: boolean
  hasName: boolean
  hasExistingWorkflow: boolean
  dirty: boolean
  saving: boolean
}): { disabled: boolean; label: string } {
  const { connected, hasName, hasExistingWorkflow, dirty, saving } = args
  const label = saving ? '保存中…' : hasExistingWorkflow ? '保存' : '创建并保存'
  const disabled = !connected || saving || !hasName || (hasExistingWorkflow && !dirty)
  return { disabled, label }
}

function WorkbenchActionGroup(props: {
  connected: boolean
  hasName: boolean
  hasExistingWorkflow: boolean
  dirty: boolean
  saving: boolean
  validating: boolean
  startingRun: boolean
  onSave: () => void
  onValidate: () => void
  onRun: () => void
  onOpenJson: () => void
  onRequestDelete: () => void
}) {
  const {
    connected,
    hasName,
    hasExistingWorkflow,
    dirty,
    saving,
    validating,
    startingRun,
    onSave,
    onValidate,
    onRun,
    onOpenJson,
    onRequestDelete,
  } = props
  const saveState = resolveSaveButtonState({ connected, hasName, hasExistingWorkflow, dirty, saving })
  return (
    <Stack direction="row" spacing={0.65} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
      <SettingsSaveBadge dirty={dirty} title="工作流有未保存的修改">
        <Tooltip title="保存（Ctrl+S）">
          <span>
            <Button
              size="small"
              variant={dirty ? 'contained' : 'text'}
              startIcon={<SaveIcon fontSize="small" />}
              disabled={saveState.disabled}
              onClick={onSave}
              sx={dirty ? undefined : { bgcolor: 'var(--deck-surface-muted)' }}
            >
              {saveState.label}
            </Button>
          </span>
        </Tooltip>
      </SettingsSaveBadge>

      <Button
        size="small"
        variant="text"
        startIcon={<CheckCircleOutlineIcon fontSize="small" />}
        disabled={!connected || validating || saving}
        onClick={onValidate}
        sx={{ bgcolor: 'var(--deck-surface-muted)' }}
      >
        {validating ? '校验中…' : '校验'}
      </Button>

      <Button
        size="small"
        variant="contained"
        startIcon={<PlayArrowRoundedIcon fontSize="small" />}
        disabled={!connected || startingRun || saving}
        onClick={onRun}
      >
        {startingRun ? '启动中…' : '立即运行'}
      </Button>

      <Button
        size="small"
        variant="text"
        startIcon={<CodeOutlinedIcon fontSize="small" />}
        onClick={onOpenJson}
        sx={{ bgcolor: 'var(--deck-surface-muted)' }}
      >
        JSON
      </Button>

      {hasExistingWorkflow ? (
        <Button
          size="small"
          color="error"
          variant="text"
          startIcon={<DeleteOutlineIcon fontSize="small" />}
          disabled={!connected}
          onClick={onRequestDelete}
          sx={{ bgcolor: 'var(--deck-danger-soft)' }}
        >
          删除
        </Button>
      ) : null}
    </Stack>
  )
}

function WorkbenchToolbar(props: {
  connected: boolean
  name: string
  hasExistingWorkflow: boolean
  dirty: boolean
  saving: boolean
  validating: boolean
  startingRun: boolean
  subTab: WorkflowWorkbenchSubTab
  runCount: number
  canUndo: boolean
  canRedo: boolean
  onChangeName: (next: string) => void
  onChangeSubTab: (next: WorkflowWorkbenchSubTab) => void
  onUndo: () => void
  onRedo: () => void
  onSave: () => void
  onValidate: () => void
  onRun: () => void
  onOpenJson: () => void
  onRequestDelete: () => void
}) {
  const { connected, name, subTab, runCount, onChangeName, onChangeSubTab } = props
  return (
    <Paper
      elevation={0}
      sx={{
        px: 1.5,
        py: 0.85,
        borderRadius: 2.5,
        bgcolor: 'var(--deck-surface)',
        boxShadow: 'var(--deck-card-shadow)',
      }}
    >
      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexWrap: 'wrap', rowGap: 0.75 }}>
        <TextField
          size="small"
          value={name}
          placeholder="调度任务名称"
          disabled={!connected}
          onChange={(e) => onChangeName(e.target.value)}
          sx={{
            minWidth: 170,
            maxWidth: 250,
            '& .MuiOutlinedInput-root': {
              borderRadius: 2,
              bgcolor: 'var(--deck-input-bg)',
              fontWeight: 800,
              '& .MuiOutlinedInput-notchedOutline': { border: 0 },
            },
          }}
          slotProps={{ htmlInput: { 'aria-label': '调度任务名称' } }}
        />

        <Stack direction="row" spacing={0.5}>
          <SettingsSaveBadge dirty={props.dirty && subTab !== 'canvas'} title="画布有未保存的修改">
            <Button
              size="small"
              variant={subTab === 'canvas' ? 'contained' : 'text'}
              startIcon={<AccountTreeOutlinedIcon fontSize="small" />}
              onClick={() => onChangeSubTab('canvas')}
              sx={{ borderRadius: 999, boxShadow: 'none' }}
            >
              节点画布
            </Button>
          </SettingsSaveBadge>
          <Button
            size="small"
            variant={subTab === 'runs' ? 'contained' : 'text'}
            startIcon={<TimelineIcon fontSize="small" />}
            onClick={() => onChangeSubTab('runs')}
            sx={{ borderRadius: 999, boxShadow: 'none' }}
          >
            运行监控（{runCount}）
          </Button>
        </Stack>

        <Divider orientation="vertical" flexItem sx={{ my: 0.5 }} />

        <UndoRedoControls
          canUndo={props.canUndo}
          canRedo={props.canRedo}
          onUndo={props.onUndo}
          onRedo={props.onRedo}
        />

        <Box sx={{ flex: 1 }} />

        <WorkbenchActionGroup
          connected={connected}
          hasName={Boolean(name.trim())}
          hasExistingWorkflow={props.hasExistingWorkflow}
          dirty={props.dirty}
          saving={props.saving}
          validating={props.validating}
          startingRun={props.startingRun}
          onSave={props.onSave}
          onValidate={props.onValidate}
          onRun={props.onRun}
          onOpenJson={props.onOpenJson}
          onRequestDelete={props.onRequestDelete}
        />
      </Stack>
    </Paper>
  )
}

function WorkflowWorkbenchBody(props: WorkflowWorkbenchProps) {
  const {
    connected,
    active = true,
    topbarHeight = 40,
    workflow,
    plugins,
    saving,
    validationReport,
    validating,
    startingRun,
    runs,
    activeRunId,
    activeRunDetail,
    liveOutputByNode,
    unreadRunIds,
    cancellingRunId,
    onSaveWorkflow,
    onDeleteWorkflow,
    onValidateWorkflow,
    onStartRun,
    onSelectRun,
    onMarkRunRead,
    onRefreshRuns,
    onCancelRun,
    onOpenSession,
    onCopyText,
    onNotify,
  } = props

  const baselineInput = React.useMemo(() => toWorkflowInput(workflow), [workflow])
  const baselineSig = React.useMemo(() => canonicalWorkflowInputSignature(baselineInput), [baselineInput])
  const [initialPositions] = React.useState<Record<string, NodePosition>>(() => {
    const saved = workflow ? loadSavedNodePositions(workflow.id) : {}
    return reconcileNodePositions(baselineInput.nodes, saved)
  })
  const [savedPositionsSig, setSavedPositionsSig] = React.useState(() =>
    buildPositionsSignature(baselineInput.nodes, initialPositions),
  )
  const [history, setHistory] = React.useState<CanvasHistoryState>(() =>
    createCanvasHistory({
      draft: baselineInput,
      positions: initialPositions,
    }),
  )
  const [subTab, setSubTab] = React.useState<WorkflowWorkbenchSubTab>('canvas')
  const [jsonOpen, setJsonOpen] = React.useState(false)
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const [dismissedErrorReport, setDismissedErrorReport] = React.useState<WorkflowValidationReport | null>(null)
  const visibleErrorReport =
    validationReport && !validationReport.valid && validationReport !== dismissedErrorReport
      ? validationReport
      : null

  const { draft, positions } = history.present
  const currentPositionsSig = React.useMemo(
    () => buildPositionsSignature(draft.nodes, positions),
    [draft.nodes, positions],
  )
  const definitionDirty = !workflow || canonicalWorkflowInputSignature(draft) !== baselineSig
  const layoutDirty = currentPositionsSig !== savedPositionsSig
  const dirty = definitionDirty || layoutDirty

  const activeRunNodesById = React.useMemo(() => {
    const map = new Map<string, WorkflowNodeRunRecord>()
    for (const node of activeRunDetail?.nodes ?? []) map.set(node.node_id, node)
    return map
  }, [activeRunDetail])

  const commitLayoutPersistence = (workflowId: string, nextNodes: readonly WorkflowNode[], nextPositions: Record<string, NodePosition>) => {
    saveNodePositions(workflowId, nextPositions)
    setSavedPositionsSig(buildPositionsSignature(nextNodes, nextPositions))
  }

  const handleCommitGraphChange = (
    nextNodes: WorkflowNode[],
    nextPositions?: Record<string, NodePosition>,
    coalesceKey?: string,
  ) => {
    setHistory((prev) => {
      const mergedPos = nextPositions ?? prev.present.positions
      return commitCanvasSnapshot(
        prev,
        { draft: { ...prev.present.draft, nodes: nextNodes }, positions: mergedPos },
        coalesceKey,
      )
    })
  }

  const handlePreviewPositions = (nextPositions: Record<string, NodePosition>) => {
    setHistory((prev) => previewCanvasPositions(prev, nextPositions))
  }

  const handleCommitDragPositions = (
    beforePositions: Record<string, NodePosition>,
    afterPositions: Record<string, NodePosition>,
  ) => {
    setHistory((prev) => commitDragSnapshot(prev, beforePositions, afterPositions))
  }

  const applyTemplateOrJson = (nextInput: WorkflowInput) => {
    const autoPos = computeAutoLayout(nextInput.nodes)
    setHistory((prev) => commitCanvasSnapshot(prev, { draft: nextInput, positions: autoPos }))
  }

  const handleUndo = () => {
    setHistory((prev) => undoCanvasHistory(prev))
  }

  const handleRedo = () => {
    setHistory((prev) => redoCanvasHistory(prev))
  }

  const ensurePersistedId = async (opts?: { notifyLayoutOnly?: boolean }): Promise<string | null> => {
    if (!definitionDirty && workflow) {
      if (layoutDirty) {
        commitLayoutPersistence(workflow.id, draft.nodes, positions)
        if (opts?.notifyLayoutOnly) onNotify?.('已保存节点布局', 'success')
      }
      return workflow.id
    }
    if (!draft.name.trim()) {
      onNotify?.('请先输入调度任务名称', 'warning')
      return null
    }
    const saved = await onSaveWorkflow(draft, workflow?.id ?? null)
    if (!saved) return null
    commitLayoutPersistence(saved.id, draft.nodes, positions)
    return saved.id
  }

  const handleSave = async () => {
    await ensurePersistedId({ notifyLayoutOnly: true })
  }

  const handleShortcutEvent = (event: KeyboardEvent) => {
    const action = classifyWorkbenchShortcut(event, {
      active,
      subTab,
      modalOpen: jsonOpen || deleteOpen,
    })
    if (action === 'none') return
    event.preventDefault()
    if (action === 'save') {
      if (connected && !saving && (dirty || !workflow)) void handleSave()
      return
    }
    if (action === 'undo') handleUndo()
    else handleRedo()
  }

  const shortcutHandlerRef = React.useRef(handleShortcutEvent)
  shortcutHandlerRef.current = handleShortcutEvent

  const shortcutDetachRef = React.useRef<(() => void) | null>(null)
  const bindWindowShortcuts = React.useCallback((el: HTMLDivElement | null) => {
    shortcutDetachRef.current?.()
    shortcutDetachRef.current = null
    if (!el || typeof window === 'undefined') return
    const onKeyDown = (event: KeyboardEvent) => shortcutHandlerRef.current(event)
    window.addEventListener('keydown', onKeyDown)
    shortcutDetachRef.current = () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handleValidate = async () => {
    const id = await ensurePersistedId()
    if (id) await Promise.resolve(onValidateWorkflow(id))
  }

  const handleRun = async () => {
    const id = await ensurePersistedId()
    if (!id) return
    await onStartRun(id)
  }

  return (
    <Box
      ref={bindWindowShortcuts}
      data-area="workflow-workbench"
      tabIndex={-1}
      sx={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        pt: `${topbarHeight + 8}px`,
        overflow: 'hidden',
        outline: 'none',
      }}
    >
      <Stack spacing={1} sx={{ px: 1.5, pb: 1, flexShrink: 0 }}>
        <WorkbenchToolbar
          connected={connected}
          name={draft.name}
          hasExistingWorkflow={Boolean(workflow)}
          dirty={dirty}
          saving={saving}
          validating={validating}
          startingRun={startingRun}
          subTab={subTab}
          runCount={runs.length}
          canUndo={canUndoHistory(history)}
          canRedo={canRedoHistory(history)}
          onChangeName={(name) =>
            setHistory((prev) =>
              commitCanvasSnapshot(
                prev,
                { draft: { ...prev.present.draft, name }, positions: prev.present.positions },
                'edit-workflow-name',
              ),
            )
          }
          onChangeSubTab={(nextTab) => {
            setSubTab(nextTab)
            if (nextTab === 'runs' && activeRunId) onMarkRunRead?.(activeRunId)
          }}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSave={() => void handleSave()}
          onValidate={() => void handleValidate()}
          onRun={() => void handleRun()}
          onOpenJson={() => setJsonOpen(true)}
          onRequestDelete={() => setDeleteOpen(true)}
        />
        {visibleErrorReport ? (
          <ValidationErrorStrip
            report={visibleErrorReport}
            onDismiss={() => setDismissedErrorReport(visibleErrorReport)}
          />
        ) : null}
      </Stack>

      {subTab === 'canvas' ? (
        <WorkflowNodeCanvas
          nodes={draft.nodes}
          positions={positions}
          plugins={plugins}
          activeRunNodesById={activeRunNodesById}
          liveOutputByNode={liveOutputByNode}
          disabled={!connected}
          onCommitGraphChange={handleCommitGraphChange}
          onPreviewPositions={handlePreviewPositions}
          onCommitDragPositions={handleCommitDragPositions}
          onLoadTemplate={applyTemplateOrJson}
          onOpenJson={() => setJsonOpen(true)}
          onOpenSession={onOpenSession}
          onNotify={onNotify}
        />
      ) : (
        <WorkflowRunMonitorView
          runs={runs}
          activeRunId={activeRunId}
          activeDetail={activeRunDetail}
          liveOutputByNode={liveOutputByNode}
          unreadRunIds={unreadRunIds}
          cancellingRunId={cancellingRunId}
          onSelectRun={onSelectRun}
          onRefreshRuns={() => workflow && onRefreshRuns(workflow.id)}
          onCancelRun={onCancelRun}
          onOpenSession={onOpenSession}
          onCopyText={onCopyText}
        />
      )}

      <WorkflowJsonDialog
        open={jsonOpen}
        draft={draft}
        onClose={() => setJsonOpen(false)}
        onApply={applyTemplateOrJson}
        onCopyText={onCopyText}
      />

      <ConfirmDialog
        open={deleteOpen && Boolean(workflow)}
        title={workflow ? `删除调度任务「${workflow.name}」` : '删除调度任务'}
        description="删除后该工作流定义与关联的在途运行会被清理。"
        confirmLabel="确认删除"
        tone="error"
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => {
          if (!workflow) return
          const targetId = workflow.id
          setDeleteOpen(false)
          void Promise.resolve(onDeleteWorkflow(targetId))
        }}
      />
    </Box>
  )
}

function WorkflowEmptyDeskState(props: {
  connected: boolean
  libraryCount: number
  topbarHeight: number
  onNewWorkflow?: () => void
  onOpenLibrary?: () => void
}) {
  const { connected, libraryCount, topbarHeight, onNewWorkflow, onOpenLibrary } = props
  return (
    <Box
      data-testid="workflow-empty-desk"
      sx={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: 'grid',
        placeItems: 'center',
        pt: `${topbarHeight + 8}px`,
        px: 2,
      }}
    >
      <Stack spacing={2} alignItems="center" sx={{ textAlign: 'center', maxWidth: 460 }}>
        <Typography variant="h6" sx={{ fontWeight: 900, color: 'var(--deck-text)' }}>
          调度任务工作台
        </Typography>
        <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
          {!connected
            ? '尚未连接到调度服务端，请先连通后再编排或运行调度任务。'
            : libraryCount > 0
              ? '当前工作桌面没有打开的调度任务。你可以新建任务，或前往「任务资产库」浏览全部工作流卡片。'
              : '点击下方按钮新建第一个声明式多 Agent / 程序调度工作流。'}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', justifyContent: 'center', rowGap: 1 }}>
          {connected && onNewWorkflow ? (
            <Button variant="contained" startIcon={<AddIcon fontSize="small" />} onClick={onNewWorkflow}>
              新建调度任务
            </Button>
          ) : null}
          {connected && libraryCount > 0 && onOpenLibrary ? (
            <Button
              variant="text"
              startIcon={<GridViewRoundedIcon fontSize="small" />}
              onClick={onOpenLibrary}
              sx={{ bgcolor: 'var(--deck-surface)', boxShadow: 'var(--deck-shadow-soft)' }}
            >
              浏览任务资产库（{libraryCount}）
            </Button>
          ) : null}
        </Stack>
      </Stack>
    </Box>
  )
}

function WorkflowWorkbenchMountGuard(props: WorkflowWorkbenchProps) {
  // 仅在真正切换到其他工作流或显式新建草稿时重置画布实例；
  // 原地保存（服务端刷新 updated_at 或新草稿首次落库获得 id）绝不卸载重建，从而保住右侧节点详情栏、视口缩放与撤销历史。
  const [mountState, setMountState] = React.useState(() => ({
    instanceKey: 0,
    boundWorkflowId: props.workflow?.id ?? null,
    nonce: props.draftNonce,
  }))
  const savingNewDraftRef = React.useRef(false)
  const incomingId = props.workflow?.id ?? null

  if (props.draftNonce !== mountState.nonce) {
    savingNewDraftRef.current = false
    setMountState({
      instanceKey: mountState.instanceKey + 1,
      boundWorkflowId: incomingId,
      nonce: props.draftNonce,
    })
  } else if (incomingId !== mountState.boundWorkflowId) {
    const adoptedNewDraftInPlace =
      mountState.boundWorkflowId === null && incomingId !== null && savingNewDraftRef.current
    if (adoptedNewDraftInPlace) {
      savingNewDraftRef.current = false
      setMountState({
        instanceKey: mountState.instanceKey,
        boundWorkflowId: incomingId,
        nonce: props.draftNonce,
      })
    } else {
      setMountState({
        instanceKey: mountState.instanceKey + 1,
        boundWorkflowId: incomingId,
        nonce: props.draftNonce,
      })
    }
  }

  const handleSavePreservingMount = async (
    input: WorkflowInput,
    existingId: string | null,
  ): Promise<WorkflowDefinition | null> => {
    if (!existingId) savingNewDraftRef.current = true
    try {
      const saved = await props.onSaveWorkflow(input, existingId)
      if (!saved && !existingId) savingNewDraftRef.current = false
      return saved
    } catch (error) {
      if (!existingId) savingNewDraftRef.current = false
      throw error
    }
  }

  return (
    <WorkflowWorkbenchBody
      key={mountState.instanceKey}
      {...props}
      onSaveWorkflow={handleSavePreservingMount}
    />
  )
}

export function WorkflowWorkbench(props: WorkflowWorkbenchProps) {
  const creatingDraft = props.creatingDraft ?? true
  if (!props.workflow && !creatingDraft) {
    return (
      <WorkflowEmptyDeskState
        connected={props.connected}
        libraryCount={props.libraryCount ?? 0}
        topbarHeight={props.topbarHeight ?? 40}
        onNewWorkflow={props.onNewWorkflow}
        onOpenLibrary={props.onOpenLibrary}
      />
    )
  }
  return <WorkflowWorkbenchMountGuard {...props} />
}
