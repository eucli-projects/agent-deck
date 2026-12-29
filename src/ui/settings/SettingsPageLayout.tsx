import * as React from 'react'
import { Box, Button, Paper, Stack, Typography } from '@mui/material'
import { CustomScrollArea } from '../components/CustomScrollArea'
import { SortHandleButton, SortModeButton } from '../components/SortControls'
import { SortableItem, SortableRoot, SortableSection, resolveSortMovePosition } from '../components/SortableDnd'
import { customScrollbarHiddenSx } from '../scroll/customScrollbars'

const SETTINGS_PAGE_GAP = 12
const SETTINGS_PAGE_VERTICAL_PADDING = 16
const SETTINGS_SIDEBAR_WIDTH = { xs: 148, sm: 192, md: 224 }

export type SettingsNavItem<T extends string = string> = {
  value: T
  label: string
  icon?: React.ReactNode
  badge?: React.ReactNode
}

export type SettingsPanelEntry<T extends string = string> = {
  value: T
  content: React.ReactNode
}

function moveNavId<T extends string>(
  items: readonly T[],
  activeId: string,
  overId: string,
  position: 'before' | 'after',
): T[] {
  const fromIndex = items.findIndex((item) => item === activeId)
  const targetIndex = items.findIndex((item) => item === overId)
  if (fromIndex < 0 || targetIndex < 0 || fromIndex === targetIndex) return [...items]
  const next = items.slice()
  const [moved] = next.splice(fromIndex, 1)
  if (!moved) return [...items]
  const nextTarget = next.findIndex((item) => item === overId)
  if (nextTarget < 0) return [...items]
  next.splice(position === 'after' ? nextTarget + 1 : nextTarget, 0, moved)
  return next
}

export function orderSettingsNavItems<T extends string>(
  items: readonly SettingsNavItem<T>[],
  order?: readonly T[],
): SettingsNavItem<T>[] {
  if (!order || !order.length) return [...items]
  const map = new Map<T, SettingsNavItem<T>>()
  for (const item of items) map.set(item.value, item)
  const ordered: SettingsNavItem<T>[] = []
  const seen = new Set<T>()
  for (const value of order) {
    const found = map.get(value)
    if (found && !seen.has(value)) {
      ordered.push(found)
      seen.add(value)
    }
  }
  for (const item of items) {
    if (!seen.has(item.value)) ordered.push(item)
  }
  return ordered
}

