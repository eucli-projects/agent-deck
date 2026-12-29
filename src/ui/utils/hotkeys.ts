const MODIFIER_ORDER = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const

const MODIFIER_ALIASES: Record<string, (typeof MODIFIER_ORDER)[number]> = {
  ctrl: 'Ctrl',
  control: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  meta: 'Meta',
  cmd: 'Meta',
  command: 'Meta',
  win: 'Meta',
}

const PURE_MODIFIER_KEYS = new Set(['control', 'shift', 'alt', 'meta'])

export function normalizeHotkeyString(raw: unknown): string {
  const s = (typeof raw === 'string' ? raw : String(raw ?? '')).trim()
  if (!s) return ''
  const parts = s
    .split('+')
    .map((item) => item.trim())
    .filter(Boolean)

  const modSet = new Set<string>()
  let key = ''
  for (const part of parts) {
    const mapped = MODIFIER_ALIASES[part.toLowerCase()]
    if (mapped) modSet.add(mapped)
    else key = part
  }

  const trimmedKey = key.trim()
  if (!trimmedKey) return ''
  const normalizedKey = trimmedKey.length === 1 ? trimmedKey.toUpperCase() : trimmedKey
  const mods = MODIFIER_ORDER.filter((m) => modSet.has(m))
  return [...mods, normalizedKey].join('+')
}

export type HotkeyEventLike = {
  key?: unknown
  ctrlKey?: unknown
  altKey?: unknown
  shiftKey?: unknown
  metaKey?: unknown
}

function collectEventModifiers(e: HotkeyEventLike): string[] {
  const mods: string[] = []
  if (e?.ctrlKey) mods.push('Ctrl')
  if (e?.altKey) mods.push('Alt')
  if (e?.shiftKey) mods.push('Shift')
  if (e?.metaKey) mods.push('Meta')
  return mods
}

export function hotkeyFromKeyEvent(e: HotkeyEventLike): string {
  const raw = typeof e?.key === 'string' ? e.key : String(e?.key ?? '')
  const rawKey = raw === ' ' ? ' ' : raw.trim()
  if (!rawKey || PURE_MODIFIER_KEYS.has(rawKey.toLowerCase())) return ''
  return normalizeHotkeyString([...collectEventModifiers(e), formatEventKey(rawKey)].join('+'))
}

function formatEventKey(rawKey: string): string {
  if (rawKey === ' ') return 'Space'
  if (rawKey.length === 1) return rawKey.toUpperCase()
  if (rawKey.startsWith('Arrow')) return rawKey
  return rawKey[0].toUpperCase() + rawKey.slice(1)
}
