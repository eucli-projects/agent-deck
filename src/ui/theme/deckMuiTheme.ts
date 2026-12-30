import { createTheme, type Theme } from '@mui/material'
import { getThemeTokens, type ThemeTokens } from '../../theme/derive'
import type { ColorThemeMode, ColorThemePreset } from '../../theme/presets'
import { OVERLAY_TRANSITION_DURATION } from './overlayTransition'

export function colorMixVar(cssVar: string, percent: number): string {
  return `color-mix(in srgb, var(${cssVar}) ${Math.round(percent)}%, transparent)`
}

const INPUT_SURFACE_OVERRIDES = {
  '& .MuiOutlinedInput-root': {
    borderRadius: 16,
    backgroundColor: 'var(--deck-input-bg)',
    boxShadow: 'var(--deck-shadow-soft)',
    transition: 'background-color .16s ease, box-shadow .16s ease',
  },
  '& .MuiOutlinedInput-root .MuiOutlinedInput-notchedOutline': { border: 0 },
  '& .MuiOutlinedInput-root:hover': {
    backgroundColor: 'var(--deck-hover-bg)',
    boxShadow: 'var(--deck-shadow-soft)',
  },
  '& .MuiOutlinedInput-root:hover .MuiOutlinedInput-notchedOutline': { border: 0 },
  '& .MuiOutlinedInput-root.Mui-focused': {
    backgroundColor: 'var(--deck-input-focus-bg)',
    boxShadow: '0 0 0 2px var(--deck-accent-ring)',
  },
  '& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline': { border: 0 },
  '& .MuiInputLabel-root': { fontWeight: 700, color: 'var(--deck-text-muted)' },
  '& .MuiInputLabel-root.Mui-focused': { color: 'var(--deck-accent)' },
} as const

// MUI v7 主题桥：直接消费 agent-deck 既有 src/theme/derive.ts 的语义令牌（--deck-*），
// 完整保留现有 17 套内置配色预设、自定义预设与壁纸系统，不另立第二套颜色事实源。
export function createDeckMuiThemeFromTokens(mode: ColorThemeMode, tokens: ThemeTokens): Theme {
  return createTheme({
    palette: {
      mode,
      primary: { main: tokens.accent, contrastText: tokens.textOnAccent },
      secondary: { main: tokens.secondary },
      success: { main: tokens.success },
      error: { main: tokens.danger },
      warning: { main: tokens.warning },
      background: {
        default: tokens.canvas,
        paper: tokens.surface,
      },
      text: {
        primary: tokens.text,
        secondary: tokens.textMuted,
        disabled: tokens.disabledText,
      },
      divider: tokens.border,
      action: {
        hover: tokens.hoverBg,
      },
    },
    shape: { borderRadius: 12 },
    typography: {
      fontFamily:
        'system-ui,-apple-system,"Segoe UI","Microsoft YaHei","PingFang SC","Noto Sans CJK SC",Roboto,Arial,sans-serif',
    },
    components: {
      MuiDialog: {
        defaultProps: {
          transitionDuration: { ...OVERLAY_TRANSITION_DURATION },
        },
        styleOverrides: {
          paper: {
            borderRadius: 24,
            color: 'var(--deck-text)',
            background: 'var(--deck-surface)',
            boxShadow: 'var(--deck-shadow-strong)',
            backgroundImage: 'none',
            overflow: 'hidden',
            ...INPUT_SURFACE_OVERRIDES,
            '& .MuiPaper-outlined': {
              border: 0,
              borderRadius: 20,
              backgroundColor: 'var(--deck-input-bg)',
              boxShadow: 'var(--deck-shadow-soft)',
            },
            '& .MuiButton-outlined': {
              border: 0,
              backgroundColor: 'var(--deck-input-bg)',
              boxShadow: 'var(--deck-shadow-soft)',
            },
            '& .MuiButton-outlined:hover': {
              border: 0,
              backgroundColor: 'var(--deck-hover-bg)',
              boxShadow: 'var(--deck-shadow-soft)',
            },
            '& .MuiChip-outlined': {
              border: 0,
              backgroundColor: 'var(--deck-surface-muted)',
              fontWeight: 800,
            },
          },
        },
      },
      MuiDialogTitle: {
        styleOverrides: {
          root: {
            padding: '18px 24px 14px',
            fontWeight: 900,
          },
        },
      },
      MuiDialogContent: {
        styleOverrides: {
          root: {
            padding: '20px 24px',
            backgroundColor: 'var(--deck-surface-muted)',
            // MUI v7 默认 .MuiDialogTitle-root + & 规则会将顶距归零，
            // 与异色顶栏 + overflow-y: auto + 收缩态上探 9px 的浮动 InputLabel 冲突；
            // 在主题层统一保留 20px 顶距，彻底避免任意弹窗首行表单标签被裁切。
            '.MuiDialogTitle-root + &': {
              paddingTop: 20,
            },
            '&.MuiDialogContent-dividers': {
              padding: '20px 24px',
              borderTop: 0,
              borderBottom: 0,
            },
          },
        },
      },
      MuiDialogActions: {
        styleOverrides: {
          root: {
            padding: '12px 24px 20px',
            backgroundColor: 'var(--deck-surface-muted)',
            gap: 8,
          },
        },
      },
      // 弹层过渡时长固定为统一事实源，与 DependableOverlay 关闭后确定性卸载对齐。
      MuiPopover: {
        defaultProps: {
          transitionDuration: { ...OVERLAY_TRANSITION_DURATION },
        },
        styleOverrides: {
          paper: {
            borderRadius: 24,
            color: 'var(--deck-text)',
            background: 'var(--deck-surface)',
            boxShadow: 'var(--deck-shadow-strong)',
            ...INPUT_SURFACE_OVERRIDES,
            '& .MuiTabs-indicator': { display: 'none' },
            '& .MuiTab-root': {
              borderRadius: 16,
              minHeight: 40,
              fontWeight: 800,
            },
            '& .MuiTab-root.Mui-selected': {
              backgroundColor: 'var(--deck-accent-soft)',
            },
          },
        },
      },
      MuiMenu: {
        defaultProps: {
          transitionDuration: { ...OVERLAY_TRANSITION_DURATION },
        },
      },
    },
  })
}

export function createDeckMuiTheme(preset: Pick<ColorThemePreset, 'mode' | 'baseColors'>): Theme {
  return createDeckMuiThemeFromTokens(preset.mode, getThemeTokens(preset))
}
