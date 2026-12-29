export { AssistantMessageHost, type AssistantMessageHostProps } from './AssistantMessageHost'
export { type ClaimSink, type RenderCapability, type RenderContext } from './contract'
export { copyTextToClipboard, decorateCodeBlocks, enhanceCodeBlocks, ensureCodeCopyHandlerOnce } from './copy'
export { commitBlocks, commitHtml, type CommitResult } from './domCommit'
export { splitInlineCodeSpans, tokenizeFences, type FenceToken } from './fences'
export { findHtmlBlocks, scanHtmlBlock, splitHtmlStructure, type HtmlBlock, type HtmlPiece } from './htmlBlocks'
export { createMarkdownRenderer, preprocessHtmlIndentation } from './markdown'
export { decorateMathHost, enhanceMathCopyButtons, ensureMathCopyHandler } from './mathCopy'
export { createMathRenderer } from './mathRender'
export { createMermaidSupport } from './mermaid'
export { exportSvgElementToPngDataUrl, parseSvgSize } from './mermaidExport'
export { renderMermaidSvg } from './mermaidRender'
export {
  createMessageCache,
  ENGINE_VERSION,
  hash64,
  MESSAGE_CACHE_MAX_BYTES,
  MESSAGE_CACHE_MAX_ENTRIES,
  messageCacheKey,
  messageHtmlCache,
  type MessageCache,
  type MessageCacheKeyParts,
} from './messageCache'
export { assistantRenderCacheKey, normalizeRenderSafetyPolicy, type AssistantRenderCacheKeyInput } from './renderCacheKey'
export { createHtmlSanitizer, sanitizeSvg } from './sanitize'
export { commonBlockPrefix, splitTopLevelBlocks } from './topLevelBlocks'
export {
  createDefaultRenderCapabilities,
  type BoolRef,
  type DeckRenderHost,
  type RenderCapabilities,
  type RenderImageViewerItem,
  type RenderMermaidViewerItem,
  type RenderSafetyPolicy,
  type RenderToastKind,
} from './types'
export {
  createUnifiedAssistantRenderEngine,
  type UnifiedRenderEngine,
  type UnifiedRenderOptions,
} from './unified/engine'
export { createUnifiedPipeline, type UnifiedPipeline } from './unified/pipeline'
export { createMarkdownComputer, type MarkdownComputer } from './worker/compute'
export { createWorkerRequestHandler, type WorkerRequestHandler } from './worker/dispatch'
export {
  createParserWorker,
  WorkerPool,
  WorkerPoolError,
  type WorkerFactory,
  type WorkerPoolErrorCode,
  type WorkerPoolOptions,
  type WorkerPort,
  type WorkerTask,
} from './worker/pool'
export {
  createRenderWorkerPool,
  submitMath,
  submitParse,
  submitParseBatch,
  type RenderWorkerPool,
  type RenderWorkerTask,
} from './worker/renderPool'
