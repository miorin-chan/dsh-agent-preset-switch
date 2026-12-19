import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LABELS } from '../src/client/labels.ts'
import { confirmed, createClient, element, elements, preview } from './client-fixture.mts'

const badge = tree => element(tree, node => 'data-session-preset-label' in node.props)
const icon = tree => element(tree, node => 'data-header-badge-icon' in node.props)
const slot = tree => element(tree, node => 'data-header-badge-action-slot' in node.props)
const text = tree => element(tree, node => 'data-header-badge-text' in node.props)
const menu = tree => element(tree, 'Menu')
const trigger = tree => menu(tree).props.anchor
const items = tree => elements(menu(tree), 'MenuItemButton')

function open(render) {
  const button = trigger(render())
  button.props.ref.current = {}
  button.props.onClick()
  return render()
}

test('apply replaces the shipped preset cell and releases the slot and locale namespace on unload', t => {
  const { plugin, slots, translate, app, unload } = createClient(t)
  assert.deepEqual(new Set(plugin.inject), new Set([
    'locale', 'slots', 'sessions', 'inputTriggers', 'commandUi', 'conversation', 'remote', 'remote.agentPresets',
  ]))
  assert.equal(slots.length, 1)
  assert.deepEqual(slots[0].options, {
    name: 'conversation.session.header.actions', id: 'agent-preset', order: -10, priority: -1,
    locale: 'dsh-agent-preset-switch',
  })
  assert.equal(translate('triggerTitle'), 'Switch agent preset')
  assert.equal(app.sources.size, 2)
  unload()
  assert.equal(translate('triggerTitle'), 'triggerTitle')
  assert.equal(slots.length, 0)
  assert.equal(app.sources.size, 1)
})

test('renders no header until the preset is recorded and no longer selectable in the composer', t => {
  const { session, render, posts } = createClient(t)
  for (const current of [undefined, null]) {
    session.current = current
    assert.equal(render(), null)
  }
  session.current = 'standard'
  session.selectable = true
  assert.equal(render(), null)
  session.selectable = false
  assert.ok(badge(render()))
  assert.deepEqual(posts, [])
})

test('renders a single badge with the built-in preset name, glyph and collapsed chevron', t => {
  const { render } = createClient(t)
  const tree = render()
  const label = badge(tree)
  assert.equal(label.type, 'span')
  assert.equal(label.props['data-header-badge'], '')
  assert.equal(label.props['data-open'], false)
  assert.equal(label.props.style.gap, '4px')
  assert.equal(element(icon(label), 'IconAgentPresetOutlineRegular').props.size, 14)
  assert.equal(text(label).props.children, 'Standard')
  assert.equal(text(label).props.title, 'Default tools.')
  assert.equal(text(label).props.style.maxWidth, 'var(--dsh-header-badge-max-width, 12em)')
  const action = slot(label)
  assert.equal(action.props.style.width, 0)
  assert.equal(action.props.style.marginInlineStart, '-4px')
  assert.equal(action.props.style.overflow, 'clip')
  assert.match(action.props.style.transition, /width 160ms/)
  const button = trigger(action)
  assert.equal(button.props.className, 'dshps-trigger')
  assert.equal(button.props['aria-haspopup'], 'menu')
  assert.equal(button.props['aria-expanded'], false)
  assert.equal(button.props.style.width, '24px')
  assert.equal(button.props.style.height, '24px')
  assert.equal(button.props.style.opacity, 0)
  assert.equal(button.props.style.transform, 'translateX(-10px)')
  assert.equal(button.props.style.pointerEvents, 'none')
  const chevron = element(button, 'IconChevronDownOutlineRegular')
  assert.equal(chevron.props.size, 14)
  assert.equal(chevron.props.className, 'dshps-chevron')
  const compact = element(button, 'IconAgentPresetOutlineRegular')
  assert.equal(compact.props.size, 14)
  assert.equal(compact.props.className, 'dshps-compact-icon')
})

test('hover and keyboard focus reveal the action, automatic focus does not', t => {
  const { render } = createClient(t)
  badge(render()).props.onPointerEnter()
  assert.equal(slot(render()).props.style.width, '24px')
  assert.equal(trigger(render()).props.style.opacity, 1)
  badge(render()).props.onPointerLeave()
  assert.equal(slot(render()).props.style.width, 0)
  const focus = automatic => trigger(render()).props.onFocus({ currentTarget: {
    matches: selector => selector === ':focus-visible',
    hasAttribute: name => automatic && name === 'data-dsh-automatic-focus',
  } })
  focus(false)
  assert.equal(slot(render()).props.style.width, '24px')
  focus(true)
  assert.equal(slot(render()).props.style.width, 0)
  const styles = element(render(), 'style').props.children
  assert.match(styles, /nav:has\(\+ div > \[data-slot="conversation\.session\.header\.actions"\] \[data-header-badge\]\)/)
  assert.match(styles, /@container \(max-width: 540px\)/)
  assert.match(styles, /\.dshps-chevron \{ display: none !important; \}/)
  assert.match(styles, /\.dshps-compact-icon \{ display: block; \}/)
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/)
  assert.doesNotMatch(styles, /nIjNjW_label|data-slot-item|\.dshps-(?:backdrop|dialog|button|chip)\b/)
})

