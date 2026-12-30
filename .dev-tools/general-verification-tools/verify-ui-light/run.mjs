#!/usr/bin/env node
// 轻量快检档界面自动化验收原子（零外部依赖原生 CDP + 仓内自隔离会话）。
//
// 在临时隔离会话内编译（或复用）Go 侧车、拉起 dev-web-harness 与零依赖 loopback 模拟调度服务，
// 用无头 Chromium/Edge 经原生 CDP 驱动 agent-deck 真实页面，完成：
//   1. 调度连接保存与 Bearer 鉴权连通、悬浮 Toast 零抖动出现/自动消隐；
//   2. 颜色主题预设切换、色板等高、边框透明度自绘滑块校验；
//   3. 壁纸多预设启用与窄视口（760x515）取景弹窗无裁切保存；
//   4. 概览与数据面板渲染、强刷重载持久化回环与零控制台/未捕获异常校验；
//   5. 停机后端口关闭、哨兵主目录零越界与源码工作区零污染。
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  addInitScript,
  attachPageTarget,
  captureScreenshot,
  clickSelector,
  collectDiagnostics,
  createSession,
  evaluate,
  fillSelector,
  launchHeadlessBrowser,
  navigate,
  pressKey,
  reload,
  reserveLoopbackPort,
  resolveBrowserExecutable,
  samePath,
  setViewport,
  waitForCondition,
  waitForPageTarget,
} from '../../common/node-cdp/index.mjs'
import { MOCK_PLUGIN, startMockSchedulerServer } from './mockScheduler.mjs'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..', '..')
const HARNESS_SCRIPT = path.join(REPO_ROOT, 'scripts', 'dev-web-harness.mjs')
const IS_WINDOWS = process.platform === 'win32'

const DEV_ENDPOINT_ROUTE = '/__agent_deck_dev_endpoint'
const SIDECAR_EXE_NAME = IS_WINDOWS ? 'agent-deck-backend.exe' : 'agent-deck-backend'
const SCREENSHOT_NAME = 'ui-light-verified.png'
const CHAT_HOT_CONTROLS_SCREENSHOT_NAME = 'ui-light-chat-hot-controls.png'
const REPORT_NAME = 'verify-ui-light.report.json'
const MOCK_SCHEDULER_KEY = 'deck-ui-light-smoke-key-01'
const DEV_ENDPOINT_PROBE_TIMEOUT_MS = 5_000

const HELP_TEXT = `轻量快检档界面自动化验收（verify-ui-light）

用法：
  node .dev-tools/general-verification-tools/verify-ui-light/run.mjs [选项]

选项：
  --backend-exe <path>  复用指定 ${SIDECAR_EXE_NAME}；缺省在临时隔离会话内现场编译
  -h, --help            显示本帮助
`

// 仅允许过滤 MUI/Emotion 在 Vite 开发态输出的一类已知 SSR 伪类提示；其余 console.error 一律失败。
const EMOTION_SSR_WARNING_PATTERN = /The pseudo class ":nth-child" is potentially unsafe when doing server-side rendering/

export function isKnownConsoleNoise(line) {
  return EMOTION_SSR_WARNING_PATTERN.test(String(line || ''))
}

export function parseArgs(argv) {
  const options = { backendExe: '', help: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--backend-exe') {
      const value = argv[index + 1]
      if (!value || value.startsWith('-')) throw new Error('参数 --backend-exe 缺少取值')
      options.backendExe = value
      index += 1
      continue
    }
    if (arg === '-h' || arg === '--help') {
      options.help = true
      continue
    }
    throw new Error(`未知参数：${arg}；使用 --help 查看用法`)
  }
  return options
}

function buildBackend(tempDir) {
  const backendExe = path.join(tempDir, SIDECAR_EXE_NAME)
  process.stdout.write('[verify-ui-light] 编译最新 Go 侧车到临时目录\n')
  const result = spawnSync('go', ['-C', 'backend-go', 'build', '-o', backendExe, '.'], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
    windowsHide: true,
  })
  if (result.error) throw new Error(`无法启动 go build：${result.error.message}`)
  if (result.status !== 0) throw new Error(`go build 失败（退出码 ${result.status}）`)
  if (!fs.existsSync(backendExe)) throw new Error(`go build 未产出侧车：${backendExe}`)
  return backendExe
}

