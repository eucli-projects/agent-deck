import katex from 'katex'
import { createUnifiedPipeline } from '../unified/pipeline'
import type { RenderPluginContext } from '../unified/plugins/registry'

// Worker 纯计算层：只做 Markdown -> HTML 与 TeX -> KaTeX HTML，零 DOM 依赖。

export type MarkdownComputer = {
  renderMarkdown: (source: string) => string
  renderMath: (tex: string, display: boolean) => string
}

export function createMarkdownComputer(): MarkdownComputer {
  const ctx: RenderPluginContext = {
    mathClaims: [],
    htmlBlocks: [],
  }

  const pipeline = createUnifiedPipeline(ctx)

  function renderMarkdown(source: string): string {
    return pipeline.render(String(source || ''))
  }

  function renderMath(tex: string, display: boolean): string {
    return katex.renderToString(String(tex || ''), {
      displayMode: Boolean(display),
      throwOnError: false,
    })
  }

  return { renderMarkdown, renderMath }
}
