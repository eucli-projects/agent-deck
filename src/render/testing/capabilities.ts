import { createDefaultRenderCapabilities, type RenderCapabilities } from '../types'

// 渲染测试用的能力桩：仅提供渲染链实际用到的最小宿主能力。
export function createRenderTestCapabilities(
  overrides: Partial<RenderCapabilities> = {},
): RenderCapabilities {
  return createDefaultRenderCapabilities({
    resolveImageUrl: async () => '',
    ...overrides,
  })
}
