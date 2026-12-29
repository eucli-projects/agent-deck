// 消息级渲染缓存（加速器）：缓存「消毒后的顶层块 HTML 数组」。
// 三层淘汰同时生效：条目上限、字节预算、会话代际（scope）。
// 明确不缓存：未消毒 HTML、流式中态、失败降级结果。

export const ENGINE_VERSION = 1
export const MESSAGE_CACHE_MAX_ENTRIES = 300
export const MESSAGE_CACHE_MAX_BYTES = 16 * 1024 * 1024

export function hash64(value: unknown): string {
  const text = String(value ?? '')
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    h1 ^= code
    h1 = Math.imul(h1, 0x01000193)
    h2 = Math.imul(h2 ^ code, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

export type MessageCacheKeyParts = {
  source: string
  policy: string
  capsSignature: string
  scope: string
}

export function messageCacheKey(parts: MessageCacheKeyParts): string {
  return [
    hash64(parts.source),
    String(parts.source.length),
    `v${ENGINE_VERSION}`,
    String(parts.policy || ''),
    String(parts.capsSignature || ''),
    String(parts.scope || ''),
  ].join('|')
}

type Entry = {
  blocks: string[]
  bytes: number
  scope: string
  generation: number
}

export type MessageCache = {
  get: (key: string) => string[] | null
  put: (key: string, blocks: string[], scope: string) => void
  invalidateScope: (scope: string) => void
  bumpGeneration: () => void
  epoch: (scope: string) => number
  clear: () => void
  readonly size: number
  readonly bytes: number
}

function blocksBytes(blocks: readonly string[]): number {
  let total = 0
  for (const block of blocks) total += block.length
  return total
}

export function createMessageCache(options?: {
  maxEntries?: number
  maxBytes?: number
}): MessageCache {
  const maxEntries = Math.max(
    1,
    Math.floor(Number(options?.maxEntries ?? MESSAGE_CACHE_MAX_ENTRIES) || MESSAGE_CACHE_MAX_ENTRIES),
  )
  const maxBytes = Math.max(
    1,
    Math.floor(Number(options?.maxBytes ?? MESSAGE_CACHE_MAX_BYTES) || MESSAGE_CACHE_MAX_BYTES),
  )

  const entries = new Map<string, Entry>()
  const scopeGeneration = new Map<string, number>()
  let globalGeneration = 0
  let totalBytes = 0

  function evictOne(): boolean {
    const oldest = entries.keys().next().value
    if (typeof oldest !== 'string') return false
    const entry = entries.get(oldest)
    entries.delete(oldest)
    if (entry) totalBytes -= entry.bytes
    return true
  }

  function generationOf(scope: string): number {
    return (scopeGeneration.get(scope) || 0) + globalGeneration
  }

  function get(key: string): string[] | null {
    const entry = entries.get(key)
    if (!entry) return null
    if (entry.generation !== generationOf(entry.scope)) {
      entries.delete(key)
      totalBytes -= entry.bytes
      return null
    }
    entries.delete(key)
    entries.set(key, entry)
    return entry.blocks
  }

  function put(key: string, blocks: string[], scopeRaw: string): void {
    const list = Array.isArray(blocks) ? blocks : []
    if (!list.length) return
    const scope = String(scopeRaw || '')
    const bytes = blocksBytes(list)
    if (bytes > maxBytes) return

    const existing = entries.get(key)
    if (existing) {
      entries.delete(key)
      totalBytes -= existing.bytes
    }

    while (entries.size >= maxEntries || totalBytes + bytes > maxBytes) {
      if (!evictOne()) break
    }

    entries.set(key, { blocks: list.slice(), bytes, scope, generation: generationOf(scope) })
    totalBytes += bytes
  }

  function invalidateScope(scopeRaw: string): void {
    const scope = String(scopeRaw || '')
    if (!scope) return
    scopeGeneration.set(scope, (scopeGeneration.get(scope) || 0) + 1)
    for (const [key, entry] of Array.from(entries.entries())) {
      if (entry.scope !== scope) continue
      entries.delete(key)
      totalBytes -= entry.bytes
    }
  }

  function bumpGeneration(): void {
    globalGeneration += 1
    entries.clear()
    totalBytes = 0
  }

  return {
    get,
    put,
    invalidateScope,
    bumpGeneration,
    epoch: (scopeRaw: string) => generationOf(String(scopeRaw || '')),
    clear: () => {
      entries.clear()
      totalBytes = 0
    },
    get size() {
      return entries.size
    },
    get bytes() {
      return totalBytes
    },
  }
}

export const messageHtmlCache = createMessageCache()
