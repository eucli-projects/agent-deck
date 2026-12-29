// 增量 DOM 提交：以「渲染输出的顶层块字符串」为粒度做前缀复用。
// 公共前缀对应的 DOM 节点原地保留，只对发生变化的尾部块做解析与装饰。

import { commonBlockPrefix, splitTopLevelBlocks } from './topLevelBlocks'

type BlockCacheEntry = {
  blocks: string[]
  nodeCounts: number[]
}

const blockCache = new WeakMap<HTMLElement, BlockCacheEntry>()

export type CommitResult = {
  changedFrom: number
  addedCount: number
  /** 本次新挂载的顶层节点：收尾阶段只需处理这些节点，不再全宿主扫描。 */
  addedNodes: Element[]
  /** 本次提交的顶层块序列：可直接作为消息级缓存的值。 */
  blocks: string[]
}

function parseBlockInto(block: string, fragment: DocumentFragment): number {
  const tmp = document.createElement('div')
  tmp.innerHTML = block
  let count = 0
  while (tmp.firstChild) {
    fragment.appendChild(tmp.firstChild)
    count++
  }
  return count
}

export function commitBlocks(
  el: HTMLElement,
  blocksRaw: string[],
  decorate?: (fragment: DocumentFragment) => void,
): CommitResult {
  const nextBlocks = Array.isArray(blocksRaw) ? blocksRaw.slice() : []
  const prev = blockCache.get(el) || { blocks: [], nodeCounts: [] }
  const keep = commonBlockPrefix(prev.blocks, nextBlocks)

  let nodesToKeep = 0
  for (let i = 0; i < keep; i++) nodesToKeep += prev.nodeCounts[i] || 0
  while (el.childNodes.length > nodesToKeep) el.removeChild(el.lastChild as Node)

  const fragment = document.createDocumentFragment()
  const nextCounts = prev.nodeCounts.slice(0, keep)
  for (let i = keep; i < nextBlocks.length; i++) {
    const block = nextBlocks[i]
    if (!block) {
      nextCounts.push(0)
      continue
    }
    nextCounts.push(parseBlockInto(block, fragment))
  }

  const addedCount = fragment.childNodes.length
  if (decorate && addedCount) decorate(fragment)
  const addedNodes: Element[] = []
  for (const node of Array.from(fragment.childNodes)) {
    if (node.nodeType === 1) addedNodes.push(node as Element)
  }
  el.appendChild(fragment)

  blockCache.set(el, { blocks: nextBlocks, nodeCounts: nextCounts })
  return { changedFrom: keep, addedCount, addedNodes, blocks: nextBlocks }
}

export function commitHtml(
  el: HTMLElement,
  nextHtml: string,
  decorate?: (fragment: DocumentFragment) => void,
): CommitResult {
  return commitBlocks(el, splitTopLevelBlocks(String(nextHtml || '')), decorate)
}
