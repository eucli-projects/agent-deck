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

  it('所有提供破坏性删除/吊销入口的工作流与密钥管理组件必须挂载 ConfirmDialog 二次确认', () => {
    const files = [
      'src/ui/workflows/WorkflowNodeInspector.tsx',
      'src/ui/workflows/WorkflowCanvasMenus.tsx',
      'src/ui/workflows/WorkflowWorkbench.tsx',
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
})
