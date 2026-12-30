import { describe, expect, it } from 'vitest'
import { deriveThemeTokens } from '../../theme/derive'
import { COLOR_THEME_BUILTIN_PRESETS } from '../../theme/presets'
import { createDeckMuiTheme, createDeckRenderGlobalStyles, OVERLAY_TRANSITION_DURATION } from './index'

describe('MUI v7 主题桥与语义令牌派生', () => {
  it('全部 17 套内置配色预设均无损派生 MUI 主题并与 deriveThemeTokens 同源', () => {
    expect(COLOR_THEME_BUILTIN_PRESETS.length).toBeGreaterThanOrEqual(17)
    for (const preset of COLOR_THEME_BUILTIN_PRESETS) {
      const tokens = deriveThemeTokens(preset.baseColors, preset.mode)
      const theme = createDeckMuiTheme(preset)
      expect(theme.palette.mode).toBe(preset.mode)
      expect(theme.palette.primary.main).toBe(tokens.accent)
      expect(theme.palette.secondary.main).toBe(tokens.secondary)
      expect(theme.palette.background.default).toBe(tokens.canvas)
      expect(theme.palette.background.paper).toBe(tokens.surface)
      expect(theme.palette.text.primary).toBe(tokens.text)
      expect(theme.palette.error.main).toBe(tokens.danger)
      expect(theme.palette.warning.main).toBe(tokens.warning)
      expect(theme.palette.success.main).toBe(tokens.success)
    }
  })

  it('Dialog / Popover / Menu 过渡时长绑定统一事实源 OVERLAY_TRANSITION_DURATION', () => {
    const theme = createDeckMuiTheme(COLOR_THEME_BUILTIN_PRESETS[0])
    expect(theme.components?.MuiDialog?.defaultProps?.transitionDuration).toEqual(OVERLAY_TRANSITION_DURATION)
    expect(theme.components?.MuiPopover?.defaultProps?.transitionDuration).toEqual(OVERLAY_TRANSITION_DURATION)
    expect(theme.components?.MuiMenu?.defaultProps?.transitionDuration).toEqual(OVERLAY_TRANSITION_DURATION)
  })

  it('DialogContent 覆盖 MUI 默认相邻标题零顶距规则，避免任意弹窗顶部浮动输入标签被裁切', () => {
    const theme = createDeckMuiTheme(COLOR_THEME_BUILTIN_PRESETS[0])
    const dialogContentRoot = theme.components?.MuiDialogContent?.styleOverrides?.root as
      | Record<string, unknown>
      | undefined
    expect(dialogContentRoot).toBeTruthy()
    const adjacentTitleRule = dialogContentRoot?.['.MuiDialogTitle-root + &'] as
      | Record<string, unknown>
      | undefined
    expect(adjacentTitleRule).toBeTruthy()
    const topPadding = Number(adjacentTitleRule?.paddingTop)
    // Outlined InputLabel 收缩态上探 9px，顶距至少 >= 16px 才能确保零裁切并保留呼吸空间。
    expect(topPadding).toBeGreaterThanOrEqual(16)
  })

  it('富文本渲染全局样式全部引用 --deck-* 语义令牌，零硬编码十六进制色值与 --studio-* 残留', () => {
    const stylesJson = JSON.stringify(createDeckRenderGlobalStyles())
    expect(stylesJson).not.toMatch(/--studio-/)
    expect(stylesJson).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(stylesJson).toContain('--deck-code-bg')
    expect(stylesJson).toContain('--deck-scrollbar-thumb')
    expect(stylesJson).toContain('--deck-accent')
  })
})
