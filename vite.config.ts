import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type DepOptimizationConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { devServerPort } from './scripts/lib/launch-config.mjs'

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url))

type DepOptimizePlugin = NonNullable<NonNullable<DepOptimizationConfig['esbuildOptions']>['plugins']>[number]

// ============================================================================
// Worker 专用依赖解析修正
//
// decode-named-character-reference 的 browser 条件指向 index.dom.js，该文件在
// 模块顶层调用 document.createElement，Worker 中会直接抛 "document is not defined"。
// 这里先按正常规则解析出真实入口，再把同目录下的 index.dom.js 换成纯 JS 的 index.js。
// ============================================================================
function pureDecodeNamedCharacterReference(): Plugin {
  return {
    name: 'agent-deck:decode-named-character-reference-pure',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (source !== 'decode-named-character-reference') return null

      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      if (!resolved) return null

      const cleanId = resolved.id.replace(/[?#].*$/, '')
      if (!/[\\/]index\.dom\.js$/.test(cleanId)) return null

      const pureEntry = path.join(path.dirname(cleanId), 'index.js')
      if (!existsSync(pureEntry)) {
        this.error(`decode-named-character-reference 缺少纯 JS 实现：${pureEntry}`)
      }

      return { id: pureEntry, moduleSideEffects: resolved.moduleSideEffects }
    },
  }
}

function pureDecodeNamedCharacterReferenceEsbuild(): DepOptimizePlugin {
  return {
    name: 'agent-deck:decode-named-character-reference-pure-esbuild',
    setup(build) {
      build.onResolve({ filter: /^decode-named-character-reference$/ }, (args) => {
        if (!args.importer) return null
        return { path: createRequire(args.importer).resolve('decode-named-character-reference') }
      })
    },
  }
}

// 开发期只读桥接：仅当侧车 URL 与令牌同时存在时注册，供浏览器开发模式读取连接信息。
// 环境变量缺失时不注册任何路由，普通开发服务器与 `vite build` 正式产物保持原行为。
function devBridgePlugin(): Plugin {
  return {
    name: 'agent-deck-dev-bridge',
    apply: 'serve',
    configureServer(server) {
      const url = process.env.AGENT_DECK_DEV_BACKEND_URL
      const token = process.env.AGENT_DECK_DEV_BACKEND_TOKEN
      if (!url || !token) return
      const dataDir = process.env.AGENT_DECK_DEV_DATA_DIR || ''
      const route = '/__agent_deck_dev_endpoint'
      server.middlewares.use((request, response, next) => {
        if (request.method !== 'GET' || request.url?.split('?')[0] !== route) {
          next()
          return
        }
        response.statusCode = 200
        response.setHeader('Content-Type', 'application/json; charset=utf-8')
        response.setHeader('Cache-Control', 'no-store')
        response.end(JSON.stringify({ url, token, dataDir }))
      })
    },
  }
}

export default defineConfig({
  cacheDir: process.env.AGENT_DECK_VITE_CACHE_DIR || path.join(ROOT_DIR, 'node_modules/.vite'),
  clearScreen: false,
  plugins: [react(), pureDecodeNamedCharacterReference(), devBridgePlugin()],
  worker: {
    format: 'es',
    // Vite 的 Worker 构建不会继承顶层 plugins，必须显式挂载同一条解析修正。
    plugins: () => [pureDecodeNamedCharacterReference()],
  },
  optimizeDeps: {
    esbuildOptions: {
      plugins: [pureDecodeNamedCharacterReferenceEsbuild()],
    },
  },
  server: {
    host: '127.0.0.1',
    // 端口取自启动配置（launch/launch.local.json 的 devServerPort），缺省 1444。
    port: devServerPort(),
    strictPort: true,
    watch: {
      // 构建产物与源码仓外的托管目录不参与文件监听，避免拖慢开发服务器首屏。
      ignored: [
        '**/src-tauri/**',
        '**/backend-go/**',
        '**/dist/**',
        '**/dist-app/**',
        '**/.tmp/**',
      ],
    },
  },
  envPrefix: ['VITE_', 'TAURI_'],
  build: {
    target: process.env.TAURI_PLATFORM === 'windows' ? 'chrome105' : 'safari13',
    minify: !process.env.TAURI_DEBUG ? 'esbuild' : false,
    sourcemap: !!process.env.TAURI_DEBUG,
    rollupOptions: {
      // workerEntry 保证渲染 Worker 分块始终随构建产出并通过 check-worker-bundle 校验；
      // 保留入口导出签名可避免 Rollup 裁空入口触发 empty chunk 告警。
      preserveEntrySignatures: 'exports-only',
      input: {
        main: 'index.html',
        workerEntry: 'src/render/worker/workerEntry.ts',
      },
    },
  },
})
