// UI 质量与缺陷防回归静态契约测试：
// 将已根治的高风险 UI 缺陷转化为精准、零误报的 AST 与样式契约检查，杜绝同类缺陷复发。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

function walkTsxFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return []
  const out: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkTsxFiles(full))
    else if (entry.name.endsWith('.tsx') && !entry.name.includes('.test.')) out.push(full)
  }
  return out
}

function parseTsx(relPath: string): ts.SourceFile {
  const full = path.join(REPO_ROOT, relPath)
  return ts.createSourceFile(
    full,
    fs.readFileSync(full, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  )
}

function jsxTagName(node: ts.JsxOpeningLikeElement): string {
  return node.tagName.getText()
}

function getJsxAttr(
  node: ts.JsxOpeningLikeElement,
  attrName: string,
): ts.JsxAttribute | undefined {
  for (const prop of node.attributes.properties) {
    if (ts.isJsxAttribute(prop) && prop.name.getText() === attrName) {
      return prop
    }
  }
  return undefined
}

function getJsxAttrStringValue(attr: ts.JsxAttribute | undefined): string | undefined {
  if (!attr?.initializer) return undefined
  if (ts.isStringLiteral(attr.initializer)) return attr.initializer.text
  if (ts.isJsxExpression(attr.initializer) && attr.initializer.expression && ts.isStringLiteral(attr.initializer.expression)) {
    return attr.initializer.expression.text
  }
  return undefined
}

describe('UI 质量与缺陷防回归静态契约', () => {
  it('base.css 对全局 *, *::before, *::after 声明 box-sizing: border-box，防止 MUI Portal 弹层裁切子元素', () => {
    const baseCss = fs.readFileSync(path.join(REPO_ROOT, 'src/styles/base.css'), 'utf8')
    expect(baseCss).toMatch(/\*,\s*\*::before,\s*\*::after\s*\{[^}]*box-sizing:\s*border-box/s)
  })

  it('生产 UI 代码禁止绕过 DependableOverlay 直接从 @mui/material 导入裸 Menu / Dialog / Popover', () => {
    const targets = [
      ...walkTsxFiles(path.join(REPO_ROOT, 'src/ui')),
      ...walkTsxFiles(path.join(REPO_ROOT, 'src/app')),
      path.join(REPO_ROOT, 'src/App.tsx'),
    ]
    const allowedRel = 'src/ui/components/DependableOverlay.tsx'
    const rawOverlayNames = new Set(['Menu', 'Dialog', 'Popover'])
    const violations: string[] = []

    for (const full of targets) {
      const rel = path.relative(REPO_ROOT, full).replace(/\\/g, '/')
      if (rel === allowedRel) continue
      const sf = ts.createSourceFile(full, fs.readFileSync(full, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      for (const stmt of sf.statements) {
        if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue
        if (stmt.moduleSpecifier.text !== '@mui/material') continue
        const bindings = stmt.importClause?.namedBindings
        if (!bindings || !ts.isNamedImports(bindings)) continue
        for (const el of bindings.elements) {
          if (el.isTypeOnly) continue
          const imported = (el.propertyName ?? el.name).text
          if (rawOverlayNames.has(imported)) {
            violations.push(`${rel}: raw @mui/material ${imported}`)
          }
        }
      }
    }
    expect(violations).toEqual([])
  })

  it('WorkflowNodeCanvas 捕指针画布舞台严禁嵌套右键菜单、属性检查器或缩放条（防止 Portal 合成 pointerdown 冒泡关菜单）', () => {
    const sf = parseTsx('src/ui/workflows/WorkflowNodeCanvas.tsx')
    const forbiddenInsideStage = new Set([
      'WorkflowCanvasMenus',
      'WorkflowNodeInspector',
      'WorkflowCanvasZoomBar',
    ])
    let stageFound = false
    const nestedViolations: string[] = []

    const scanInsideStage = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = jsxTagName(node)
        if (forbiddenInsideStage.has(tag)) nestedViolations.push(tag)
      }
      ts.forEachChild(node, scanInsideStage)
    }

    const findStage = (node: ts.Node) => {
      if (ts.isJsxElement(node)) {
        const testId = getJsxAttrStringValue(getJsxAttr(node.openingElement, 'data-testid'))
        if (testId === 'workflow-node-canvas') {
          stageFound = true
          node.children.forEach(scanInsideStage)
          return
        }
      }
      ts.forEachChild(node, findStage)
    }
    findStage(sf)

    expect(stageFound).toBe(true)
    expect(nestedViolations).toEqual([])
  })

  it('WorkflowNodeCanvas 节点右键回调严禁切换 selectedNodeId', () => {
    const sf = parseTsx('src/ui/workflows/WorkflowNodeCanvas.tsx')
    let cardFound = false
    let contextMenuMutatesSelection = false

    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        if (jsxTagName(node) === 'WorkflowGraphNodeCard') {
          cardFound = true
          const attr = getJsxAttr(node, 'onContextMenu')
          if (attr?.getText().includes('setSelectedNodeId')) {
            contextMenuMutatesSelection = true
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)

    expect(cardFound).toBe(true)
    expect(contextMenuMutatesSelection).toBe(false)
  })

  it('WorkflowCanvasWires 所有可点击 SVG 连线/断开元素必须阻断 onPointerDown，且装饰性可见线禁用 pointerEvents', () => {
    const sf = parseTsx('src/ui/workflows/WorkflowCanvasWires.tsx')
    const clickableWithoutPointerGuard: string[] = []
    let clickableCount = 0
    let decorativeStrokeGuarded = false

    const visit = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = jsxTagName(node)
        if (tag === 'g' || tag === 'path') {
          const hasClick = Boolean(getJsxAttr(node, 'onClick'))
          const hasPointerDown = Boolean(getJsxAttr(node, 'onPointerDown'))
          if (hasClick) {
            clickableCount += 1
            if (!hasPointerDown) clickableWithoutPointerGuard.push(node.getText().slice(0, 60))
          } else if (tag === 'path' && node.getText().includes('stroke={stroke.color}')) {
            decorativeStrokeGuarded = node.getText().includes("pointerEvents: 'none'")
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)

    expect(clickableCount).toBeGreaterThanOrEqual(2)
    expect(clickableWithoutPointerGuard).toEqual([])
    expect(decorativeStrokeGuarded).toBe(true)
  })

  it('WorkflowWorkbench 严禁以 updated_at 作为工作台子树 remount key（防止保存后卸载节点检查器与历史栈）', () => {
    const sf = parseTsx('src/ui/workflows/WorkflowWorkbench.tsx')
    const badKeys: string[] = []
    const visit = (node: ts.Node) => {
      if (ts.isJsxAttribute(node) && node.name.getText() === 'key') {
        const text = node.getText()
        if (text.includes('updated_at')) badKeys.push(text)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    expect(badKeys).toEqual([])
  })

  it('所有提供破坏性删除/吊销入口的工作流、记录总库与密钥管理组件必须挂载 ConfirmDialog 二次确认', () => {
    const files = [
      'src/ui/workflows/WorkflowAssetGalleryPage.tsx',
      'src/ui/workflows/WorkflowNodeInspector.tsx',
      'src/ui/workflows/WorkflowCanvasMenus.tsx',
      'src/ui/workflows/WorkflowWorkbench.tsx',
      'src/ui/library/RecordLibraryDialog.tsx',
      'src/ui/processes/ProcessMonitorDialog.tsx',
      'src/ui/settings/ApiKeysPanel.tsx',
    ]
    for (const rel of files) {
      const sf = parseTsx(rel)
      let rendersConfirmDialog = false
      const visit = (node: ts.Node) => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          if (jsxTagName(node) === 'ConfirmDialog') rendersConfirmDialog = true
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
      expect(rendersConfirmDialog, `${rel} 必须使用 ConfirmDialog 做二次确认`).toBe(true)
    }
  })

  it('App.tsx 工作桌面 onRemoveSession 严禁绑定服务端破坏性删除，必须仅移出当前桌面标签', () => {
    const sf = parseTsx('src/App.tsx')
    const forbiddenCalls = ['deleteSession', 'deleteWorkflow', 'setDeleteSessionTarget', 'setDeleteWorkflowTarget']
    const handlers: string[] = []

    const visit = (node: ts.Node) => {
      if (ts.isPropertyAssignment(node) && node.name.getText() === 'onRemoveSession') {
        handlers.push(node.initializer.getText())
      } else if (ts.isJsxAttribute(node) && node.name.getText() === 'onRemoveSession') {
        handlers.push(node.initializer?.getText() ?? '')
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)

    expect(handlers.length).toBeGreaterThanOrEqual(2)
    for (const handlerText of handlers) {
      for (const bad of forbiddenCalls) {
        expect(handlerText, `工作桌面移除回调不得触发 ${bad}`).not.toContain(bad)
      }
    }
  })

  it('scheduler 同步层严禁复活已关闭桌面标签（禁止重新引入全量灌回桌面的 reconcile 辅助函数）', () => {
    const schedulerDir = path.join(REPO_ROOT, 'src', 'scheduler')
    const forbiddenNames = [
      'reconcileDesksWithSessions',
      'reconcileWorkflowDesksWithIds',
      'reconcileSpaceCollectionWithIds',
    ]
    const hits: string[] = []
    for (const entry of fs.readdirSync(schedulerDir)) {
      if (!entry.endsWith('.ts') || entry.includes('.test.')) continue
      const content = fs.readFileSync(path.join(schedulerDir, entry), 'utf8')
      for (const name of forbiddenNames) {
        if (content.includes(name)) hits.push(`${entry}: ${name}`)
      }
    }
    expect(hits).toEqual([])
  })

  it('侧边栏工作桌面标签与右侧主视窗严格解耦：WorkspaceSidebarSlot 仅绑定 sidebarTab 且顶栏任务资产库按钮不限定在 workflows 页', () => {
    const wsSf = parseTsx('src/ui/workspace/AgentDeckWorkspace.tsx')
    let sidebarSlotFound = false
    let usesSidebarTab = false
    let leaksMainMode = false
    const visitWs = (node: ts.Node) => {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        if (jsxTagName(node) === 'WorkspaceSidebarSlot') {
          sidebarSlotFound = true
          if (getJsxAttr(node, 'sidebarTab')) usesSidebarTab = true
          if (getJsxAttr(node, 'mainMode') || getJsxAttr(node, 'isWorkflows')) leaksMainMode = true
        }
      }
      ts.forEachChild(node, visitWs)
    }
    visitWs(wsSf)
    expect(sidebarSlotFound).toBe(true)
    expect(usesSidebarTab).toBe(true)
    expect(leaksMainMode).toBe(false)

    const appText = fs.readFileSync(path.join(REPO_ROOT, 'src/App.tsx'), 'utf8')
    expect(appText).toContain('TopbarNavHistoryControls')
    expect(appText).toContain('TopbarWorkflowGalleryButton')
    expect(appText).not.toMatch(/page\s*===\s*'workflows'\s*\?\s*\(\s*<TopbarWorkflowGalleryButton/)

    const topBarText = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/workspace/DeckTopBar.tsx'), 'utf8')
    expect(topBarText).not.toContain('ConnectionStatusBadge')
    expect(topBarText).not.toContain('Typography')
  })

  it('全仓所有模态窗严禁渲染 DialogActions 底部栏，保持视野开阔统一', () => {
    const targets = [
      ...walkTsxFiles(path.join(REPO_ROOT, 'src/ui')),
      ...walkTsxFiles(path.join(REPO_ROOT, 'src/app')),
      path.join(REPO_ROOT, 'src/App.tsx'),
    ]
    const violations: string[] = []
    for (const full of targets) {
      const rel = path.relative(REPO_ROOT, full).replace(/\\/g, '/')
      const sf = ts.createSourceFile(full, fs.readFileSync(full, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const visit = (node: ts.Node) => {
        if (ts.isImportSpecifier(node) && (node.propertyName ?? node.name).text === 'DialogActions') {
          violations.push(`${rel}: imports DialogActions`)
        } else if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && jsxTagName(node) === 'DialogActions') {
          violations.push(`${rel}: renders <DialogActions>`)
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(violations).toEqual([])
  })
})