test('the action stays visible on devices without hover', t => {
  const { render } = createClient(t, { hover: false })
  const tree = render()
  assert.equal(slot(tree).props.style.width, '24px')
  assert.equal(trigger(tree).props.style.opacity, 1)
  assert.equal(trigger(tree).props.style.pointerEvents, 'auto')
})

test('the badge resolves a custom name without opening and each open refreshes the roster from the live projection', async t => {
  const { app, host, session, render, posts } = createClient(t)
  session.current = 'more' // The session-list summary still says standard.
  render()
  await app.flush()
  assert.equal(text(render()).props.children, 'Workshop')
  assert.equal(text(render()).props.title, 'More tools')
  assert.deepEqual(posts, [])
  const opened = open(render)
  assert.equal(badge(opened).props['data-open'], true)
  assert.equal(slot(opened).props.style.width, '24px')
  assert.equal(slot(opened).props.style.marginInlineStart, 0)
  assert.equal(trigger(opened).props['aria-expanded'], true)
  assert.equal(trigger(opened).props.style.opacity, 1)
  assert.equal(trigger(opened).props.style.transform, 'none')
  assert.equal(trigger(opened).props.style.pointerEvents, 'auto')
  const picker = menu(opened)
  assert.equal(picker.props.open, true)
  assert.equal(picker.props.portal, true)
  assert.equal(picker.props.align, 'start')
  assert.equal(picker.props.side, 'bottom')
  assert.equal(picker.props.listClassName, 'dshps-menu')
  assert.deepEqual(items(opened), [])
  await app.flush()
  assert.deepEqual(items(render()).map(item => item.key), ['standard', 'minimal'])
  picker.props.onClose()
  assert.equal(menu(render()).props.open, false)
  host.presets = [host.presets[0], { id: 'chat', impact: host.presets[1].impact }]
  assert.deepEqual(items(open(render)), [], 'the previous roster is not reused while loading')
  await app.flush()
  const rows = items(render())
  assert.deepEqual(rows.map(item => item.key), ['chat'])
  assert.deepEqual(rows[0].props.children.props.children.map(node => node.props.children), [
    'Chat mode', 'Lightweight conversation without tools.',
  ])
  assert.deepEqual(posts, Array(2).fill({ ...preview, from: 'more' }))
})

test('a late settlement cannot close a new picker or repeat a pending switch', async t => {
  const { app, render, posts, host, session } = createClient(t)
  const pending = Promise.withResolvers()
  const respond = host.respond
  host.respond = request => request.target ? pending.promise : respond(request)
  open(render)
  await app.flush()
  const choice = items(render()).find(item => item.key === 'more')
  choice.props.onSelect()
  choice.props.onSelect()
  assert.equal(posts.filter(body => body.target).length, 1)
  session.current = 'minimal'
  render()
  open(render)
  await app.flush()
  pending.resolve({ kind: 'done' })
  await app.flush()
  assert.equal(menu(render()).props.open, true)
})

test('the header closes its menu for a warning, restores it on cancellation and commits only on confirmation', async t => {
  const { app, render, posts } = createClient(t)
  open(render)
  await app.flush()
  const choose = () => items(render()).find(row => row.key === 'minimal').props.onSelect()
  choose()
  const tree = render()
  assert.equal(badge(tree).props['data-open'], true)
  assert.equal(slot(tree).props.style.width, '24px')
  assert.equal(menu(tree).props.open, false)
  assert.equal(trigger(tree).props['aria-expanded'], false)
  const modal = element(tree, 'Modal')
  assert.equal(modal.props.open, true)
  assert.equal(modal.props.tone, 'warning')
  assert.equal(modal.props.title, 'Switch to Minimal?')
  assert.equal(modal.props.closeLabel, LABELS.en.confirmClose)
  assert.equal(modal.props.description, LABELS.en.confirmNote)
  assert.deepEqual(elements(modal, 'Tag').map(tag => [tag.props.tone, tag.props.children]), [
    ['danger', 'tool-fs'], ['danger', 'subagents'], ['neutral', 'extra'],
  ])
  const buttons = elements(modal.props.footer, 'Button')
  assert.deepEqual(buttons.map(button => button.props.variant), ['ghost', 'primary'])
  assert.equal(buttons[0].props['data-modal-autofocus'], '')
  buttons[0].props.onClick()
  await app.flush()
  assert.equal(element(render(), 'Modal').props.open, false)
  assert.equal(menu(render()).props.open, true)
  assert.deepEqual(posts, [preview])
  choose()
  const footer = element(render(), 'Modal').props.footer
  elements(footer, 'Button')[1].props.onClick()
  await app.flush()
  assert.deepEqual(posts, [preview, confirmed])
  assert.equal(element(render(), 'Modal').props.open, false)
  assert.equal(menu(render()).props.open, false)
})

test('an additive choice skips confirmation and leaves a localized alert on host refusal', async t => {
  const { app, render, posts, host } = createClient(t, { locale: 'zh' })
  open(render)
  await app.flush()
  host.respond = () => ({ kind: 'error', code: 'stale' })
  items(render()).find(row => row.key === 'more').props.onSelect()
  await app.flush()
  const tree = render()
  assert.deepEqual(posts, [preview, { ...preview, target: 'more' }])
  assert.equal(element(tree, 'Modal').props.open, false)
  assert.equal(menu(tree).props.open, true)
  assert.equal(element(menu(tree), node => node.props.role === 'alert').props.children, LABELS.zh.stale)
})
