import { messageCacheKey } from './messageCache'
import { normalizeRenderSafetyPolicy } from './utils'

// ============================================================================
// 渲染缓存键构造（唯一事实源）
//
// 引擎（同步渲染）与后台预计算共用同一键语义：
//   - policy：与消毒策略一致，未识别值一律按 original；
//   - capsSignature：能力签名（默认 "deck"）；
//   - scope：会话身份；流式中态与空 scope 不参与缓存，返回空键。
// ============================================================================

export { normalizeRenderSafetyPolicy }

export type AssistantRenderCacheKeyInput = {
  source: unknown
  policy?: unknown
  capsSignature?: string
  scope?: unknown
  streaming?: boolean
}

export function assistantRenderCacheKey(input: AssistantRenderCacheKeyInput): string {
  if (input.streaming) return ''
  const scope = String(input.scope || '')
  if (!scope) return ''
  return messageCacheKey({
    source: String(input.source || ''),
    policy: normalizeRenderSafetyPolicy(input.policy),
    capsSignature: String(input.capsSignature || 'deck'),
    scope,
  })
}
