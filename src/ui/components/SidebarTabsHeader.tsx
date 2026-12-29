import * as React from 'react'
import { Box, Tab, Tabs } from '@mui/material'
import ChatBubbleOutlineRoundedIcon from '@mui/icons-material/ChatBubbleOutlineRounded'
import DesktopWindowsOutlinedIcon from '@mui/icons-material/DesktopWindowsOutlined'
import ExtensionOutlinedIcon from '@mui/icons-material/ExtensionOutlined'
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded'
import RadioButtonUncheckedRoundedIcon from '@mui/icons-material/RadioButtonUncheckedRounded'
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined'
import StarBorderRoundedIcon from '@mui/icons-material/StarBorderRounded'
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined'
import { normalizeSidebarTabsVariant, type SidebarTabsVariant } from './sidebarTabs'
import {
  resolveTabSx,
  resolveTabsListSx,
  resolveThumbSx,
  tabsVariantUsesIcon,
  tabsVariantUsesLabelLayer,
  tabsVariantUsesThumb,
} from './sidebarTabsSx'

export type SidebarTabItem<T extends string> = {
  value: T
  label: string
  icon?: React.ElementType
}

export type SidebarTabsHeaderProps<T extends string> = {
  ariaLabel: string
  tabs: readonly SidebarTabItem<T>[]
  value: T
  onChange: (value: T) => void
  leading?: React.ReactNode
  variant?: SidebarTabsVariant
}

const HEADER_SX = {
  display: 'flex',
  alignItems: 'center',
  flexShrink: 0,
}

function iconForTab<T extends string>(item: SidebarTabItem<T>): React.ElementType {
  if (item.icon) return item.icon
  const text = String(item.label || '')
  if (text.includes('历史')) return HistoryRoundedIcon
  if (text.includes('桌面')) return DesktopWindowsOutlinedIcon
  if (text.includes('会话')) return ChatBubbleOutlineRoundedIcon
  if (text.includes('智能体') || text.includes('Agent')) return SmartToyOutlinedIcon
  if (text.includes('审批')) return VerifiedUserOutlinedIcon
  if (text.includes('插件')) return ExtensionOutlinedIcon
  if (text.includes('收藏')) return StarBorderRoundedIcon
  return RadioButtonUncheckedRoundedIcon
}

export function SidebarTabsHeader<T extends string>(props: SidebarTabsHeaderProps<T>) {
  const { ariaLabel, tabs, value, onChange, leading } = props
  const variant = normalizeSidebarTabsVariant(props.variant)
  const buttonRefs = React.useRef<Array<HTMLElement | null>>([])
  const listRef = React.useRef<HTMLDivElement | null>(null)
  const usesThumb = tabsVariantUsesThumb(variant)
  const usesIcon = tabsVariantUsesIcon(variant)
  const usesLabelLayer = tabsVariantUsesLabelLayer(variant)
  const [thumb, setThumb] = React.useState({ left: 0, width: 0 })

  const measure = React.useCallback(() => {
    if (!usesThumb) return
    const list = listRef.current
    if (!list) return
    const index = tabs.findIndex((item) => item.value === value)
    const node = buttonRefs.current[index]
    if (!node) return
    const padLeft = parseFloat(getComputedStyle(list).paddingLeft || '0') || 0
    setThumb({ left: node.offsetLeft - padLeft, width: node.offsetWidth })
  }, [tabs, usesThumb, value])

  React.useLayoutEffect(() => {
    measure()
    if (!usesThumb) return
    const list = listRef.current
    if (!list || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => measure())
    observer.observe(list)
    return () => observer.disconnect()
  }, [measure, usesThumb])

  const handleKeyDown = (event: React.KeyboardEvent, index: number) => {
    const key = event.key
    if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return
    event.preventDefault()
    const count = tabs.length
    if (!count) return
    let next = index
    if (key === 'ArrowLeft') next = (index - 1 + count) % count
    else if (key === 'ArrowRight') next = (index + 1) % count
    else if (key === 'Home') next = 0
    else next = count - 1
    onChange(tabs[next].value)
    buttonRefs.current[next]?.focus()
  }

  if (variant === 'mui') {
    return (
      <Box sx={HEADER_SX}>
        {leading}
        <Tabs
          value={value}
          onChange={(_event, next: T) => onChange(next)}
          variant="fullWidth"
          aria-label={ariaLabel}
          sx={{ minHeight: 34, flex: 1, minWidth: 0 }}
        >
          {tabs.map((item) => (
            <Tab
              key={item.value}
              value={item.value}
              label={item.label}
              sx={{ minWidth: 0, minHeight: 34, px: 0.5, fontSize: 12, fontWeight: 900 }}
            />
          ))}
        </Tabs>
      </Box>
    )
  }

  return (
    <Box sx={HEADER_SX}>
      {leading}

      <Box ref={listRef} role="tablist" aria-label={ariaLabel} sx={resolveTabsListSx(variant)}>
        {usesThumb ? (
          <Box
            aria-hidden="true"
            sx={{
              ...(resolveThumbSx(variant) as Record<string, unknown>),
              width: `${thumb.width}px`,
              transform: `translateX(${thumb.left}px)`,
            }}
          />
        ) : null}

        {tabs.map((item, index) => {
          const selected = item.value === value
          const Icon = usesIcon ? iconForTab(item) : null
          const label = usesLabelLayer ? (
            <Box component="span" sx={{ position: 'relative', zIndex: 1 }}>
              {item.label}
            </Box>
          ) : (
            item.label
          )
          return (
            <Box
              key={item.value}
              ref={(node: HTMLElement | null) => {
                buttonRefs.current[index] = node
              }}
              component="button"
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(item.value)}
              onKeyDown={(event: React.KeyboardEvent) => handleKeyDown(event, index)}
              sx={resolveTabSx(variant, selected)}
            >
              {Icon ? <Icon sx={{ fontSize: 13 }} /> : null}
              {label}
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}
