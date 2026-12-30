import { describe, expect, it, vi } from 'vitest'
import {
  createSchedulerHttpClient,
  normalizeSchedulerUrl,
  SchedulerApiError,
} from './httpClient'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('scheduler httpClient', () => {
  it('normalizeSchedulerUrl 校验协议并移除尾斜杠', () => {
    expect(normalizeSchedulerUrl('http://127.0.0.1:9380///')).toBe('http://127.0.0.1:9380')
    expect(normalizeSchedulerUrl('https://scheduler.local/api/')).toBe('https://scheduler.local/api')
    expect(() => normalizeSchedulerUrl('')).toThrow(SchedulerApiError)
    expect(() => normalizeSchedulerUrl('ftp://127.0.0.1:9380')).toThrow(SchedulerApiError)
    expect(() => normalizeSchedulerUrl('not-a-url')).toThrow(SchedulerApiError)
  })

  it('health 免鉴权探活并返回延迟，v1 路由统一通过 Bearer 请求头鉴权且不泄露密钥到 URL', async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: unknown }> = []
    const routes: Array<[string, unknown, number?]> = [
      ['/health', { status: 'ok', service: 'eucli-agent-scheduler', version: '0.5.0', active_sessions: 2, installed_plugins: 3 }],
      ['/v1/plugins/codex-agent?probe_options=true&cwd=%2Frepo', { plugin: { id: 'codex-agent' }, options: [] }],
      ['/v1/plugins/codex-agent/enable', { plugin: { id: 'codex-agent', enabled: true } }],
      ['/v1/plugins/codex-agent/config', { plugin: { id: 'codex-agent', user_config: { model: 'o3' } } }],
      ['/v1/plugins/import', { result: { plugin_id: 'zip-plug' }, plugin: { id: 'zip-plug' } }],
      ['/v1/plugins/codex-agent/install', { result: { plugin_id: 'codex-agent' }, plugin: { id: 'codex-agent' } }],
      ['/v1/plugins/codex-agent?purge_data=true', { removed: true, plugin_id: 'codex-agent', purged_data: true }],
      ['/v1/plugins', { plugins: [] }],
      ['/v1/sessions/s1/prompts', { turn: 1, queued: false, position: 0 }, 202],
      ['/v1/sessions/s1/steer', { turn: 1, outcome: 'injected' }],
      ['/v1/sessions/s1/permissions/perm-1', { answered: true, request_id: 'perm-1' }],
      ['/v1/sessions/s1/elicitations/elic-1', { answered: true, request_id: 'elic-1', status: 'submitted' }],
      ['/v1/sessions/s1/events?after_seq=5&limit=100', { events: [] }],
      ['/v1/sessions/s1', { record: { id: 's1', permission_policy: 'auto_approve_reads', options: { effort: 'medium' } }, snapshot: {}, queued_prompts: 0 }],
      ['/v1/sessions', { record: { id: 's1' }, snapshot: {}, queued_prompts: 0 }, 201],
    ]
    const fetchMock: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input)
      const headers = (init?.headers ?? {}) as Record<string, string>
      calls.push({ url, method: init?.method ?? 'GET', headers, body: init?.body })
      const hit = routes.find(([suffix]) => url.endsWith(suffix))
      return hit
        ? jsonResponse(hit[1], hit[2] ?? 200)
        : jsonResponse({ error: { code: 'not_found', message: 'unexpected route' } }, 404)
    })

    let tick = 100
    const client = createSchedulerHttpClient({
      baseUrl: 'http://127.0.0.1:9380/',
      apiKey: 'secret-bearer-key',
      fetchImpl: fetchMock,
      now: () => {
        tick += 14
        return tick
      },
    })

    const probe = await client.health()
    expect(probe.health.version).toBe('0.5.0')
    expect(probe.latencyMs).toBe(14)
    expect(calls[0].headers.Authorization).toBeUndefined()

    await client.listPlugins()
    await client.getPlugin('codex-agent', { probeOptions: true, cwd: '/repo' })
    await client.enablePlugin('codex-agent')
    await client.updatePluginConfig('codex-agent', { model: 'o3' })
    await client.importPluginZip(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))
    await client.installPlugin('codex-agent', '1.2.0')
    await client.uninstallPlugin('codex-agent', { purgeData: true })
    await client.createSession({ plugin_id: 'codex-agent', cwd: '/repo', permission_policy: 'manual' })
    await client.sendPrompt('s1', { blocks: [{ type: 'text', text: 'hello' }], queue: true })
    await client.steerSession('s1', { blocks: [{ type: 'text', text: 'change' }] })
    await client.answerPermission('s1', 'perm-1', { allow: true, option_id: 'allow_once' })
    await client.answerElicitation('s1', 'elic-1', { status: 'submitted', answers: { env: 'prod' } })
    await client.listEvents('s1', { afterSeq: 5, limit: 100 })
    const updated = await client.updateSession('s1', {
      permission_policy: 'auto_approve_reads',
      options: { effort: 'medium' },
    })
    expect(updated.record.permission_policy).toBe('auto_approve_reads')
    expect(updated.record.options).toEqual({ effort: 'medium' })

    // 验证所有 /v1/* 请求都使用 Bearer 头，且绝不把密钥放到查询串里
    const v1Calls = calls.slice(1)
    expect(v1Calls.length).toBe(14)
    for (const call of v1Calls) {
      expect(call.headers.Authorization).toBe('Bearer secret-bearer-key')
      expect(call.url).not.toContain('secret-bearer-key')
      expect(call.url).not.toContain('token=')
    }
    const patchCall = v1Calls.find((c) => c.method === 'PATCH' && c.url.endsWith('/v1/sessions/s1'))
    expect(patchCall).toBeTruthy()
    expect(JSON.parse(String(patchCall?.body))).toEqual({
      permission_policy: 'auto_approve_reads',
      options: { effort: 'medium' },
    })
    const zipCall = v1Calls.find((c) => c.url.endsWith('/v1/plugins/import'))
    expect(zipCall?.headers['Content-Type']).toBe('application/zip')
  })

  it('精确解析服务端结构化错误信封 { error: { code, message } }', async () => {
    const fetchMock: typeof fetch = vi.fn(async () =>
      jsonResponse(
        { error: { code: 'unauthorized', message: 'invalid bearer token' } },
        401,
      ),
    )
    const client = createSchedulerHttpClient({
      baseUrl: 'http://127.0.0.1:9380',
      apiKey: 'wrong-key',
      fetchImpl: fetchMock,
    })

    await expect(client.listPlugins()).rejects.toMatchObject({
      name: 'SchedulerApiError',
      status: 401,
      code: 'unauthorized',
      message: 'invalid bearer token',
    })
  })

  it('按命名预算超时取消挂起请求并抛出 timeout 错误', async () => {
    const fetchMock: typeof fetch = vi.fn((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('aborted')
          err.name = 'AbortError'
          reject(err)
        })
      })
    })
    const client = createSchedulerHttpClient({
      baseUrl: 'http://127.0.0.1:9380',
      apiKey: 'k',
      fetchImpl: fetchMock,
      timeouts: { healthMs: 25 },
    })

    await expect(client.health()).rejects.toMatchObject({
      name: 'SchedulerApiError',
      code: 'timeout',
    })
  })
})
