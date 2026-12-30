import * as React from 'react'
import {
  Box,
  Button,
  FormControl,
  FormControlLabel,
  IconButton,
  InputAdornment,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline'
import VisibilityIcon from '@mui/icons-material/Visibility'
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff'
import {
  arrayItemSeed,
  buildArrayItemFields,
  buildConfigFields,
  buildObjectChildFields,
  isBlankConfigValue,
  isPlainRecord,
  plainObject,
  type ConfigField,
  type ConfigOption,
} from './configFieldModel'
import { SettingsListItem, SettingsSection } from './SettingsSurfaces'

export type ConfigFieldsFormProps = {
  schema?: Record<string, unknown>
  defaultConfig?: Record<string, unknown>
  draftConfig?: Record<string, unknown>
  emptyText?: string
  disabled?: boolean
  onSetValue: (path: string[], value: unknown) => void
  onRemoveValue: (path: string[]) => void
}

function configDisplayValue(field: ConfigField, value: unknown): string {
  const text = String(value ?? '')
  const option = field.enumOptions.find((item) => item.value === text)
  return option?.label || text
}

function configFieldHelper(field: ConfigField, hasValue: boolean): string {
  const parts: string[] = []
  if (field.description) parts.push(field.description)
  if (!hasValue && field.defaultValue != null && field.type !== 'object' && field.type !== 'array') {
    parts.push(`当前使用默认值：${configDisplayValue(field, field.defaultValue) || '（空）'}`)
  }
  return parts.join(' ')
}

function configSelectOptions(field: ConfigField, displayValue: unknown): ConfigOption[] {
  const labels = new Map(field.enumOptions.map((option) => [option.value, option.label]))
  const seen = new Set<string>()
  const out: ConfigOption[] = []
  const candidates = [
    ...(displayValue == null || displayValue === '' ? [] : [String(displayValue)]),
    ...field.enumOptions.map((option) => option.value),
  ]
  for (const raw of candidates) {
    const key = raw.trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push({ value: key, label: labels.get(key) || key })
  }
  return out
}

function numberFromInput(value: string): number | '' {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : ''
}

function arrayFromLines(value: string): string[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

function jsonText(value: unknown): string {
  if (value === undefined) return ''
  try {
    return JSON.stringify(value, null, 2) ?? ''
  } catch {
    return ''
  }
}

function parseJsonText(text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const trimmed = text.trim()
  if (!trimmed) return { ok: false, error: '请输入 JSON 内容；如需清空请点击「恢复默认」。' }
  try {
    return { ok: true, value: JSON.parse(trimmed) as unknown }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    return { ok: false, error: `JSON 解析失败：${msg}` }
  }
}

const SECRET_FIELD_KEY_PATTERN = /(?:apikey|api_key|token|secret|password)$/i

function isSecretConfigFieldKey(key: string): boolean {
  return SECRET_FIELD_KEY_PATTERN.test(key.trim())
}

type FieldControlSharedProps = {
  field: ConfigField
  disabled: boolean
  revealedPaths: Readonly<Record<string, boolean>>
  onToggleSecretPath: (pathKey: string) => void
  onSetValue: (path: string[], value: unknown) => void
  onRemoveValue: (path: string[]) => void
}

// 零 useEffect 的 JSON 原文编辑框：以外部序列化基线比对区分本地编辑与外部刷新。
function ConfigJsonField(props: {
  field: ConfigField
  hasValue: boolean
  helper: string
  disabled: boolean
  onSetValue: (path: string[], value: unknown) => void
  onRemoveValue?: (path: string[]) => void
}) {
  const { field, hasValue, helper, disabled, onSetValue, onRemoveValue } = props
  const canonical = jsonText(field.currentValue)
  const [localDraft, setLocalDraft] = React.useState<{ base: string; text: string; error: string } | null>(null)

  const activeDraft = localDraft && localDraft.base === canonical ? localDraft : null
  const displayText = activeDraft ? activeDraft.text : canonical
  const errorText = activeDraft ? activeDraft.error : ''

  const handleChange = (next: string) => {
    const parsed = parseJsonText(next)
    if (!parsed.ok) {
      setLocalDraft({ base: canonical, text: next, error: parsed.error })
      return
    }
    const nextCanonical = jsonText(parsed.value)
    setLocalDraft({ base: nextCanonical, text: next, error: '' })
    onSetValue(field.path, parsed.value)
  }

  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'flex-start' }}>
      <TextField
        size="small"
        label={`${field.label}${field.required ? ' *' : ''}`}
        value={displayText}
        disabled={disabled}
        onChange={(event) => handleChange(event.target.value)}
        helperText={errorText || (helper ? `${helper}（JSON 原文编辑）` : 'JSON 原文编辑')}
        error={Boolean(errorText)}
        fullWidth
        multiline
        minRows={3}
        slotProps={{ input: { sx: { fontFamily: 'monospace', fontSize: 13 } } }}
      />
      {onRemoveValue ? (
        <Button size="small" onClick={() => onRemoveValue(field.path)} disabled={disabled || !hasValue} sx={{ mt: { sm: 0.5 } }}>
          恢复默认
        </Button>
      ) : null}
    </Stack>
  )
}