const CHAT_HOT_CONTROLS_AND_STYLES_EXPRESSION = `(() => {
  const chatMain = document.querySelector('[data-area="chat-main"]')
  const floatingLayer = document.querySelector('[data-area="floating-composer-layer"]')
  const composerEl = document.querySelector('[data-area="chat-composer"]')
  const toolbarEl = document.querySelector('[data-area="composer-toolbar"]')
  const contextPill = document.querySelector('[data-testid="composer-context-pill"]')
  const policyBtn = document.querySelector('[data-hot-control="permission-policy"]')
  const modelBtn = document.querySelector('[data-hot-option-id="model"]')
  const effortBtn = document.querySelector('[data-hot-option-id="effort"]')
  const sandboxBtn = document.querySelector('[data-hot-option-id="sandbox"]')
  const userRow = document.querySelector('[data-message-sender="user"]')
  const userCard = userRow ? userRow.querySelector('[data-message-surface]') : null
  const userActions = userRow ? userRow.querySelector('[data-deck-message-actions]') : null
  const assistantRow = document.querySelector('[data-message-sender="assistant"]')
  const assistantCard = assistantRow ? assistantRow.querySelector('[data-message-surface]') : null
  const assistantActions = assistantRow ? assistantRow.querySelector('[data-deck-message-actions]') : null
  const userStyle = userCard ? getComputedStyle(userCard) : null
  const assistantStyle = assistantCard ? getComputedStyle(assistantCard) : null
  const radiusPx = userStyle ? parseFloat(userStyle.borderTopLeftRadius || userStyle.borderRadius || '0') : null
  const belowSurface = (card, bar) => {
    if (!card || !bar) return false
    return bar.getBoundingClientRect().top >= card.getBoundingClientRect().bottom - 2
  }
  return {
    chatMainPaddingTop: chatMain ? Math.round(parseFloat(getComputedStyle(chatMain).paddingTop) || 0) : null,
    floatingComposerPosition: floatingLayer ? getComputedStyle(floatingLayer).position : null,
    composerSurfaceOpacity: composerEl ? composerEl.getAttribute('data-surface-opacity') : null,
    composerSurfaceBlur: composerEl ? composerEl.getAttribute('data-surface-blur') : null,
    toolbarText: toolbarEl ? (toolbarEl.textContent || '').trim() : '',
    contextPillText: contextPill ? (contextPill.textContent || '').trim() : null,
    hasToast: Boolean(document.querySelector('[data-toast]')),
    policyValue: policyBtn ? policyBtn.getAttribute('data-permission-policy') : null,
    policyText: policyBtn ? (policyBtn.textContent || '').trim() : null,
    modelValue: modelBtn ? modelBtn.getAttribute('data-hot-option-value') : null,
    modelText: modelBtn ? (modelBtn.textContent || '').trim() : null,
    effortValue: effortBtn ? effortBtn.getAttribute('data-hot-option-value') : null,
    effortText: effortBtn ? (effortBtn.textContent || '').trim() : null,
    hasSandboxPill: !!sandboxBtn,
    user: userCard ? {
      surface: userCard.getAttribute('data-message-surface'),
      text: (userCard.textContent || '').trim(),
      borderRadius: userStyle.borderRadius,
      borderRadiusPx: radiusPx,
      backgroundColor: userStyle.backgroundColor,
      actionsBelowSurface: belowSurface(userCard, userActions),
    } : null,
    assistant: assistantCard ? {
      surface: assistantCard.getAttribute('data-message-surface'),
      text: (assistantCard.textContent || '').trim(),
      metaText: assistantActions ? (assistantActions.textContent || '').trim() : '',
      actionsBelowSurface: belowSurface(assistantCard, assistantActions),
      backgroundColor: assistantStyle.backgroundColor,
      backgroundImage: assistantStyle.backgroundImage,
      boxShadow: assistantStyle.boxShadow,
      borderRadius: assistantStyle.borderRadius,
      hasStreamingSpinner: !!assistantRow.querySelector('.MuiCircularProgress-root'),
    } : null,
  }
})()`

const INIT_ERROR_CAPTURE_SCRIPT = `
window.__fwVerifyErrors = []
window.addEventListener('error', (event) => {
  window.__fwVerifyErrors.push({ type: 'error', message: String(event.message || event.error || '') })
})
window.addEventListener('unhandledrejection', (event) => {
  window.__fwVerifyErrors.push({ type: 'unhandledrejection', message: String(event.reason || '') })
})
`

const READY_EXPRESSION = `(() => {
  const main = document.querySelector('main[data-backend-phase]')
  const phase = main ? main.getAttribute('data-backend-phase') : null
  const workspace = document.querySelector('[data-area="agent-deck-workspace"]')
  const topbar = document.querySelector('[data-area="deck-topbar"]')
  const settingsBtn = document.querySelector("button[aria-label='打开设置']")
  return {
    ready: phase === 'ready' && !!workspace && !!topbar && !!settingsBtn,
    phase,
    hasWorkspace: !!workspace,
    hasTopbar: !!topbar,
    hasSettingsButton: !!settingsBtn,
  }
})()`

const UNCAUGHT_ERRORS_EXPRESSION = `Array.isArray(window.__fwVerifyErrors) ? window.__fwVerifyErrors : []`

const CONNECTION_PANEL_STATE_EXPRESSION = `(() => {
  const panel = document.querySelector('[data-testid="scheduler-connection-panel"]')
  const urlInput = document.querySelector("input[aria-label='调度服务端地址']")
  const keyInput = document.querySelector("input[aria-label='访问密钥']")
  const saveBtn = Array.from(document.querySelectorAll('button')).find(btn => (btn.textContent || '').trim() === '保存配置')
  const badge = document.querySelector('[data-connection-status]')
  return {
    visible: !!panel && !!urlInput && !!keyInput,
    url: urlInput ? urlInput.value : null,
    key: keyInput ? keyInput.value : null,
    keyType: keyInput ? keyInput.type : null,
    saveDisabled: saveBtn ? saveBtn.disabled : null,
    connectionStatus: badge ? badge.getAttribute('data-connection-status') : null,
  }
})()`

const LAYOUT_AND_TOAST_EXPRESSION = `(() => {
  const panel = document.querySelector('[data-settings-panel-active="true"] [data-testid="scheduler-connection-panel"]')
  const saveBtn = Array.from(document.querySelectorAll('button')).find(btn => (btn.textContent || '').trim().includes('保存'))
  const viewport = document.querySelector('[data-area=toast-viewport]')
  const toast = document.querySelector('[data-toast]')
  return {
    panelY: panel ? Math.round(panel.getBoundingClientRect().y) : null,
    saveBtnY: saveBtn ? Math.round(saveBtn.getBoundingClientRect().y) : null,
    toast: toast ? {
      name: toast.getAttribute('data-toast'),
      kind: toast.getAttribute('data-kind'),
      text: (toast.textContent || '').trim(),
      viewportPosition: viewport ? getComputedStyle(viewport).position : null,
    } : null,
  }
})()`

