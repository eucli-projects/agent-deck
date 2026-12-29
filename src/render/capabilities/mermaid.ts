import type { RenderCapability } from '../contract'
import { createMermaidSupport } from '../mermaid'
import type { BoolRef, RenderCapabilities } from '../types'
import { escapeHtml } from '../utils'

const MERMAID_LANGS = new Set(['mermaid', 'flowchart', 'graph'])

// 图表能力：认领已闭合的 mermaid / flowchart / graph 围栏，在受控容器内异步渲染。
// 未闭合围栏保持草稿态，不进入 Mermaid 渲染器。
export function createMermaidCapability(deps: {
  mermaidInited: BoolRef
  mermaidSvgCache: Map<string, string>
  capabilities: RenderCapabilities
}): RenderCapability {
  const support = createMermaidSupport(deps)
  return {
    id: 'mermaid',
    claimFence(lang: string, content: string, _ctx, claim) {
      const normalized = String(lang || '').trim().toLowerCase()
      if (!MERMAID_LANGS.has(normalized)) return null
      return claim.push(String(content || '').trim())
    },
    placeholder(data: unknown): string {
      return `<pre data-fw-mermaid-complete="1"><code class="language-mermaid">${escapeHtml(data)}</code></pre>`
    },
    init() {
      support.initMermaidOnce()
    },
    bind(host, ctx) {
      support.ensureMermaidBlockCopyHandlerOnce(host, ctx.policy)
      support.ensureMermaidErrorCopyHandlerOnce(host)
    },
    enhance(ctx) {
      return support.renderMermaidInto(ctx.host, ctx.policy, ctx.commit?.addedNodes || null)
    },
    permissions: ['copyImage', 'copyText', 'openMermaidViewer', 'showToast'],
  }
}
