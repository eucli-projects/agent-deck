// 声明式 DAG 调度任务操作协调器：封装工作流增删改查、全量预检、运行启动/中止与实时 SSE 监控流。

import {
  activeWorkflowDeskItemIds,
  applyPruneWorkflowDesks,
  collectionAddItemToActiveDesk,
  collectionRemoveItemFromActiveDesk,
  collectionRemoveItemFromAllDesks,
  withWorkflowCollection,
} from './deskActions'
import { SchedulerApiError, type SchedulerHttpClient } from './httpClient'
import {
  storeErrorText,
  type DeckStoreNotifyKind,
  type DeckStoreSnapshot,
} from './storeTypes'
import {
  applyWorkflowRunEvent,
  isWorkflowRunTerminal,
} from './workflowEventReducer'
import {
  openWorkflowRunEventStream,
  type WorkflowRunStreamHandle,
} from './workflowStream'
import type {
  WorkflowDefinition,
  WorkflowInput,
  WorkflowRunDetail,
  WorkflowRunEvent,
  WorkflowRunRecord,
  WorkflowValidationErrorItem,
  WorkflowValidationReport,
} from './workflowTypes'

export type WorkflowOpsHost = {
  getState: () => DeckStoreSnapshot
  setState: (updater: (prev: DeckStoreSnapshot) => DeckStoreSnapshot) => void
  createClient: () => SchedulerHttpClient
  fetchImpl?: typeof fetch
  isDisposed: () => boolean
  notify: (message: string, kind?: DeckStoreNotifyKind) => void
  persistDesks?: (desks: DeckStoreSnapshot['desks']) => void
}

export type WorkflowOpsController = {
  closeAllStreams: () => void
  refreshWorkflows: (options?: { silent?: boolean }) => Promise<void>
  selectWorkflow: (workflowId: string) => Promise<void>
  openWorkflowFromLibrary: (workflowId: string) => Promise<void>
  pinWorkflowToActiveDesk: (workflowId: string) => void
  closeWorkflowFromActiveDesk: (workflowId: string) => void
  reconcileSelectionToActiveDesk: () => void
  createWorkflow: (input: WorkflowInput) => Promise<WorkflowDefinition | null>
  replaceWorkflow: (workflowId: string, input: WorkflowInput) => Promise<WorkflowDefinition | null>
  deleteWorkflow: (workflowId: string) => Promise<boolean>
  validateWorkflow: (workflowId: string) => Promise<WorkflowValidationReport | null>
  startWorkflowRun: (workflowId: string) => Promise<WorkflowRunDetail | null>
  refreshWorkflowRuns: (workflowId: string, options?: { silent?: boolean }) => Promise<void>
  selectWorkflowRun: (workflowId: string, runId: string) => Promise<void>
  markWorkflowRunRead: (runId: string) => void
  dismissWorkflowUnread: (workflowId: string) => void
  cancelWorkflowRun: (runId: string) => Promise<boolean>
}

function extractValidationErrorsFromError(error: unknown): WorkflowValidationErrorItem[] | null {
  if (!(error instanceof SchedulerApiError) || !Array.isArray(error.errors) || error.errors.length === 0) {
    return null
  }
  const items: WorkflowValidationErrorItem[] = []
  for (const raw of error.errors) {
    if (!raw || typeof raw !== 'object') continue
    const obj = raw as Record<string, unknown>
    if (typeof obj.message !== 'string') continue
    items.push({
      code: typeof obj.code === 'string' ? obj.code : 'validation_error',
      node_id: typeof obj.node_id === 'string' ? obj.node_id : null,
      field: typeof obj.field === 'string' ? obj.field : null,
      message: obj.message,
    })
  }
  return items.length > 0 ? items : null
}

function upsertRunRecord(list: readonly WorkflowRunRecord[], record: WorkflowRunRecord): WorkflowRunRecord[] {
  const idx = list.findIndex((item) => item.id === record.id)
  if (idx >= 0) return list.map((item, i) => (i === idx ? record : item))
  return [record, ...list]
}