function ConfigObjectField(props: FieldControlSharedProps & { hasValue: boolean; helper: string }) {
  const { field, hasValue, helper, disabled, revealedPaths, onToggleSecretPath, onSetValue, onRemoveValue } = props
  const childFields = buildObjectChildFields(field.schema, field.currentValue, field.path, field.defaultValue)

  return (
    <SettingsSection tone={hasValue ? 'default' : 'muted'}>
      <Stack spacing={1.25}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography sx={{ fontWeight: 900 }}>
              {field.label}
              {field.required ? ' *' : ''}
            </Typography>
            {helper ? (
              <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
                {helper}
              </Typography>
            ) : null}
          </Box>
          <Button size="small" onClick={() => onRemoveValue(field.path)} disabled={disabled || !hasValue}>
            恢复默认
          </Button>
        </Stack>
        {childFields.length ? (
          <Stack
            spacing={1.25}
            sx={{ pl: { xs: 0, sm: 1.5 }, bgcolor: { sm: 'var(--deck-surface-muted)' }, borderRadius: 2, py: { sm: 1 }, pr: { sm: 1 } }}
          >
            {childFields.map((child) => (
              <ConfigFieldControl
                key={child.path.join('.')}
                field={child}
                disabled={disabled}
                revealedPaths={revealedPaths}
                onToggleSecretPath={onToggleSecretPath}
                onSetValue={onSetValue}
                onRemoveValue={onRemoveValue}
              />
            ))}
          </Stack>
        ) : (
          <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
            该对象当前没有可编辑子字段。
          </Typography>
        )}
      </Stack>
    </SettingsSection>
  )
}

function ConfigStringListField(props: FieldControlSharedProps & { hasValue: boolean; helper: string }) {
  const { field, hasValue, helper, disabled, onSetValue, onRemoveValue } = props
  const lines = Array.isArray(field.currentValue)
    ? field.currentValue.map((item) => String(item ?? '')).join('\n')
    : ''

  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'flex-start' }}>
      <TextField
        size="small"
        label={`${field.label}${field.required ? ' *' : ''}`}
        value={lines}
        disabled={disabled}
        onChange={(event) => onSetValue(field.path, arrayFromLines(event.target.value))}
        helperText={helper ? `${helper} 一行一个值。` : '一行一个值。'}
        fullWidth
        multiline
        minRows={3}
      />
      <Button size="small" onClick={() => onRemoveValue(field.path)} disabled={disabled || !hasValue} sx={{ mt: { sm: 0.5 } }}>
        恢复默认
      </Button>
    </Stack>
  )
}

