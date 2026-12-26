import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import * as connection from '@deepseek-ai/dsh-client-connection'
import * as plugin from '../index.js'
import { command, createClient, modal, modalButtons, tags } from './client-fixture.mts'

const preview = { sessionId: 'session-1', from: 'standard' }
const change = { ...preview, target: 'more' }
const empty = { removed: [], disabled: [], added: [] }
const error = code => ({ kind: 'error', code })
const row = (id, name = id, enabled = true) => ({ entryId: id, moduleName: `@deepseek-ai/dsh-${name}`, enabled })

function fakeHost() {
  const commits = []
  const warnings = []
  const events = []
  const current = { id: 'standard', name: 'Standard', description: 'Default tools', rows: [row('shell')] }
  const more = { id: 'more', rows: [row('shell'), row('search')] }
  const less = { id: 'less', rows: [] }
  const inventory = [current, more, less,
    { id: 'broken', broken: 'private diagnostic', rows: [] },
    { id: 'unknown', rows: [row('shell', 'shell', 'conditional')] },
  ]
  const session = {
    id: preview.sessionId, header: {},
    get seq() { return events.length },
    eventAt: i => events[i],
    append(type, data) { commits.push([type, data]) },
  }
  const agent = {
    id: session.id, session, ctx: {}, status: 'idle', inbox: { nextStep: [], nextTurn: [] },
    runMaintenance(task) {
      commits.push('maintenance')
      return task(new AbortController().signal)
    },
  }
  let route, dispose
  const ctx = {
    effect(install) { dispose = install() },
    connection: { fetch: { register(value) {
      assert.equal(route, undefined)
      route = value
      return () => { route = undefined }
    } } },
    logger: { warn: (...args) => warnings.push(args) },
    agents: { get: () => agent, turnBoundaryOf: () => ({ openTurnStartSeq: null }) },
    sessionController: { resolveAgent: async id => id === agent.id ? { agent } : { error: 'missing' } },
    agentPresets: {
      presetForSession: () => current.id,
      composedPreset: () => current.id,
      inspectCompositions: () => [{ id: current.id, modules: current.rows.filter(r => r.enabled) }],
      compositionInventory: async () => inventory,
      async recompose(context, id) {
        assert.equal(context, agent.ctx)
        commits.push(['recompose', id])
        return { id }
      },
    },
  }
  plugin.apply(ctx)
  async function post(input, signal) {
    const request = new Request(`http://localhost${route.path}`, {
      method: 'POST', body: typeof input === 'string' ? input : JSON.stringify(input), signal,
    })
    const response = await route.fetch(request)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    return response.json()
  }
  return { ctx, agent, events, current, more, less, inventory, commits, warnings, post, dispose }
}

test('native Connection admits only the owner POST and unregisters the route on disposal', async t => {
  const host = fakeHost()
  const ctx = new Context()
  const transport = ctx.plugin(connection)
  t.after(() => transport.dispose())
  await transport.await()
  for (const key of ['agents', 'agentPresets', 'sessionController']) ctx.provide(key, host.ctx[key])
  const scope = ctx.plugin(plugin)
  await scope.await()
  const handler = ctx.connection.createSharedFetchHandler('/api')
  const send = (method, kind) => handler.fetch(new Request('http://localhost/api/dsh-agent-preset-switch', {
    method, body: method === 'POST' ? JSON.stringify(change) : undefined,
  }), { principal: { kind } })
  assert.equal((await send('POST', 'guest')).status, 403)
  assert.equal((await send('GET', 'owner')).status, 404)
  assert.deepEqual(host.commits, [])
  assert.deepEqual(await (await send('POST', 'owner')).json(), { kind: 'done' })
  await scope.dispose()
  assert.equal((await send('POST', 'owner')).status, 404)
})

