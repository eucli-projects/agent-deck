// 调度任务 JSON 源码导入/导出弹窗：与自由画布草稿双向同步，支持直接粘贴、导入 .json 文件或复制源码。

import * as React from 'react'
import { Box, Button, DialogContent, DialogTitle, IconButton, Stack, TextField, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import CodeOutlinedIcon from '@mui/icons-material/CodeOutlined'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined'
import type { WorkflowInput } from '../../scheduler/types'
import { DependableDialog } from '../components/DependableOverlay'
import { parseWorkflowInputJson } from './workflowGraph'

export type WorkflowJsonDialogProps = {
  open: boolean
  draft: WorkflowInput
  onClose: () => void
  onApply: (next: WorkflowInput) => void
  onCopyText: (text: string) => void
}

function WorkflowJsonBody(props: {
  draft: WorkflowInput
  onClose: () => void
  onApply: (next: WorkflowInput) => void
  onCopyText: (text: string) => void
}) {
  const { draft, onClose, onApply, onCopyText } = props
  const [text, setText] = React.useState(() => JSON.stringify(draft, null, 2))
  const [error, setError] = React.useState('')
  const fileRef = React.useRef<HTMLInputElement | null>(null)

  const handleImport = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    void file
      .text()
      .then((raw) => {
        setText(raw)
        setError('')
      })
      .catch((err) => {
        setError(`读取文件失败：${String((err as { message?: string })?.message || err)}`)
      })
  }

  const handleApply = () => {
    const parsed = parseWorkflowInputJson(text)
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    onApply(parsed.value)
    onClose()
  }

  return (
    <Box data-testid="workflow-json-dialog">
      <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={handleImport} />
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <CodeOutlinedIcon fontSize="small" />
          <Typography component="span" variant="h6" sx={{ fontWeight: 900, fontSize: 17 }}>
            工作流 JSON 源码
          </Typography>
        </Stack>
        <Stack direction="row" spacing={0.75} alignItems="center">
          <Button size="small" startIcon={<FileUploadOutlinedIcon fontSize="small" />} onClick={() => fileRef.current?.click()}>
            导入文件
          </Button>
          <Button size="small" startIcon={<ContentCopyIcon fontSize="small" />} onClick={() => onCopyText(text)}>
            复制源码
          </Button>
          <Button size="small" variant="contained" onClick={handleApply}>
            应用到画布
          </Button>
          <IconButton size="small" aria-label="关闭" onClick={onClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.25}>
          <TextField
            multiline
            minRows={18}
            maxRows={26}
            fullWidth
            value={text}
            onChange={(e) => setText(e.target.value)}
            slotProps={{
              input: { sx: { fontFamily: 'var(--deck-mono-font)', fontSize: 12.5, lineHeight: 1.5 } },
            }}
          />
          {error ? (
            <Typography role="alert" variant="caption" sx={{ color: 'var(--deck-danger)', fontWeight: 700 }}>
              {error}
            </Typography>
          ) : null}
        </Stack>
      </DialogContent>
    </Box>
  )
}

export function WorkflowJsonDialog(props: WorkflowJsonDialogProps) {
  const { open, draft, onClose, onApply, onCopyText } = props
  return (
    <DependableDialog open={open} onClose={onClose} fullWidth maxWidth="md">
      {open ? (
        <WorkflowJsonBody
          draft={draft}
          onClose={onClose}
          onApply={onApply}
          onCopyText={onCopyText}
        />
      ) : null}
    </DependableDialog>
  )
}
