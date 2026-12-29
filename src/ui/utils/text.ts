export function prettyJsonText(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  try {
    const text = JSON.stringify(value, null, 2)
    return typeof text === 'string' ? text : String(value)
  } catch {
    return String(value)
  }
}

export function snippetText(raw: unknown, maxLen = 26): string {
  const s0 = typeof raw === 'string' ? raw : String(raw ?? '')
  const s1 = s0.replace(/\r/g, '').trim()
  if (!s1) return '（空）'
  const firstLine = (s1.split('\n').find((x) => x.trim()) || '').trim()
  const s = firstLine || s1.split('\n')[0] || s1
  const one = s.replace(/\s+/g, ' ').trim()
  if (one.length <= maxLen) return one
  return `${one.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`
}

// 列表实时过滤的唯一匹配口径：空关键词一律视为命中，由调用方决定「没有匹配」怎么显示。
// fields 只收条目上真正看得见的文字，避免命中不可见字段造成困惑。
export function matchesSearchQuery(queryText: string, fields: ReadonlyArray<unknown>): boolean {
  const q = String(queryText || '').trim().toLowerCase()
  if (!q) return true
  return fields.some((field) => String(field ?? '').toLowerCase().includes(q))
}

export function sessionMatchesSearch(
  session: { title?: unknown; subtitle?: unknown; preview?: unknown } | null | undefined,
  fallbackTitle: string,
  queryText: string,
): boolean {
  if (!String(queryText || '').trim()) return true
  if (!session) return false
  return matchesSearchQuery(queryText, [
    session.title || fallbackTitle,
    session.subtitle,
    session.preview,
  ])
}