test('the menu and direct input both send the reviewed impact to the built host route', async t => {
  const server = fakeHost()
  const { app, host, render, act } = createClient(t)
  host.respond = server.post
  render()
  await app.flush()
  await app.edit(`/${command}`)
  app.pick(command)
  await app.flush()
  app.popup.setSearch('less')
  await app.popup.select(0)
  assert.match(app.popupState().confirming.confirmation.description, /shell/)
  server.current.rows.push(row('filesystem'))
  app.popup.acknowledge(true)
  await app.popup.confirm()
  assert.match(String(app.errors.shift()), /onSelect failed.*changed/)
  assert.deepEqual(server.commits, [])
  app.popup.dismiss()

  await app.edit(`/${command} less`)
  const { claim } = await app.adjudicate()
  let submission!: ReturnType<typeof claim.submit>
  await act(async () => {
    submission = claim.submit('less', app.actx, [])
    await app.flush()
  })
  const dialog = modal(render())
  assert.ok(dialog)
  assert.deepEqual(tags(dialog).map(tag => tag.textContent), ['shell', 'filesystem'])
  assert.deepEqual(server.commits, [])
  act(() => { modalButtons(dialog)[1].click() })
  assert.equal((await submission).kind, 'success')
  assert.deepEqual(server.commits, ['maintenance', ['recompose', 'less'], ['agent-preset/selected', { agentPreset: 'less' }]])
})

test('rejects malformed input before resolving a session', async () => {
  const host = fakeHost()
  host.ctx.sessionController.resolveAgent = () => assert.fail('should not resolve')
  for (const input of ['{', null, {}, { ...preview, from: 1 }, { ...change, sessionId: 'a b' },
    { ...change, target: null }, { ...change, target: '' }, { ...change, target: 'a b' },
    { ...preview, confirmed: empty }, { ...change, target: 'x'.repeat(65537) }]) {
    assert.deepEqual(await host.post(input), error('invalid'))
  }
  assert.deepEqual(host.commits, [])
})

test('previews effective rows, matching anonymous copies once and detecting replacement under one ID', async () => {
  const host = fakeHost()
  host.current.rows = [row('shell'), row('slot', 'old'), row('off', 'off', false),
    row('1234abcd', 'file'), row('fedcba98', 'file'), row(null, 'skill')]
  host.more.rows = [row('shell', 'shell', false), row('slot', 'new'), row('unused', 'unused', false),
    row('11112222', 'file', false), row('33334444', 'file'), row('aaaaaaaa', 'skill')]
  const result = await host.post(preview)
  assert.equal(result.kind, 'ready')
  assert.deepEqual(result.presets.map(p => p.id), ['standard', 'more', 'less'])
  assert.deepEqual(result.presets[0], { id: 'standard', name: 'Standard', description: 'Default tools', impact: empty })
  assert.deepEqual(result.presets[1].impact, {
    removed: ['slot (old)'], disabled: ['shell', 'file'], added: ['slot (new)'],
  })
  assert.deepEqual(result.presets[2].impact.removed, ['shell', 'slot (old)', 'file', 'file', 'skill'])
  assert.deepEqual(host.commits, [])
})

test('no-op keeps the log untouched and a purely additive switch commits once under maintenance', async () => {
  const host = fakeHost()
  host.current.rows.push(row('search', 'search', false))
  assert.deepEqual((await host.post(preview)).presets[1].impact, { ...empty, added: ['search'] })
  assert.deepEqual(await host.post({ ...preview, target: preview.from }), { kind: 'done' })
  assert.deepEqual(host.commits, [])
  assert.deepEqual(await host.post(change), { kind: 'done' })
  assert.deepEqual(host.commits, ['maintenance', ['recompose', 'more'], ['agent-preset/selected', { agentPreset: 'more' }]])
})

test('requires the exact fresh impact, including additions, even for a direct POST', async () => {
  const host = fakeHost()
  const request = { ...preview, target: 'less' }
  const confirmed = (await host.post(preview)).presets[2].impact
  for (const value of [undefined, true, null, empty, { ...confirmed, extra: true }, { removed: ['shell'] }]) {
    assert.deepEqual(await host.post({ ...request, confirmed: value }), error('stale'))
  }
  host.less.rows.push(row('search'))
  assert.deepEqual(await host.post({ ...request, confirmed }), error('stale'))
  host.less.rows.push(row('shell', 'shell', false))
  assert.deepEqual(await host.post({ ...request, confirmed: { ...confirmed, added: ['search'] } }), error('stale'))
  assert.deepEqual(host.commits, [])
  const fresh = (await host.post(preview)).presets[2].impact
  assert.deepEqual(await host.post({ ...request, confirmed: fresh }), { kind: 'done' })
  assert.deepEqual(host.commits.at(-1), ['agent-preset/selected', { agentPreset: 'less' }])
})

