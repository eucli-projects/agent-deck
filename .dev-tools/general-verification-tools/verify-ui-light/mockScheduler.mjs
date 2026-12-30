// verify-ui-light 专用零依赖 loopback 模拟调度服务端：
// 覆盖健康探活、插件列表与选项探测、会话创建/查询/热更新（PATCH）、事件回放与实时 SSE 推送。
import http from 'node:http'

export const MOCK_PLUGIN = {
  id: 'antigravity',
  name: 'Antigravity Native ACP Plugin',
  description: 'Mock Antigravity plugin for UI verification',
  version: '0.1.0',
  enabled: true,
  running: false,
  health: { status: 'ready' },
  capabilities: {
    resume: true,
    multimodalImage: true,
    steering: false,
    elicitation: false,
    configOptions: true,
    commands: true,
    plan: true,
    usage: true,
  },
  options: [
    {
      id: 'model',
      name: 'Model',
      category: 'model',
      option_type: 'select',
      choices: [
        { value: 'gemini-pro', label: 'Gemini Pro' },
        { value: 'gemini-neon', label: 'Gemini Neon' },
      ],
      default_value: 'gemini-pro',
    },
    {
      id: 'effort',
      name: 'Effort',
      category: 'effort',
      option_type: 'select',
      choices: [
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
      ],
      default_value: 'high',
    },
    {
      id: 'sandbox',
      name: 'Sandbox',
      description: 'Run with sandbox restrictions',
      category: 'other',
      option_type: 'boolean',
      default_value: false,
    },
  ],
  user_config: {},
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

function cloneDescriptorsWithValues(optionsMap) {
  return MOCK_PLUGIN.options.map((opt) => ({
    ...opt,
    current_value:
      opt.id in optionsMap
        ? optionsMap[opt.id]
        : opt.current_value !== undefined
          ? opt.current_value
          : opt.default_value,
  }))
}

function extractPromptText(body) {
  if (typeof body?.text === 'string' && body.text.trim()) return body.text.trim()
  if (Array.isArray(body?.blocks)) {
    const textBlock = body.blocks.find((b) => b && b.type === 'text' && typeof b.text === 'string')
    if (textBlock) return textBlock.text.trim()
  }
  return ''
}

export function startMockSchedulerServer(port, expectedKey) {
  return new Promise((resolve, reject) => {
    const stats = {
      healthCalls: 0,
      pluginsCalls: 0,
      sessionsCalls: 0,
      createSessionCalls: 0,
      patchCalls: 0,
      patchBodies: [],
      promptCalls: 0,
      authRejected: 0,
    }
    const sessions = new Map()
    const eventsBySession = new Map()
    const sseClients = new Map()
    let sessionSeq = 0

    const pushEvent = (sessionId, body, turn = null) => {
      const session = sessions.get(sessionId)
      if (!session) return null
      const list = eventsBySession.get(sessionId) ?? []
      const nextSeq = (session.snapshot.last_seq ?? 0) + 1
      const ts = new Date().toISOString()
      const event = {
        v: 1,
        seq: nextSeq,
        ts,
        session_id: sessionId,
        turn,
        ...body,
      }
      list.push(event)
      eventsBySession.set(sessionId, list)
      session.record.last_seq = nextSeq
      session.record.updated_at = ts
      session.record.last_activity_at = ts
      session.snapshot.last_seq = nextSeq

      const clients = sseClients.get(sessionId)
      if (clients) {
        const frame = `id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`
        for (const res of clients) {
          res.write(frame)
        }
      }
      return event
    }

    const sendJson = (res, status, body) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify(body))
    }

    const handleSessionRoutes = async (req, res, parsedUrl) => {
      const pathname = parsedUrl.pathname
      if (req.method === 'GET' && pathname === '/v1/sessions') {
        stats.sessionsCalls += 1
        sendJson(res, 200, { sessions: Array.from(sessions.values()) })
        return true
      }

      if (req.method === 'POST' && pathname === '/v1/sessions') {
        stats.createSessionCalls += 1
        const body = await readJsonBody(req)
        sessionSeq += 1
        const id = `sess-ui-light-${sessionSeq}`
        const now = new Date().toISOString()
        const initialOptions = {
          model: 'gemini-pro',
          effort: 'high',
          ...(body?.options && typeof body.options === 'object' ? body.options : {}),
        }
        const detail = {
          record: {
            id,
            plugin_id: String(body?.plugin_id || MOCK_PLUGIN.id),
            cwd: String(body?.cwd || '.'),
            state: 'idle',
            options: initialOptions,
            permission_policy: String(body?.permission_policy || 'manual'),
            idle_ttl_secs: 600,
            last_seq: 0,
            created_at: now,
            updated_at: now,
            last_activity_at: now,
          },
          snapshot: {
            state: 'idle',
            last_seq: 0,
            assistant_chars: 0,
            assistant_text_preview: '',
            active_tools: [],
            plan: [],
            pending_permissions: [],
            pending_elicitation: null,
            options: cloneDescriptorsWithValues(initialOptions),
            usage: {},
            last_error: null,
          },
          queued_prompts: 0,
        }
        sessions.set(id, detail)
        eventsBySession.set(id, [])
        sendJson(res, 201, detail)
        return true
      }

      const singleMatch = /^\/v1\/sessions\/([^/]+)$/.exec(pathname)
      if (singleMatch) {
        const sid = decodeURIComponent(singleMatch[1])
        const detail = sessions.get(sid)
        if (!detail) {
          sendJson(res, 404, { error: { code: 'not_found', message: `unknown session ${sid}` } })
          return true
        }
        if (req.method === 'GET') {
          sendJson(res, 200, detail)
          return true
        }
        if (req.method === 'PATCH') {
          const body = await readJsonBody(req)
          stats.patchCalls += 1
          stats.patchBodies.push(body)
          if (typeof body?.permission_policy === 'string') {
            detail.record.permission_policy = body.permission_policy
            pushEvent(sid, {
              type: 'config.changed',
              option: 'permission_policy',
              value: body.permission_policy,
            })
          }
          if (body?.options && typeof body.options === 'object') {
            detail.record.options = { ...detail.record.options, ...body.options }
            detail.snapshot.options = cloneDescriptorsWithValues(detail.record.options)
            for (const [optId, optVal] of Object.entries(body.options)) {
              pushEvent(sid, {
                type: 'config.changed',
                option: optId,
                value: String(optVal),
              })
            }
          }
          sendJson(res, 200, detail)
          return true
        }
      }

      const subMatch = /^\/v1\/sessions\/([^/]+)\/(events|stream|prompts)$/.exec(pathname)
      if (!subMatch) return false
      const sid = decodeURIComponent(subMatch[1])
      const action = subMatch[2]
      const detail = sessions.get(sid)
      if (!detail) {
        sendJson(res, 404, { error: { code: 'not_found', message: `unknown session ${sid}` } })
        return true
      }

      if (action === 'events' && req.method === 'GET') {
        const afterSeq = Number(parsedUrl.searchParams.get('after_seq') || 0)
        const events = (eventsBySession.get(sid) ?? []).filter((ev) => ev.seq > afterSeq)
        sendJson(res, 200, { events })
        return true
      }

      if (action === 'stream' && req.method === 'GET') {
        const afterSeq = Number(parsedUrl.searchParams.get('after_seq') || 0)
        res.statusCode = 200
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
        res.setHeader('Cache-Control', 'no-cache')
        res.setHeader('Connection', 'keep-alive')
        res.flushHeaders?.()
        res.write(': connected\n\n')
        for (const ev of eventsBySession.get(sid) ?? []) {
          if (ev.seq > afterSeq) {
            res.write(`id: ${ev.seq}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`)
          }
        }
        if (!sseClients.has(sid)) sseClients.set(sid, new Set())
        sseClients.get(sid).add(res)
        req.on('close', () => {
          sseClients.get(sid)?.delete(res)
        })
        return true
      }

      if (action === 'prompts' && req.method === 'POST') {
        stats.promptCalls += 1
        const body = await readJsonBody(req)
        const promptText = extractPromptText(body)
        const turn = (detail.record.current_turn ?? 0) + 1
        detail.record.current_turn = turn
        detail.snapshot.current_turn = turn
        sendJson(res, 202, { turn, queued: false, position: 0 })

        pushEvent(
          sid,
          {
            type: 'prompt.received',
            text: promptText,
            blocks: [{ type: 'text', text: promptText }],
          },
          turn,
        )
        pushEvent(
          sid,
          {
            type: 'turn.started',
            prompt: promptText,
            blocks: [{ type: 'text', text: promptText }],
          },
          turn,
        )
        pushEvent(
          sid,
          {
            type: 'message.delta',
            text: '你好！我是 **Agent Deck** 实时验证助手。\n\n- 助手消息已采用无卡片透明画布排版\n- 可在输入框底栏随时切换权限策略与运行选项',
          },
          turn,
        )
        pushEvent(
          sid,
          {
            type: 'turn.finished',
            stop_reason: 'end_turn',
            usage: { input_tokens: 18, output_tokens: 46, context_used: 4000, context_size: 100000 },
          },
          turn,
        )
        return true
      }
      return false
    }

    const server = http.createServer(async (req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Authorization, Content-Type, Accept, Cache-Control, Last-Event-ID',
      )
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS')
      if (req.method === 'OPTIONS') {
        res.statusCode = 204
        res.end()
        return
      }
      const parsedUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`)
      const pathname = parsedUrl.pathname
      if (pathname === '/health') {
        stats.healthCalls += 1
        sendJson(res, 200, {
          status: 'ok',
          service: 'eucli-agent-scheduler',
          version: '0.2.1-ui-light',
          active_sessions: sessions.size,
          installed_plugins: 1,
        })
        return
      }
      const auth = String(req.headers.authorization || '')
      if (auth !== `Bearer ${expectedKey}`) {
        stats.authRejected += 1
        sendJson(res, 401, { error: { code: 'unauthorized', message: 'invalid bearer key' } })
        return
      }
      if (pathname === '/v1/plugins') {
        stats.pluginsCalls += 1
        sendJson(res, 200, { plugins: [MOCK_PLUGIN] })
        return
      }
      if (pathname === `/v1/plugins/${MOCK_PLUGIN.id}`) {
        sendJson(res, 200, { plugin: MOCK_PLUGIN, options: MOCK_PLUGIN.options })
        return
      }
      try {
        if (await handleSessionRoutes(req, res, parsedUrl)) return
      } catch (error) {
        sendJson(res, 400, { error: { code: 'invalid_input', message: String(error?.message || error) } })
        return
      }
      sendJson(res, 404, { error: { code: 'not_found', message: `unknown route ${pathname}` } })
    })

    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${port}`,
        stats,
        close: () =>
          new Promise((done) => {
            for (const set of sseClients.values()) {
              for (const clientRes of set) {
                try {
                  clientRes.end()
                } catch {
                  // SSE 响应已结束时忽略
                }
              }
            }
            sseClients.clear()
            server.closeAllConnections?.()
            server.close(() => done())
          }),
      })
    })
  })
}