function ConfigObjectListField(props: FieldControlSharedProps & { hasValue: boolean; helper: string }) {
  const { field, hasValue, helper, disabled, revealedPaths, onToggleSecretPath, onSetValue, onRemoveValue } = props
  const itemSchema = plainObject(field.schema.items)
  const itemTitle = field.itemTitle || '条目'
  const items = Array.isArray(field.currentValue) ? field.currentValue : []
  const malformed = !Array.isArray(field.currentValue) && !isBlankConfigValue(field.currentValue)

  const addItem = () => onSetValue(field.path, [...items, arrayItemSeed(itemSchema)])

  return (
    <SettingsSection tone={hasValue ? 'default' : 'muted'}>
      <Stack spacing={1.25}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography sx={{ fontWeight: 900 }}>
              {field.label}
              {field.required ? ' *' : ''}
            </Typography>
            {helper ? (
              <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
                {helper}
              </Typography>
            ) : null}
            <Typography variant="caption" sx={{ display: 'block', color: 'var(--deck-text-muted)' }}>
              共 {items.length} 条
            </Typography>
          </Box>
          <Button size="small" onClick={() => onRemoveValue(field.path)} disabled={disabled || !hasValue}>
            恢复默认
          </Button>
        </Stack>

        {malformed ? (
          <ConfigJsonField
            field={{ ...field, label: `${field.label}（JSON 原文）` }}
            hasValue={hasValue}
            helper="当前值不是列表，可直接以 JSON 修正"
            disabled={disabled}
            onSetValue={onSetValue}
            onRemoveValue={onRemoveValue}
          />
        ) : (
          <>
            {items.length === 0 ? (
              <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
                暂无条目。
              </Typography>
            ) : (
              <Stack spacing={1}>
                {items.map((item, index) => {
                  const rowPath = [...field.path, String(index)]
                  return (
                    <SettingsListItem key={index} sx={{ p: 1 }}>
                      <Stack spacing={1}>
                        <Stack direction="row" spacing={0.75} alignItems="center" justifyContent="space-between">
                          <Typography variant="body2" sx={{ fontWeight: 900 }}>
                            {itemTitle} {index + 1}
                          </Typography>
                          <IconButton
                            size="small"
                            color="error"
                            disabled={disabled}
                            aria-label={`删除${itemTitle} ${index + 1}`}
                            onClick={() => onRemoveValue(rowPath)}
                          >
                            <DeleteOutlineIcon fontSize="small" />
                          </IconButton>
                        </Stack>
                        {isPlainRecord(item) ? (
                          buildArrayItemFields(itemSchema, item, rowPath).map((child) => (
                            <ConfigFieldControl
                              key={child.path.join('.')}
                              field={child}
                              disabled={disabled}
                              revealedPaths={revealedPaths}
                              onToggleSecretPath={onToggleSecretPath}
                              onSetValue={onSetValue}
                              onRemoveValue={onRemoveValue}
                            />
                          ))
                        ) : (
                          <ConfigJsonField
                            field={{
                              ...field,
                              path: rowPath,
                              currentValue: item,
                              required: false,
                              label: `${itemTitle} ${index + 1} 的值`,
                            }}
                            hasValue
                            helper=""
                            disabled={disabled}
                            onSetValue={onSetValue}
                          />
                        )}
                      </Stack>
                    </SettingsListItem>
                  )
                })}
              </Stack>
            )}
            <Box>
              <Button size="small" startIcon={<AddIcon />} disabled={disabled} onClick={addItem}>
                新增{itemTitle}
              </Button>
            </Box>
          </>
        )}
      </Stack>
    </SettingsSection>
  )
}

