import type { RenderSafetyPolicy } from './types'

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch)
}

export function createRenderUid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`
}

export function normalizeRenderSafetyPolicy(value: unknown): RenderSafetyPolicy {
  if (value === 'unsafe') return 'unsafe'
  if (value === 'baseline') return 'baseline'
  return 'original'
}
