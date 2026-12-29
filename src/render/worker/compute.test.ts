import katex from 'katex'
import rehypeRaw from 'rehype-raw'
import rehypeStringify from 'rehype-stringify'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import remarkRehype from 'remark-rehype'
import { unified } from 'unified'
import { describe, expect, it } from 'vitest'
import { preprocessHtmlIndentation } from '../markdown'
import { demoteOpenFences, protectHtmlBlocks } from '../unified/htmlProtect'
import { protectMath } from '../unified/mathProtect'
import { RENDER_PLUGINS, type RenderPluginContext } from '../unified/plugins/registry'
import { createMarkdownComputer } from './compute'

function createReferenceRenderer() {
  const ctx: RenderPluginContext = {
    mathClaims: [],
    htmlBlocks: [],
  }

  function applyPlugins(processor: any, phase: 'before-raw' | 'after-raw', withRaw: boolean) {
    let p = processor
    for (const entry of RENDER_PLUGINS) {
      if (entry.phase !== phase) continue
      if (entry.requiresRaw && !withRaw) continue
      p = entry.options ? p.use(entry.plugin, entry.options(ctx)) : p.use(entry.plugin)
    }
    return p
  }

  function createProcessor(withRaw: boolean) {
    let p = unified()
      .use(remarkParse)
      .use(remarkGfm)
      .use(remarkBreaks)
      .use(remarkRehype, { allowDangerousHtml: true })
    p = applyPlugins(p, 'before-raw', withRaw)
    if (withRaw) p = p.use(rehypeRaw)
    p = applyPlugins(p, 'after-raw', withRaw)
    return p.use(rehypeStringify, { allowDangerousHtml: true })
  }

  const processorWithRaw = createProcessor(true)
  const processorNoRaw = createProcessor(false)

  return (source: string): string => {
    const noIndent = preprocessHtmlIndentation(source)
    const mathProtected = protectMath(noIndent)
    ctx.mathClaims = mathProtected.claims
    const htmlProtected = protectHtmlBlocks(mathProtected.text)
    ctx.htmlBlocks = htmlProtected.blocks
    const finalSource = demoteOpenFences(htmlProtected.text)
    const processor = ctx.htmlBlocks.length ? processorWithRaw : processorNoRaw
    return String(processor.processSync(finalSource))
  }
}

const CASES = [
  { name: '普通中文', source: '你好，世界！\n\n第二段。', includes: ['<p>你好，世界！</p>', '<p>第二段。</p>'] },
  { name: '代码块转义', source: '```ts\nconst a = 1 < 2 && 3 > 2\n```', includes: ['<pre><code class="language-ts">', '&lt;', '&amp;&amp;', '&gt;'] },
  { name: '表格', source: '| 名称 | 值 |\n| --- | --- |\n| 甲 | 1 |', includes: ['<table>', '<thead>', '<td>甲</td>'] },
  { name: '行内公式', source: '公式 $a^2+b^2=c^2$ 结束', includes: ['<span class="math-inline" data-tex="a^2+b^2=c^2"></span>'] },
  { name: '展示公式', source: '$$\n\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}\n$$', includes: ['<div class="math-block"', 'data-tex="\\begin{pmatrix}'] },
  { name: 'HTML 块', source: '<div class="card">\n  <span>你好</span>\n\n  世界\n</div>', includes: ['<div class="card">', '<span>你好</span>', '世界'] },
]

describe('Worker compute 与主线程 unified 管线等价（纯 Node 无 DOM）', () => {
  const computer = createMarkdownComputer()
  const reference = createReferenceRenderer()

  for (const item of CASES) {
    it(item.name, () => {
      const html = computer.renderMarkdown(item.source)
      expect(html).toBe(reference(item.source))
      for (const part of item.includes) expect(html).toContain(part)
    })
  }
})

describe('Worker compute 的 KaTeX 输出', () => {
  const computer = createMarkdownComputer()

  it('行内与展示公式输出与 KaTeX 一致且非法 TeX 不抛异常', () => {
    expect(computer.renderMath('a^2+b^2=c^2', false)).toBe(
      katex.renderToString('a^2+b^2=c^2', { displayMode: false, throwOnError: false }),
    )
    expect(computer.renderMath('\\notacommand', true)).toBe(
      katex.renderToString('\\notacommand', { displayMode: true, throwOnError: false }),
    )
  })
})
