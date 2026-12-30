// 自由节点画布右键菜单（空白画布菜单 + 节点菜单）与左下角缩放/排布浮条。

import * as React from 'react'
import {
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  MenuItem,
  Paper,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import AutoAwesomeOutlinedIcon from '@mui/icons-material/AutoAwesomeOutlined'
import AutoFixHighOutlinedIcon from '@mui/icons-material/AutoFixHighOutlined'
import CenterFocusStrongOutlinedIcon from '@mui/icons-material/CenterFocusStrongOutlined'
import CodeOutlinedIcon from '@mui/icons-material/CodeOutlined'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import LinkOffOutlinedIcon from '@mui/icons-material/LinkOffOutlined'
import RemoveIcon from '@mui/icons-material/Remove'
import SmartToyOutlinedIcon from '@mui/icons-material/SmartToyOutlined'
import TerminalOutlinedIcon from '@mui/icons-material/TerminalOutlined'
import type { WorkflowInput, WorkflowNode } from '../../scheduler/types'
import { DependableMenu } from '../components/DependableOverlay'
import { ConfirmDialog } from '../dialogs/ConfirmDialog'
import type { NodePosition } from './canvasLayout'
import { WORKFLOW_PRESET_TEMPLATES } from './workflowGraph'

export type CanvasContextMenuState =
  | { kind: 'blank'; clientX: number; clientY: number; worldPos: NodePosition }
  | { kind: 'node'; clientX: number; clientY: number; nodeId: string }
  | null

export type WorkflowCanvasMenusProps = {
  menu: CanvasContextMenuState
  nodes: readonly WorkflowNode[]
  defaultPluginId: string
  onClose: () => void
  onAddNodeAt: (kind: 'agent' | 'program', pos: NodePosition) => void
  onAutoLayout: () => void
  onFitView: () => void
  onLoadTemplate: (input: WorkflowInput) => void
  onOpenJson: () => void
  onInspectNode: (nodeId: string) => void
  onDuplicateNode: (nodeId: string) => void
  onDisconnectNode: (nodeId: string) => void
  onDeleteNode: (nodeId: string) => void
}

export function WorkflowCanvasMenus(props: WorkflowCanvasMenusProps) {
  const {
    menu,
    nodes,
    defaultPluginId,
    onClose,
    onAddNodeAt,
    onAutoLayout,
    onFitView,
    onLoadTemplate,
    onOpenJson,
    onInspectNode,
    onDuplicateNode,
    onDisconnectNode,
    onDeleteNode,
  } = props

  const [pendingDelete, setPendingDelete] = React.useState<{ id: string; label: string } | null>(null)
  const anchorPosition = menu ? { top: menu.clientY, left: menu.clientX } : undefined

  const requestDeleteNode = (nodeId: string) => {
    const target = nodes.find((n) => n.id === nodeId)
    setPendingDelete({ id: nodeId, label: target?.name || nodeId })
    onClose()
  }

  return (
    <>
      <DependableMenu
      open={Boolean(menu)}
      onClose={onClose}
      anchorReference="anchorPosition"
      anchorPosition={anchorPosition}
      slotProps={{
        paper: {
          'data-testid': menu?.kind === 'node' ? 'node-context-menu' : 'canvas-context-menu',
          sx: {
            borderRadius: 2.5,
            minWidth: 210,
            bgcolor: 'var(--deck-surface)',
            boxShadow: 'var(--deck-card-shadow)',
          },
        } as Record<string, unknown>,
      }}
    >
      {menu?.kind === 'blank' ? (
        [
          <MenuItem
            key="add-agent"
            onClick={() => {
              onAddNodeAt('agent', menu.worldPos)
              onClose()
            }}
          >
            <ListItemIcon>
              <SmartToyOutlinedIcon fontSize="small" color="primary" />
            </ListItemIcon>
            <ListItemText primary="添加 Agent 节点" secondary="在此处创建智能体节点" />
          </MenuItem>,
          <MenuItem
            key="add-program"
            onClick={() => {
              onAddNodeAt('program', menu.worldPos)
              onClose()
            }}
          >
            <ListItemIcon>
              <TerminalOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary="添加纯程序节点" secondary="在此处创建脚本/命令节点" />
          </MenuItem>,
          <Divider key="div-1" sx={{ my: 0.5 }} />,
          <MenuItem
            key="auto-layout"
            onClick={() => {
              onAutoLayout()
              onClose()
            }}
          >
            <ListItemIcon>
              <AutoFixHighOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary="自动排列全部节点" />
          </MenuItem>,
          <MenuItem
            key="fit-view"
            onClick={() => {
              onFitView()
              onClose()
            }}
          >
            <ListItemIcon>
              <CenterFocusStrongOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary="居中适配画布" />
          </MenuItem>,
          <Divider key="div-2" sx={{ my: 0.5 }} />,
          ...WORKFLOW_PRESET_TEMPLATES.map((tpl) => (
            <MenuItem
              key={tpl.id}
              onClick={() => {
                onLoadTemplate(tpl.build(defaultPluginId))
                onClose()
              }}
            >
              <ListItemIcon>
                <AutoAwesomeOutlinedIcon fontSize="small" color="primary" />
              </ListItemIcon>
              <ListItemText primary={`模板：${tpl.label}`} />
            </MenuItem>
          )),
          <Divider key="div-3" sx={{ my: 0.5 }} />,
          <MenuItem
            key="open-json"
            onClick={() => {
              onOpenJson()
              onClose()
            }}
          >
            <ListItemIcon>
              <CodeOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary="查看 / 导入 JSON 源码" />
          </MenuItem>,
        ]
      ) : menu?.kind === 'node' ? (
        [
          <MenuItem
            key="edit-node"
            onClick={() => {
              onInspectNode(menu.nodeId)
              onClose()
            }}
          >
            <ListItemIcon>
              <EditOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary="编辑节点参数" />
          </MenuItem>,
          <MenuItem
            key="dup-node"
            onClick={() => {
              onDuplicateNode(menu.nodeId)
              onClose()
            }}
          >
            <ListItemIcon>
              <ContentCopyIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary="复制节点" />
          </MenuItem>,
          <MenuItem
            key="disconnect-node"
            onClick={() => {
              onDisconnectNode(menu.nodeId)
              onClose()
            }}
          >
            <ListItemIcon>
              <LinkOffOutlinedIcon fontSize="small" />
            </ListItemIcon>
            <ListItemText primary="断开该节点全部连线" />
          </MenuItem>,
          <Divider key="div-n" sx={{ my: 0.5 }} />,
          <MenuItem
            key="delete-node"
            onClick={() => requestDeleteNode(menu.nodeId)}
            sx={{ color: 'var(--deck-danger)' }}
          >
            <ListItemIcon>
              <DeleteOutlineIcon fontSize="small" color="error" />
            </ListItemIcon>
            <ListItemText primary="删除节点" />
          </MenuItem>,
        ]
      ) : null}
      </DependableMenu>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete ? `删除节点「${pendingDelete.label}」` : '删除节点'}
        description="删除后该节点及其关联的所有上下游连线会被移除（可通过顶部撤销按钮恢复）。"
        confirmLabel="确认删除"
        tone="error"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (!pendingDelete) return
          const targetId = pendingDelete.id
          setPendingDelete(null)
          onDeleteNode(targetId)
        }}
      />
    </>
  )
}

