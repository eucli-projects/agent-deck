import { scheduleTimeoutTask } from '../../ui/scheduling/frameBudget'
import type { UnifiedRenderOptions } from '../unified/engine'

export function normalizeVolatile(value: string): string {
  return String(value || '')
    .replace(/mm_[a-z0-9_]+/g, 'MMID')
    .replace(/mermaid-svg_[a-z0-9_]+/g, 'MMID')
}

export function serializeDom(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return `#text:${JSON.stringify(normalizeVolatile(String(node.textContent || '')))}`
  }
  if (node.nodeType === Node.COMMENT_NODE) {
    return `#comment:${JSON.stringify(normalizeVolatile(String(node.textContent || '')))}`
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return `#${node.nodeType}`
  const el = node as Element
  const attrs = Array.from(el.attributes)
    .map((a) => `${a.name}=${JSON.stringify(normalizeVolatile(a.value))}`)
    .sort()
    .join(' ')
  const kids = Array.from(el.childNodes).map(serializeDom).join('')
  return `<${el.tagName.toLowerCase()} ${attrs}>[${kids}]`
}

export function serializeChildren(host: HTMLElement): string {
  return Array.from(host.childNodes).map(serializeDom).join('\n')
}

export async function waitForAsyncSettle(host: HTMLElement, timeoutMs = 8000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (!host.querySelectorAll('.mermaid-block[data-mermaid="0"]').length) return
    if (Date.now() > deadline) return
    await new Promise<void>((resolve) => {
      scheduleTimeoutTask(resolve, 20)
    })
  }
}

export function renderInto(
  engine: { renderAssistantInto: (el: unknown, text: unknown, options?: UnifiedRenderOptions) => void },
  text: string,
  options?: UnifiedRenderOptions,
): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  engine.renderAssistantInto(host, text, options)
  return host
}
