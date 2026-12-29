export type RenderGlobals = {
  marked: any
  katex: any
  DOMPurify: any
}

export async function installRenderGlobals(): Promise<RenderGlobals> {
  const w = globalThis as any
  const markedMod: any = await import('marked')
  const dompurifyMod: any = await import('dompurify')
  const katexMod: any = await import('katex')

  const marked = markedMod.marked || markedMod.default
  const katex = katexMod.default
  const dompurifyFactory = dompurifyMod.default
  const DOMPurify = typeof dompurifyFactory === 'function' ? dompurifyFactory(w) : dompurifyFactory

  w.marked = marked
  w.katex = katex
  w.DOMPurify = DOMPurify
  return { marked, katex, DOMPurify }
}