function ConfigBooleanField(props: FieldControlSharedProps & { hasValue: boolean; displayValue: unknown; helper: string; labelText: string }) {
  const { field, hasValue, displayValue, helper, labelText, disabled, onSetValue, onRemoveValue } = props
  const checked = Boolean(displayValue)
  return (
    <SettingsSection tone={hasValue ? 'default' : 'muted'}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'center' }}>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography sx={{ fontWeight: 900 }}>{labelText}</Typography>
          {helper ? (
            <Typography variant="caption" sx={{ color: 'var(--deck-text-muted)' }}>
              {helper}
            </Typography>
          ) : null}
        </Box>
        <Stack direction="row" spacing={1} alignItems="center" justifyContent="flex-end">
          <FormControlLabel
            control={
              <Switch
                checked={checked}
                disabled={disabled}
                onChange={(event) => onSetValue(field.path, event.target.checked)}
                slotProps={{ input: { 'aria-label': field.label } }}
              />
            }
            label={checked ? '开启' : '关闭'}
          />
          <Button size="small" onClick={() => onRemoveValue(field.path)} disabled={disabled || !hasValue}>
            恢复默认
          </Button>
        </Stack>
      </Stack>
    </SettingsSection>
  )
}

function ConfigEnumField(props: FieldControlSharedProps & { hasValue: boolean; displayValue: unknown; helper: string; labelText: string }) {
  const { field, hasValue, displayValue, helper, labelText, disabled, onSetValue, onRemoveValue } = props
  const selectOptions = configSelectOptions(field, displayValue)
  const labelId = `config-select-${field.path.join('-')}`
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'flex-start' }}>
      <FormControl size="small" fullWidth disabled={disabled}>
        <InputLabel id={labelId}>{labelText}</InputLabel>
        <Select
          labelId={labelId}
          label={labelText}
          value={String(displayValue ?? '')}
          inputProps={{ 'aria-label': field.label }}
          onChange={(event) => {
            const next = String(event.target.value)
            if (next === '') onRemoveValue(field.path)
            else onSetValue(field.path, next)
          }}
        >
          <MenuItem value="">
            <em>使用默认值</em>
          </MenuItem>
          {selectOptions.map((option) => (
            <MenuItem key={option.value} value={option.value}>
              {option.label}
            </MenuItem>
          ))}
        </Select>
        {helper ? (
          <Typography variant="caption" sx={{ mt: 0.5, color: 'var(--deck-text-muted)' }}>
            {helper}
          </Typography>
        ) : null}
      </FormControl>
      <Button size="small" onClick={() => onRemoveValue(field.path)} disabled={disabled || !hasValue} sx={{ mt: { sm: 0.5 } }}>
        恢复默认
      </Button>
    </Stack>
  )
}

function SecretFieldAdornment(props: {
  label: string
  visible: boolean
  onToggle: () => void
}) {
  const actionLabel = props.visible ? `隐藏 ${props.label}` : `显示 ${props.label}`
  return (
    <InputAdornment position="end">
      <Tooltip title={actionLabel}>
        <IconButton
          size="small"
          aria-label={actionLabel}
          onMouseDown={(event) => event.preventDefault()}
          onClick={props.onToggle}
        >
          {props.visible ? <VisibilityOffIcon fontSize="small" /> : <VisibilityIcon fontSize="small" />}
        </IconButton>
      </Tooltip>
    </InputAdornment>
  )
}

function ConfigScalarField(props: FieldControlSharedProps & { hasValue: boolean; displayValue: unknown; helper: string; labelText: string }) {
  const {
    field,
    hasValue,
    displayValue,
    helper,
    labelText,
    disabled,
    revealedPaths,
    onToggleSecretPath,
    onSetValue,
    onRemoveValue,
  } = props
  const pathKey = field.path.join('.')
  const isSecret = field.type === 'string' && isSecretConfigFieldKey(field.key)
  const secretVisible = Boolean(revealedPaths[pathKey])
  const inputType = field.type === 'number' ? 'number' : isSecret && !secretVisible ? 'password' : 'text'

  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ xs: 'stretch', sm: 'flex-start' }}>
      <TextField
        size="small"
        label={labelText}
        type={inputType}
        value={displayValue == null ? '' : String(displayValue)}
        disabled={disabled}
        placeholder={field.defaultValue == null ? '' : String(field.defaultValue)}
        helperText={helper}
        slotProps={{
          htmlInput: { 'aria-label': field.label },
          input: isSecret
            ? {
                endAdornment: (
                  <SecretFieldAdornment
                    label={field.label}
                    visible={secretVisible}
                    onToggle={() => onToggleSecretPath(pathKey)}
                  />
                ),
              }
            : undefined,
        }}
        onChange={(event) => {
          if (field.type !== 'number') {
            onSetValue(field.path, event.target.value)
            return
          }
          const nextValue = numberFromInput(event.target.value)
          if (nextValue === '') onRemoveValue(field.path)
          else onSetValue(field.path, nextValue)
        }}
        fullWidth
      />
      <Button size="small" onClick={() => onRemoveValue(field.path)} disabled={disabled || !hasValue} sx={{ mt: { sm: 0.5 } }}>
        恢复默认
      </Button>
    </Stack>
  )
}

