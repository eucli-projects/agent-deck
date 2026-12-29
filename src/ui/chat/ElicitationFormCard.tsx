import * as React from 'react'
import {
  Box,
  Button,
  Checkbox,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormHelperText,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import QuizOutlinedIcon from '@mui/icons-material/QuizOutlined'
import type {
  ElicitationAnswerValue,
  ElicitationField,
  ElicitationRequestStatus,
  ElicitationRequestView,
} from './types'

type DraftFieldValue = string | boolean | string[] | undefined

type DraftSnapshot = {
  requestId: string
  values: Record<string, DraftFieldValue>
  errors: Record<string, string>
}

const STATUS_META: Record<ElicitationRequestStatus, { label: string; fg: string }> = {
  pending: { label: '等待填写', fg: 'var(--deck-accent)' },
  submitted: { label: '已提交', fg: 'var(--deck-success)' },
  cancelled: { label: '已取消', fg: 'var(--deck-text-muted)' },
  expired: { label: '已过期', fg: 'var(--deck-text-muted)' },
}

function initialDraftValue(field: ElicitationField): DraftFieldValue {
  const fallback = field.defaultValue
  if (field.kind === 'boolean') {
    return typeof fallback === 'boolean' ? fallback : undefined
  }
  if (field.kind === 'multi_select') {
    return Array.isArray(fallback) ? fallback.map(String) : []
  }
  if (field.kind === 'number') {
    return typeof fallback === 'number' && Number.isFinite(fallback) ? String(fallback) : ''
  }
  return typeof fallback === 'string' ? fallback : ''
}

function buildInitialDraftValues(fields: readonly ElicitationField[]): Record<string, DraftFieldValue> {
  const out: Record<string, DraftFieldValue> = {}
  for (const field of fields) {
    out[field.id] = initialDraftValue(field)
  }
  return out
}

function validateNumberField(
  field: ElicitationField,
  raw: DraftFieldValue,
): { error?: string; value?: number } {
  const text = typeof raw === 'string' ? raw.trim() : ''
  if (!text) {
    return field.required ? { error: `请填写「${field.label}」` } : {}
  }
  const num = Number(text)
  if (!Number.isFinite(num)) {
    return { error: `「${field.label}」需要填写有效数字` }
  }
  return { value: num }
}

function validateSingleField(
  field: ElicitationField,
  raw: DraftFieldValue,
): { error?: string; value?: ElicitationAnswerValue } {
  if (field.kind === 'number') return validateNumberField(field, raw)

  if (field.kind === 'boolean') {
    if (typeof raw === 'boolean') return { value: raw }
    if (field.required) return { error: `请确认「${field.label}」` }
    return { value: false }
  }

  if (field.kind === 'multi_select') {
    const selected = Array.isArray(raw) ? raw.filter(Boolean) : []
    if (field.required && !selected.length) return { error: `请至少为「${field.label}」选择一项` }
    return { value: selected }
  }

  const text = typeof raw === 'string' ? raw.trim() : ''
  if (field.required && !text) {
    return { error: field.kind === 'select' ? `请选择「${field.label}」` : `请填写「${field.label}」` }
  }
  return text ? { value: text } : {}
}

function validateAllFields(
  fields: readonly ElicitationField[],
  values: Record<string, DraftFieldValue>,
): { errors: Record<string, string>; answers: Record<string, ElicitationAnswerValue> } {
  const errors: Record<string, string> = {}
  const answers: Record<string, ElicitationAnswerValue> = {}
  for (const field of fields) {
    const result = validateSingleField(field, values[field.id])
    if (result.error) {
      errors[field.id] = result.error
    } else if (result.value !== undefined) {
      answers[field.id] = result.value
    }
  }
  return { errors, answers }
}

function formatSummaryAnswer(field: ElicitationField, value: ElicitationAnswerValue | undefined): string {
  if (value === undefined) return '（未填）'
  if (typeof value === 'boolean') return value ? '是' : '否'
  if (Array.isArray(value)) {
    const labelMap = new Map((field.options || []).map((opt) => [opt.value, opt.label]))
    return value.length ? value.map((item) => labelMap.get(item) || item).join('、') : '（未选）'
  }
  if (field.kind === 'select') {
    const found = (field.options || []).find((opt) => opt.value === String(value))
    return found ? found.label : String(value)
  }
  return String(value)
}

function ElicitationMultiSelectControl(props: {
  field: ElicitationField
  selected: readonly string[]
  error?: string
  disabled: boolean
  onChange: (next: string[]) => void
}) {
  const { field, selected, error, disabled, onChange } = props
  const options = field.options || []
  const selectedSet = new Set(selected)

  const toggleOption = (optionValue: string, checked: boolean) => {
    if (checked) {
      onChange(selectedSet.has(optionValue) ? [...selected] : [...selected, optionValue])
      return
    }
    onChange(selected.filter((item) => item !== optionValue))
  }

  return (
    <Box
      data-elicitation-field={field.id}
      sx={{ p: 1.15, borderRadius: 2, bgcolor: 'var(--deck-surface-muted)' }}
    >
      <Typography variant="body2" sx={{ fontWeight: 800, color: 'var(--deck-text)' }}>
        {field.label}
        {field.required ? ' *' : ''}
      </Typography>
      {field.description ? (
        <Typography variant="caption" sx={{ display: 'block', color: 'var(--deck-text-muted)', mb: 0.5 }}>
          {field.description}
        </Typography>
      ) : null}
      <FormGroup row sx={{ gap: 0.5, mt: 0.25 }}>
        {options.map((option) => (
          <FormControlLabel
            key={option.value}
            disabled={disabled}
            control={
              <Checkbox
                size="small"
                checked={selectedSet.has(option.value)}
                onChange={(event) => toggleOption(option.value, event.target.checked)}
                slotProps={{ input: { 'aria-label': `${field.label} ${option.label}` } }}
              />
            }
            label={option.label}
          />
        ))}
      </FormGroup>
      {error ? <FormHelperText error>{error}</FormHelperText> : null}
    </Box>
  )
}

function ElicitationBooleanControl(props: {
  field: ElicitationField
  labelText: string
  value: DraftFieldValue
  error?: string
  disabled: boolean
  onChange: (next: boolean) => void
}) {
  const { field, labelText, value, error, disabled, onChange } = props
  const checked = value === true
  const statusText = typeof value === 'boolean' ? (checked ? '是' : '否') : '未确认'
  return (
    <Box
      data-elicitation-field={field.id}
      sx={{ px: 1.15, py: 0.85, borderRadius: 2, bgcolor: 'var(--deck-surface-muted)' }}
    >
      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography variant="body2" sx={{ fontWeight: 800, color: 'var(--deck-text)' }}>
            {labelText}
          </Typography>
          {field.description ? (
            <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
              {field.description}
            </Typography>
          ) : null}
        </Box>
        <FormControlLabel
          sx={{ mr: 0 }}
          control={
            <Switch
              size="small"
              checked={checked}
              disabled={disabled}
              onChange={(event) => onChange(event.target.checked)}
              slotProps={{ input: { 'aria-label': field.label } }}
            />
          }
          label={statusText}
        />
      </Stack>
      {error ? <FormHelperText error>{error}</FormHelperText> : null}
    </Box>
  )
}

function ElicitationSelectControl(props: {
  field: ElicitationField
  labelText: string
  value: DraftFieldValue
  error?: string
  disabled: boolean
  onChange: (next: string) => void
}) {
  const { field, labelText, value, error, disabled, onChange } = props
  const labelId = `elicitation-select-${field.id}`
  const strValue = typeof value === 'string' ? value : ''
  return (
    <FormControl
      size="small"
      fullWidth
      error={Boolean(error)}
      disabled={disabled}
      data-elicitation-field={field.id}
    >
      <InputLabel id={labelId}>{labelText}</InputLabel>
      <Select
        labelId={labelId}
        label={labelText}
        value={strValue}
        onChange={(event) => onChange(String(event.target.value))}
        inputProps={{ 'aria-label': field.label }}
      >
        <MenuItem value="">
          <em>请选择</em>
        </MenuItem>
        {(field.options || []).map((option) => (
          <MenuItem key={option.value} value={option.value}>
            {option.label}
          </MenuItem>
        ))}
      </Select>
      {error || field.description ? <FormHelperText>{error || field.description}</FormHelperText> : null}
    </FormControl>
  )
}

function ElicitationFieldControl(props: {
  field: ElicitationField
  value: DraftFieldValue
  error?: string
  disabled: boolean
  onChange: (next: DraftFieldValue) => void
}) {
  const { field, value, error, disabled, onChange } = props
  const labelText = `${field.label}${field.required ? ' *' : ''}`

  if (field.kind === 'boolean') {
    return (
      <ElicitationBooleanControl
        field={field}
        labelText={labelText}
        value={value}
        error={error}
        disabled={disabled}
        onChange={onChange}
      />
    )
  }

  if (field.kind === 'multi_select') {
    return (
      <ElicitationMultiSelectControl
        field={field}
        selected={Array.isArray(value) ? value : []}
        error={error}
        disabled={disabled}
        onChange={onChange}
      />
    )
  }

  if (field.kind === 'select') {
    return (
      <ElicitationSelectControl
        field={field}
        labelText={labelText}
        value={value}
        error={error}
        disabled={disabled}
        onChange={onChange}
      />
    )
  }

  return (
    <TextField
      size="small"
      fullWidth
      data-elicitation-field={field.id}
      label={labelText}
      type={field.kind === 'number' ? 'number' : 'text'}
      value={typeof value === 'string' ? value : ''}
      placeholder={field.placeholder}
      disabled={disabled}
      error={Boolean(error)}
      helperText={error || field.description}
      inputProps={{ 'aria-label': field.label }}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

export type ElicitationFormCardProps = {
  request: ElicitationRequestView
  disabled?: boolean
  submitting?: boolean
  onSubmit?: (requestId: string, answers: Record<string, ElicitationAnswerValue>) => void | Promise<void>
  onCancel?: (requestId: string) => void | Promise<void>
}

// 结构化表单提问卡片：支持 text / select / multi_select / boolean / number 五类字段与必填校验，零 useEffect。
export function ElicitationFormCard(props: ElicitationFormCardProps) {
  const { request, disabled = false, submitting = false, onSubmit, onCancel } = props
  const [draft, setDraft] = React.useState<DraftSnapshot>(() => ({
    requestId: request.requestId,
    values: buildInitialDraftValues(request.fields),
    errors: {},
  }))

  const isCurrent = draft.requestId === request.requestId
  const values = isCurrent ? draft.values : buildInitialDraftValues(request.fields)
  const errors = isCurrent ? draft.errors : {}

  const pending = request.status === 'pending'
  const statusMeta = STATUS_META[request.status] || STATUS_META.pending
  const interactiveDisabled = disabled || submitting || !pending

  const updateFieldValue = (fieldId: string, nextValue: DraftFieldValue) => {
    setDraft((prev) => {
      const baseValues = prev.requestId === request.requestId ? prev.values : buildInitialDraftValues(request.fields)
      const baseErrors = prev.requestId === request.requestId ? prev.errors : {}
      const nextErrors = { ...baseErrors }
      delete nextErrors[fieldId]
      return {
        requestId: request.requestId,
        values: { ...baseValues, [fieldId]: nextValue },
        errors: nextErrors,
      }
    })
  }

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (interactiveDisabled || !onSubmit) return
    const result = validateAllFields(request.fields, values)
    if (Object.keys(result.errors).length > 0) {
      setDraft({ requestId: request.requestId, values, errors: result.errors })
      return
    }
    setDraft({ requestId: request.requestId, values, errors: {} })
    void Promise.resolve(onSubmit(request.requestId, result.answers))
  }

  const handleCancel = () => {
    if (interactiveDisabled || !onCancel) return
    void Promise.resolve(onCancel(request.requestId))
  }

  return (
    <Paper
      elevation={0}
      component="form"
      noValidate
      onSubmit={handleSubmit}
      data-elicitation-request-id={request.requestId}
      data-elicitation-status={request.status}
      sx={{
        p: 1.5,
        borderRadius: 3,
        bgcolor: pending ? 'var(--deck-surface)' : 'var(--deck-surface-muted)',
        boxShadow: 'var(--deck-shadow-soft)',
      }}
    >
      <Stack spacing={1.25}>
        <Stack direction="row" spacing={1.1} alignItems="center" sx={{ minWidth: 0 }}>
          <Box
            aria-hidden="true"
            sx={{
              width: 34,
              height: 34,
              flexShrink: 0,
              borderRadius: 2,
              display: 'grid',
              placeItems: 'center',
              bgcolor: 'var(--deck-accent-soft)',
              color: 'var(--deck-accent)',
            }}
          >
            <QuizOutlinedIcon fontSize="small" />
          </Box>
          <Stack spacing={0.2} sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 900, color: 'var(--deck-text)' }}>
              {request.title}
            </Typography>
            {request.description ? (
              <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
                {request.description}
              </Typography>
            ) : null}
          </Stack>
          <Box
            component="span"
            data-testid="elicitation-status-pill"
            sx={{
              px: 1,
              py: 0.35,
              borderRadius: 999,
              fontSize: 12,
              fontWeight: 800,
              bgcolor: 'var(--deck-surface-muted)',
              color: statusMeta.fg,
              flexShrink: 0,
            }}
          >
            {statusMeta.label}
          </Box>
        </Stack>

        {pending ? (
          <Stack spacing={1.1}>
            {request.fields.map((field) => (
              <ElicitationFieldControl
                key={field.id}
                field={field}
                value={values[field.id]}
                error={errors[field.id]}
                disabled={interactiveDisabled}
                onChange={(nextValue) => updateFieldValue(field.id, nextValue)}
              />
            ))}
          </Stack>
        ) : (
          <Stack spacing={0.5} sx={{ p: 1.1, borderRadius: 2, bgcolor: 'var(--deck-surface)' }}>
            {request.fields.map((field) => (
              <Stack key={field.id} direction="row" spacing={1} alignItems="baseline">
                <Typography variant="caption" sx={{ fontWeight: 800, color: 'var(--deck-text-muted)', minWidth: 96 }}>
                  {field.label}
                </Typography>
                <Typography variant="caption" sx={{ color: 'var(--deck-text)', overflowWrap: 'anywhere' }}>
                  {formatSummaryAnswer(field, request.submittedAnswers?.[field.id])}
                </Typography>
              </Stack>
            ))}
          </Stack>
        )}

        {pending ? (
          <Stack direction="row" spacing={1} justifyContent="flex-end">
            {onCancel ? (
              <Button
                type="button"
                size="small"
                variant="text"
                disabled={interactiveDisabled}
                onClick={handleCancel}
                sx={{ borderRadius: 2, color: 'var(--deck-text-muted)' }}
              >
                取消
              </Button>
            ) : null}
            <Button
              type="submit"
              size="small"
              variant="contained"
              disabled={interactiveDisabled || !onSubmit}
              sx={{ borderRadius: 2, fontWeight: 800, boxShadow: 'none' }}
            >
              {submitting ? '提交中…' : '提交'}
            </Button>
          </Stack>
        ) : null}
      </Stack>
    </Paper>
  )
}
