import { Box, IconButton, Tooltip } from '@mui/material'
import CreateNewFolderRoundedIcon from '@mui/icons-material/CreateNewFolderRounded'
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess'
import { DeskSwitcher, type DeskSwitcherProps } from './DeskSwitcher'

export type DeskToolbarProps = DeskSwitcherProps & {
  hasExpandedGroups: boolean
  onCollapseAll: () => void
  onCreateGroup: () => void
}

export function DeskToolbar(props: DeskToolbarProps) {
  const { hasExpandedGroups, onCollapseAll, onCreateGroup, ...switcherProps } = props
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.25, flexShrink: 0 }}>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center' }}>
        <DeskSwitcher {...switcherProps} />
      </Box>
      <Tooltip title="收起全部">
        <span>
          <IconButton
            size="small"
            aria-label="收起全部"
            onClick={onCollapseAll}
            disabled={!hasExpandedGroups}
          >
            <UnfoldLessIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="新建分组">
        <IconButton size="small" aria-label="新建分组" onClick={onCreateGroup}>
          <CreateNewFolderRoundedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  )
}
