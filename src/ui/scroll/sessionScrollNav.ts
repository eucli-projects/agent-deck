// 会话消息区的键盘翻页纯计算：把 Ctrl + PageUp / PageDown / Home / End 翻译为滚动意图与目标位置。

export type SessionScrollIntent = 'page-up' | 'page-down' | 'top' | 'bottom'

type SessionScrollKeyEvent = {
  key?: string
  ctrlKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
  metaKey?: boolean
}

export function resolveSessionScrollIntent(e: SessionScrollKeyEvent | null | undefined): SessionScrollIntent | '' {
  if (!e || !e.ctrlKey) return ''
  if (e.altKey || e.shiftKey || e.metaKey) return ''
  switch (e.key) {
    case 'PageUp':
      return 'page-up'
    case 'PageDown':
      return 'page-down'
    case 'Home':
      return 'top'
    case 'End':
      return 'bottom'
    default:
      return ''
  }
}

export function canSessionScroll(el: { scrollHeight: number; clientHeight: number } | null | undefined): boolean {
  if (!el) return false
  return el.scrollHeight - el.clientHeight > 1
}

export type SessionScrollGeometry = {
  scrollTop: number
  clientHeight: number
  scrollHeight: number
}

export function resolveSessionScrollTop(
  el: SessionScrollGeometry,
  intent: SessionScrollIntent,
  pageStepRatio: number,
): number {
  const maxScrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
  if (intent === 'top') return 0
  if (intent === 'bottom') return maxScrollTop

  const step = el.clientHeight * pageStepRatio
  const next = intent === 'page-up' ? el.scrollTop - step : el.scrollTop + step
  return Math.min(maxScrollTop, Math.max(0, next))
}
