import type { RenderCapability } from '../contract'
import type { createMathRenderer } from '../mathRender'
import type { createRefImageHydrator } from '../refImages'
import type { BoolRef, RenderCapabilities } from '../types'
import { createHtmlCapability } from './html'
import { createImageCapability } from './image'
import { createMathCapability } from './math'
import { createMermaidCapability } from './mermaid'
import { createTableCapability } from './table'

// 能力装配入口：把全部渲染能力按契约组装成能力集合（不含 Box 专属贴纸后端耦合）。
export type RenderCapabilityDeps = {
  capabilities: RenderCapabilities
  mermaidInited: BoolRef
  mermaidSvgCache: Map<string, string>
  mathRenderer: ReturnType<typeof createMathRenderer>
  refImages: ReturnType<typeof createRefImageHydrator>
}

export function createRenderCapabilities(deps: RenderCapabilityDeps): RenderCapability[] {
  return [
    createMathCapability({ mathRenderer: deps.mathRenderer }),
    createMermaidCapability({
      mermaidInited: deps.mermaidInited,
      mermaidSvgCache: deps.mermaidSvgCache,
      capabilities: deps.capabilities,
    }),
    createImageCapability({ refImages: deps.refImages }),
    createTableCapability(),
    createHtmlCapability(),
  ]
}
