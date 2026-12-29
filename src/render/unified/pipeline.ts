import rehypeRaw from 'rehype-raw'
import rehypeStringify from 'rehype-stringify'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { preprocessHtmlIndentation } from '../markdown'
import { demoteOpenFences, protectHtmlBlocks } from './htmlProtect'
import { protectMath } from './mathProtect'
import { RENDER_PLUGINS, type RenderPluginContext } from './plugins/registry'

// unified 纯计算管线：字符串 → HTML 字符串。
// 主线程引擎与 Worker 共用同一实现；禁止引入任何 DOM / 全局能力依赖。

type UnifiedProcessor = any

function applyPlugins(
  processor: UnifiedProcessor,
  phase: 'before-raw' | 'after-raw',
  withRaw: boolean,
  ctx: RenderPluginContext,
) {
  let p = processor
  for (const entry of RENDER_PLUGINS) {
    if (entry.phase !== phase) continue
    if (entry.requiresRaw && !withRaw) continue
    p = entry.options ? p.use(entry.plugin, entry.options(ctx)) : p.use(entry.plugin)
  }
  return p
}

function createProcessor(ctx: RenderPluginContext, withRaw: boolean) {
  let p = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkBreaks)
    .use(remarkRehype, { allowDangerousHtml: true })

  p = applyPlugins(p, 'before-raw', withRaw, ctx)
  if (withRaw) p = p.use(rehypeRaw)
  p = applyPlugins(p, 'after-raw', withRaw, ctx)

  return p.use(rehypeStringify, { allowDangerousHtml: true })
}

export type UnifiedPipeline = {
  render: (source: string) => string
}

export function createUnifiedPipeline(ctx: RenderPluginContext): UnifiedPipeline {
  const processorWithRaw = createProcessor(ctx, true)
  const processorNoRaw = createProcessor(ctx, false)

  function render(source: string): string {
    const noIndent = preprocessHtmlIndentation(source)
    const mathProtected = protectMath(noIndent)
    ctx.mathClaims = mathProtected.claims
    const htmlProtected = protectHtmlBlocks(mathProtected.text)
    ctx.htmlBlocks = htmlProtected.blocks
    const finalSource = demoteOpenFences(htmlProtected.text)
    const processor = ctx.htmlBlocks.length ? processorWithRaw : processorNoRaw
    return String(processor.processSync(finalSource))
  }

  return { render }
}
