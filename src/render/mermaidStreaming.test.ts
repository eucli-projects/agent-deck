// @vitest-environment happy-dom
// 流式 Mermaid 围栏行为：未闭合围栏保持草稿态，闭合后平滑升级为成品态。
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createRenderTestCapabilities } from './testing/capabilities'
import { renderInto, waitForAsyncSettle } from './testing/dom'
import { installRenderGlobals } from './testing/globals'
import { createUnifiedAssistantRenderEngine } from './unified/engine'

const OPTIONS = {
  renderSafetyPolicy: 'unsafe' as const,
}

describe('streaming Mermaid fence handling', () => {
  beforeAll(async () => {
    await installRenderGlobals()
  }, 120000)

  it('未闭合的 Mermaid 围栏保持草稿态，不产出成品', async () => {
    const engine = createUnifiedAssistantRenderEngine(createRenderTestCapabilities())
    const host = renderInto(engine, '```mermaid\ngraph TD\n  A --> B', OPTIONS)
    await waitForAsyncSettle(host)
    expect(host.querySelectorAll('.mermaid-block[data-mermaid="1"]').length).toBe(0)
    expect(host.querySelectorAll('pre code').length).toBe(1)
    host.remove()
  })

  it('草稿态流式追加闭合围栏后升级为成品态并可触发查看器回调', async () => {
    const openMermaidViewer = vi.fn()
    const engine = createUnifiedAssistantRenderEngine(
      createRenderTestCapabilities({ openMermaidViewer }),
    )
    const host = document.createElement('div')
    document.body.appendChild(host)

    engine.renderAssistantInto(host, '```mermaid\ngraph TD\n  A --> B', {
      ...OPTIONS,
      streaming: true,
    })
    await waitForAsyncSettle(host)
    expect(host.querySelectorAll('.mermaid-block[data-mermaid="1"]').length).toBe(0)

    engine.renderAssistantInto(host, '```mermaid\ngraph TD\n  A --> B\n```', {
      ...OPTIONS,
      streaming: false,
    })
    await waitForAsyncSettle(host)
    const ready = host.querySelector('.mermaid-block[data-mermaid="1"]') as HTMLElement | null
    expect(ready).toBeTruthy()

    ready?.click()
    expect(openMermaidViewer).toHaveBeenCalledTimes(1)
    expect(openMermaidViewer.mock.calls[0][0]).toHaveLength(1)
    expect(openMermaidViewer.mock.calls[0][1]).toBe(0)
    host.remove()
  })
})
