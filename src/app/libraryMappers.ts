// 将调度服务端的全量会话映射为历史记录总库条目，供 RecordLibraryDialog 展示与检索。

import type { DeckStoreSnapshot } from '../scheduler/deckStore'
import { activeSessionDeskItemIds } from '../scheduler/deskActions'
import { isSessionRunning } from '../scheduler/eventReducer'
import { deriveSessionTitle, formatSessionStateLabel, shortenDirectoryPath } from '../scheduler/mappers'
import type { LibraryRecordItem } from '../ui/library'
import type { SettingsSurfaceTone } from '../ui/settings/SettingsSurfaces'
import { formatShortTime } from '../ui/workflows/workflowGraph'

function sessionStateTone(state: string): SettingsSurfaceTone {
  if (state === 'running' || state === 'starting') return 'info'
  if (state === 'waiting_permission' || state === 'waiting_input' || state === 'error') return 'danger'
  if (state === 'idle') return 'selected'
  return 'muted'
}

export function buildSessionLibraryItems(snap: DeckStoreSnapshot): LibraryRecordItem[] {
  const pluginNames = new Map(snap.plugins.map((p) => [p.id, p.name || p.id]))
  const onDesk = new Set(activeSessionDeskItemIds(snap.desks))
  return snap.sessionOrder.reduce<LibraryRecordItem[]>((acc, sid) => {
    const timeline = snap.sessionsById[sid]
    if (!timeline) return acc
    const pluginName = pluginNames.get(timeline.record.plugin_id) || timeline.record.plugin_id
    const title = deriveSessionTitle(timeline)
    const cwdShort = shortenDirectoryPath(timeline.record.cwd)
    const stateLabel = formatSessionStateLabel(timeline.snapshot.state)
    const timeText = formatShortTime(timeline.record.last_activity_at || timeline.record.updated_at)
    acc.push({
      id: sid,
      title,
      subtitle: pluginName,
      metaText: cwdShort,
      timeText,
      statusLabel: stateLabel,
      statusTone: sessionStateTone(timeline.snapshot.state),
      iconKind: 'session',
      onActiveDesk: onDesk.has(sid),
      running: isSessionRunning(timeline.snapshot.state),
      searchText: `${title} ${pluginName} ${timeline.record.cwd} ${stateLabel} ${sid}`,
    })
    return acc
  }, [])
}
