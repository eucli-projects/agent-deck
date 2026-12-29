// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { messageHtmlCache } from '../messageCache'
import { createRenderTestCapabilities } from '../testing/capabilities'
import { serializeChildren, waitForAsyncSettle } from '../testing/dom'
import { installRenderGlobals } from '../testing/globals'
import { createUnifiedAssistantRenderEngine, type UnifiedRenderOptions } from './engine'

const OPTIONS: UnifiedRenderOptions = {
  renderSafetyPolicy: 'unsafe',
  cacheScope: 'session-1',
}

function makeEngine() {
  return createUnifiedAssistantRenderEngine(createRenderTestCapabilities())
}

function render(engine: ReturnType<typeof makeEngine>, text: string, options?: UnifiedRenderOptions) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  engine.renderAssistantInto(host, text, options || OPTIONS)
  return host
}

describe('消息级缓存接入', () => {
  beforeAll(async () => {
    await installRenderGlobals()
  }, 120000)

  beforeEach(() => {
    messageHtmlCache.clear()
  })

  it('二次渲染命中缓存且画面一致', async () => {
    const engine = makeEngine()
    const text = '# 标题\n\n正文 $a^2+b^2=c^2$ 与 **加粗**。\n\n```js\nconst a = 1\n```'

    const first = render(engine, text)
    await waitForAsyncSettle(first)
    expect(messageHtmlCache.size).toBeGreaterThan(0)
    const firstSignature = serializeChildren(first)

    const spy = vi.spyOn(messageHtmlCache, 'get')
    const second = render(engine, text)
    await waitForAsyncSettle(second)
    expect(spy).toHaveBeenCalled()
    expect(serializeChildren(second)).toBe(firstSignature)
    spy.mockRestore()

    first.remove()
    second.remove()
  })

  it('流式中态与空 scope 不写缓存', async () => {
    const engine = makeEngine()
    const a = render(engine, '流式中的内容', { ...OPTIONS, streaming: true })
    const b = render(engine, '无会话身份的内容', { ...OPTIONS, cacheScope: '' })
    await waitForAsyncSettle(a)
    await waitForAsyncSettle(b)
    expect(messageHtmlCache.size).toBe(0)
    a.remove()
    b.remove()
  })

  it('不同会话和不同安全策略各自独立缓存，不串键', async () => {
    const engine = makeEngine()
    const text = '<div>内容</div>'
    const a = render(engine, text, { renderSafetyPolicy: 'unsafe', cacheScope: 'session-a' })
    const b = render(engine, text, { renderSafetyPolicy: 'unsafe', cacheScope: 'session-b' })
    const c = render(engine, text, { renderSafetyPolicy: 'original', cacheScope: 'session-a' })
    await waitForAsyncSettle(a)
    await waitForAsyncSettle(b)
    await waitForAsyncSettle(c)
    expect(messageHtmlCache.size).toBe(3)
    expect(c.textContent).toContain('内容')
    a.remove()
    b.remove()
    c.remove()
  })
})