const NEW_SESSION_DIALOG_GEOMETRY_EXPRESSION = `(() => {
  const dialog = document.querySelector('[data-testid="new-session-dialog"]')
  if (!dialog) return { visible: false }
  const content = dialog.querySelector('.MuiDialogContent-root')
  const pluginLabel = dialog.querySelector('#new-session-plugin-label')
  const labels = Array.from(dialog.querySelectorAll('.MuiInputLabel-root'))
  const createBtn = Array.from(dialog.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === '创建会话')
  const contentRect = content ? content.getBoundingClientRect() : null
  const pluginLabelRect = pluginLabel ? pluginLabel.getBoundingClientRect() : null
  const minTopGap =
    contentRect && labels.length > 0
      ? Math.min(...labels.map((el) => Math.round(el.getBoundingClientRect().top - contentRect.top)))
      : null
  const contentPaddingTop = content ? Math.round(parseFloat(getComputedStyle(content).paddingTop) || 0) : 0
  return {
    visible: true,
    contentPaddingTop,
    pluginLabelTopGap: contentRect && pluginLabelRect ? Math.round(pluginLabelRect.top - contentRect.top) : null,
    minTopGap,
    dialogText: (dialog.textContent || '').trim(),
    createDisabled: createBtn ? createBtn.disabled : true,
  }
})()`

const APPEARANCE_STATE_EXPRESSION = `(() => {
  const main = document.querySelector('main[data-backend-phase]')
  const wpLayer = document.querySelector('[data-wallpaper-layer="true"]')
  const wpImg = wpLayer ? wpLayer.querySelector('img') : null
  const readout = document.querySelector('[data-wallpaper-readout="true"]')
  const rootStyle = getComputedStyle(document.documentElement)
  return {
    themePreset: main ? main.getAttribute('data-theme-preset') : null,
    themeMode: main ? main.getAttribute('data-theme-mode') : null,
    accent: rootStyle.getPropertyValue('--deck-accent').trim(),
    canvas: rootStyle.getPropertyValue('--deck-canvas').trim(),
    wallpaperActive: main ? main.getAttribute('data-wallpaper-active') : null,
    wallpaperId: wpLayer ? wpLayer.getAttribute('data-wallpaper-id') : null,
    wallpaperTransform: wpImg ? wpImg.style.transform : null,
    editorOpen: !!document.querySelector('[data-wallpaper-editor="true"]'),
    readout: readout ? (readout.textContent || '').trim() : null,
  }
})()`

const SLIDER_TRACK_EXPRESSION = `(() => {
  const activePanel = document.querySelector('[data-settings-panel-active="true"]')
  const slider = activePanel ? activePanel.querySelector('[role="slider"]') : null
  const track = slider ? slider.querySelector('[data-slider-track="true"]') : null
  const fill = slider ? slider.querySelector('[data-slider-fill="true"]') : null
  const probe = document.createElement('span')
  probe.style.color = 'var(--deck-accent)'
  document.body.appendChild(probe)
  const expectedAccent = getComputedStyle(probe).color
  probe.remove()
  const tr = track ? track.getBoundingClientRect() : null
  const fr = fill ? fill.getBoundingClientRect() : null
  return {
    hasSlider: !!slider,
    expectedAccent,
    track: tr ? { width: Math.round(tr.width), height: Math.round(tr.height), bg: getComputedStyle(track).backgroundColor } : null,
    fill: fr ? { width: Math.round(fr.width), height: Math.round(fr.height), bg: getComputedStyle(fill).backgroundColor } : null,
  }
})()`

const THEME_SWATCH_ALIGN_EXPRESSION = `(() => {
  const cards = Array.from(document.querySelectorAll('[data-settings-panel="theme"] .reference-swatch-card'))
  const heights = cards.map(c => Math.round(c.getBoundingClientRect().height))
  return {
    count: cards.length,
    minHeight: heights.length ? Math.min(...heights) : 0,
    maxHeight: heights.length ? Math.max(...heights) : 0,
  }
})()`

const WALLPAPER_EDITOR_LAYOUT_EXPRESSION = `(() => {
  const editor = document.querySelector('[data-wallpaper-editor="true"]')
  if (!editor) return null
  const body = editor.querySelector('.reference-modal-body')
  const stage = editor.querySelector('[data-wallpaper-editor-stage="true"]')
  const byText = (label) => Array.from(editor.querySelectorAll('button')).find(b => (b.textContent || '').trim() === label)
  const rectOf = (el) => {
    if (!el) return null
    const r = el.getBoundingClientRect()
    return {
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      left: Math.round(r.left),
      right: Math.round(r.right),
      width: Math.round(r.width),
      height: Math.round(r.height),
    }
  }
  return {
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    sliderCount: editor.querySelectorAll('[role="slider"]').length,
    bodyOverflowY: body ? Math.max(0, body.scrollHeight - body.clientHeight) : null,
    stage: rectOf(stage),
    zoomOut: rectOf(byText('缩小')),
    zoomIn: rectOf(byText('放大')),
    reset: rectOf(byText('重置视角')),
    cancel: rectOf(byText('取消')),
    save: rectOf(byText('保存取景')),
  }
})()`

async function waitForDevEndpoint(webPort, dataDir, harness, probeTimeoutMs = DEV_ENDPOINT_PROBE_TIMEOUT_MS) {
  const url = `http://127.0.0.1:${webPort}${DEV_ENDPOINT_ROUTE}`
  return waitForCondition(
    'dev-web 开发桥接端点',
    async () => {
      if (harness.exited()) {
        throw new Error(`dev-web-harness 提前退出：\n${harness.stderr() || harness.stdout()}`)
      }
      let response
      try {
        response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(probeTimeoutMs) })
      } catch {
        return null
      }
      if (!response.ok) return null
      const cacheControl = String(response.headers.get('cache-control') ?? '')
      const endpoint = await response.json()
      const endpointUrl = String(endpoint?.url ?? '')
      const endpointToken = String(endpoint?.token ?? '')
      const endpointDataDir = String(endpoint?.dataDir ?? '')
      const valid =
        cacheControl.toLowerCase().includes('no-store') &&
        endpointUrl.startsWith('ws://127.0.0.1:') &&
        endpointToken.length > 0 &&
        endpointDataDir.length > 0 &&
        samePath(endpointDataDir, dataDir)
      if (!valid) {
        throw new Error(`开发桥接端点校验失败：${JSON.stringify({ status: response.status, cacheControl, endpoint })}`)
      }
      return {
        status: response.status,
        cacheControl,
        url: endpointUrl,
        dataDir: endpointDataDir,
        tokenPresent: true,
      }
    },
    { timeoutMs: 60_000, intervalMs: 250 },
  )
}

