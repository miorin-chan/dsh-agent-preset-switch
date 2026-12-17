import assert from 'node:assert/strict'
import { test } from 'node:test'

/** Capture the module registration the browser module loader would receive. */
let registration
globalThis.window = {
  __ModuleLoader__: {
    load(entry) {
      registration = entry
    },
  },
}
await import('../client.js')

assert.equal(registration.id, '@miorin/dsh-preset-switch')

const Fragment = Symbol.for('react.fragment')
function makeElement(type, props = {}, key) {
  const raw = props?.children
  const children = raw === undefined ? [] : Array.isArray(raw) ? raw.flat() : [raw]
  const finalProps = key === undefined ? (props ?? {}) : { ...(props ?? {}), key }
  return { type, props: finalProps, children }
}

/** React, jsx-runtime, and primitives stubs: enough for component trees, no page needed. */
const reactStub = {
  useState: value => [typeof value === 'function' ? value() : value, () => undefined],
  useEffect: () => undefined,
  useRef: () => ({ current: null }),
  useMemo: factory => factory(),
}
const jsxRuntimeStub = {
  Fragment,
  jsx: makeElement,
  jsxs: makeElement,
}
const primitivesStub = {
  Button: props => makeElement('Button', props),
  IconChevronDownOutlineRegular: props => makeElement('IconChevronDownOutlineRegular', props),
  Menu: props => makeElement('Menu', props),
  MenuItemButton: props => makeElement('MenuItemButton', props),
  Modal: props => makeElement('Modal', props),
  Tag: props => makeElement('Tag', props),
}
const plugin = registration.factory(name => {
  if (name === 'react') return reactStub
  if (name === 'react/jsx-runtime') return jsxRuntimeStub
  if (name === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error(`unexpected module ${name}`)
})

/** A minimal host: recorded effects, a locale service, and a slot registry. */
function fakeContext() {
  const effects = []
  const registered = new Map()
  const slots = []
  const sources = []
  const ctx = {
    effect(install, label) {
      const dispose = install()
      effects.push({ label, dispose })
      return dispose
    },
    locale: {
      register(namespace, labels) {
        registered.set(namespace, labels)
        return () => {
          registered.delete(namespace)
        }
      },
      bind() {
        return key => key
      },
      getLocale: () => ({ active: 'en' }),
    },
    inputTriggers: {
      registerSource(source) {
        sources.push(source)
        return () => { sources.length = 0 }
      },
    },
    slots: {
      inject(owner, install) {
        return install()
      },
      register(options, component) {
        slots.push({ options, component })
        return () => {
          slots.length = 0
        }
      },
    },
    remote: {
      agentPresets: {
        list: async () => ({ ok: true, value: { presets: [] } }),
        read: async () => ({ ok: true, value: { content: '' } }),
      },
    },
    sessions: { binding: () => undefined, subagentAddress: () => undefined },
  }
  return { ctx, effects, registered, slots, sources }
}

test('declares the services it injects', () => {
  // `remote` alone gives the namespace table; each namespace is its own service.
  assert.deepEqual(plugin.inject, ['locale', 'slots', 'sessions', 'inputTriggers', 'remote', 'remote.agentPresets'])
})

test('registers labels, the slash source, and the header action, then releases them', () => {
  const { ctx, effects, registered, slots, sources } = fakeContext()
  plugin.apply(ctx)

  assert.equal(effects.length, 3, 'locale, slash source, and header registrations are effects')
  assert.equal(sources[0].trigger, '/')
  assert.ok(registered.has('dsh-preset-switch'), 'labels live under the plugin id')
  assert.equal(Object.keys(registered.get('dsh-preset-switch')).length, 8, 'every locale has labels')
  assert.equal(slots.length, 1, 'one header action')
  assert.equal(slots[0].options.name, 'conversation.session.header.actions')
  assert.equal(slots[0].options.id, 'preset-switch')
  assert.equal(slots[0].options.order, -9, 'follows the shipped label at -10')
  assert.equal(slots[0].options.locale, 'dsh-preset-switch')
  assert.equal(typeof slots[0].component, 'function')

  for (const effect of effects) effect.dispose()
  assert.equal(registered.has('dsh-preset-switch'), false, 'disposing removes the locale namespace')
  assert.equal(slots.length, 0, 'disposing removes the header action')
  assert.equal(sources.length, 0, 'disposing removes the alias source')
})

test('the locale selects a menu spelling and every alias runs the canonical command', async () => {
  const { ctx, sources } = fakeContext()
  const submitted = []
  const session = { sessionId: 'session-1' }
  ctx.sessions.binding = () => ({ session: { command: async line => {
    submitted.push(line)
    return { ok: true, value: { matched: true } }
  } } })
  plugin.apply(ctx)
  const [source] = sources
  const signal = new AbortController().signal
  const request = { query: '', position: 'leading', signal }
  assert.deepEqual(await source.candidates(session, request), [], 'English uses the Host menu entry')
  assert.equal(source.matchSpace(session, '/preset-switch'), undefined, 'the Host owns the canonical token')
  for (const [active, token] of Object.entries({
    zh: '切换预设', ja: 'プリセット切替', de: 'voreinstellung-wechseln', es: 'cambiar-preajuste',
    fr: 'changer-préréglage', pt: 'mudar-predefinição', ru: 'сменить-предустановку',
  })) {
    ctx.locale.getLocale = () => ({ active })
    const [candidate] = await source.candidates(session, { ...request, query: token.slice(0, 1) })
    assert.equal(candidate.name, token)
    const line = `/${token}`
    const { claim } = source.onPick({ session, candidate, position: 'leading' })
    assert.equal(claim.token, `${line} `)
    assert.equal(claim.hint, candidate.hint)
    assert.equal(source.matchSpace(session, line).claim.token, claim.token)
    assert.equal((await source.matchEnter(session, `${line} standard`, signal, { attachments: 0 })).claim.name, 'preset-switch')
    assert.deepEqual(await claim.submit('standard', ctx, []), { kind: 'success' })
  }
  assert.deepEqual(submitted, Array(7).fill('/preset-switch standard'))

  ctx.locale.getLocale = () => ({ active: 'en' })
  assert.equal((await source.matchClaim(session, '/切换预设', signal)).token, '/切换预设 ')
  assert.equal(await source.matchEnter(session, '/切换预设其他 standard', signal, { attachments: 0 }), undefined)
  await assert.rejects(() => source.matchEnter(session, '/切换预设 standard', signal, { attachments: 1 }), /no attachments/)
  ctx.sessions.subagentAddress = () => ({})
  assert.equal(await source.matchClaim(session, '/切换预设', signal), undefined)
})

/** A declaration with a group row, a conditional disable, and a config-only edit. */
const standard = `
- id: persona
  name: '@deepseek-ai/dsh-persona'
  config:
    prefix: You are a coding agent.
- id: tool-bash
  name: '@deepseek-ai/dsh-tool-bash'
  disabled: !!js process.platform === 'win32'
- id: planning
  name: cordis:group
  group: true
  config:
    - id: plan-mode
      name: '@deepseek-ai/dsh-plan-mode'
- id: workflow-ptc
  name: '@deepseek-ai/dsh-workflow-ptc'
- id: tool-fs
  name: '@deepseek-ai/dsh-tool-fs'
`

test('parses rows, drops groups, and keeps conditional disables enabled', () => {
  const rows = plugin.internals.parseComposition(standard)
  assert.deepEqual(rows.map(row => row.id), ['persona', 'tool-bash', 'plan-mode', 'workflow-ptc', 'tool-fs'])
  assert.equal(rows.find(row => row.id === 'tool-bash').disabled, false, 'a !!js condition is not a literal disable')
  assert.ok(rows.every(row => row.name !== 'cordis:group'), 'group rows are structural')
})

test('ignores nested list entries under non-group plugin config blocks', () => {
  const withNestedConfig = `${standard}
- id: mcp-bridge
  name: '@deepseek-ai/dsh-mcp'
  config:
    servers:
      - name: nested-server
        disabled: true
  disabled: false
`
  const rows = plugin.internals.parseComposition(withNestedConfig)
  assert.deepEqual(rows.map(row => row.id), ['persona', 'tool-bash', 'plan-mode', 'workflow-ptc', 'tool-fs', 'mcp-bridge'])
  const mcp = rows.find(row => row.id === 'mcp-bridge')
  assert.equal(mcp.name, '@deepseek-ai/dsh-mcp')
  assert.equal(mcp.disabled, false)
  assert.equal(rows.some(row => row.name === 'nested-server'), false)
})

test('an added row alone is not a loss', () => {
  const creator = `${standard}\n- id: tool-cordis\n  name: '@deepseek-ai/dsh-tool-cordis'\n`
    .replace('prefix: You are a coding agent.', 'prefix: You help customize DSH.')
  const impact = plugin.internals.diffCompositions(standard, creator)
  assert.deepEqual(impact.added.map(row => row.id), ['tool-cordis'])
  assert.deepEqual(impact.removed, [])
  assert.deepEqual(impact.disabled, [])
})

test('a missing row is reported as removed', () => {
  const minimal = `
- id: persona
  name: '@deepseek-ai/dsh-persona'
- id: tool-fs
  name: '@deepseek-ai/dsh-tool-fs'
`
  const impact = plugin.internals.diffCompositions(standard, minimal)
  assert.deepEqual(impact.removed.map(row => row.id), ['tool-bash', 'plan-mode', 'workflow-ptc'])
  assert.deepEqual(impact.disabled, [])
})

test('a row the target disables is reported as disabled', () => {
  const ptc = standard.replace(
    '- id: workflow-ptc\n  name: \'@deepseek-ai/dsh-workflow-ptc\'\n',
    '- id: workflow-ptc\n  name: \'@deepseek-ai/dsh-workflow-ptc\'\n  disabled: true\n',
  )
  const impact = plugin.internals.diffCompositions(standard, ptc)
  assert.deepEqual(impact.disabled.map(row => row.id), ['workflow-ptc'])
  assert.deepEqual(impact.removed, [])
})

test('a conditional row that the target enables is not a loss', () => {
  const windows = standard.replace("disabled: !!js process.platform === 'win32'", 'disabled: true')
  const impact = plugin.internals.diffCompositions(windows, standard)
  assert.deepEqual(impact.removed, [])
  assert.deepEqual(impact.disabled, [], 'the target enables a row the current one disables')
})

test('a row id that now names another module is reported as a replacement', () => {
  const replaced = standard.replace(
    "- id: workflow-ptc\n  name: '@deepseek-ai/dsh-workflow-ptc'",
    "- id: workflow-ptc\n  name: '@deepseek-ai/dsh-workflow-native'",
  )
  const impact = plugin.internals.diffCompositions(standard, replaced)
  assert.deepEqual(impact.removed.map(row => row.id), ['workflow-ptc'])
  assert.deepEqual(impact.added.map(row => row.name), ['@deepseek-ai/dsh-workflow-native'])
})

test('renders the header chevron only when the session records a preset', () => {
  const { ctx, slots } = fakeContext()
  plugin.apply(ctx)
  const Component = slots[0].component
  assert.equal(Component({ sessionId: 'session-1', t: key => key, useProjection: () => undefined }), null)

  const tree = Component({ sessionId: 'session-1', t: key => key, useProjection: () => 'standard' })
  assert.equal(tree.type, 'span')
  assert.equal(tree.props['data-open'], false, 'the picker starts closed')
  const menu = tree.children.find(child => child?.type === primitivesStub.Menu)
  assert.ok(menu, 'wraps the trigger in a native Menu')
  const trigger = menu.props.anchor
  assert.ok(trigger, 'the chevron button renders beside the shipped label')
  assert.equal(trigger.props.className, 'dshps-trigger')
  assert.equal(trigger.props['aria-haspopup'], 'menu')
  assert.equal(trigger.props['aria-expanded'], false)
  const [glyph] = trigger.children
  assert.equal(glyph.type, primitivesStub.IconChevronDownOutlineRegular)
  assert.equal(glyph.props.className, 'dshps-chevron', 'only the glyph moves within the button')
  assert.equal(glyph.props.size, 14)
  assert.equal('aria-hidden' in glyph.props, false, 'omits aria-hidden because IconProps excludes it')
})

test('reopening waits for the roster and excludes the live preset even if the summary is stale', (t) => {
  const { ctx, slots } = fakeContext()
  plugin.apply(ctx)
  const roster = { status: 'ready', presets: [{ id: 'standard' }, { id: 'cordis' }] }
  const state = [false, roster]
  let nextState = 0
  let nextRef = 0
  t.mock.method(reactStub, 'useState', initial => {
    const index = nextState++
    if (index >= state.length) return [initial, () => undefined]
    return [state[index], update => {
      state[index] = typeof update === 'function' ? update(state[index]) : update
    }]
  })
  const buttonRef = { current: { getBoundingClientRect: () => ({ left: 100, bottom: 24 }) } }
  t.mock.method(reactStub, 'useRef', () => nextRef++ === 1 ? buttonRef : { current: null })

  const props = {
    sessionId: 'session-1',
    t: key => key,
    useSessions: select => select({ byId: { 'session-1': { projectionValues: { agentPreset: 'standard' } } } }),
    useProjection: key => {
      assert.equal(key, 'agentPreset')
      return 'cordis'
    },
  }
  const render = () => {
    nextState = 0
    nextRef = 0
    return slots[0].component(props)
  }
  const menuOf = tree => tree.children.find(child => child?.type === primitivesStub.Menu)
  const triggerOf = tree => menuOf(tree)?.props?.anchor
  const menuRows = () => {
    const menu = menuOf(render())
    assert.ok(menu)
    return menu.children.flat().filter(child => child?.type === primitivesStub.MenuItemButton).map(child => child.props.key)
  }

  const trigger = triggerOf(render())
  assert.equal(trigger.props.ref, buttonRef)
  trigger.props.onClick()
  const opened = render()
  const openMenu = menuOf(opened)
  assert.equal(opened.props['data-open'], true, 'the chevron stays revealed once the picker opens')
  assert.equal(triggerOf(opened).props['aria-expanded'], true)
  assert.equal(openMenu.props.open, true)
  assert.equal(openMenu.props.portal, true)
  assert.equal(openMenu.props.align, 'start')
  assert.equal(openMenu.props.side, 'bottom')
  assert.equal(openMenu.props.listClassName, 'dshps-menu')
  assert.deepEqual(menuRows(), [], 'the first render after opening cannot use the previous roster')
  state[1] = roster
  assert.deepEqual(menuRows(), ['standard'], 'the current preset is excluded as soon as the roster arrives')
})

test('scopes pointer reveal to the adjacent preset label slot item and chevron', () => {
  const { ctx, slots } = fakeContext()
  plugin.apply(ctx)
  const tree = slots[0].component({ sessionId: 'session-1', t: key => key, useProjection: () => 'standard' })
  const [styles] = tree.children.find(child => child?.type === 'style').children
  const [hoverRules] = styles.split('@media (hover: hover) {')[1].split('@media (hover: none), (any-pointer: coarse) {')
  const revealRule = hoverRules.match(/([^{}]+)\{ --dshps-revealed: 1; \}/)
  assert.deepEqual(revealRule?.[1].split(',').map(selector => selector.trim()), [
    ":where([data-slot-item][data-plugin='@deepseek-ai/dsh-client-ui-agent-preset']:has(> :hover) + [data-slot-item]) > .dshps-root",
    '.dshps-root:hover',
  ])
  assert.doesNotMatch(styles, /nIjNjW_label/, 'relies on the public list slot-item wrapper rather than a hashed CSS class')
  assert.match(styles, /\.dshps-root:is\(\[data-open='true'\], :has\(\.dshps-trigger:focus-visible:not\(\[data-dsh-automatic-focus\]\)\)\)/)
  assert.match(styles, /@media \(hover: none\), \(any-pointer: coarse\) \{\s*\.dshps-root \{ --dshps-revealed: 1; \}/)
})

test('slides the clipped slot and glyph without moving or highlighting the button at rest', () => {
  const { ctx, slots } = fakeContext()
  plugin.apply(ctx)
  const tree = slots[0].component({ sessionId: 'session-1', t: key => key, useProjection: () => 'standard' })
  const [styles] = tree.children.find(child => child?.type === 'style').children
  const rule = selector => styles.split(`${selector} {`)[1]?.split('}')[0] ?? ''
  const pairedItem = "[data-slot-item][data-plugin='@deepseek-ai/dsh-client-ui-agent-preset']:has(> *)"
  assert.match(rule('.dshps-root'), /width: 24px; overflow: clip;/)
  assert.match(rule('.dshps-root'), /--dshps-revealed: 1;/)
  assert.match(rule('.dshps-root'), /transition: width 160ms/)
  assert.match(rule(`:where(${pairedItem} + [data-slot-item]) > .dshps-root`), /--dshps-revealed: 0;/)
  assert.match(rule(`:where(${pairedItem} + [data-slot-item]) > .dshps-root`), /width: calc\(28px \* var\(--dshps-revealed, 1\)\);/)
  assert.match(rule(`:where(${pairedItem} + [data-slot-item]) > .dshps-root`), /margin-inline-start: -10px;/)
  assert.match(rule(`:where(${pairedItem} + [data-slot-item] > .dshps-root) .dshps-trigger`), /margin-inline-start: 4px;/)
  assert.match(rule('.dshps-trigger'), /width: 24px; height: 24px;/)
  assert.doesNotMatch(rule('.dshps-trigger'), /\b(?:transform|translate|inset-inline-start):/)
  assert.match(rule('.dshps-chevron'), /inset-inline-start: calc\(-10px \* \(1 - var\(--dshps-revealed, 1\)\)\);/)
  assert.match(rule('.dshps-chevron'), /transition: inset-inline-start 160ms ease, opacity 120ms ease;/)
  assert.match(rule('.dshps-trigger'), /background: transparent;/)
  assert.doesNotMatch(rule('.dshps-trigger'), /transition:[^;]*\b(?:all|background(?:-color)?)\b/)
  assert.match(rule('.dshps-trigger:hover:not(:disabled)'), /background: var\(--dsw-alias-interactive-bg-hover\);/)
  assert.doesNotMatch(styles, /\.dshps-trigger\[aria-expanded[^}]*background/)
  assert.match(styles, /@container \(max-width: 540px\) \{\s*\.dshps-root \{ --dshps-revealed: 1; width: 24px; margin-inline-start: 0; \}\s*\.dshps-trigger \{ margin-inline-start: 0; \}/)
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\) \{\s*\.dshps-root, \.dshps-chevron \{ transition: none; \}/)
})

test('closes Menu when Modal opens and uses native Tag tones and Button variants', () => {
  const { ctx, slots } = fakeContext()
  plugin.apply(ctx)
  const roster = { status: 'ready', presets: [{ id: 'standard' }, { id: 'minimal', name: 'Minimal' }] }
  const state = [
    true,
    roster,
    false,
    null,
    {
      preset: { id: 'minimal', name: 'Minimal' },
      impact: {
        removed: [{ key: 'tool-fs', id: 'tool-fs', disabled: false }],
        disabled: [{ key: 'subagents', id: 'subagents', disabled: true }],
        added: [{ key: 'extra', id: 'extra', disabled: false }],
      },
    },
  ]
  const renderWithState = () => {
    let nextState = 0
    reactStub.useState = initial => {
      const index = nextState++
      if (index >= state.length) return [initial, () => undefined]
      return [state[index], update => {
        state[index] = typeof update === 'function' ? update(state[index]) : update
      }]
    }
    return slots[0].component({ sessionId: 'session-1', t: key => key, useProjection: () => 'standard' })
  }
  const origUseState = reactStub.useState
  try {
    const tree = renderWithState()
    assert.equal(tree.props['data-open'], true)
    const menu = tree.children.find(child => child?.type === primitivesStub.Menu)
    assert.equal(menu.props.open, false, 'menu closes while confirmation modal is active')
    assert.equal(menu.props.anchor.props['aria-expanded'], false)

    const modal = tree.children.find(child => child?.type === primitivesStub.Modal)
    assert.ok(modal)
    assert.equal(modal.props.open, true)
    assert.equal(modal.props.tone, 'warning')
    assert.equal(modal.props.closeLabel, 'confirmClose')
    assert.equal(modal.props.description, 'confirmNote')

    const collect = (node, type, out = []) => {
      if (!node || typeof node !== 'object') return out
      if (Array.isArray(node)) {
        for (const item of node) collect(item, type, out)
        return out
      }
      if (node.type === type) out.push(node)
      collect(node.children, type, out)
      return out
    }
    const tags = collect(modal.children, primitivesStub.Tag)
    assert.deepEqual(tags.map(tag => tag.props.tone), ['danger', 'danger', 'neutral'])
    const footerTree = makeElement('footer', { children: modal.props.footer })
    const buttons = collect(footerTree, primitivesStub.Button)
    assert.equal(buttons.length, 2)
    assert.equal(buttons[0].props.variant, 'ghost')
    assert.equal(buttons[0].props['data-modal-autofocus'], '')
    assert.equal(buttons[1].props.variant, 'primary')

    buttons[0].props.onClick()
    assert.equal(state[4], null, 'Cancel dismisses confirmation and returns to open menu')
  } finally {
    reactStub.useState = origUseState
  }
})

test('supplies confirmClose in every locale and omits manual popup styles', () => {
  const { ctx, slots, registered } = fakeContext()
  plugin.apply(ctx)
  const dict = registered.get('dsh-preset-switch')
  assert.equal(Object.keys(dict).length, 8)
  for (const [locale, entry] of Object.entries(dict)) {
    assert.ok(typeof entry.confirmClose === 'string' && entry.confirmClose.trim().length > 0, `${locale} confirmClose`)
  }
  const tree = slots[0].component({ sessionId: 'session-1', t: key => key, useProjection: () => 'standard' })
  const [styles] = tree.children.find(child => child?.type === 'style').children
  assert.doesNotMatch(styles, /\.dshps-(?:backdrop|dialog|button|chip)\b/)
})

test('renders nothing when the preset projection is null or still selectable in the composer', () => {
  const { ctx, slots } = fakeContext()
  plugin.apply(ctx)
  const Component = slots[0].component
  assert.equal(
    Component({ sessionId: 'session-1', t: key => key, useProjection: () => null }),
    null,
    'a null projection records no preset, so the header entry stays hidden',
  )
  assert.equal(
    Component({
      sessionId: 'session-1',
      t: key => key,
      useProjection: () => 'standard',
      useSessions: select => select({
        byId: { 'session-1': { projectionValues: { sessionListMetadata: { blank: false }, agentPresetSelectable: true } } },
      }),
    }),
    null,
    'hides while AgentPresetLabel yields to the composer selector',
  )
  assert.notEqual(
    Component({
      sessionId: 'session-1',
      t: key => key,
      useProjection: () => 'standard',
      useSessions: select => select({
        byId: { 'session-1': { projectionValues: { sessionListMetadata: { blank: false }, agentPresetSelectable: false } } },
      }),
    }),
    null,
    'renders once a turn has fixed the recorded preset',
  )
})

test('resolves built-in chat preset name and description from settings.agentPreset', (t) => {
  const { ctx, slots } = fakeContext()
  ctx.locale.bind = ns => (
    ns === 'settings.agentPreset'
      ? key => ({
          presetChatName: 'Chat mode',
          presetChatDescription: 'Lightweight conversation without tools.',
        }[key] ?? key)
      : key => key
  )
  plugin.apply(ctx)
  const state = [true, { status: 'ready', presets: [{ id: 'standard' }, { id: 'chat' }] }]
  let nextState = 0
  t.mock.method(reactStub, 'useState', initial => {
    const index = nextState++
    if (index >= state.length) return [initial, () => undefined]
    return [state[index], () => undefined]
  })
  const tree = slots[0].component({ sessionId: 'session-1', t: key => key, useProjection: () => 'standard' })
  const menu = tree.children.find(child => child?.type === primitivesStub.Menu)
  const items = menu.children.flat().filter(child => child?.type === primitivesStub.MenuItemButton)
  assert.deepEqual(items.map(item => item.props.key), ['chat'])
  const [content] = items[0].children
  assert.deepEqual(content.children.map(node => node.children[0]), [
    'Chat mode',
    'Lightweight conversation without tools.',
  ])
})
