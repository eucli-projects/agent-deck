// 独立窗口控制按钮组与顶栏非默认覆写可见徽章。

import { IconClose, IconMaximize, IconMinimize } from '../components/Icons'
import type { TopbarOverrideBadge } from '../launchOverrides'

export type WindowControlActions = {
  minimize: () => Promise<void> | void
  toggleMaximize: () => Promise<void> | void
  closeToTray: () => Promise<void> | void
}

function invokeQuietly(action: () => Promise<void> | void) {
  void Promise.resolve(action()).catch(() => {
    // 窗口动作在非桌面环境或窗口关闭竞态下可能拒绝，静默忽略
  })
}

export function StandaloneWindowControls({ actions }: { actions: WindowControlActions }) {
  return (
    <div className="reference-window-controls" data-window-controls="true" aria-label="窗口控制">
      <button type="button" aria-label="最小化" onClick={() => invokeQuietly(actions.minimize)}>
        <IconMinimize />
      </button>
      <button type="button" aria-label="最大化或还原" onClick={() => invokeQuietly(actions.toggleMaximize)}>
        <IconMaximize />
      </button>
      <button
        type="button"
        className="reference-close-button"
        aria-label="关闭到托盘"
        onClick={() => invokeQuietly(actions.closeToTray)}
      >
        <IconClose />
      </button>
    </div>
  )
}

export function TopbarOverrideBadgeButton(props: {
  badge: TopbarOverrideBadge
  onClick: () => void
}) {
  const { badge, onClick } = props
  return (
    <button
      type="button"
      className="reference-topbar-override-badge"
      data-launch-overrides-badge="true"
      data-launch-overrides-count={badge.count}
      title={badge.tooltip}
      aria-label={`查看当前 ${badge.count} 项非默认覆写`}
      onClick={onClick}
    >
      {badge.label}
    </button>
  )
}
