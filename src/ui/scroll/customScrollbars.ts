export const DECK_SCROLL_THUMB_ATTR = 'data-deck-scroll-thumb'

export const customScrollbarHiddenSx = {
  scrollbarWidth: 'none',
  msOverflowStyle: 'none',
  '&::-webkit-scrollbar': { display: 'none', width: 0, height: 0 },
} as const

export const customScrollbarRevealSx = {
  [`&:hover [${DECK_SCROLL_THUMB_ATTR}="1"]`]: { opacity: 1 },
} as const