test('rejects missing or broken presets, mismatched identities, stale revisions and subagents', async () => {
  const host = fakeHost()
  for (const target of ['broken', 'missing', 'unknown']) {
    assert.deepEqual(await host.post({ ...preview, target }), error('unavailable'))
  }
  assert.deepEqual(await host.post({ ...change, sessionId: 'missing' }), error('unavailable'))
  assert.deepEqual(await host.post({ ...change, from: 'less' }), error('stale'))
  host.agent.session.header.origin = 'subagent'
  assert.deepEqual(await host.post(change), error('unavailable'))
  assert.deepEqual(host.commits, [])
  for (const [method, value] of [['presetForSession', null], ['composedPreset', 'other'],
    ['inspectCompositions', [{ id: 'standard', modules: [row('retained')] }]]]) {
    const h = fakeHost()
    h.ctx.agentPresets[method] = () => value
    assert.deepEqual(await h.post(change), error('stale'))
    assert.deepEqual(h.commits, [])
  }
})

test('rechecks identity, queues, active turn and compaction after the inventory audit', async () => {
  for (const [code, mutate] of [
    ['unavailable', h => { h.agent.session.id = 'session-2' }],
    ['unavailable', h => { h.current.broken = 'private diagnostic' }],
    ['unavailable', h => { h.ctx.agents.get = () => ({ ...h.agent }) }],
    ['stale', h => { h.ctx.agentPresets.composedPreset = () => 'changed' }],
    ['busy', h => { h.agent.status = 'running' }],
    ['busy', h => h.agent.inbox.nextStep.push({})],
    ['busy', h => h.agent.inbox.nextTurn.push({})],
    ['busy', h => { h.ctx.agents.turnBoundaryOf = () => ({ openTurnStartSeq: 0 }) }],
    ['busy', h => { h.agent.runMaintenance = () => { throw new Error('maintenance in progress') } }],
    ['compacting', h => h.events.push({ type: 'compaction/start' }, { type: 'compaction/summary' })],
  ]) {
    const host = fakeHost()
    host.ctx.agentPresets.compositionInventory = async () => { mutate(host); return host.inventory }
    assert.deepEqual(await host.post(change), error(code))
    assert.deepEqual(host.commits, [])
  }
})

test('a previous lifecycle or completed compaction does not block the switch', async () => {
  for (const type of ['session/end-seed', 'compaction/end']) {
    const host = fakeHost()
    host.events.push({ type: 'compaction/start' })
    assert.deepEqual(await host.post(change), error('compacting'))
    assert.deepEqual(host.commits, [])
    host.events.push({ type })
    assert.deepEqual(await host.post(change), { kind: 'done' })
  }
})

test('cancellation and disposal prevent a pending audit from committing', async () => {
  for (const dispose of [true, false]) {
    const host = fakeHost()
    const controller = new AbortController()
    host.ctx.agentPresets.compositionInventory = async () => {
      if (dispose) await host.dispose()
      else controller.abort()
      return host.inventory
    }
    assert.deepEqual(await host.post(change, controller.signal), error('unavailable'))
    assert.deepEqual(host.commits, [])
  }
})

test('reserves just the requested session before resolving its Agent', async () => {
  const host = fakeHost()
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  host.ctx.sessionController.resolveAgent = async id => {
    if (id !== preview.sessionId) return { error: 'missing' }
    started.resolve()
    return pending.promise
  }
  const first = host.post(change)
  await started.promise
  assert.deepEqual(await host.post(change), error('busy'))
  assert.deepEqual(await host.post({ ...change, sessionId: 'different' }), error('unavailable'))
  pending.resolve({ agent: host.agent })
  assert.deepEqual(await first, { kind: 'done' })
  assert.equal(host.commits.length, 3)
})

test('holds the session until recompose settles, keeps errors private and releases the lock for retry', async () => {
  const host = fakeHost()
  const recompose = host.ctx.agentPresets.recompose
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  host.ctx.agentPresets.recompose = () => { started.resolve(); return pending.promise }
  const first = host.post(change)
  await started.promise
  assert.deepEqual(await host.post(change), error('busy'))
  assert.deepEqual(await host.post(preview), error('busy'))
  pending.reject(new Error('private diagnostic'))
  assert.deepEqual(await first, error('failed'))
  assert.equal(host.warnings.length, 1)
  assert.deepEqual(host.commits, ['maintenance'])
  host.ctx.agentPresets.recompose = recompose
  assert.deepEqual(await host.post(change), { kind: 'done' })
})
