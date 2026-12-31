// 会话交互操作协调器：封装草稿、多模态附件、消息发送/运行中插话、中止、权限审批与结构化提问提交。

import type { ElicitationAnswerValue } from '../ui/chat/types'
import type { ComposerImageAttachment, ComposerInterjectionItem } from '../ui/composer/types'
import { isSessionRunning, recordSubmittedElicitationAnswers } from './eventReducer'
import type { SchedulerHttpClient } from './httpClient'
import { buildPromptInputBlocks, fileToComposerAttachment, isPermissionOptionAllow } from './mappers'
import {
  findPermissionOptionKind,
  storeErrorText,
  type DeckStoreNotifyKind,
  type DeckStoreSnapshot,
} from './storeTypes'

export type SessionInteractionHost = {
  getState: () => DeckStoreSnapshot
  setState: (updater: (prev: DeckStoreSnapshot) => DeckStoreSnapshot) => void
  createClient: () => SchedulerHttpClient
  attachSessionStream: (sessionId: string, afterSeq: number) => void
  closeSessionStream?: (sessionId: string) => void
  onAfterPromptAccepted?: () => void
  notify: (message: string, kind?: DeckStoreNotifyKind) => void
}

export type SessionInteractionController = {
  setComposerDraft: (sessionId: string, text: string) => void
  addComposerFiles: (sessionId: string, files: readonly File[]) => Promise<void>
  removeComposerAttachment: (sessionId: string, attachmentId: string) => void
  removeInterjection: (sessionId: string, interjectionId: string) => void
  clearInterjections: (sessionId: string) => void
  sendMessage: (sessionId?: string) => Promise<void>
  cancelActiveTurn: (sessionId?: string) => Promise<void>
  respondPermission: (requestId: string, optionId: string, sessionId?: string) => Promise<void>
  submitElicitation: (
    requestId: string,
    answers: Record<string, ElicitationAnswerValue>,
    sessionId?: string,
  ) => Promise<void>
  cancelElicitation: (requestId: string, sessionId?: string) => Promise<void>
}

