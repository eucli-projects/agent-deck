import * as React from 'react'
import { Box, Paper, Stack, Tooltip, Typography, type SxProps, type Theme } from '@mui/material'

export type SettingsSurfaceTone = 'default' | 'muted' | 'selected' | 'danger' | 'info'

export type SettingsSurfaceProps = Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> & {
  children: React.ReactNode
  sx?: SxProps<Theme>
  style?: React.CSSProperties
}

export type SettingsSectionProps = SettingsSurfaceProps & {
  tone?: SettingsSurfaceTone
}

function sxList(sx?: SxProps<Theme>) {
  if (!sx) return []
  return Array.isArray(sx) ? sx : [sx]
}

function toneBackground(tone: SettingsSurfaceTone): string {
  if (tone === 'selected') return 'var(--deck-accent-soft)'
  if (tone === 'danger') return 'var(--deck-danger-soft)'
  if (tone === 'info') return 'var(--deck-secondary-soft)'
  if (tone === 'muted') return 'var(--deck-surface-muted)'
  return 'var(--deck-input-bg)'
}

const SETTINGS_FORM_CONTROL_SX = {
  '& .MuiOutlinedInput-root': {
    borderRadius: 2,
    bgcolor: 'var(--deck-input-bg)',
    boxShadow: 'var(--deck-shadow-soft)',
    transition: 'background-color .16s ease, box-shadow .16s ease',
    '& .MuiOutlinedInput-notchedOutline': { border: 0 },
    '&:hover': {
      bgcolor: 'var(--deck-hover-bg)',
      boxShadow: 'var(--deck-shadow-soft)',
    },
    '&:hover .MuiOutlinedInput-notchedOutline': { border: 0 },
    '&.Mui-focused': {
      bgcolor: 'var(--deck-input-focus-bg)',
      boxShadow: '0 0 0 2px var(--deck-accent-ring)',
    },
    '&.Mui-focused .MuiOutlinedInput-notchedOutline': { border: 0 },
    '&.Mui-disabled': {
      bgcolor: 'var(--deck-surface-muted)',
      boxShadow: 'none',
    },
    '&.Mui-disabled .MuiOutlinedInput-notchedOutline': { border: 0 },
  },
  '& .MuiInputLabel-root': {
    color: 'var(--deck-text-muted)',
    fontWeight: 700,
  },
  '& .MuiInputLabel-root.Mui-focused': {
    color: 'var(--deck-accent)',
  },
  '& .MuiFormHelperText-root': {
    mx: 0.5,
  },
  '& .MuiSelect-icon': {
    color: 'var(--deck-text-muted)',
  },
} as const

// 无线条设置表面：依靠柔和底色差、留白与轻阴影建立层级，零分割线/轮廓描边。
export function SettingsSurface(props: SettingsSurfaceProps) {
  const { children, sx, style, ...rest } = props
  return (
    <Paper
      elevation={0}
      style={style}
      {...rest}
      sx={[
        {
          p: { xs: 1.5, sm: 1.75 },
          borderRadius: 3,
          color: 'var(--deck-text)',
          bgcolor: 'var(--deck-surface)',
          backgroundImage: 'none',
          boxShadow: 'var(--deck-card-shadow)',
          ...SETTINGS_FORM_CONTROL_SX,
        },
        ...sxList(sx),
      ]}
    >
      {children}
    </Paper>
  )
}

export const SettingsSection = React.forwardRef<HTMLDivElement, SettingsSectionProps>(
  function SettingsSection(props, ref) {
    const { children, tone = 'default', sx, style, ...rest } = props
    return (
      <Box
        ref={ref}
        style={style}
        {...rest}
        sx={[
          {
            p: { xs: 1.25, sm: 1.5 },
            borderRadius: 2.5,
            bgcolor: toneBackground(tone),
            boxShadow:
              tone === 'selected' ? '0 0 0 2px var(--deck-accent-ring)' : 'var(--deck-shadow-soft)',
            ...SETTINGS_FORM_CONTROL_SX,
          },
          ...sxList(sx),
        ]}
      >
        {children}
      </Box>
    )
  },
)

export const SettingsListItem = React.forwardRef<HTMLDivElement, SettingsSectionProps>(
  function SettingsListItem(props, ref) {
    const { children, tone = 'default', sx, style, ...rest } = props
    return (
      <SettingsSection ref={ref} tone={tone} style={style} {...rest} sx={[{ p: 1.25 }, ...sxList(sx)]}>
        {children}
      </SettingsSection>
    )
  },
)

export type SettingsHeadingProps = {
  title: React.ReactNode
  description?: React.ReactNode
  descriptionVariant?: 'body2' | 'caption'
  titleAddon?: React.ReactNode
  sx?: SxProps<Theme>
}

export function SettingsHeading(props: SettingsHeadingProps) {
  return (
    <Box sx={[{ minWidth: 0, flex: 1 }, ...sxList(props.sx)]}>
      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ minWidth: 0 }}>
        <Typography sx={{ fontWeight: 900, minWidth: 0, color: 'var(--deck-text)' }} noWrap>
          {props.title}
        </Typography>
        {props.titleAddon}
      </Stack>
      {props.description ? (
        <Typography
          component="div"
          variant={props.descriptionVariant || 'caption'}
          sx={{ color: 'var(--deck-text-muted)' }}
          noWrap
        >
          {props.description}
        </Typography>
      ) : null}
    </Box>
  )
}

export type SettingsPillProps = {
  children: React.ReactNode
  tone?: SettingsSurfaceTone
  sx?: SxProps<Theme>
}

export function SettingsPill(props: SettingsPillProps) {
  const tone = props.tone || 'muted'
  const color =
    tone === 'danger'
      ? 'var(--deck-danger)'
      : tone === 'selected'
        ? 'var(--deck-accent)'
        : 'var(--deck-text-muted)'

  return (
    <Box
      component="span"
      sx={[
        {
          display: 'inline-flex',
          alignItems: 'center',
          minHeight: 24,
          px: 1,
          borderRadius: 999,
          bgcolor: toneBackground(tone),
          color,
          fontSize: 12,
          fontWeight: 800,
          lineHeight: 1,
        },
        ...sxList(props.sx),
      ]}
    >
      {props.children}
    </Box>
  )
}

export type SettingsSaveBadgeProps = {
  dirty: boolean
  children: React.ReactNode
  title?: string
  fullWidth?: boolean
}

// 统一保存按钮右上角未保存提示点。
export function SettingsSaveBadge(props: SettingsSaveBadgeProps) {
  const { dirty, children, title = '有未保存的修改', fullWidth = false } = props
  return (
    <Box
      sx={{
        position: 'relative',
        display: fullWidth ? 'flex' : 'inline-flex',
        width: fullWidth ? '100%' : undefined,
        flexShrink: 0,
      }}
    >
      {children}
      {dirty ? (
        <Tooltip title={title}>
          <Box
            component="span"
            data-testid="unsaved-dot"
            aria-label={title}
            sx={{
              position: 'absolute',
              top: -3,
              right: -3,
              zIndex: 2,
              width: 9,
              height: 9,
              borderRadius: '50%',
              bgcolor: 'var(--deck-warning)',
              boxShadow: '0 0 0 2px var(--deck-surface)',
              pointerEvents: 'none',
            }}
          />
        </Tooltip>
      ) : null}
    </Box>
  )
}
