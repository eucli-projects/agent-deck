export const VIEWER_ZOOM_MIN = 0.2
export const IMAGE_VIEWER_ZOOM_MAX = 6
export const MERMAID_VIEWER_ZOOM_MAX = 10

export function clampNum(n: number, min: number, max: number): number {
  const x = Number(n)
  if (!Number.isFinite(x)) return min
  if (x < min) return min
  if (x > max) return max
  return x
}
