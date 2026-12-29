// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { AssistantMessageHost } from '../AssistantMessageHost'
import { createRenderTestCapabilities } from '../testing/capabilities'
import { renderInto, waitForAsyncSettle } from '../testing/dom'
import { installRenderGlobals } from '../testing/globals'
import { createUnifiedAssistantRenderEngine } from './engine'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const UNSAFE_OPTS = { renderSafetyPolicy: 'unsafe' as const }

function makeEngine(overrides?: Parameters<typeof createRenderTestCapabilities>[0]) {
  return createUnifiedAssistantRenderEngine(createRenderTestCapabilities(overrides))
}

describe('unified 引擎：公式与反斜杠保护', () => {
  beforeAll(async () => {
    await installRenderGlobals()
  }, 120000)

  it('纯文本与 HTML 块里的公式正常渲染，代码块里的公式不认领', () => {
    const host = renderInto(
      makeEngine(),
      '行内 $a^2+b^2=c^2$\n\n<div class="card">\n$x^2$\n</div>\n\n```\n$y^2$\n```',
      UNSAFE_OPTS,
    )
    expect(host.querySelectorAll('.math-inline[data-tex]').length).toBe(2)
    expect(host.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2)
    host.remove()
  })

  it('公式 TeX 里的反斜杠命令不被 Markdown 吃掉', () => {
    const text = [
      '细空格 $a\\,b$',
      '',
      '$$',
      '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}',
      '$$',
      '',
      '范数 $\\|x\\|_2$ 与下标 $a\\_b$',
    ].join('\n')

    const host = renderInto(makeEngine(), text, UNSAFE_OPTS)
    const texs = Array.from(host.querySelectorAll('[data-tex]')).map((n) =>
      String(n.getAttribute('data-tex') || ''),
    )
    expect(texs.some((t) => t.includes('\\,'))).toBe(true)
    expect(texs.some((t) => t.includes('\\\\'))).toBe(true)
    expect(texs.some((t) => t.includes('\\|'))).toBe(true)
    expect(texs.some((t) => t.includes('\\_'))).toBe(true)
    host.remove()
  })
})

describe('unified 引擎：围栏、HTML 块、安全过滤与流式等价', () => {
  beforeAll(async () => {
    await installRenderGlobals()
  }, 120000)

  it('普通代码块挂复制按钮，Mermaid 块升级并排除复制代码按钮', async () => {
    const host = renderInto(
      makeEngine(),
      '```ts\nconst a = 1 < 2\n```\n\n```mermaid\ngraph TD\n  A-->B\n```',
      UNSAFE_OPTS,
    )
    await waitForAsyncSettle(host)
    expect(host.querySelectorAll('button.fw-code-copy').length).toBe(1)
    expect(host.querySelectorAll('.mermaid-block[data-mermaid="1"]').length).toBe(1)
    host.remove()
  })

  it('HTML 块内 SVG、加粗与表格完整保留且缩进 4 空格不误判为代码块', () => {
    const text = [
      '<div class="card">',
      '    <span class="inner">缩进内容</span>',
      '    <svg viewBox="0 0 10 10"><rect width="10" height="10"></rect></svg>',
      '**重点**',
      '</div>',
    ].join('\n')
    const host = renderInto(makeEngine(), text, UNSAFE_OPTS)
    expect(host.querySelectorAll('div.card span.inner').length).toBe(1)
    expect(host.querySelectorAll('div.card svg rect').length).toBe(1)
    expect(host.querySelectorAll('div.card strong').length).toBe(1)
    expect(host.querySelectorAll('pre').length).toBe(0)
    host.remove()
  })

  it('original 安全策略剥离 script、on* 事件与 javascript: 链接', () => {
    const malicious =
      '<div onclick="alert(1)"><script>window.__xss=1</script><a href="javascript:alert(1)">bad</a><a href="https://example.com">ok</a></div>'
    const host = renderInto(makeEngine(), malicious, { renderSafetyPolicy: 'original' })
    expect(host.querySelector('script')).toBeNull()
    expect(host.innerHTML).not.toContain('onclick')
    const links = Array.from(host.querySelectorAll('a'))
    expect(links.some((a) => (a.getAttribute('href') || '').startsWith('javascript:'))).toBe(false)
    expect(links.some((a) => a.getAttribute('href') === 'https://example.com')).toBe(true)
    host.remove()
  })

  it('流式增量渲染的最终画面与一次性完整渲染完全等价', async () => {
    const text = [
      '# 标题',
      '',
      '公式 $a^2+b^2=c^2$ 与 **加粗**',
      '',
      '| A | B |',
      '|---|---|',
      '| 1 | 2 |',
      '',
      '```js',
      'const a = 1',
      '```',
    ].join('\n')

    const engine = makeEngine()
    const streamHost = document.createElement('div')
    document.body.appendChild(streamHost)
    for (let i = 1; i <= text.length; i += 4) {
      engine.renderAssistantInto(streamHost, text.slice(0, i), { ...UNSAFE_OPTS, streaming: true })
    }
    engine.renderAssistantInto(streamHost, text, { ...UNSAFE_OPTS, streaming: false })

    const fullHost = renderInto(makeEngine(), text, UNSAFE_OPTS)
    await waitForAsyncSettle(streamHost)
    await waitForAsyncSettle(fullHost)

    expect(streamHost.innerHTML).toBe(fullHost.innerHTML)
    streamHost.remove()
    fullHost.remove()
  })

  it('DeckRenderHost 宿主能力委托：外部链接、图片预览、受管图片解析', async () => {
    const openExternalLink = vi.fn()
    const openImageViewer = vi.fn()
    const resolveImageUrl = vi.fn(async (p: string) => `data:image/png;base64,resolved:${p}`)

    const engine = makeEngine({ openExternalLink, openImageViewer, resolveImageUrl })
    const host = renderInto(
      engine,
      '[文档](https://example.com/docs)\n\n<img src="https://example.com/a.png" alt="示例图" />\n<img data-ref-img="img/demo.png" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" />',
      UNSAFE_OPTS,
    )

    const link = host.querySelector('a[href="https://example.com/docs"]') as HTMLAnchorElement
    link.click()
    expect(openExternalLink).toHaveBeenCalledWith('https://example.com/docs')

    const previewImg = host.querySelector('img[alt="示例图"]') as HTMLImageElement
    previewImg.click()
    expect(openImageViewer).toHaveBeenCalledTimes(1)
    expect(openImageViewer.mock.calls[0][0][0]).toEqual({
      src: 'https://example.com/a.png',
      alt: '示例图',
    })

    await Promise.resolve()
    await Promise.resolve()
    expect(resolveImageUrl).toHaveBeenCalledWith('img/demo.png')
    host.remove()
  })

  it('AssistantMessageHost 组件无 controller 耦合且正确驱动渲染引擎', () => {
    const engine = makeEngine()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    act(() => {
      root.render(
        React.createElement(AssistantMessageHost, {
          engine,
          messageId: 'm-1',
          text: '# Hello **Deck**',
          renderSafetyPolicy: 'original',
        }),
      )
    })

    expect(container.querySelector('[data-mid="m-1"] h1')?.textContent).toContain('Hello Deck')
    expect(container.querySelector('[data-mid="m-1"] strong')?.textContent).toBe('Deck')

    act(() => root.unmount())
    container.remove()
  })
})
