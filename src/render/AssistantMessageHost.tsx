import * as React from 'react'
import { scheduleTimeoutTask, type ScheduledTimeoutHandle } from '../ui/scheduling/frameBudget'
import type { RenderSafetyPolicy } from './types'
import type { UnifiedRenderEngine } from './unified/engine'

// 流式期间整段 Markdown 重解析按固定节奏合并渲染，同时确保最后一次内容一定落地。
const STREAM_RENDER_INTERVAL_MS = 100

export type AssistantMessageHostProps = {
  engine: Pick<UnifiedRenderEngine, 'renderAssistantInto'>
  className?: string
  text: string
  messageId: string
  renderSafetyPolicy?: RenderSafetyPolicy
  streaming?: boolean
  /** 消息级缓存代际（通常为会话 ID），切会话即隔离缓存。 */
  cacheScope?: string
  onOpenMermaid?: (block: HTMLElement) => void
}

export function AssistantMessageHost(props: AssistantMessageHostProps) {
  const {
    engine,
    className,
    text,
    messageId,
    renderSafetyPolicy = 'original',
    streaming = false,
    cacheScope = '',
    onOpenMermaid,
  } = props

  const ref = React.useRef<HTMLDivElement | null>(null)
  const lastRenderAtRef = React.useRef(0)
  const lastTextRef = React.useRef<string | null>(null)
  const lastPolicyRef = React.useRef<RenderSafetyPolicy>(renderSafetyPolicy)
  const pendingTextRef = React.useRef(text)
  const pendingTaskRef = React.useRef<ScheduledTimeoutHandle | null>(null)
  const streamingRef = React.useRef(Boolean(streaming))
  streamingRef.current = Boolean(streaming)

  const renderNow = React.useCallback(
    (value: string) => {
      if (!ref.current) return
      if (lastTextRef.current === value && lastPolicyRef.current === renderSafetyPolicy) return
      lastTextRef.current = value
      lastPolicyRef.current = renderSafetyPolicy
      engine.renderAssistantInto(ref.current, value, {
        renderSafetyPolicy,
        streaming: streamingRef.current,
        cacheScope,
      })
      lastRenderAtRef.current = performance.now()
    },
    [engine, renderSafetyPolicy, cacheScope],
  )

  React.useLayoutEffect(() => {
    pendingTextRef.current = text
    if (!ref.current) return
    const policyChanged = lastPolicyRef.current !== renderSafetyPolicy
    const interval = streaming && !policyChanged ? STREAM_RENDER_INTERVAL_MS : 0
    const elapsed = performance.now() - lastRenderAtRef.current
    if (elapsed >= interval) {
      pendingTaskRef.current?.cancel()
      pendingTaskRef.current = null
      renderNow(text)
      return
    }
    if (pendingTaskRef.current) return
    pendingTaskRef.current = scheduleTimeoutTask(() => {
      pendingTaskRef.current = null
      renderNow(pendingTextRef.current)
    }, Math.max(0, interval - elapsed))
  }, [text, renderSafetyPolicy, streaming, renderNow])

  React.useLayoutEffect(
    () => () => {
      pendingTaskRef.current?.cancel()
      pendingTaskRef.current = null
    },
    [],
  )

  const onClick = React.useCallback(
    (e: React.MouseEvent) => {
      if (!onOpenMermaid) return
      const target = e.target instanceof Element ? e.target : null
      if (!target || target.closest('[data-stop="1"]')) return
      const block = target.closest('.mermaid-block[data-mermaid="1"]')
      if (block instanceof HTMLElement) onOpenMermaid(block)
    },
    [onOpenMermaid],
  )

  return <div className={className} data-mid={messageId} ref={ref} onClick={onClick} />
}
