import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { HostConnectionService } from '@deepseek-ai/dsh-client-connection'
import { installConnection } from '@deepseek-ai/dsh-client-connection/client'
import { apply, registerRoutes } from '../lib/index.js'

test('exact routes coexist with the official shared-channel interceptor and preserve RPC envelopes', async () => {
  const ctx = new Context()
  const host = new HostConnectionService(ctx, [])
  const gateway = host.rpc.intercept('/api', () => true, async () => ({ ok: true, value: 'gateway' }))
  const answers = []
  const routes = registerRoutes(host, {
    status: async () => ({ configured: false, writable: true }),
    answer: (...args) => answers.push(args),
  })
  const handler = host.createSharedFetchHandler('/api')
  const post = (operation, overrides = {}, peer = host.browserPeer) => handler.fetch(new Request(`http://localhost/api/dsh-oauth.${operation}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'client-request', rpcId: 'test-id', method: `dsh-oauth.${operation}`,
      payload: { provider: 'github-copilot', id: 'attempt', promptId: 'prompt', value: '' }, ...overrides }),
  }), peer)
  try {
    assert.equal((await post('begin', {}, { principal: { kind: 'guest' } })).status, 403)
    assert.deepEqual(await (await post('status')).json(), { type: 'server-response', rpcId: 'test-id',
      result: { ok: true, value: { configured: false, writable: true } } })
    assert.equal((await (await post('answer')).json()).result.ok, true)
    assert.deepEqual(answers, [['github-copilot', 'attempt', 'prompt', '']])
    assert.equal((await post('answer', { method: 'dsh-oauth.logout' })).status, 400)
    assert.equal((await post('status', { type: 'wrong' })).status, 400)
    assert.equal((await (await post('status', { payload: { provider: 'unknown' } })).json()).result.ok, false)
    const fallback = await handler.fetch(new Request('http://localhost/api/official.method', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'client-request', rpcId: 'fallback', method: 'official.method', payload: {} }),
    }), host.browserPeer)
    assert.equal((await fallback.json()).result.value, 'gateway')
  } finally {
    for (const dispose of routes) await dispose()
    await gateway()
    await ctx.fiber.dispose()
  }
})

test('DSH client and host resolve existing pi-ai grants through the installed plugin', async () => {
  const ctx = new Context()
  const client = new Context()
  try {
    const host = new HostConnectionService(ctx, [])
    const keys = []
    ctx.provide('credentials', {
      async describeRecord(key) {
        keys.push(key)
        return { configured: true, kind: 'grant', writable: true }
      },
    })
    apply(ctx)
    const handler = host.createSharedFetchHandler('/api')
    installConnection(client, { transport: {
      fetch: (url, init) => handler.fetch(new Request(new URL(url, 'http://localhost/'), init), host.browserPeer),
    } })
    await new Promise(resolve => setImmediate(resolve))
    for (const provider of ['openai-codex', 'github-copilot']) {
      const result = await client.connection.rpc.call('/api', 'dsh-oauth.status', { provider })
      assert.deepEqual(result, { ok: true, value: { configured: true, writable: true } })
    }
    assert.deepEqual(keys, ['llm-pi-ai/openai-codex', 'llm-pi-ai/github-copilot'])
  } finally {
    await client.fiber.dispose()
    await ctx.fiber.dispose()
  }
})