async function runVerification(options) {
  const session = createSession('agent-deck-ui-light', { repoRoot: REPO_ROOT })
  let browser = null
  let connection = null
  let diagnostics = null
  let mockScheduler = null
  let keepOnFailure = false

  const report = {
    ok: false,
    sessionId: session.id,
    pageUrl: null,
    dataDir: session.dataDir,
    endpoint: null,
    checks: {},
    details: {},
    consoleErrors: [],
    uncaughtErrors: [],
    screenshot: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    error: null,
  }

  try {
    let backendExe = options.backendExe ? path.resolve(options.backendExe) : ''
    if (backendExe) {
      if (!fs.existsSync(backendExe) || !fs.statSync(backendExe).isFile()) {
        throw new Error(`--backend-exe 指向的文件不存在：${backendExe}`)
      }
      process.stdout.write(`[verify-ui-light] 复用侧车：${backendExe}\n`)
    } else {
      backendExe = buildBackend(session.tempDir)
    }

    const mockPort = session.trackPort(await reserveLoopbackPort())
    mockScheduler = await startMockSchedulerServer(mockPort, MOCK_SCHEDULER_KEY)

    const webPort = session.trackPort(await reserveLoopbackPort())
    const pageUrl = `http://127.0.0.1:${webPort}/`
    report.pageUrl = pageUrl

    const harness = session.spawn(
      'dev-web-harness',
      process.execPath,
      [
        HARNESS_SCRIPT,
        '--web-port',
        String(webPort),
        '--data-dir',
        session.dataDir,
        '--temp-dir',
        session.tempDir,
        '--backend-exe',
        backendExe,
        '--vite-cache-dir',
        path.join(session.tempDir, 'vite-cache'),
      ],
      {
        cwd: REPO_ROOT,
        env: session.isolatedEnv(),
      },
    )

    const endpoint = await waitForDevEndpoint(webPort, session.dataDir, harness)
    const wsPort = Number(new URL(endpoint.url).port)
    if (Number.isInteger(wsPort) && wsPort > 0) session.trackPort(wsPort)
    report.endpoint = endpoint
    report.checks.devEndpoint = true

    const browserPath = resolveBrowserExecutable()
    if (!browserPath) {
      throw new Error('未找到可用的 Chromium/Edge 可执行文件；可用 FAST_WINDOW_CDP_BROWSER 指定')
    }
    browser = await launchHeadlessBrowser({
      executablePath: browserPath,
      profileDir: path.join(session.tempDir, 'browser-profile'),
    })
    const targets = await waitForPageTarget(browser.port, { timeoutMs: 20_000 })
    connection = await attachPageTarget(targets[0])
    diagnostics = collectDiagnostics(connection)

    await setViewport(connection, 1280, 800)
    await addInitScript(connection, INIT_ERROR_CAPTURE_SCRIPT)
    await navigate(connection, pageUrl, { timeoutMs: 60_000 })

    const ready = await waitForCondition(
      '主界面与侧车就绪',
      async () => {
        const state = await evaluate(connection, READY_EXPRESSION)
        return state?.ready === true ? state : null
      },
      { timeoutMs: 60_000, intervalMs: 200 },
    )
    report.checks.mainReady = true
    report.details.mainReady = ready

    // 1. 调度连接保存 + Bearer 密钥显隐 + 真实连通 + 悬浮 Toast 零布局抖动
    await clickSelector(connection, "button[aria-label='打开设置']")
    await clickSelector(connection, "button[data-settings-nav='connection']")
    await waitForCondition(
      '调度连接面板就绪',
      async () => {
        const state = await evaluate(connection, CONNECTION_PANEL_STATE_EXPRESSION)
        return state?.visible === true ? state : null
      },
      { timeoutMs: 20_000, intervalMs: 150 },
    )
    const beforeSave = await evaluate(connection, LAYOUT_AND_TOAST_EXPRESSION)
    await fillSelector(connection, "input[aria-label='调度服务端地址']", mockScheduler.url)
    await fillSelector(connection, "input[aria-label='访问密钥']", MOCK_SCHEDULER_KEY)
    await clickSelector(connection, "button[aria-label='显示访问密钥']")
    const keyRevealed = await evaluate(connection, CONNECTION_PANEL_STATE_EXPRESSION)
    await clickSelector(connection, "button[aria-label='隐藏访问密钥']")
    const keyMasked = await evaluate(connection, CONNECTION_PANEL_STATE_EXPRESSION)
    report.checks.connectionKeyVisibilityToggle =
      keyRevealed?.keyType === 'text' && keyMasked?.keyType === 'password'

    await clickSelector(connection, "button:has-text('保存配置')")
    const afterSave = await waitForCondition(
      '调度连接保存并连通悬浮 Toast 出现',
      async () => {
        const state = await evaluate(connection, LAYOUT_AND_TOAST_EXPRESSION)
        const conn = await evaluate(connection, CONNECTION_PANEL_STATE_EXPRESSION)
        const ok =
          conn?.connectionStatus === 'connected' &&
          state?.toast?.kind === 'success' &&
          state?.toast?.viewportPosition === 'fixed' &&
          String(state?.toast?.text ?? '').includes('已保存并连通')
        return ok ? { layout: state, conn } : null
      },
      { timeoutMs: 20_000, intervalMs: 150 },
    )
    const panelYShift = Math.abs((afterSave.layout.panelY ?? 0) - (beforeSave.panelY ?? 0))
    const saveBtnYShift = Math.abs((afterSave.layout.saveBtnY ?? 0) - (beforeSave.saveBtnY ?? 0))
    report.details.saveConnection = { beforeSave, afterSave, panelYShift, saveBtnYShift, mockStats: mockScheduler.stats }
    report.checks.connectionSavedAndConnected =
      afterSave.conn.connectionStatus === 'connected' &&
      mockScheduler.stats.healthCalls >= 1 &&
      mockScheduler.stats.pluginsCalls >= 1 &&
      mockScheduler.stats.sessionsCalls >= 1 &&
      mockScheduler.stats.authRejected === 0
    report.checks.toastFloatingSuccess = true
    report.checks.toastZeroLayoutShift = panelYShift === 0 && saveBtnYShift === 0

    await waitForCondition(
      '保存成功悬浮 Toast 自动消失',
      async () => {
        const state = await evaluate(connection, LAYOUT_AND_TOAST_EXPRESSION)
        return state?.toast === null ? state : null
      },
      { timeoutMs: 12_000, intervalMs: 200 },
    )
    report.checks.toastAutoDismiss = true

    // 1.5 不访问插件页直接打开「新建会话」：校验已安装插件立即可选且首行浮动输入标签零裁切
    await clickSelector(connection, "button[aria-label='返回对话']")
    await clickSelector(connection, "button:has-text('新建会话')")
    const newSessionGeom = await waitForCondition(
      '新建会话弹窗已预选插件且首行浮动标签完整呈现',
      async () => {
        const state = await evaluate(connection, NEW_SESSION_DIALOG_GEOMETRY_EXPRESSION)
        return state?.visible === true &&
          state?.createDisabled === false &&
          String(state?.dialogText ?? '').includes(MOCK_PLUGIN.name)
          ? state
          : null
      },
      { timeoutMs: 15_000, intervalMs: 150 },
    )
    report.details.newSessionDialog = newSessionGeom
    report.checks.newSessionPluginReadyWithoutManualRefresh =
      newSessionGeom.createDisabled === false &&
      String(newSessionGeom.dialogText).includes(MOCK_PLUGIN.name) &&
      !String(newSessionGeom.dialogText).includes('当前没有可用的已启用 Agent 插件')
    report.checks.newSessionDialogTopLabelNotClipped =
      newSessionGeom.contentPaddingTop >= 16 &&
      typeof newSessionGeom.pluginLabelTopGap === 'number' &&
      newSessionGeom.pluginLabelTopGap >= 4 &&
      typeof newSessionGeom.minTopGap === 'number' &&
      newSessionGeom.minTopGap >= 4
    const dialogShotPath = path.join(session.evidenceDir, 'ui-light-new-session-dialog.png')
    await captureScreenshot(connection, dialogShotPath)
    const mirrorShotDir = String(process.env.AGENT_DECK_UI_LIGHT_MIRROR_SCREENSHOT_DIR || '').trim()
    if (mirrorShotDir) {
      fs.mkdirSync(mirrorShotDir, { recursive: true })
      fs.copyFileSync(dialogShotPath, path.join(mirrorShotDir, 'ui-light-new-session-dialog.png'))
    }

    // 1.6 从新建会话弹窗创建会话 → 验证底栏高频热切换控件（Effort / 权限策略）与 Studio 风格消息气泡实测样式
    await clickSelector(connection, "[data-testid='new-session-dialog'] button:has-text('创建会话')")
    await waitForCondition(
      '创建会话后进入对话并挂载底栏热切换控件',
      async () => {
        const state = await evaluate(connection, CHAT_HOT_CONTROLS_AND_STYLES_EXPRESSION)
        return state?.policyValue === 'manual' &&
          state?.modelValue === 'gemini-pro' &&
          state?.effortValue === 'high' &&
          state?.hasSandboxPill === false
          ? state
          : null
      },
      { timeoutMs: 15_000, intervalMs: 150 },
    )
    // 先等建会话提示消隐，再验证底栏热切换控件不会产生任何 Toast
    await waitForCondition(
      '等待新建会话提示消隐后再执行底栏热切换静默校验',
      async () => {
        const hasToast = await evaluate(connection, `Boolean(document.querySelector('[data-toast]'))`)
        return hasToast === false ? true : null
      },
      { timeoutMs: 12_000, intervalMs: 200 },
    )

    await clickSelector(connection, "[data-hot-option-id='effort']")
    await waitForCondition(
      'Effort 菜单展开',
      async () =>
        (await evaluate(
          connection,
          `Boolean(document.querySelector("[data-option-id='effort'][data-option-choice-value='medium']"))`,
        )) || null,
      { timeoutMs: 10_000, intervalMs: 100 },
    )
    await clickSelector(connection, "[data-option-id='effort'][data-option-choice-value='medium']")
    await waitForCondition(
      'Effort 热切换生效',
      async () => {
        const state = await evaluate(connection, CHAT_HOT_CONTROLS_AND_STYLES_EXPRESSION)
        return state?.effortValue === 'medium' && String(state?.effortText || '').includes('Medium') ? state : null
      },
      { timeoutMs: 15_000, intervalMs: 150 },
    )

    await clickSelector(connection, "[data-hot-control='permission-policy']")
    await waitForCondition(
      '权限策略菜单展开',
      async () =>
        (await evaluate(
          connection,
          `Boolean(document.querySelector("[data-policy-option='auto_approve_reads']"))`,
        )) || null,
      { timeoutMs: 10_000, intervalMs: 100 },
    )
    await clickSelector(connection, "[data-policy-option='auto_approve_reads']")
    const afterPolicyHotSwitch = await waitForCondition(
      '权限策略热切换生效',
      async () => {
        const state = await evaluate(connection, CHAT_HOT_CONTROLS_AND_STYLES_EXPRESSION)
        return state?.policyValue === 'auto_approve_reads' && String(state?.policyText || '').includes('放行只读')
          ? state
          : null
      },
      { timeoutMs: 15_000, intervalMs: 150 },
    )
    report.checks.composerHotControlsSilentNoToast = afterPolicyHotSwitch.hasToast === false

    await fillSelector(connection, "[data-area='chat-composer'] textarea", '你好')
    await clickSelector(connection, "[data-send-mode='send']")
    const chatState = await waitForCondition(
      '用户消息与透明助手回复渲染完成',
      async () => {
        const state = await evaluate(connection, CHAT_HOT_CONTROLS_AND_STYLES_EXPRESSION)
        return state?.user &&
          String(state.user.text).includes('你好') &&
          state?.assistant &&
          String(state.assistant.text).includes('Agent Deck') &&
          state.assistant.hasStreamingSpinner === false &&
          state.contextPillText === '上下文 4%'
          ? state
          : null
      },
      { timeoutMs: 15_000, intervalMs: 150 },
    )
    report.details.chatHotControlsAndStyles = {
      chatState,
      patchCalls: mockScheduler.stats.patchCalls,
      patchBodies: mockScheduler.stats.patchBodies,
      promptCalls: mockScheduler.stats.promptCalls,
    }
    report.checks.composerHotControlsPatched =
      mockScheduler.stats.patchCalls >= 2 &&
      mockScheduler.stats.patchBodies.some((b) => b?.options?.effort === 'medium') &&
      mockScheduler.stats.patchBodies.some((b) => b?.permission_policy === 'auto_approve_reads') &&
      chatState.hasSandboxPill === false &&
      chatState.effortValue === 'medium' &&
      chatState.policyValue === 'auto_approve_reads'
    report.checks.floatingTranslucentComposerLayout =
      chatState.chatMainPaddingTop === 0 &&
      chatState.floatingComposerPosition === 'absolute' &&
      chatState.composerSurfaceOpacity === '86' &&
      chatState.composerSurfaceBlur === '10'
    report.checks.composerToolbarSlimWithContextPill =
      chatState.contextPillText === '上下文 4%' &&
      !String(chatState.toolbarText || '').includes(MOCK_PLUGIN.name) &&
      !String(chatState.toolbarText || '').includes('就绪') &&
      !String(chatState.toolbarText || '').includes('输入') &&
      !String(chatState.toolbarText || '').includes('输出')
    report.checks.assistantMessageTransparentNoCard =
      chatState.assistant?.surface === 'transparent' &&
      (chatState.assistant?.backgroundColor === 'rgba(0, 0, 0, 0)' ||
        chatState.assistant?.backgroundColor === 'transparent') &&
      chatState.assistant?.backgroundImage === 'none' &&
      chatState.assistant?.boxShadow === 'none'
    report.checks.userShortBubbleRoundedRectNotPill =
      chatState.user?.surface === 'card' &&
      chatState.user?.text === '你好' &&
      typeof chatState.user?.borderRadiusPx === 'number' &&
      chatState.user.borderRadiusPx > 0 &&
      chatState.user.borderRadiusPx <= 18
    report.checks.messageMetadataAndActionsAtBottom =
      chatState.user?.actionsBelowSurface === true &&
      chatState.assistant?.actionsBelowSurface === true &&
      String(chatState.assistant?.metaText || '').includes('输入 18 · 输出 46')

    await waitForCondition(
      '等待悬浮 Toast 消隐后再截对话与底栏热切换控件图',
      async () => {
        const hasToast = await evaluate(connection, `Boolean(document.querySelector('[data-toast]'))`)
        return hasToast === false ? true : null
      },
      { timeoutMs: 12_000, intervalMs: 200 },
    )
    const chatShotPath = path.join(session.evidenceDir, CHAT_HOT_CONTROLS_SCREENSHOT_NAME)
    await captureScreenshot(connection, chatShotPath)
    if (mirrorShotDir) {
      fs.mkdirSync(mirrorShotDir, { recursive: true })
      fs.copyFileSync(chatShotPath, path.join(mirrorShotDir, CHAT_HOT_CONTROLS_SCREENSHOT_NAME))
    }
    await clickSelector(connection, "button[aria-label='打开设置']")

    // 2. 颜色主题预设切换 + 色板等高 + 自绘滑块交互与轨道校验
    await clickSelector(connection, "button[data-settings-nav='theme']")
    const swatchAlign = await evaluate(connection, THEME_SWATCH_ALIGN_EXPRESSION)
    report.details.themeSwatchAlign = swatchAlign
    report.checks.themeSwatchesUniformHeight =
      swatchAlign?.count >= 10 && swatchAlign.maxHeight - swatchAlign.minHeight <= 2

    await clickSelector(connection, "[data-settings-panel='theme'] [role='slider']")
    await pressKey(connection, 'PageUp')
    const sliderTrackState = await waitForCondition(
      '主题边框透明度自绘滑块响应按键并渲染填充轨道',
      async () => {
        const state = await evaluate(connection, SLIDER_TRACK_EXPRESSION)
        return (state?.fill?.width ?? 0) > 10 ? state : null
      },
      { timeoutMs: 10_000, intervalMs: 100 },
    )
    report.details.sliderTrack = sliderTrackState
    report.checks.sliderHasVisibleTrack =
      sliderTrackState?.hasSlider === true &&
      (sliderTrackState?.track?.width ?? 0) >= 80 &&
      (sliderTrackState?.track?.height ?? 0) >= 4 &&
      (sliderTrackState?.fill?.width ?? 0) > 10 &&
      (sliderTrackState?.fill?.height ?? 0) >= 4 &&
      sliderTrackState?.fill?.bg === sliderTrackState?.expectedAccent

    const themeBefore = await evaluate(connection, APPEARANCE_STATE_EXPRESSION)
    await clickSelector(connection, "[data-theme-preset='sakura-night']")
    const themeSwitched = await waitForCondition(
      '切换深色主题预设生效',
      async () => {
        const state = await evaluate(connection, APPEARANCE_STATE_EXPRESSION)
        return state?.themePreset === 'sakura-night' &&
          state?.themeMode === 'dark' &&
          state?.accent !== themeBefore.accent
          ? state
          : null
      },
      { timeoutMs: 15_000, intervalMs: 150 },
    )
    await captureScreenshot(connection, path.join(session.evidenceDir, 'ui-light-theme.png'))
    report.checks.themePresetSwitch = true

    // 3. 壁纸多预设、悬浮表面 6 滑块（未开壁纸时顶栏/输入栏仍可调）与窄视口取景弹窗校验
    await clickSelector(connection, "button[data-settings-nav='wallpaper']")
    const surfaceControlsBeforeWp = await evaluate(
      connection,
      `(() => {
        const panel = document.querySelector('[data-testid="surface-tuning-panel"]')
        if (!panel) return null
        const keys = ['veilOpacity', 'veilBlur', 'topbarOpacity', 'topbarBlur', 'composerOpacity', 'composerBlur']
        const controls = {}
        for (const key of keys) {
          const slider = panel.querySelector('[data-surface-control="' + key + '"] [role="slider"]')
          controls[key] = slider ? { present: true, disabled: slider.getAttribute('aria-disabled') === 'true' } : { present: false, disabled: true }
        }
        return controls
      })()`,
    )
    report.details.surfaceControlsBeforeWallpaper = surfaceControlsBeforeWp
    report.checks.surfaceSlidersExposedAndComposerEditableWithoutWallpaper =
      Boolean(surfaceControlsBeforeWp) &&
      surfaceControlsBeforeWp.veilOpacity?.present === true &&
      surfaceControlsBeforeWp.veilOpacity?.disabled === true &&
      surfaceControlsBeforeWp.topbarOpacity?.present === true &&
      surfaceControlsBeforeWp.topbarOpacity?.disabled === false &&
      surfaceControlsBeforeWp.topbarBlur?.present === true &&
      surfaceControlsBeforeWp.topbarBlur?.disabled === false &&
      surfaceControlsBeforeWp.composerOpacity?.present === true &&
      surfaceControlsBeforeWp.composerOpacity?.disabled === false &&
      surfaceControlsBeforeWp.composerBlur?.present === true &&
      surfaceControlsBeforeWp.composerBlur?.disabled === false
    await clickSelector(connection, "[data-wallpaper-preset='builtin-aurora-ribbon']")
    const wpEnabled = await waitForCondition(
      '切换并启用多预设壁纸生效',
      async () => {
        const state = await evaluate(connection, APPEARANCE_STATE_EXPRESSION)
        return state?.wallpaperActive === 'true' && state?.wallpaperId === 'builtin-aurora-ribbon'
          ? state
          : null
      },
      { timeoutMs: 15_000, intervalMs: 150 },
    )
    await captureScreenshot(connection, path.join(session.evidenceDir, 'ui-light-wallpaper.png'))

    await setViewport(connection, 760, 515)
    await clickSelector(connection, "button:has-text('调整取景')")
    await waitForCondition(
      '壁纸取景弹窗打开',
      async () => {
        const state = await evaluate(connection, APPEARANCE_STATE_EXPRESSION)
        return state?.editorOpen === true ? state : null
      },
      { timeoutMs: 15_000, intervalMs: 150 },
    )
    await clickSelector(connection, "[data-wallpaper-editor='true'] button:has-text('放大')")
    await clickSelector(connection, "[data-wallpaper-editor='true'] button:has-text('放大')")
    const zoomedEditor = await waitForCondition(
      '壁纸取景放大倍率生效',
      async () => {
        const state = await evaluate(connection, APPEARANCE_STATE_EXPRESSION)
        return state?.readout && !state.readout.includes('1.00×') ? state : null
      },
      { timeoutMs: 15_000, intervalMs: 150 },
    )
    const compactEditorLayout = await evaluate(connection, WALLPAPER_EDITOR_LAYOUT_EXPRESSION)
    const inViewport = (rect) =>
      Boolean(
        rect &&
          rect.width > 0 &&
          rect.height > 0 &&
          rect.top >= 0 &&
          rect.bottom <= compactEditorLayout.viewportHeight &&
          rect.left >= 0 &&
          rect.right <= compactEditorLayout.viewportWidth,
      )
    report.details.compactEditorLayout = compactEditorLayout
    report.checks.wallpaperEditorCompactViewportClean =
      Boolean(compactEditorLayout) &&
      compactEditorLayout.sliderCount === 0 &&
      compactEditorLayout.bodyOverflowY <= 2 &&
      inViewport(compactEditorLayout.stage) &&
      compactEditorLayout.stage.height >= 120 &&
      inViewport(compactEditorLayout.zoomOut) &&
      inViewport(compactEditorLayout.zoomIn) &&
      inViewport(compactEditorLayout.reset) &&
      inViewport(compactEditorLayout.cancel) &&
      inViewport(compactEditorLayout.save) &&
      compactEditorLayout.stage.bottom <= compactEditorLayout.zoomIn.top + 1 &&
      compactEditorLayout.zoomIn.bottom <= compactEditorLayout.save.top + 1

    await captureScreenshot(connection, path.join(session.evidenceDir, 'ui-light-wallpaper-editor-compact.png'))
    await clickSelector(connection, "[data-wallpaper-editor='true'] button:has-text('保存取景')")
    const wpSaved = await waitForCondition(
      '壁纸取景保存并关闭弹窗',
      async () => {
        const state = await evaluate(connection, APPEARANCE_STATE_EXPRESSION)
        return state?.editorOpen === false &&
          Boolean(state?.wallpaperTransform && !state.wallpaperTransform.includes('scale(1.05)'))
          ? state
          : null
      },
      { timeoutMs: 15_000, intervalMs: 150 },
    )
    await setViewport(connection, 1280, 800)
    report.details.appearance = { themeBefore, themeSwitched, wpEnabled, zoomedEditor, wpSaved }
    report.checks.wallpaperPresetAndZoom = true

    // 4. 运行概览与数据面板可见
    await clickSelector(connection, "button[data-settings-nav='overview']")
    const overviewReady = await waitForCondition(
      '运行概览与数据面板挂载',
      async () => {
        const ok = await evaluate(
          connection,
          `Boolean(document.querySelector('[data-settings-panel="overview"][data-settings-panel-active="true"] [data-testid="overview-settings-panel"]'))`,
        )
        return ok === true ? true : null
      },
      { timeoutMs: 10_000, intervalMs: 150 },
    )
    report.checks.overviewPanelMounted = overviewReady === true

    // 5. 强刷页面校验连接配置 + 主题 + 壁纸全部持久化回环
    const uncaughtBeforeReload = await evaluate(connection, UNCAUGHT_ERRORS_EXPRESSION)
    await reload(connection, { ignoreCache: true })
    await waitForCondition(
      '刷新后主界面与侧车就绪',
      async () => {
        const state = await evaluate(connection, READY_EXPRESSION)
        return state?.ready === true ? state : null
      },
      { timeoutMs: 60_000, intervalMs: 200 },
    )
    await clickSelector(connection, "button[aria-label='打开设置']")
    await clickSelector(connection, "button[data-settings-nav='connection']")
    const persistedConn = await waitForCondition(
      '刷新后调度连接配置持久化并自动重连',
      async () => {
        const state = await evaluate(connection, CONNECTION_PANEL_STATE_EXPRESSION)
        return state?.visible === true &&
          state?.url === mockScheduler.url &&
          state?.connectionStatus === 'connected'
          ? state
          : null
      },
      { timeoutMs: 20_000, intervalMs: 150 },
    )
    const appearanceAfterReload = await evaluate(connection, APPEARANCE_STATE_EXPRESSION)
    report.checks.connectionPersistedAfterReload = true
    report.checks.appearancePersistedAfterReload =
      appearanceAfterReload.themePreset === 'sakura-night' &&
      appearanceAfterReload.themeMode === 'dark' &&
      appearanceAfterReload.wallpaperActive === 'true' &&
      appearanceAfterReload.wallpaperId === 'builtin-aurora-ribbon' &&
      Boolean(
        appearanceAfterReload.wallpaperTransform &&
          !appearanceAfterReload.wallpaperTransform.includes('scale(1.05)'),
      )
    report.details.persistedConn = persistedConn
    report.details.appearanceAfterReload = appearanceAfterReload

    const uncaughtAfterReload = await evaluate(connection, UNCAUGHT_ERRORS_EXPRESSION)
    report.uncaughtErrors = [
      ...(Array.isArray(uncaughtBeforeReload) ? uncaughtBeforeReload : []),
      ...(Array.isArray(uncaughtAfterReload) ? uncaughtAfterReload : []),
      ...diagnostics.pageErrors,
    ]
    report.checks.noUncaughtErrors = report.uncaughtErrors.length === 0

    report.consoleErrors = diagnostics.consoleErrors.filter((line) => !isKnownConsoleNoise(line))
    report.checks.noConsoleErrors = report.consoleErrors.length === 0

    const screenshotBytes = await captureScreenshot(connection, path.join(session.evidenceDir, SCREENSHOT_NAME))
    report.screenshot = { file: SCREENSHOT_NAME, bytes: screenshotBytes }
    report.checks.screenshot = screenshotBytes > 1024

    const failedChecks = Object.entries(report.checks).filter(([, value]) => value !== true)
    if (failedChecks.length > 0) {
      throw new Error(`验收项未通过：${failedChecks.map(([name]) => name).join('、')}`)
    }

    diagnostics.dispose()
    diagnostics = null
    connection.close()
    connection = null
    await browser.close()
    browser = null
    await mockScheduler.close()
    mockScheduler = null

    await session.stopAll()
    await session.assertTrackedPortsClosed()
    session.assertSentinelClean('verify-ui-light')
    session.assertWorkspaceClean('verify-ui-light')

    report.ok = true
    report.finishedAt = new Date().toISOString()
    session.writeEvidenceJson(REPORT_NAME, report)
    process.stdout.write(
      `[verify-ui-light] 全部通过：session=${session.id} screenshot=${screenshotBytes}B\n`,
    )
    return 0
  } catch (error) {
    keepOnFailure = true
    report.error = String(error?.message || error)
    report.finishedAt = new Date().toISOString()
    const reportPath = session.writeEvidenceJson(REPORT_NAME, report)
    process.stderr.write(`[verify-ui-light] 验收失败：${report.error}\n`)
    process.stderr.write(`[verify-ui-light] 留证报告：${reportPath}\n`)
    return 1
  } finally {
    diagnostics?.dispose()
    connection?.close()
    if (browser) await browser.close()
    if (mockScheduler) await mockScheduler.close()
    await session.close({ keepDir: keepOnFailure, verifyPorts: false })
  }
}

async function main(argv) {
  const options = parseArgs(argv)
  if (options.help) {
    process.stdout.write(HELP_TEXT)
    return 0
  }
  return await runVerification(options)
}

const isDirectRun =
  process.argv[1] !== undefined &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url

if (isDirectRun) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code
    })
    .catch((error) => {
      process.stderr.write(`[verify-ui-light] ${String(error?.message || error)}\n`)
      process.exitCode = 2
    })
}
