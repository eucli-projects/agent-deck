import '../vendor'

import { createRenderCapabilities } from '../capabilities'
import type { RenderCapability, RenderContext } from '../contract'
import { commitBlocks, commitHtml } from '../domCommit'
import { createMathRenderer } from '../mathRender'
import { messageHtmlCache } from '../messageCache'
import { createRefImageHydrator } from '../refImages'
import { assistantRenderCacheKey, normalizeRenderSafetyPolicy } from '../renderCacheKey'
import { createHtmlSanitizer, sanitizeSvg } from '../sanitize'
import {
  createDefaultRenderCapabilities,
  type BoolRef,
  type RenderCapabilities,
  type RenderSafetyPolicy,
} from '../types'
import { escapeHtml } from '../utils'
import { createUnifiedPipeline } from './pipeline'
import type { RenderPluginContext } from './plugins/registry'

export type UnifiedRenderOptions = {
  renderSafetyPolicy?: RenderSafetyPolicy
  /** streaming=true 时禁用消息级缓存：流式中态永远不缓存。 */
  streaming?: boolean
  /** 缓存代际（会话身份）：不同会话互不串键。 */
  cacheScope?: string
}

export type UnifiedRenderEngine = {
  ensureRenderer: () => Promise<void>
  sanitizeHtml: (html: unknown, policy?: RenderSafetyPolicy) => string
  sanitizeSvg: (svg: unknown, policy?: RenderSafetyPolicy) => string
  renderAssistantInto: (el: unknown, text: unknown, options?: UnifiedRenderOptions) => void
}

function bindCapabilities(capabilities: readonly RenderCapability[], host: HTMLElement, ctx: RenderContext): void {
  for (const capability of capabilities) {
    try {
      capability.bind?.(host, ctx)
    } catch {
      // 失败隔离：单个渲染能力事件绑定失败不阻断其它能力
    }
  }
}

function decorateCapabilities(
  capabilities: readonly RenderCapability[],
  fragment: DocumentFragment,
  ctx: RenderContext,
): void {
  for (const capability of capabilities) {
    try {
      capability.decorate?.(fragment, ctx)
    } catch {
      // 失败隔离：单个渲染能力装饰失败不阻断正文输出
    }
  }
}

function enhanceCapabilities(capabilities: readonly RenderCapability[], ctx: RenderContext): void {
  for (const capability of capabilities) {
    try {
      void Promise.resolve(capability.enhance?.(ctx)).catch(() => {
        // 失败隔离：异步增强失败只影响本能力
      })
    } catch {
      // 失败隔离：同步增强抛错只影响本能力
    }
  }
}

export function createUnifiedAssistantRenderEngine(
  hostCapabilities: RenderCapabilities = createDefaultRenderCapabilities(),
): UnifiedRenderEngine {
  let rendererPromise: Promise<void> | null = null

  const domPurifyHooked: BoolRef = { value: false }
  const mermaidInited: BoolRef = { value: false }
  const mermaidSvgCache = new Map<string, string>()
  const refImgCache = new Map<string, string>()
  const refImgPending = new Set<string>()

  const htmlSanitizer = createHtmlSanitizer(domPurifyHooked)
  const refImages = createRefImageHydrator(refImgCache, refImgPending, hostCapabilities)
  const mathRenderer = createMathRenderer()

  const capabilityList = createRenderCapabilities({
    capabilities: hostCapabilities,
    mermaidInited,
    mermaidSvgCache,
    mathRenderer,
    refImages,
  })

  const pluginCtx: RenderPluginContext = {
    mathClaims: [],
    htmlBlocks: [],
  }

  const pipeline = createUnifiedPipeline(pluginCtx)
  const versionByHost = new WeakMap<HTMLElement, number>()

  function ensureRenderer(): Promise<void> {
    if (rendererPromise) return rendererPromise
    rendererPromise = (async () => {
      for (const capability of capabilityList) {
        try {
          await capability.init?.()
        } catch {
          // 失败隔离：单个渲染能力初始化失败不阻断其它能力
        }
      }
    })()
    return rendererPromise
  }

  function renderSourceWithFallback(source: string): { html: string; degraded: boolean } {
    try {
      return { html: pipeline.render(source), degraded: false }
    } catch {
      return { html: `<pre>${escapeHtml(source)}</pre>`, degraded: true }
    }
  }

  function renderAssistantInto(el: unknown, text: unknown, options?: UnifiedRenderOptions): void {
    if (!(el instanceof HTMLElement)) return
    const host = el
    void ensureRenderer().catch(() => {
      // 预热失败不阻断后续单次渲染
    })

    const version = (versionByHost.get(host) || 0) + 1
    versionByHost.set(host, version)

    const renderSafetyPolicy = normalizeRenderSafetyPolicy(options?.renderSafetyPolicy)
    const ctx: RenderContext = {
      host,
      version,
      isCurrent: () => versionByHost.get(host) === version && host.isConnected,
      policy: renderSafetyPolicy,
      capabilities: hostCapabilities,
      commit: null,
    }

    bindCapabilities(capabilityList, host, ctx)

    const source = String(text || '')
    const streaming = Boolean(options?.streaming)
    const cacheScope = String(options?.cacheScope || '')
    const cacheKey = assistantRenderCacheKey({
      source,
      streaming,
      scope: cacheScope,
      policy: renderSafetyPolicy,
    })

    if (cacheKey) {
      const cached = messageHtmlCache.get(cacheKey)
      if (cached) {
        ctx.commit = commitBlocks(host, cached, (fragment) => decorateCapabilities(capabilityList, fragment, ctx))
        enhanceCapabilities(capabilityList, ctx)
        return
      }
    }

    const { html, degraded } = renderSourceWithFallback(source)
    const safe = htmlSanitizer.sanitizeHtml(html, renderSafetyPolicy)
    const commit = commitHtml(host, safe, (fragment) => decorateCapabilities(capabilityList, fragment, ctx))

    if (cacheKey && !degraded) messageHtmlCache.put(cacheKey, commit.blocks, cacheScope)
    ctx.commit = commit
    enhanceCapabilities(capabilityList, ctx)
  }

  return {
    ensureRenderer,
    sanitizeHtml: htmlSanitizer.sanitizeHtml,
    sanitizeSvg,
    renderAssistantInto,
  }
}
