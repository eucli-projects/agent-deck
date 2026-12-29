import type { MathClaim } from '../mathProtect'
import { rehypeEscapeCode } from './rehypeEscapeCode'
import { rehypeFence } from './rehypeFence'
import { rehypeHtmlBlockMarkdown } from './rehypeHtmlBlockMarkdown'
import { rehypeMathPlaceholder } from './rehypeMathPlaceholder'
import { rehypeMermaid } from './rehypeMermaid'
import { rehypeRestoreHtmlBlock } from './rehypeRestoreHtmlBlock'

// 渲染插件注册表：新增渲染能力只需在此登记，引擎不改。
export type RenderPluginPhase = 'before-raw' | 'after-raw'

export type RenderPluginContext = {
  mathClaims: MathClaim[]
  htmlBlocks: string[]
}

export type RenderPluginEntry = {
  id: string
  phase: RenderPluginPhase
  requiresRaw?: boolean
  plugin: any
  options?: (ctx: RenderPluginContext) => any
}

export const RENDER_PLUGINS: RenderPluginEntry[] = [
  {
    id: 'restore-html-block',
    phase: 'before-raw',
    requiresRaw: true,
    plugin: rehypeRestoreHtmlBlock,
    options: (ctx) => ({ getBlocks: () => ctx.htmlBlocks }),
  },
  {
    id: 'html-block-markdown',
    phase: 'before-raw',
    requiresRaw: true,
    plugin: rehypeHtmlBlockMarkdown,
  },
  {
    id: 'fence',
    phase: 'after-raw',
    plugin: rehypeFence,
  },
  {
    id: 'math-placeholder',
    phase: 'after-raw',
    plugin: rehypeMathPlaceholder,
    options: (ctx) => ({ getClaims: () => ctx.mathClaims }),
  },
  {
    id: 'mermaid',
    phase: 'after-raw',
    plugin: rehypeMermaid,
  },
  {
    id: 'escape-code',
    phase: 'after-raw',
    plugin: rehypeEscapeCode,
  },
]
