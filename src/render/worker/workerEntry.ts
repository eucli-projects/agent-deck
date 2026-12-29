// 后台分块的 Vite 构建入口：确保渲染 Worker 分块始终随应用产出并通过 bundle 自检。
export { createParserWorker } from './pool'