export function createSessionInteractionOps(
  host: SessionInteractionHost,
): SessionInteractionController {
  function resolveSessionId(sessionId?: string): string {
    return sessionId ?? host.getState().activeSessionId
  }

  function shouldUseSteer(state: DeckStoreSnapshot, sessionId: string): boolean {
    const timeline = state.sessionsById[sessionId]
    if (!timeline || !isSessionRunning(timeline.snapshot.state) || timeline.snapshot.state !== 'running') {
      return false
    }
    const plugin = state.plugins.find((p) => p.id === timeline.record.plugin_id)
    return plugin?.capabilities.steering ?? true
  }

  function setSessionSending(sessionId: string, active: boolean): void {
    host.setState((prev) => {
      const next = new Set(prev.sendingSessionIds)
      if (active) next.add(sessionId)
      else next.delete(sessionId)
      return { ...prev, sendingSessionIds: next }
    })
  }

  function reattachResumedStream(sessionId: string, fallbackSeq: number): void {
    host.closeSessionStream?.(sessionId)
    const latestSeq = host.getState().sessionsById[sessionId]?.lastSeq ?? fallbackSeq
    host.attachSessionStream(sessionId, latestSeq)
  }

  async function dispatchSteer(
    sessionId: string,
    draft: string,
    attachments: readonly ComposerImageAttachment[],
    blocks: ReturnType<typeof buildPromptInputBlocks>,
  ): Promise<void> {
    const result = await host.createClient().steerSession(sessionId, { blocks })
    if (result.outcome === 'rejected') {
      host.notify(result.reason || '当前回合暂不接受插话', 'warning')
      return
    }
    const queuedItem: ComposerInterjectionItem | null =
      result.outcome === 'queued'
        ? {
            id: `inj-${Date.now().toString(36)}`,
            text: draft.trim(),
            attachments: attachments.map((a) => ({ id: a.id, name: a.name })),
            createdAt: Date.now(),
          }
        : null
    host.setState((prev) => ({
      ...prev,
      draftBySessionId: { ...prev.draftBySessionId, [sessionId]: '' },
      attachmentsBySessionId: { ...prev.attachmentsBySessionId, [sessionId]: [] },
      interjectionsBySessionId: queuedItem
        ? {
            ...prev.interjectionsBySessionId,
            [sessionId]: [...(prev.interjectionsBySessionId[sessionId] ?? []), queuedItem],
          }
        : prev.interjectionsBySessionId,
    }))
  }

  async function dispatchPrompt(
    sessionId: string,
    draft: string,
    attachments: readonly ComposerImageAttachment[],
    blocks: ReturnType<typeof buildPromptInputBlocks>,
  ): Promise<void> {
    const result = await host.createClient().sendPrompt(sessionId, { blocks, queue: true })
    host.setState((prev) => ({
      ...prev,
      draftBySessionId: { ...prev.draftBySessionId, [sessionId]: '' },
      attachmentsBySessionId: { ...prev.attachmentsBySessionId, [sessionId]: [] },
      interjectionsBySessionId: result.queued
        ? {
            ...prev.interjectionsBySessionId,
            [sessionId]: [
              ...(prev.interjectionsBySessionId[sessionId] ?? []),
              {
                id: `q-${result.turn}`,
                text: draft.trim(),
                attachments: attachments.map((a) => ({ id: a.id, name: a.name })),
                createdAt: Date.now(),
              },
            ],
          }
        : prev.interjectionsBySessionId,
    }))
  }

  return {
    setComposerDraft(sessionId, text) {
      host.setState((prev) => ({ ...prev, draftBySessionId: { ...prev.draftBySessionId, [sessionId]: text } }))
    },

    async addComposerFiles(sessionId, files) {
      const added: ComposerImageAttachment[] = []
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue
        try {
          added.push(await fileToComposerAttachment(file))
        } catch (error) {
          host.notify(storeErrorText(error, '读取图片附件失败'), 'error')
        }
      }
      if (added.length === 0) return
      host.setState((prev) => ({
        ...prev,
        attachmentsBySessionId: {
          ...prev.attachmentsBySessionId,
          [sessionId]: [...(prev.attachmentsBySessionId[sessionId] ?? []), ...added],
        },
      }))
    },

    removeComposerAttachment(sessionId, attachmentId) {
      host.setState((prev) => ({
        ...prev,
        attachmentsBySessionId: {
          ...prev.attachmentsBySessionId,
          [sessionId]: (prev.attachmentsBySessionId[sessionId] ?? []).filter((a) => a.id !== attachmentId),
        },
      }))
    },

    removeInterjection(sessionId, interjectionId) {
      host.setState((prev) => ({
        ...prev,
        interjectionsBySessionId: {
          ...prev.interjectionsBySessionId,
          [sessionId]: (prev.interjectionsBySessionId[sessionId] ?? []).filter(
            (item) => item.id !== interjectionId,
          ),
        },
      }))
    },

    clearInterjections(sessionId) {
      host.setState((prev) => ({
        ...prev,
        interjectionsBySessionId: { ...prev.interjectionsBySessionId, [sessionId]: [] },
      }))
    },

    async sendMessage(sessionIdArg) {
      const sessionId = resolveSessionId(sessionIdArg)
      const state = host.getState()
      const timeline = state.sessionsById[sessionId]
      if (!timeline) return
      const draft = state.draftBySessionId[sessionId] ?? ''
      const attachments = state.attachmentsBySessionId[sessionId] ?? []
      const blocks = buildPromptInputBlocks(draft, attachments)
      if (blocks.length === 0) return

      const wasStopped = timeline.snapshot.state === 'stopped'
      const useSteer = shouldUseSteer(state, sessionId)
      setSessionSending(sessionId, true)
      try {
        if (!wasStopped) host.attachSessionStream(sessionId, timeline.lastSeq)
        if (useSteer) {
          await dispatchSteer(sessionId, draft, attachments, blocks)
        } else {
          await dispatchPrompt(sessionId, draft, attachments, blocks)
        }
        if (wasStopped) reattachResumedStream(sessionId, timeline.lastSeq)
        host.onAfterPromptAccepted?.()
      } catch (error) {
        host.notify(storeErrorText(error, '发送消息失败'), 'error')
      } finally {
        setSessionSending(sessionId, false)
      }
    },

    async cancelActiveTurn(sessionIdArg) {
      const sessionId = resolveSessionId(sessionIdArg)
      if (!sessionId) return
      try {
        await host.createClient().cancelSession(sessionId)
        host.setState((prev) => ({
          ...prev,
          interjectionsBySessionId: { ...prev.interjectionsBySessionId, [sessionId]: [] },
        }))
      } catch (error) {
        host.notify(storeErrorText(error, '中止会话失败'), 'error')
      }
    },

    async respondPermission(requestId, optionId, sessionIdArg) {
      const sessionId = resolveSessionId(sessionIdArg)
      const timeline = host.getState().sessionsById[sessionId]
      if (!timeline) return
      const allow = isPermissionOptionAllow(findPermissionOptionKind(timeline, requestId, optionId))
      host.setState((prev) => ({
        ...prev,
        submittingPermissions: { ...prev.submittingPermissions, [requestId]: optionId },
      }))
      try {
        await host.createClient().answerPermission(sessionId, requestId, { allow, option_id: optionId })
      } catch (error) {
        host.notify(storeErrorText(error, '提交权限审批失败'), 'error')
      } finally {
        host.setState((prev) => {
          const next = { ...prev.submittingPermissions }
          delete next[requestId]
          return { ...prev, submittingPermissions: next }
        })
      }
    },

    async submitElicitation(requestId, answers, sessionIdArg) {
      const sessionId = resolveSessionId(sessionIdArg)
      if (!sessionId) return
      host.setState((prev) => {
        const timeline = prev.sessionsById[sessionId]
        return {
          ...prev,
          submittingElicitations: new Set([...prev.submittingElicitations, requestId]),
          sessionsById: timeline
            ? { ...prev.sessionsById, [sessionId]: recordSubmittedElicitationAnswers(timeline, requestId, answers) }
            : prev.sessionsById,
        }
      })
      try {
        await host.createClient().answerElicitation(sessionId, requestId, { status: 'submitted', answers })
      } catch (error) {
        host.notify(storeErrorText(error, '提交提问表单失败'), 'error')
      } finally {
        host.setState((prev) => {
          const next = new Set(prev.submittingElicitations)
          next.delete(requestId)
          return { ...prev, submittingElicitations: next }
        })
      }
    },

    async cancelElicitation(requestId, sessionIdArg) {
      const sessionId = resolveSessionId(sessionIdArg)
      if (!sessionId) return
      host.setState((prev) => ({
        ...prev,
        submittingElicitations: new Set([...prev.submittingElicitations, requestId]),
      }))
      try {
        await host.createClient().answerElicitation(sessionId, requestId, { status: 'cancelled', answers: {} })
      } catch (error) {
        host.notify(storeErrorText(error, '取消提问表单失败'), 'error')
      } finally {
        host.setState((prev) => {
          const next = new Set(prev.submittingElicitations)
          next.delete(requestId)
          return { ...prev, submittingElicitations: next }
        })
      }
    },
  }
}