export function WorkflowCanvasZoomBar(props: {
  zoom: number
  onZoomIn: () => void
  onZoomOut: () => void
  onAutoLayout: () => void
  onFitView: () => void
}) {
  const { zoom, onZoomIn, onZoomOut, onAutoLayout, onFitView } = props
  return (
    <Paper
      elevation={0}
      onPointerDown={(e) => e.stopPropagation()}
      sx={{
        position: 'absolute',
        left: 14,
        bottom: 14,
        zIndex: 7,
        px: 0.75,
        py: 0.4,
        borderRadius: 999,
        bgcolor: 'var(--deck-surface)',
        boxShadow: 'var(--deck-card-shadow)',
      }}
    >
      <Stack direction="row" spacing={0.25} alignItems="center">
        <Tooltip title="缩小">
          <IconButton size="small" onClick={onZoomOut} aria-label="缩小画布">
            <RemoveIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Typography variant="caption" sx={{ fontWeight: 800, minWidth: 42, textAlign: 'center' }}>
          {Math.round(zoom * 100)}%
        </Typography>
        <Tooltip title="放大">
          <IconButton size="small" onClick={onZoomIn} aria-label="放大画布">
            <AddIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Divider orientation="vertical" flexItem sx={{ mx: 0.5, my: 0.5 }} />
        <Tooltip title="自动排列节点">
          <IconButton size="small" onClick={onAutoLayout} aria-label="自动排列节点">
            <AutoFixHighOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title="居中适配画布">
          <IconButton size="small" onClick={onFitView} aria-label="居中适配画布">
            <CenterFocusStrongOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Stack>
    </Paper>
  )
}
