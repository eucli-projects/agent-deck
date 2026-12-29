import type { RenderCapability } from '../contract'
import { decorateCodeBlocks, ensureCodeCopyHandlerOnce } from '../copy'
import type { RenderCapabilities } from '../types'

function ensureExternalLinkHandlerOnce(host: HTMLElement, capabilities: RenderCapabilities) {
  if (typeof capabilities.openExternalLink !== 'function') return
  if (host.getAttribute('data-fw-link-hook') === '1') return
  host.setAttribute('data-fw-link-hook', '1')

  host.addEventListener('click', (event) => {
    const openExternalLink = capabilities.openExternalLink
    if (typeof openExternalLink !== 'function') return
    const target = event.target instanceof Element ? event.target : null
    const anchor = target?.closest?.('a[href]')
    if (!(anchor instanceof HTMLAnchorElement)) return
    const href = String(anchor.getAttribute('href') || '').trim()
    if (!href || href.startsWith('#')) return
    event.preventDefault()
    event.stopPropagation()
    void Promise.resolve(openExternalLink(href)).catch(() => {
      capabilities.showToast?.('打开链接失败', 'error')
    })
  })
}

// HTML 能力：整块 HTML 保护 + 代码块复制按钮装饰 + 可选外部链接宿主委托。
export function createHtmlCapability(): RenderCapability {
  return {
    id: 'html',
    claimHtmlBlock(raw: string, _ctx, claim): string | null {
      return claim.push({ raw }, { block: true })
    },
    placeholder(data: unknown): string {
      const it = data as { raw?: string }
      return String(it?.raw || '')
    },
    decorate(fragment) {
      decorateCodeBlocks(fragment)
    },
    bind(host, ctx) {
      ensureCodeCopyHandlerOnce(host, ctx.capabilities)
      ensureExternalLinkHandlerOnce(host, ctx.capabilities)
    },
    permissions: ['copyText', 'openExternalLink', 'showToast'],
  }
}