export function createWorkflowOps(host: WorkflowOpsHost): WorkflowOpsController {
  const streams = new Map<string, WorkflowRunStreamHandle>()

  function closeStream(runId: string): void {
    const existing = streams.get(runId)
    if (existing) {
      existing.close()
      streams.delete(runId)
    }
  }

  function closeAllStreams(): void {
    for (const handle of streams.values()) handle.close()
    streams.clear()
  }

  function handleIncomingRunEvent(runId: string, event: WorkflowRunEvent): void {
    let shouldRefetchFinal = false
    host.setState((prev) => {
      const existing = prev.runDetailsById[runId]
      if (!existing) return prev
      const prevLive = prev.liveNodeOutputByRunId[runId] ?? {}
      const { detail, liveByNode } = applyWorkflowRunEvent(existing, prevLive, event)
      const becameTerminal = isWorkflowRunTerminal(detail.run.status) && !isWorkflowRunTerminal(existing.run.status)
      if (isWorkflowRunTerminal(detail.run.status) || event.type === 'workflow.node.completed') {
        shouldRefetchFinal = true
      }
      let nextUnread = prev.unreadWorkflowRunIds
      if (becameTerminal) {
        const copy = new Set(prev.unreadWorkflowRunIds)
        copy.add(runId)
        nextUnread = copy
      }
      const wfId = detail.run.workflow_id
      const prevRuns = prev.runsByWorkflowId[wfId] ?? []
      return {
        ...prev,
        runDetailsById: { ...prev.runDetailsById, [runId]: detail },
        liveNodeOutputByRunId: { ...prev.liveNodeOutputByRunId, [runId]: liveByNode },
        unreadWorkflowRunIds: nextUnread,
        runsByWorkflowId: {
          ...prev.runsByWorkflowId,
          [wfId]: upsertRunRecord(prevRuns, detail.run),
        },
      }
    })
    if (shouldRefetchFinal) {
      void fetchRunDetailSnapshot(runId, { attachStream: false })
    }
  }

  function attachRunStream(runId: string, afterSeq: number): void {
    if (host.isDisposed() || streams.has(runId)) return
    const conn = host.getState().connection
    const handle = openWorkflowRunEventStream({
      baseUrl: conn.url,
      apiKey: conn.apiKey,
      runId,
      afterSeq,
      fetchImpl: host.fetchImpl,
      onEvent: (event) => handleIncomingRunEvent(runId, event),
      onError: (error) => {
        if (error.status === 401 || error.status === 403 || error.status === 404) {
          closeStream(runId)
        }
      },
      onEnd: () => {
        if (streams.get(runId) === handle) streams.delete(runId)
      },
    })
    streams.set(runId, handle)
  }

  async function fetchRunDetailSnapshot(
    runId: string,
    opts: { attachStream: boolean },
  ): Promise<WorkflowRunDetail | null> {
    try {
      const detail = await host.createClient().getWorkflowRun(runId)
      if (host.isDisposed()) return null
      host.setState((prev) => {
        const wfId = detail.run.workflow_id
        const prevRuns = prev.runsByWorkflowId[wfId] ?? []
        return {
          ...prev,
          runDetailsById: { ...prev.runDetailsById, [runId]: detail },
          runsByWorkflowId: {
            ...prev.runsByWorkflowId,
            [wfId]: upsertRunRecord(prevRuns, detail.run),
          },
        }
      })
      if (opts.attachStream && !isWorkflowRunTerminal(detail.run.status)) {
        attachRunStream(runId, detail.run.last_seq)
      }
      return detail
    } catch {
      return null
    }
  }

  async function refreshWorkflowRuns(workflowId: string, options?: { silent?: boolean }): Promise<void> {
    if (!workflowId) return
    try {
      const res = await host.createClient().listWorkflowRuns(workflowId)
      if (host.isDisposed()) return
      let targetRunId = ''
      host.setState((prev) => {
        const currentActive = prev.activeRunIdByWorkflowId[workflowId]
        const activeRunId =
          currentActive && res.runs.some((r) => r.id === currentActive)
            ? currentActive
            : (res.runs[0]?.id ?? '')
        targetRunId = activeRunId
        return {
          ...prev,
          runsByWorkflowId: { ...prev.runsByWorkflowId, [workflowId]: res.runs },
          activeRunIdByWorkflowId: { ...prev.activeRunIdByWorkflowId, [workflowId]: activeRunId },
        }
      })
      if (targetRunId) {
        await fetchRunDetailSnapshot(targetRunId, { attachStream: true })
      }
    } catch (error) {
      if (!options?.silent) host.notify(storeErrorText(error, '加载工作流运行记录失败'), 'error')
    }
  }

  async function refreshWorkflows(options?: { silent?: boolean }): Promise<void> {
    host.setState((prev) => ({ ...prev, workflowsLoading: true, workflowsError: '' }))
    try {
      const res = await host.createClient().listWorkflows()
      if (host.isDisposed()) return
      let nextSelected = ''
      let desksChanged = false
      let nextDesks = host.getState().desks
      const validIds = new Set(res.workflows.map((w) => w.id))
      host.setState((prev) => {
        nextDesks = applyPruneWorkflowDesks(prev.desks, validIds)
        desksChanged = nextDesks !== prev.desks
        const activeDeskIds = activeWorkflowDeskItemIds(nextDesks)
        nextSelected =
          prev.selectedWorkflowId && validIds.has(prev.selectedWorkflowId)
            ? prev.selectedWorkflowId
            : (activeDeskIds[0] ?? '')
        return {
          ...prev,
          workflows: res.workflows,
          selectedWorkflowId: nextSelected,
          desks: nextDesks,
          workflowsLoading: false,
          workflowsError: '',
        }
      })
      if (desksChanged) host.persistDesks?.(nextDesks)
      if (nextSelected) {
        await refreshWorkflowRuns(nextSelected, { silent: true })
      }
    } catch (error) {
      if (host.isDisposed()) return
      const msg = storeErrorText(error, '加载调度任务列表失败')
      host.setState((prev) => ({ ...prev, workflowsLoading: false, workflowsError: msg }))
      if (!options?.silent) host.notify(msg, 'error')
    }
  }

  return {
    closeAllStreams,
    refreshWorkflows,
    refreshWorkflowRuns,

    async selectWorkflow(workflowId: string): Promise<void> {
      host.setState((prev) =>
        prev.selectedWorkflowId === workflowId ? prev : { ...prev, selectedWorkflowId: workflowId },
      )
      await refreshWorkflowRuns(workflowId, { silent: true })
    },

    async openWorkflowFromLibrary(workflowId: string): Promise<void> {
      if (!workflowId) return
      let updatedDesks = host.getState().desks
      let desksChanged = false
      host.setState((prev) => {
        updatedDesks = withWorkflowCollection(prev.desks, (c) =>
          collectionAddItemToActiveDesk(c, workflowId),
        )
        desksChanged = updatedDesks !== prev.desks
        return {
          ...prev,
          desks: updatedDesks,
          selectedWorkflowId: workflowId,
        }
      })
      if (desksChanged) host.persistDesks?.(updatedDesks)
      await refreshWorkflowRuns(workflowId, { silent: true })
    },

    pinWorkflowToActiveDesk(workflowId: string): void {
      if (!workflowId) return
      let updatedDesks = host.getState().desks
      let desksChanged = false
      host.setState((prev) => {
        updatedDesks = withWorkflowCollection(prev.desks, (c) =>
          collectionAddItemToActiveDesk(c, workflowId),
        )
        desksChanged = updatedDesks !== prev.desks
        return desksChanged ? { ...prev, desks: updatedDesks } : prev
      })
      if (desksChanged) {
        host.persistDesks?.(updatedDesks)
        host.notify('已添加到当前工作桌面', 'success')
      }
    },

    closeWorkflowFromActiveDesk(workflowId: string): void {
      if (!workflowId) return
      let updatedDesks = host.getState().desks
      let desksChanged = false
      let fallbackWorkflowId = ''
      host.setState((prev) => {
        updatedDesks = withWorkflowCollection(prev.desks, (c) =>
          collectionRemoveItemFromActiveDesk(c, workflowId),
        )
        desksChanged = updatedDesks !== prev.desks
        const remainingIds = activeWorkflowDeskItemIds(updatedDesks)
        const nextSelected =
          prev.selectedWorkflowId === workflowId
            ? (remainingIds[0] ?? '')
            : prev.selectedWorkflowId
        if (nextSelected && nextSelected !== prev.selectedWorkflowId) {
          fallbackWorkflowId = nextSelected
        }
        return {
          ...prev,
          desks: updatedDesks,
          selectedWorkflowId: nextSelected,
        }
      })
      if (desksChanged) host.persistDesks?.(updatedDesks)
      if (fallbackWorkflowId) void refreshWorkflowRuns(fallbackWorkflowId, { silent: true })
    },

    reconcileSelectionToActiveDesk(): void {
      let fallbackWorkflowId = ''
      host.setState((prev) => {
        if (!prev.selectedWorkflowId) return prev
        const activeIds = activeWorkflowDeskItemIds(prev.desks)
        if (activeIds.includes(prev.selectedWorkflowId)) return prev
        const nextSelected = activeIds[0] ?? ''
        fallbackWorkflowId = nextSelected
        return { ...prev, selectedWorkflowId: nextSelected }
      })
      if (fallbackWorkflowId) void refreshWorkflowRuns(fallbackWorkflowId, { silent: true })
    },

    async createWorkflow(input: WorkflowInput): Promise<WorkflowDefinition | null> {
      host.setState((prev) => ({ ...prev, workflowSaving: true, workflowsError: '' }))
      try {
        const res = await host.createClient().createWorkflow(input)
        if (host.isDisposed()) return null
        let updatedDesks = host.getState().desks
        host.setState((prev) => {
          updatedDesks = withWorkflowCollection(prev.desks, (c) =>
            collectionAddItemToActiveDesk(c, res.workflow.id),
          )
          return {
            ...prev,
            workflowSaving: false,
            workflows: [res.workflow, ...prev.workflows.filter((w) => w.id !== res.workflow.id)],
            selectedWorkflowId: res.workflow.id,
            desks: updatedDesks,
          }
        })
        host.persistDesks?.(updatedDesks)
        host.notify(`已创建调度任务「${res.workflow.name}」`, 'success')
        return res.workflow
      } catch (error) {
        if (host.isDisposed()) return null
        const msg = storeErrorText(error, '创建调度任务失败')
        host.setState((prev) => ({ ...prev, workflowSaving: false, workflowsError: msg }))
        host.notify(msg, 'error')
        return null
      }
    },

    async replaceWorkflow(workflowId: string, input: WorkflowInput): Promise<WorkflowDefinition | null> {
      host.setState((prev) => ({ ...prev, workflowSaving: true, workflowsError: '' }))
      try {
        const res = await host.createClient().replaceWorkflow(workflowId, input)
        if (host.isDisposed()) return null
        host.setState((prev) => {
          const nextValidation = { ...prev.validationByWorkflowId }
          delete nextValidation[workflowId]
          return {
            ...prev,
            workflowSaving: false,
            workflows: prev.workflows.map((w) => (w.id === workflowId ? res.workflow : w)),
            validationByWorkflowId: nextValidation,
          }
        })
        host.notify(`已更新调度任务「${res.workflow.name}」`, 'success')
        return res.workflow
      } catch (error) {
        if (host.isDisposed()) return null
        const msg = storeErrorText(error, '更新调度任务失败')
        host.setState((prev) => ({ ...prev, workflowSaving: false, workflowsError: msg }))
        host.notify(msg, 'error')
        return null
      }
    },

    async deleteWorkflow(workflowId: string): Promise<boolean> {
      try {
        await host.createClient().deleteWorkflow(workflowId)
        if (host.isDisposed()) return false
        const oldRuns = host.getState().runsByWorkflowId[workflowId] ?? []
        for (const run of oldRuns) closeStream(run.id)
        let updatedDesks = host.getState().desks
        let fallbackWorkflowId = ''
        host.setState((prev) => {
          const remaining = prev.workflows.filter((w) => w.id !== workflowId)
          updatedDesks = withWorkflowCollection(prev.desks, (c) =>
            collectionRemoveItemFromAllDesks(c, workflowId),
          )
          const activeIds = activeWorkflowDeskItemIds(updatedDesks)
          const nextSelected =
            prev.selectedWorkflowId === workflowId ? (activeIds[0] ?? '') : prev.selectedWorkflowId
          if (nextSelected && nextSelected !== prev.selectedWorkflowId) {
            fallbackWorkflowId = nextSelected
          }
          const nextRuns = { ...prev.runsByWorkflowId }
          delete nextRuns[workflowId]
          const nextValidation = { ...prev.validationByWorkflowId }
          delete nextValidation[workflowId]
          return {
            ...prev,
            workflows: remaining,
            selectedWorkflowId: nextSelected,
            desks: updatedDesks,
            runsByWorkflowId: nextRuns,
            validationByWorkflowId: nextValidation,
          }
        })
        host.persistDesks?.(updatedDesks)
        if (fallbackWorkflowId) void refreshWorkflowRuns(fallbackWorkflowId, { silent: true })
        host.notify('已删除调度任务', 'success')
        return true
      } catch (error) {
        if (host.isDisposed()) return false
        host.notify(storeErrorText(error, '删除调度任务失败'), 'error')
        return false
      }
    },

    async validateWorkflow(workflowId: string): Promise<WorkflowValidationReport | null> {
      host.setState((prev) => ({ ...prev, workflowValidating: true }))
      try {
        const report = await host.createClient().validateWorkflow(workflowId)
        if (host.isDisposed()) return null
        host.setState((prev) => ({
          ...prev,
          workflowValidating: false,
          validationByWorkflowId: { ...prev.validationByWorkflowId, [workflowId]: report },
        }))
        host.notify(
          report.valid ? '工作流全量校验通过，可立即运行' : `校验发现 ${report.errors.length} 项问题`,
          report.valid ? 'success' : 'warning',
        )
        return report
      } catch (error) {
        if (host.isDisposed()) return null
        host.setState((prev) => ({ ...prev, workflowValidating: false }))
        host.notify(storeErrorText(error, '工作流校验请求失败'), 'error')
        return null
      }
    },

    async startWorkflowRun(workflowId: string): Promise<WorkflowRunDetail | null> {
      host.setState((prev) => ({ ...prev, startingRunWorkflowId: workflowId }))
      try {
        const detail = await host.createClient().startWorkflowRun(workflowId)
        if (host.isDisposed()) return null
        host.setState((prev) => {
          const prevRuns = prev.runsByWorkflowId[workflowId] ?? []
          return {
            ...prev,
            startingRunWorkflowId: prev.startingRunWorkflowId === workflowId ? '' : prev.startingRunWorkflowId,
            validationByWorkflowId: {
              ...prev.validationByWorkflowId,
              [workflowId]: { valid: true, errors: [] },
            },
            runsByWorkflowId: {
              ...prev.runsByWorkflowId,
              [workflowId]: upsertRunRecord(prevRuns, detail.run),
            },
            runDetailsById: { ...prev.runDetailsById, [detail.run.id]: detail },
            activeRunIdByWorkflowId: { ...prev.activeRunIdByWorkflowId, [workflowId]: detail.run.id },
          }
        })
        if (!isWorkflowRunTerminal(detail.run.status)) {
          attachRunStream(detail.run.id, detail.run.last_seq)
        }
        host.notify('调度任务已开始运行', 'success')
        return detail
      } catch (error) {
        if (host.isDisposed()) return null
        const structured = extractValidationErrorsFromError(error)
        host.setState((prev) => ({
          ...prev,
          startingRunWorkflowId: prev.startingRunWorkflowId === workflowId ? '' : prev.startingRunWorkflowId,
          validationByWorkflowId: structured
            ? { ...prev.validationByWorkflowId, [workflowId]: { valid: false, errors: structured } }
            : prev.validationByWorkflowId,
        }))
        host.notify(storeErrorText(error, '启动调度任务失败'), 'error')
        return null
      }
    },

    async selectWorkflowRun(workflowId: string, runId: string): Promise<void> {
      host.setState((prev) => {
        let nextUnread = prev.unreadWorkflowRunIds
        if (prev.unreadWorkflowRunIds.has(runId)) {
          const copy = new Set(prev.unreadWorkflowRunIds)
          copy.delete(runId)
          nextUnread = copy
        }
        return {
          ...prev,
          unreadWorkflowRunIds: nextUnread,
          activeRunIdByWorkflowId: { ...prev.activeRunIdByWorkflowId, [workflowId]: runId },
        }
      })
      await fetchRunDetailSnapshot(runId, { attachStream: true })
    },

    markWorkflowRunRead(runId: string): void {
      if (!runId) return
      host.setState((prev) => {
        if (!prev.unreadWorkflowRunIds.has(runId)) return prev
        const copy = new Set(prev.unreadWorkflowRunIds)
        copy.delete(runId)
        return { ...prev, unreadWorkflowRunIds: copy }
      })
    },

    dismissWorkflowUnread(workflowId: string): void {
      if (!workflowId) return
      host.setState((prev) => {
        const runs = prev.runsByWorkflowId[workflowId] ?? []
        if (runs.length === 0) return prev
        let changed = false
        const copy = new Set(prev.unreadWorkflowRunIds)
        for (const run of runs) {
          if (copy.delete(run.id)) changed = true
        }
        return changed ? { ...prev, unreadWorkflowRunIds: copy } : prev
      })
    },

    async cancelWorkflowRun(runId: string): Promise<boolean> {
      host.setState((prev) => ({ ...prev, cancellingRunId: runId }))
      try {
        const res = await host.createClient().cancelWorkflowRun(runId)
        if (host.isDisposed()) return false
        closeStream(runId)
        host.setState((prev) => {
          const wfId = res.run.workflow_id
          const prevRuns = prev.runsByWorkflowId[wfId] ?? []
          const prevDetail = prev.runDetailsById[runId]
          return {
            ...prev,
            cancellingRunId: prev.cancellingRunId === runId ? '' : prev.cancellingRunId,
            runsByWorkflowId: { ...prev.runsByWorkflowId, [wfId]: upsertRunRecord(prevRuns, res.run) },
            runDetailsById: prevDetail
              ? { ...prev.runDetailsById, [runId]: { ...prevDetail, run: res.run } }
              : prev.runDetailsById,
          }
        })
        void fetchRunDetailSnapshot(runId, { attachStream: false })
        host.notify('已中止调度任务运行', 'info')
        return true
      } catch (error) {
        if (host.isDisposed()) return false
        host.setState((prev) => ({
          ...prev,
          cancellingRunId: prev.cancellingRunId === runId ? '' : prev.cancellingRunId,
        }))
        host.notify(storeErrorText(error, '中止运行失败'), 'error')
        return false
      }
    },
  }
}