function ConfigFieldControl(props: FieldControlSharedProps) {
  const { field, disabled, revealedPaths, onToggleSecretPath, onSetValue, onRemoveValue } = props
  const hasValue = !isBlankConfigValue(field.currentValue)
  const displayValue = hasValue ? field.currentValue : field.defaultValue
  const helper = configFieldHelper(field, hasValue)
  const labelText = `${field.label}${field.required ? ' *' : ''}`
  const shared = { field, disabled, revealedPaths, onToggleSecretPath, onSetValue, onRemoveValue }

  if (field.type === 'boolean') {
    return (
      <ConfigBooleanField
        {...shared}
        hasValue={hasValue}
        displayValue={displayValue}
        helper={helper}
        labelText={labelText}
      />
    )
  }

  if (field.enumOptions.length > 0) {
    return (
      <ConfigEnumField
        {...shared}
        hasValue={hasValue}
        displayValue={displayValue}
        helper={helper}
        labelText={labelText}
      />
    )
  }

  if (field.type === 'object') {
    return <ConfigObjectField {...shared} hasValue={hasValue} helper={helper} />
  }

  if (field.type === 'array') {
    if (field.itemKind === 'object') {
      return <ConfigObjectListField {...shared} hasValue={hasValue} helper={helper} />
    }
    if (field.itemKind === 'other') {
      return (
        <ConfigJsonField
          field={field}
          hasValue={hasValue}
          helper={helper}
          disabled={disabled}
          onSetValue={onSetValue}
          onRemoveValue={onRemoveValue}
        />
      )
    }
    return <ConfigStringListField {...shared} hasValue={hasValue} helper={helper} />
  }

  return (
    <ConfigScalarField
      {...shared}
      hasValue={hasValue}
      displayValue={displayValue}
      helper={helper}
      labelText={labelText}
    />
  )
}

// 通用 JSON Schema 动态配置表单引擎，供各 Agent 插件配置直接复用。
export function ConfigFieldsForm(props: ConfigFieldsFormProps) {
  const {
    schema,
    defaultConfig,
    draftConfig,
    emptyText = '当前没有可编辑的配置字段。',
    disabled = false,
    onSetValue,
    onRemoveValue,
  } = props
  const [revealedPaths, setRevealedPaths] = React.useState<Record<string, boolean>>({})

  const handleToggleSecretPath = React.useCallback((pathKey: string) => {
    setRevealedPaths((prev) => ({ ...prev, [pathKey]: !prev[pathKey] }))
  }, [])

  const fields = buildConfigFields(schema, defaultConfig, draftConfig)
  if (!fields.length) {
    return (
      <Typography variant="body2" sx={{ color: 'var(--deck-text-muted)' }}>
        {emptyText}
      </Typography>
    )
  }

  return (
    <Stack spacing={1.25} data-testid="config-fields-form">
      {fields.map((field) => (
        <ConfigFieldControl
          key={field.path.join('.')}
          field={field}
          disabled={disabled}
          revealedPaths={revealedPaths}
          onToggleSecretPath={handleToggleSecretPath}
          onSetValue={onSetValue}
          onRemoveValue={onRemoveValue}
        />
      ))}
    </Stack>
  )
}
