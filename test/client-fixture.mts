import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import type { TestContext } from 'node:test'
import { createElement } from 'react'
import * as jsx from 'react/jsx-runtime'
import { PATH, type Preset, type SwitchRequest, type SwitchResult } from '../src/protocol.ts'
import { createCommandTest } from './command-test.mts'

export const command = 'agent-preset-switch'
export const preview = { sessionId: 'session-1', from: 'standard' }
const impact = { removed: ['tool-fs'], disabled: ['subagents'], added: ['extra'] }
export const confirmed = { ...preview, target: 'minimal', confirmed: impact }
const presets: Preset[] = [
  { id: 'more', name: 'Workshop', description: 'More tools', impact: { removed: [], disabled: [], added: ['search'] } },
  { id: 'standard', impact: { removed: [], disabled: [], added: [] } },
  { id: 'minimal', name: 'Minimal', impact },
]

// Isolate the browser globals and module factory for each plugin instance.
const load = new Function('window', 'fetch', readFileSync(new URL('../client.js', import.meta.url), 'utf8'))
const primitives = {
  Button() {}, Menu() {}, MenuItemButton() {}, Modal() {}, Tag() {},
  IconAgentPresetOutlineRegular() {}, IconChevronDownOutlineRegular() {},
}

/** One header instance. Preserve hook values across explicit renders and run effects after rendering. */
function headerHooks() {
  const hooks = []
  let index = 0
  const pending = []
  const react = {
    createElement,
    useState(initial) {
      const i = index++
      if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial
      return [hooks[i], value => { hooks[i] = typeof value === 'function' ? value(hooks[i]) : value }]
    },
    useRef(current) { return hooks[index++] ??= { current } },
    useEffect(install, deps) {
      const i = index++
      if (sameDeps(hooks[i]?.deps, deps)) return
      pending.push(() => {
        hooks[i]?.cleanup?.()
        hooks[i] = { deps, cleanup: install() }
      })
    },
  }
  function sameDeps(before, after) {
    return before && after && before.length === after.length && after.every((v, i) => Object.is(v, before[i]))
  }
  return {
    react,
    render(component, props) {
      index = 0
      const tree = component(props)
      for (const effect of pending.splice(0)) effect()
      return tree
    },
    unmount() { for (const hook of hooks.splice(0)) hook?.cleanup?.() },
  }
}

export function createClient(t: TestContext, { locale = 'en', hover = true, contextMenus }: {
  locale?: string
  hover?: boolean
  contextMenus?: { close: () => void }
} = {}) {
  const app = createCommandTest({ locale, sessionId: preview.sessionId, catalog: [{ name: 'file', description: 'File' }] })
  const header = headerHooks()
  const posts: SwitchRequest[] = []
  const host = {
    presets,
    respond(request: SwitchRequest): SwitchResult | Promise<SwitchResult> {
      return request.target ? { kind: 'done' } : { kind: 'ready', presets: host.presets }
    },
  }
  const fetch = t.mock.fn(async (path, init) => {
    const body = JSON.parse(init.body)
    posts.push(body)
    return Response.json(await host.respond(body))
  })
  let plugin
  load({ matchMedia: () => ({ matches: hover }), __ModuleLoader__: { load(entry) {
    assert.equal(entry.id, '@miorin/dsh-agent-preset-switch')
    plugin = entry.factory(name => {
      if (name === 'react') return header.react
      if (name === 'react/jsx-runtime') return jsx
      if (name === '@deepseek-ai/dsh-client-ui-primitives') return primitives
      assert.fail(`Unexpected dependency ${name}`)
    })
  } } }, fetch)

  const effects = []
  const slots = []
  const session = {
    current: 'standard' as string | null | undefined,
    selectable: false,
    projections: { faceOf(key) {
      assert.equal(key, 'agentPreset')
      return { getSnapshot: () => session.current }
    } },
  }
  const binding = { sessionId: preview.sessionId, ctx: app.actx, session }
  app.locale.register('settings.agentPreset', { en: {
    presetStandardName: 'Standard', presetStandardDescription: 'Default tools.',
    presetChatName: 'Chat mode', presetChatDescription: 'Lightweight conversation without tools.',
  } })
  const ctx = {
    get: (name: string) => (name === 'contextMenus' ? contextMenus : undefined),
    commandUi: app.commandUi, inputTriggers: app.inputTriggers, locale: app.locale,
    conversation: { input: { for(actx) { assert.equal(actx, app.actx); return app.input } } },
    remote: { agentPresets: { list: async () => ({ ok: true, value: { presets: host.presets } }) } },
    sessions: {
      binding: id => id === preview.sessionId ? binding : undefined,
      sessionOf: actx => actx === app.actx ? binding.session : undefined,
      subagentAddress: () => undefined,
    },
    slots: {
      inject(owner, install) {
        assert.equal(owner, 'conversation.session.header.actions')
        return install()
      },
      register(options, component) {
        const entry = { options, component }
        slots.push(entry)
        return () => { slots.splice(slots.indexOf(entry), 1) }
      },
    },
    effect(install) {
      const dispose = install()
      effects.push(dispose)
      return dispose
    },
  }
  function unload() {
    header.unmount()
    for (const dispose of effects.splice(0).reverse()) dispose()
  }
  t.after(() => {
    unload()
    app.dispose()
    assert.deepEqual(app.requests, [], 'switches never dispatch a Host slash command')
    for (const { arguments: [path, init] } of fetch.mock.calls) {
      assert.equal(path, PATH)
      assert.equal(init.method, 'POST')
    }
  })
  plugin.apply(ctx)
  const translate = app.locale.bind(slots[0].options.locale)
  function render() {
    return header.render(slots[0].component, {
      sessionId: preview.sessionId, t: translate,
      useProjection: key => session.projections.faceOf(key).getSnapshot(),
      useSessions: select => select({ byId: { [preview.sessionId]: { projectionValues: {
        sessionListMetadata: { blank: false }, agentPresetSelectable: session.selectable, agentPreset: 'standard',
      } } } }),
    })
  }
  return { app, plugin, slots, session, host, posts, render, translate, unload, unmount: header.unmount }
}

export function elements(tree, type) {
  if (Array.isArray(tree)) return tree.flatMap(node => elements(node, type))
  if (!tree?.props) return []
  const matches = typeof type === 'function' ? type(tree) : tree.type === (primitives[type] ?? type)
  return [...(matches ? [tree] : []), ...elements(tree.props.children, type)]
}

export function element(tree, type) {
  const matches = elements(tree, type)
  assert.equal(matches.length, 1, `Expected one ${type}`)
  return matches[0]
}
