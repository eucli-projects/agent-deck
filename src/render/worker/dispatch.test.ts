import { describe, expect, it } from 'vitest'
import type { MarkdownComputer } from './compute'
import { createWorkerRequestHandler } from './dispatch'
import { WORKER_PROTOCOL_VERSION } from './protocol'

function createFakeComputer(): MarkdownComputer {
  return {
    renderMarkdown(source: string) {
      if (source === 'boom') throw new Error('解析失败')
      return `<p>${source}</p>`
    },
    renderMath(tex: string, display: boolean) {
      if (tex === 'boom') throw new Error('公式失败')
      return `${display ? 'block' : 'inline'}:${tex}`
    },
  }
}

describe('Worker 协议分发', () => {
  const handle = createWorkerRequestHandler(createFakeComputer())

  it('ping 返回协议版本', () => {
    expect(handle({ id: 1, type: 'ping' })).toEqual({
      id: 1,
      type: 'ping',
      ok: true,
      result: { protocolVersion: WORKER_PROTOCOL_VERSION },
    })
  })

  it('parse 成功返回 HTML，失败返回结构化错误', () => {
    expect(handle({ id: 2, type: 'parse', source: '你好' })).toEqual({
      id: 2,
      type: 'parse',
      ok: true,
      result: { html: '<p>你好</p>' },
    })

    const failed = handle({ id: 3, type: 'parse', source: 'boom' })
    expect(failed.ok).toBe(false)
    if (failed.ok) throw new Error('预期失败响应')
    expect(failed.error.message).toBe('解析失败')
  })

  it('parse-batch 与 math-batch 保持顺序并逐项隔离失败', () => {
    const parseRes = handle({
      id: 4,
      type: 'parse-batch',
      items: [
        { key: 'a', source: '甲' },
        { key: 'b', source: 'boom' },
        { key: 'c', source: '乙' },
      ],
    })
    expect(parseRes.ok).toBe(true)
    if (!parseRes.ok || parseRes.type !== 'parse-batch') throw new Error('预期批量响应')
    expect(parseRes.result.items.map((item) => item.key)).toEqual(['a', 'b', 'c'])
    expect(parseRes.result.items[1]).toMatchObject({ key: 'b', ok: false, error: { message: '解析失败' } })

    const mathRes = handle({
      id: 5,
      type: 'math-batch',
      items: [
        { key: 'x', tex: 'x^2', display: false },
        { key: 'y', tex: 'boom', display: true },
      ],
    })
    expect(mathRes.ok).toBe(true)
    if (!mathRes.ok || mathRes.type !== 'math-batch') throw new Error('预期公式批量响应')
    expect(mathRes.result.items[0]).toEqual({ key: 'x', ok: true, value: { html: 'inline:x^2' } })
    expect(mathRes.result.items[1]).toMatchObject({ key: 'y', ok: false, error: { message: '公式失败' } })
  })
})
