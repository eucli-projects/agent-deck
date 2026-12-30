// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkflowNode } from '../../scheduler/types'
import { WorkflowNodeCanvas } from './WorkflowNodeCanvas'

const INITIAL_NODES: WorkflowNode[] = [
  {
    id: 'n1',
    name: '上游采集',
    kind: 'program',
    depends_on: [],
    register_output_as: '上游输出',
    command: 'node',
    args: ['-e', 'console.log("ok")'],
    cwd: '.',
  },
  {
    id: 'n2',
    name: '下游总结',
    kind: 'agent',
    depends_on: ['n1'],
    plugin_id: 'antigravity',
    cwd: '.',
    prompt: '汇总 {{上游输出}}',
  },
]

describe('WorkflowNodeCanvas ComfyUI 风格节点画布', () => {
  let host: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  afterEach(() => {
    if (root) {
      act(() => root!.unmount())
      root = null
    }
    host?.remove()
    host = null
  })

  it('全卡片点击立即可选，拖拽空白画布不会让右侧属性侧栏消失，且支持右键菜单添加节点', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    const onCommitGraphChange = vi.fn()

    act(() => {
      root!.render(
        <WorkflowNodeCanvas
          nodes={INITIAL_NODES}
          positions={{ n1: { x: 80, y: 80 }, n2: { x: 440, y: 120 } }}
          plugins={[]}
          onCommitGraphChange={onCommitGraphChange}
          onPreviewPositions={vi.fn()}
          onCommitDragPositions={vi.fn()}
          onLoadTemplate={vi.fn()}
          onOpenJson={vi.fn()}
        />,
      )
    })

    // 点击节点正文任意部位立即选中并打开右侧详情侧栏
    const nodeCard = host.querySelector('[data-graph-node-id="n2"]') as HTMLElement
    expect(nodeCard).not.toBeNull()
    expect(host.querySelector('[data-wire-edge="n1->n2"]')).not.toBeNull()
    act(() => {
      nodeCard.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1 }))
    })
    expect(host.querySelector('[data-testid="workflow-node-inspector"]')).not.toBeNull()

    // 在空白画布按下拖动平移，右侧详情侧栏必须保持打开不因失焦消失，且阻止浏览器默认划选文字
    const canvas = host.querySelector('[data-testid="workflow-node-canvas"]') as HTMLDivElement
    const downMouse = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
    act(() => {
      canvas.dispatchEvent(downMouse)
      canvas.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, pointerId: 2, clientX: 10, clientY: 10 }),
      )
      canvas.dispatchEvent(
        new PointerEvent('pointermove', { bubbles: true, button: 0, pointerId: 2, clientX: 60, clientY: 40 }),
      )
      canvas.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 2, clientX: 60, clientY: 40 }),
      )
    })
    expect(downMouse.defaultPrevented).toBe(true)
    expect(host.querySelector('[data-testid="workflow-node-inspector"]')).not.toBeNull()

    // 详情侧栏不直接裸露删除按钮，⋮ 菜单按钮靠左紧挨「节点属性」，经 ⋮ -> 删除节点 -> 二次确认弹窗才删除
    expect(host.querySelector('[aria-label="删除节点"]')).toBeNull()
    const headerLeft = host.querySelector('[data-testid="inspector-header-left"]') as HTMLElement
    const moreBtn = headerLeft?.querySelector('[data-testid="inspector-more-btn"]') as HTMLButtonElement
    expect(moreBtn).not.toBeNull()
    act(() => {
      moreBtn.click()
    })
    const deleteMenuItem = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes('删除节点'),
    ) as HTMLElement
    expect(deleteMenuItem).not.toBeNull()
    act(() => {
      deleteMenuItem.click()
    })
    // 点完菜单项尚未真正删除，必须先弹出二次确认框
    expect(onCommitGraphChange).not.toHaveBeenCalled()
    const confirmDeleteBtn = Array.from(document.querySelectorAll('button')).find((el) =>
      el.textContent?.includes('确认删除'),
    ) as HTMLButtonElement
    expect(confirmDeleteBtn).not.toBeNull()
    act(() => {
      confirmDeleteBtn.click()
    })
    expect(onCommitGraphChange).toHaveBeenCalledTimes(1)
    expect((onCommitGraphChange.mock.calls[0][0] as WorkflowNode[]).map((n) => n.id)).toEqual(['n1'])
    onCommitGraphChange.mockClear()

    // 主动再点选 n1 后点击关闭按钮，侧栏关闭
    const firstNodeCard = host.querySelector('[data-graph-node-id="n1"]') as HTMLElement
    act(() => {
      firstNodeCard.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 3 }))
    })
    const closeBtn = host.querySelector('[aria-label="收起节点属性"]') as HTMLButtonElement
    act(() => {
      closeBtn.click()
    })
    expect(host.querySelector('[data-testid="workflow-node-inspector"]')).toBeNull()

    // 空白画布右键弹出菜单并可添加 Agent 节点
    act(() => {
      canvas.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }),
      )
    })
    const menu = document.querySelector('[data-testid="canvas-context-menu"]')
    expect(menu).not.toBeNull()
    const addAgentItem = Array.from(menu!.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes('添加 Agent 节点'),
    ) as HTMLElement
    act(() => {
      addAgentItem.click()
    })
    expect(onCommitGraphChange).toHaveBeenCalledTimes(1)
    const nextNodes = onCommitGraphChange.mock.calls[0][0] as WorkflowNode[]
    expect(nextNodes).toHaveLength(3)
    expect(nextNodes[2].kind).toBe('agent')
  })

  it('悬停连线点击断开生效、右键节点不切换选中，且节点右键菜单经完整 pointerdown→click 后复制与断开连线均生效', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    const onCommitGraphChange = vi.fn()

    act(() => {
      root!.render(
        <WorkflowNodeCanvas
          nodes={INITIAL_NODES}
          positions={{ n1: { x: 80, y: 80 }, n2: { x: 440, y: 120 } }}
          plugins={[]}
          onCommitGraphChange={onCommitGraphChange}
          onPreviewPositions={vi.fn()}
          onCommitDragPositions={vi.fn()}
          onLoadTemplate={vi.fn()}
          onOpenJson={vi.fn()}
        />,
      )
    })

    const canvas = host.querySelector('[data-testid="workflow-node-canvas"]') as HTMLDivElement
    const setCaptureSpy = vi.fn()
    canvas.setPointerCapture = setCaptureSpy

    // 1. 先左键选中 n2，打开其详情侧栏
    const node2 = host.querySelector('[data-graph-node-id="n2"]') as HTMLElement
    act(() => {
      node2.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 10 }))
      canvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 10 }))
    })
    const inspectorBefore = host.querySelector('[data-testid="workflow-node-inspector"]') as HTMLElement
    expect(inspectorBefore).not.toBeNull()
    expect((inspectorBefore.querySelector('input[value="n2"]') as HTMLInputElement | null)?.value).toBe('n2')
    setCaptureSpy.mockClear()

    // 2. 右键点击未选中的 n1：只能弹出节点右键菜单，绝不能切换当前选中节点
    const node1 = host.querySelector('[data-graph-node-id="n1"]') as HTMLElement
    act(() => {
      node1.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 }))
    })
    const inspectorAfterRightClick = host.querySelector('[data-testid="workflow-node-inspector"]') as HTMLElement
    expect((inspectorAfterRightClick.querySelector('input[value="n2"]') as HTMLInputElement | null)?.value).toBe('n2')

    // 3. 模拟真实浏览器完整鼠标点击序列（pointerdown -> mousedown -> pointerup -> click）点击「复制节点」
    const findNodeMenuItem = (label: string) =>
      Array.from(document.querySelectorAll('[data-testid="node-context-menu"] [role="menuitem"]')).find((el) =>
        el.textContent?.includes(label),
      ) as HTMLElement | undefined

    const dupItem = findNodeMenuItem('复制节点')
    expect(dupItem).toBeDefined()
    act(() => {
      dupItem!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 11 }))
      dupItem!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    })
    // pointerdown 绝不能冒泡到画布把菜单提前关掉或触发画布 capture
    expect(setCaptureSpy).not.toHaveBeenCalled()
    expect(findNodeMenuItem('复制节点')).toBeDefined()
    act(() => {
      dupItem!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 11 }))
      dupItem!.click()
    })
    expect(onCommitGraphChange).toHaveBeenCalledTimes(1)
    expect((onCommitGraphChange.mock.calls[0][0] as WorkflowNode[])).toHaveLength(3)
    onCommitGraphChange.mockClear()

    // 4. 再次右键 n1，经完整 pointerdown -> click 点击「断开该节点全部连线」必须生效
    act(() => {
      node1.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 }))
    })
    const disconnectItem = findNodeMenuItem('断开该节点全部连线')
    expect(disconnectItem).toBeDefined()
    act(() => {
      disconnectItem!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 12 }))
      disconnectItem!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      disconnectItem!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 12 }))
      disconnectItem!.click()
    })
    expect(onCommitGraphChange).toHaveBeenCalledTimes(1)
    const afterDisconnectAll = onCommitGraphChange.mock.calls[0][0] as WorkflowNode[]
    expect(afterDisconnectAll.find((n) => n.id === 'n2')?.depends_on).toEqual([])
    onCommitGraphChange.mockClear()

    // 5. 悬停连线并在中点 × 按钮上执行完整 pointerdown -> click：不能触发画布平移捕获，且必须断开连线
    const wireGroup = host.querySelector('[data-wire-edge="n1->n2"]') as SVGGElement
    expect(wireGroup).not.toBeNull()
    act(() => {
      wireGroup.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    const wireDisconnectBtn = host.querySelector('[data-wire-disconnect="n1->n2"]') as SVGGElement
    expect(wireDisconnectBtn).not.toBeNull()
    act(() => {
      wireDisconnectBtn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 13 }))
      wireDisconnectBtn.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    })
    expect(setCaptureSpy).not.toHaveBeenCalled()
    act(() => {
      wireDisconnectBtn.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 13 }))
      wireDisconnectBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }))
    })
    expect(onCommitGraphChange).toHaveBeenCalledTimes(1)
    const afterWireClick = onCommitGraphChange.mock.calls[0][0] as WorkflowNode[]
    expect(afterWireClick.find((n) => n.id === 'n2')?.depends_on).toEqual([])
    onCommitGraphChange.mockClear()

    // 6. 直接点击连线宽热区（不仅是中点 ×）也必须阻止画布捕获并断开连线
    const wireHit = host.querySelector('[data-wire-hit="n1->n2"]') as SVGPathElement
    expect(wireHit).not.toBeNull()
    act(() => {
      wireHit.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 14 }))
      wireHit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
    })
    expect(setCaptureSpy).not.toHaveBeenCalled()
    act(() => {
      wireHit.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId: 14 }))
      wireHit.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }))
    })
    expect(onCommitGraphChange).toHaveBeenCalledTimes(1)
  })

  it('空白画布右键菜单经完整 pointerdown→click 后添加节点、自动排列与打开 JSON 均生效且不触发画布平移捕获', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    const onCommitGraphChange = vi.fn()
    const onOpenJson = vi.fn()

    act(() => {
      root!.render(
        <WorkflowNodeCanvas
          nodes={INITIAL_NODES}
          positions={{ n1: { x: 80, y: 80 }, n2: { x: 440, y: 120 } }}
          plugins={[]}
          onCommitGraphChange={onCommitGraphChange}
          onPreviewPositions={vi.fn()}
          onCommitDragPositions={vi.fn()}
          onLoadTemplate={vi.fn()}
          onOpenJson={onOpenJson}
        />,
      )
    })

    const canvas = host.querySelector('[data-testid="workflow-node-canvas"]') as HTMLDivElement
    const setCaptureSpy = vi.fn()
    canvas.setPointerCapture = setCaptureSpy

    const realClickMenuItem = (label: string, pointerId: number) => {
      const item = Array.from(
        document.querySelectorAll('[data-testid="canvas-context-menu"] [role="menuitem"]'),
      ).find((el) => el.textContent?.includes(label)) as HTMLElement | undefined
      expect(item).toBeDefined()
      act(() => {
        item!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId }))
        item!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      })
      expect(setCaptureSpy).not.toHaveBeenCalled()
      act(() => {
        item!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerId }))
        item!.click()
      })
    }

    // 1. 空白处右键 -> 添加纯程序节点
    act(() => {
      canvas.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 260, clientY: 180 }))
    })
    realClickMenuItem('添加纯程序节点', 21)
    expect(onCommitGraphChange).toHaveBeenCalledTimes(1)
    const afterAddProg = onCommitGraphChange.mock.calls[0][0] as WorkflowNode[]
    expect(afterAddProg).toHaveLength(3)
    expect(afterAddProg[2].kind).toBe('program')
    onCommitGraphChange.mockClear()

    // 2. 空白处右键 -> 自动排列全部节点
    act(() => {
      canvas.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 260, clientY: 180 }))
    })
    realClickMenuItem('自动排列全部节点', 22)
    expect(onCommitGraphChange).toHaveBeenCalledTimes(1)
    onCommitGraphChange.mockClear()

    // 3. 空白处右键 -> 查看 / 导入 JSON 源码
    act(() => {
      canvas.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 260, clientY: 180 }))
    })
    realClickMenuItem('查看 / 导入 JSON 源码', 23)
    expect(onOpenJson).toHaveBeenCalledTimes(1)
  })

  it('节点右键删除经二次确认防手滑，且编辑节点 ID 清空/重名拦截不关闭侧栏、合法改名级联更新依赖', () => {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)

    const onCommitGraphChange = vi.fn()

    act(() => {
      root!.render(
        <WorkflowNodeCanvas
          nodes={INITIAL_NODES}
          positions={{ n1: { x: 80, y: 80 }, n2: { x: 440, y: 120 } }}
          plugins={[]}
          onCommitGraphChange={onCommitGraphChange}
          onPreviewPositions={vi.fn()}
          onCommitDragPositions={vi.fn()}
          onLoadTemplate={vi.fn()}
          onOpenJson={vi.fn()}
        />,
      )
    })

    // 1. 节点右键「删除节点」必须弹二次确认弹窗，未点确认前不删
    const node1 = host.querySelector('[data-graph-node-id="n1"]') as HTMLElement
    act(() => {
      node1.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 120 }))
    })
    const delItem = Array.from(
      document.querySelectorAll('[data-testid="node-context-menu"] [role="menuitem"]'),
    ).find((el) => el.textContent?.includes('删除节点')) as HTMLElement
    expect(delItem).toBeDefined()
    act(() => {
      delItem.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 30 }))
      delItem.click()
    })
    expect(onCommitGraphChange).not.toHaveBeenCalled()
    const cancelBtn = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === '取消',
    ) as HTMLButtonElement
    expect(cancelBtn).toBeDefined()
    act(() => {
      cancelBtn.click()
    })
    expect(onCommitGraphChange).not.toHaveBeenCalled()

    // 2. 选中 n1，清空节点 ID 或改为重名 n2 时，右侧详情栏绝不消失且不污染图数据
    act(() => {
      node1.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 31 }))
    })
    const inspector = host.querySelector('[data-testid="workflow-node-inspector"]') as HTMLElement
    const idInput = inspector.querySelector('input[value="n1"]') as HTMLInputElement
    expect(idInput).not.toBeNull()

    const setVal = (val: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(idInput, val)
      idInput.dispatchEvent(new Event('input', { bubbles: true }))
    }

    act(() => {
      setVal('')
    })
    expect(host.querySelector('[data-testid="workflow-node-inspector"]')).not.toBeNull()
    expect(inspector.textContent).toContain('节点 ID 不能为空')
    expect(onCommitGraphChange).not.toHaveBeenCalled()

    act(() => {
      setVal('n2')
    })
    expect(inspector.textContent).toContain('已被其他节点占用')
    expect(onCommitGraphChange).not.toHaveBeenCalled()

    // 3. 输入合法新 ID 并回车提交：级联更新下游 n2.depends_on
    act(() => {
      setVal('step_upstream')
    })
    act(() => {
      idInput.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
    })
    expect(onCommitGraphChange).toHaveBeenCalledTimes(1)
    const renamedNodes = onCommitGraphChange.mock.calls[0][0] as WorkflowNode[]
    expect(renamedNodes.find((n) => n.id === 'step_upstream')).toBeDefined()
    expect(renamedNodes.find((n) => n.id === 'n2')?.depends_on).toEqual(['step_upstream'])
  })
})
