// 源码治理棘轮：全仓计数只允许下降，不允许因清单扩大或路径失效而静默回升。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { scanSourceContracts } from '../testing/sourceContractScan'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

// Wave 1 受控基线（业务与纯展示组件 0 处）：
//   useEffect 仅允许在 8 个受控壳/底层 DOM 交互文件（总计 13 处）：
//     - src/main.tsx (4)：应用启动连接、事件订阅、窗口就绪与连接释放
//     - src/ui/components/DependableOverlay.tsx (1)：弹层关闭后确定性卸载守卫
//     - src/ui/components/SortableDnd.tsx (2)：拖拽 Ctrl 放置模式键盘监听与卸载清理
//     - src/ui/scroll/useStickFollow.ts (1)：滚动容器 scroll 事件监听与帧清理
//     - src/ui/scroll/useStickToBottom.ts (1)：自滚区 ResizeObserver 内容增长贴底
//     - src/ui/scroll/CustomScrollbar.tsx (1)：拖拽滑块期间 window pointerup/cancel 监听
//     - src/ui/dialogs/usePanZoomStage.ts (2)：舞台 window 拖拽监听与非 passive 滚轮缩放
//     - src/ui/dialogs/ImageDialog.tsx (1)：异步 Image 对象探测原始像素尺寸
//   原生定时器仅允许在 3 个受控底层文件（总计 6 处，其余渲染与 UI 全部走调度原语）：
//     - src/directClient.ts (4)：WebSocket 侧车重连与请求超时
//     - src/ui/scheduling/frameBudget.ts (1)：统一受控延时原语 scheduleTimeoutTask
//     - src/ui/scheduling/frameSlicedQueue.ts (1)：统一受控帧调度原语 scheduleAnimationFrame
//   @tauri-apps/* 仅允许在受控适配层（directClient / externalLinkGuard / main）。
const USE_EFFECT_CALL_BASELINE = 13
const TIMER_CALL_BASELINE = 6

const CONTROLLED_TAURI_FILES = new Set([
  'src/directClient.ts',
  'src/externalLinkGuard.ts',
  'src/main.tsx',
])

const CONTROLLED_USE_EFFECT_FILES = new Set([
  'src/main.tsx',
  'src/ui/components/DependableOverlay.tsx',
  'src/ui/components/SortableDnd.tsx',
  'src/ui/scroll/useStickFollow.ts',
  'src/ui/scroll/useStickToBottom.ts',
  'src/ui/scroll/CustomScrollbar.tsx',
  'src/ui/dialogs/usePanZoomStage.ts',
  'src/ui/dialogs/ImageDialog.tsx',
])

const CONTROLLED_TIMER_FILES = new Set([
  'src/directClient.ts',
  'src/ui/scheduling/frameBudget.ts',
  'src/ui/scheduling/frameSlicedQueue.ts',
])

describe('源码治理棘轮', () => {
  const scan = scanSourceContracts()

  it('扫描到的生产源码文件数大于 0（防止路径失效静默通过）', () => {
    expect(scan.sourceFileCount).toBeGreaterThan(0)
  })

  it(`全仓 useEffect 调用总数不超过基线 ${USE_EFFECT_CALL_BASELINE} 且仅位于受控生命周期层`, () => {
    expect(scan.useEffectCalls.length).toBeLessThanOrEqual(USE_EFFECT_CALL_BASELINE)
    const outside = scan.useEffectCalls.filter(
      (site) => !CONTROLLED_USE_EFFECT_FILES.has(site.file),
    )
    expect(outside).toEqual([])
  })

  it(`全仓原生定时器调用总数不超过基线 ${TIMER_CALL_BASELINE} 且仅位于受控通信/调度层`, () => {
    expect(scan.timerCalls.length).toBeLessThanOrEqual(TIMER_CALL_BASELINE)
    const outside = scan.timerCalls.filter(
      (site) => !CONTROLLED_TIMER_FILES.has(site.file),
    )
    expect(outside).toEqual([])
  })

  it('受控适配层之外不存在 @tauri-apps/* 静态/动态导入与再导出', () => {
    const outside = scan.tauriImports.filter(
      (site) => !CONTROLLED_TAURI_FILES.has(site.file),
    )
    expect(outside).toEqual([])
  })

  it('ESLint 配置强制禁止空 catch、启用复杂度与异步未处理 Promise 门禁', () => {
    const eslintConfig = fs.readFileSync(path.join(REPO_ROOT, 'eslint.config.mjs'), 'utf8')
    expect(eslintConfig).not.toMatch(/allowEmptyCatch\s*:\s*true/)
    expect(eslintConfig).toMatch(/allowEmptyCatch\s*:\s*false/)
    expect(eslintConfig).toMatch(/['"]complexity['"]\s*:/)
    expect(eslintConfig).toContain('@typescript-eslint/no-floating-promises')
    expect(eslintConfig).toContain('@typescript-eslint/no-misused-promises')
  })

  it('Rust Cargo.toml 在 [lints.clippy] 中真正激活 clippy 复杂度与禁令规则', () => {
    const cargoToml = fs.readFileSync(path.join(REPO_ROOT, 'src-tauri', 'Cargo.toml'), 'utf8')
    expect(cargoToml).toMatch(/\[lints\.clippy\]/)
    for (const lint of ['cognitive_complexity', 'dbg_macro', 'disallowed_methods', 'todo', 'unimplemented']) {
      expect(cargoToml).toMatch(new RegExp(`${lint}\\s*=\\s*"(warn|deny)"`))
    }
  })

  it('src/render、src/ui、src/scheduler、src/app 与 src/App.tsx 零 Studio/eucli-box 业务概念与旧样式令牌残留', () => {
    const forbidden = [
      /eucli-box/i,
      /\b(modelGroup|hookPrompt|apiRelay|requestRecord|taskTree|AiChatCapabilities)\b/,
      /EUCLI_STUDIO_CONTROLLER_KEY/,
      /--studio-/,
    ]
    const walk = (dir: string): string[] => {
      if (!fs.existsSync(dir)) return []
      const out: string[] = []
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) out.push(...walk(full))
        else if (/\.(ts|tsx|css)$/.test(entry.name) && !entry.name.includes('.test.')) out.push(full)
      }
      return out
    }
    const targets = [
      ...walk(path.join(REPO_ROOT, 'src', 'render')),
      ...walk(path.join(REPO_ROOT, 'src', 'ui')),
      ...walk(path.join(REPO_ROOT, 'src', 'scheduler')),
      ...walk(path.join(REPO_ROOT, 'src', 'app')),
      path.join(REPO_ROOT, 'src', 'App.tsx'),
    ]
    expect(targets.length).toBeGreaterThan(0)
    const hits: string[] = []
    for (const file of targets) {
      const content = fs.readFileSync(file, 'utf8')
      for (const pattern of forbidden) {
        if (pattern.test(content)) {
          hits.push(`${path.relative(REPO_ROOT, file).replace(/\\/g, '/')}: ${pattern}`)
        }
      }
    }
    expect(hits).toEqual([])
  })
})