function SettingsNavigationSidebar<T extends string>(props: {
  title: string
  value: T
  items: readonly SettingsNavItem<T>[]
  sortable: boolean
  onChange: (value: T) => void
  onReorder?: (order: T[]) => void
}) {
  const { title, value, items, sortable, onChange, onReorder } = props
  const [sortMode, setSortMode] = React.useState(false)
  const itemIds = React.useMemo(() => items.map((item) => item.value), [items])

  const handleMove = React.useCallback(
    (activeId: string, overId: string) => {
      if (!onReorder) return
      const position = resolveSortMovePosition(itemIds, activeId, overId)
      if (!position) return
      onReorder(moveNavId(itemIds, activeId, overId, position))
    },
    [itemIds, onReorder],
  )

  return (
    <Paper
      component="nav"
      aria-label={title}
      elevation={0}
      sx={{
        width: SETTINGS_SIDEBAR_WIDTH,
        height: '100%',
        flexShrink: 0,
        overflow: 'hidden',
        p: 1,
        borderRadius: 3,
        color: 'var(--deck-text)',
        bgcolor: 'var(--deck-surface)',
        backgroundImage: 'none',
        boxShadow: 'var(--deck-shadow-soft)',
      }}
    >
      <Stack spacing={0.75} sx={{ height: '100%', minHeight: 0 }}>
        <Stack direction="row" spacing={0.5} alignItems="center" sx={{ px: 0.75 }}>
          <Typography variant="body2" sx={{ fontWeight: 900, whiteSpace: 'nowrap', flex: 1 }}>
            {title}
          </Typography>
          {sortable && onReorder ? (
            <SortModeButton
              iconOnly
              enabled={sortMode}
              onClick={() => setSortMode((current) => !current)}
              disabled={items.length <= 1}
              idleLabel="进入拖拽排序"
              activeLabel="完成拖拽排序"
            />
          ) : null}
        </Stack>

        <Box sx={{ minHeight: 0, flex: 1, overflowY: 'auto', overflowX: 'hidden', ...customScrollbarHiddenSx }}>
          <SortableRoot onMove={handleMove}>
            <SortableSection items={itemIds}>
              <Stack spacing={0.5}>
                {items.map((item) => {
                  const active = value === item.value
                  return (
                    <SortableItem key={item.value} id={item.value} disabled={!sortable || !sortMode}>
                      {({ setNodeRef, setHandleRef, handleProps, isDragging, style }) => (
                        <Box
                          ref={setNodeRef}
                          style={style}
                          sx={{ display: 'flex', alignItems: 'center', gap: 0.25, opacity: isDragging ? 0.5 : 1 }}
                        >
                          <SortHandleButton
                            enabled={sortable && sortMode}
                            label={`拖拽排序 ${item.label}`}
                            handleRef={setHandleRef}
                            handleProps={handleProps}
                            isDragging={isDragging}
                            sx={{ ml: -0.5 }}
                          />
                          <Button
                            size="small"
                            variant={active ? 'contained' : 'text'}
                            startIcon={item.icon}
                            aria-current={active ? 'page' : undefined}
                            data-settings-nav={item.value}
                            onClick={() => onChange(item.value)}
                            sx={{
                              justifyContent: 'flex-start',
                              minWidth: 0,
                              flex: 1,
                              px: 1,
                              borderRadius: 1.5,
                              whiteSpace: 'nowrap',
                              textTransform: 'none',
                              fontWeight: active ? 800 : 600,
                              boxShadow: 'none',
                            }}
                          >
                            <Box component="span" sx={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {item.label}
                            </Box>
                            {item.badge}
                          </Button>
                        </Box>
                      )}
                    </SortableItem>
                  )
                })}
              </Stack>
            </SortableSection>
          </SortableRoot>
        </Box>
      </Stack>
    </Paper>
  )
}

export type SettingsPageLayoutProps<T extends string = string> = {
  value: T
  items: readonly SettingsNavItem<T>[]
  panels: readonly SettingsPanelEntry<T>[]
  onChange: (value: T) => void
  navTitle?: string
  navOrder?: readonly T[]
  onNavOrderChange?: (order: T[]) => void
  topbarHeight?: number
  transparentBackground?: boolean
}

// 泛型化设置页壳：左侧可拖拽排序导航 + 右侧全量常驻滚动面板（切换只隐藏不卸载，保住草稿与滚位）。
export function SettingsPageLayout<T extends string = string>(props: SettingsPageLayoutProps<T>) {
  const {
    value,
    items,
    panels,
    onChange,
    navTitle = '设置分区',
    navOrder,
    onNavOrderChange,
    topbarHeight = 40,
    transparentBackground = false,
  } = props

  const orderedItems = React.useMemo(() => orderSettingsNavItems(items, navOrder), [items, navOrder])

  return (
    <Box
      data-area="settings-layout"
      sx={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        height: '100%',
        overflow: 'hidden',
        px: 2,
        pt: `calc(${topbarHeight}px + ${SETTINGS_PAGE_VERTICAL_PADDING}px)`,
        pb: 2,
        bgcolor: transparentBackground ? 'transparent' : 'var(--deck-canvas)',
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'stretch',
          gap: `${SETTINGS_PAGE_GAP}px`,
          minWidth: 0,
          height: '100%',
        }}
      >
        <SettingsNavigationSidebar
          title={navTitle}
          value={value}
          items={orderedItems}
          sortable={Boolean(onNavOrderChange)}
          onChange={onChange}
          onReorder={onNavOrderChange}
        />

        <Box sx={{ position: 'relative', flex: 1, minWidth: 0, minHeight: 0 }}>
          {panels.map((panel) => {
            const active = panel.value === value
            return (
              <Box
                key={panel.value}
                data-settings-panel={panel.value}
                data-settings-panel-active={active ? 'true' : 'false'}
                aria-hidden={active ? undefined : true}
                sx={{
                  position: 'absolute',
                  inset: 0,
                  // 激活面板使用 inherit，避免外层设置页整体隐藏时子面板穿透显形。
                  visibility: active ? 'inherit' : 'hidden',
                  pointerEvents: active ? 'auto' : 'none',
                  zIndex: active ? 1 : 0,
                }}
              >
                <CustomScrollArea
                  axis="y"
                  hostSx={{ height: '100%', minHeight: 0 }}
                  scrollSx={{ height: '100%' }}
                  contentSx={{ minHeight: '100%' }}
                >
                  {panel.content}
                </CustomScrollArea>
              </Box>
            )
          })}
        </Box>
      </Box>
    </Box>
  )
}
