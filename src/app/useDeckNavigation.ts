// 统一主视窗页面导航 Hook（0 useEffect）：
// 驱动对话会话、调度任务画布、新建草稿、任务资产库与设置页在同一条浏览器式前进/后退时间轴上流转，
// 并与左侧快捷工作桌面标签栏保持完全解耦。

import * as React from 'react'
import type { DeckStore, DeckStoreSnapshot } from '../scheduler/deckStore'
import { syncDataForSettingsTab, type DeckSettingsTab } from './appViewBuilders'
import {
  canGoBackNav,
  canGoForwardNav,
  createNavHistory,
  currentNavEntry,
  findLastNonSettingsEntry,
  goBackNav,
  goForwardNav,
  pruneNavHistoryById,
  pushNavEntry,
  replaceCurrentNavEntry,
  type DeckNavEntry,
  type DeckNavHistory,
} from './navHistory'

function resolveAnchorEntry(current: DeckNavEntry, snap: DeckStoreSnapshot): DeckNavEntry | undefined {
  if (current.kind === 'chat' && !current.sessionId && snap.activeSessionId) {
    return { kind: 'chat', sessionId: snap.activeSessionId }
  }
  if (current.kind === 'workflow' && !current.workflowId && snap.selectedWorkflowId) {
    return { kind: 'workflow', workflowId: snap.selectedWorkflowId }
  }
  return undefined
}

function hydrateTargetEntry(store: DeckStore, entry: DeckNavEntry): void {
  const snap = store.getSnapshot()
  if (entry.kind === 'chat' && entry.sessionId && snap.sessionsById[entry.sessionId]) {
    void store.selectSession(entry.sessionId)
    return
  }
  if (entry.kind === 'workflow') {
    if (!entry.workflowId || snap.workflows.some((w) => w.id === entry.workflowId)) {
      void store.selectWorkflow(entry.workflowId)
    }
    return
  }
  if (entry.kind === 'workflow-gallery' && snap.health.status === 'connected') {
    void store.refreshWorkflows({ silent: true })
    return
  }
  if (entry.kind === 'settings') {
    syncDataForSettingsTab(store, entry.tab, snap.health.status)
  }
}

export function useDeckNavigation(store: DeckStore) {
  const [history, setHistory] = React.useState<DeckNavHistory>(() => createNavHistory())
  const [lastSettingsTab, setLastSettingsTab] = React.useState<DeckSettingsTab>('connection')
  const draftCounterRef = React.useRef(0)

  const current = currentNavEntry(history)
  const canBack = canGoBackNav(history)
  const canForward = canGoForwardNav(history)

  const navigateTo = React.useCallback(
    (entry: DeckNavEntry) => {
      if (entry.kind === 'settings') setLastSettingsTab(entry.tab)
      const snap = store.getSnapshot()
      setHistory((prev) => pushNavEntry(prev, entry, resolveAnchorEntry(currentNavEntry(prev), snap)))
    },
    [store],
  )

  const replaceCurrent = React.useCallback((entry: DeckNavEntry) => {
    if (entry.kind === 'settings') setLastSettingsTab(entry.tab)
    setHistory((prev) => replaceCurrentNavEntry(prev, entry))
  }, [])

  const pruneDeleted = React.useCallback((kind: 'chat' | 'workflow', deletedId: string) => {
    setHistory((prev) => pruneNavHistoryById(prev, kind, deletedId))
  }, [])

  const goBack = React.useCallback(() => {
    setHistory((prev) => {
      const next = goBackNav(prev)
      if (next === prev) return prev
      const target = currentNavEntry(next)
      if (target.kind === 'settings') setLastSettingsTab(target.tab)
      hydrateTargetEntry(store, target)
      return next
    })
  }, [store])

  const goForward = React.useCallback(() => {
    setHistory((prev) => {
      const next = goForwardNav(prev)
      if (next === prev) return prev
      const target = currentNavEntry(next)
      if (target.kind === 'settings') setLastSettingsTab(target.tab)
      hydrateTargetEntry(store, target)
      return next
    })
  }, [store])

  const openSettingsAt = React.useCallback(
    (tab?: DeckSettingsTab) => {
      const resolved = tab ?? lastSettingsTab
      syncDataForSettingsTab(store, resolved, store.getSnapshot().health.status)
      navigateTo({ kind: 'settings', tab: resolved })
    },
    [lastSettingsTab, navigateTo, store],
  )

  const closeSettings = React.useCallback(() => {
    setHistory((prev) => {
      const curr = currentNavEntry(prev)
      if (curr.kind !== 'settings') return prev
      const prevEntry = prev.index > 0 ? prev.entries[prev.index - 1] : null
      if (prevEntry && prevEntry.kind !== 'settings') {
        const stepped = goBackNav(prev)
        hydrateTargetEntry(store, currentNavEntry(stepped))
        return stepped
      }
      const target = findLastNonSettingsEntry(prev)
      hydrateTargetEntry(store, target)
      return pushNavEntry(prev, target)
    })
  }, [store])

  const startNewWorkflowDraft = React.useCallback(() => {
    draftCounterRef.current += 1
    void store.selectWorkflow('')
    navigateTo({ kind: 'workflow-draft', draftNonce: draftCounterRef.current })
  }, [navigateTo, store])

  const openWorkflowGallery = React.useCallback(() => {
    if (store.getSnapshot().health.status === 'connected') {
      void store.refreshWorkflows({ silent: true })
    }
    navigateTo({ kind: 'workflow-gallery' })
  }, [navigateTo, store])

  const toggleWorkflowGallery = React.useCallback(() => {
    if (current.kind === 'workflow-gallery') {
      if (canBack) {
        goBack()
      } else {
        navigateTo({ kind: 'chat', sessionId: store.getSnapshot().activeSessionId })
      }
      return
    }
    openWorkflowGallery()
  }, [canBack, current.kind, goBack, navigateTo, openWorkflowGallery, store])

  return {
    current,
    canBack,
    canForward,
    settingsTab: current.kind === 'settings' ? current.tab : lastSettingsTab,
    navigateTo,
    replaceCurrent,
    pruneDeleted,
    goBack,
    goForward,
    openSettingsAt,
    closeSettings,
    startNewWorkflowDraft,
    openWorkflowGallery,
    toggleWorkflowGallery,
  }
}
