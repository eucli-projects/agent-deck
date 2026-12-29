// 面向 eucli-agent-scheduler 的插件商店与已安装插件视图模型。

export type PluginInstallStage =
  | 'idle'
  | 'downloading'
  | 'preparing'
  | 'draining'
  | 'probing'
  | 'migrating'
  | 'switching'
  | 'refreshing'
  | 'completed'
  | 'cancelled'
  | 'failed'

export type PluginInstallStateView = {
  pluginId: string
  action?: 'install' | 'update' | 'import' | (string & {})
  targetVersion?: string
  stage: PluginInstallStage
  cancellable: boolean
  receivedBytes?: number
  totalBytes?: number
  error?: string
}

export type StorePluginView = {
  id: string
  name: string
  description?: string
  installedVersion?: string
  latestVersion?: string
  updateAvailable: boolean
  compatible: boolean
  incompatibleReason?: string
  downloadSizeBytes?: number
  releaseNotes?: string
  upstreamCompatibility?: string
}

export type InstalledPluginHealthStatus = 'ready' | 'disabled' | 'unavailable'

export type InstalledPluginView = {
  id: string
  name: string
  description?: string
  version: string
  enabled: boolean
  running?: boolean
  healthStatus: InstalledPluginHealthStatus
  healthReason?: string
  capabilities?: readonly string[]
  source?: string
  configSchema?: Record<string, unknown>
  defaultConfig?: Record<string, unknown>
  userConfig?: Record<string, unknown>
}

const BUSY_STAGES = new Set<PluginInstallStage>([
  'downloading',
  'preparing',
  'draining',
  'probing',
  'migrating',
  'switching',
  'refreshing',
])

const STAGE_LABELS: Record<PluginInstallStage, string> = {
  idle: '空闲',
  downloading: '正在下载插件包',
  preparing: '正在解压与校验清单',
  draining: '正在排空旧版会话',
  probing: '正在隔离探活新版本',
  migrating: '正在执行插件数据迁移',
  switching: '正在原子切换版本',
  refreshing: '正在刷新插件注册表',
  completed: '已完成',
  cancelled: '已取消',
  failed: '操作失败',
}

export function isPluginInstallBusy(state: PluginInstallStateView | null | undefined): boolean {
  return Boolean(state && BUSY_STAGES.has(state.stage))
}

export function pluginInstallStageLabel(stage: PluginInstallStage): string {
  return STAGE_LABELS[stage] || stage
}

export function formatByteSize(value?: number): string {
  const bytes = Number(value)
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}
