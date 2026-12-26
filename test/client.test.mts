import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LABELS } from '../src/client/labels.ts'
import { confirmed, createClient, modal, modalButtons, preview, tags } from './client-fixture.mts'

const menu = (root: ParentNode) => root.querySelector<HTMLElement>('[role="menu"]')
const trigger = (root: ParentNode) => root.querySelector<HTMLButtonElement>('button[data-header-badge-trigger]')
const badge = (root: ParentNode) => root.querySelector<HTMLElement>('[data-session-preset-label]')
const icon = (root: ParentNode) => root.querySelector<HTMLElement>('[data-header-badge-icon]')
const text = (root: ParentNode) => root.querySelector<HTMLElement>('[data-header-badge-text]')
const items = (root: ParentNode) => [...root.querySelectorAll<HTMLButtonElement>('[role="menu"] [role="menuitem"]')]
const itemNames = (root: ParentNode) => items(root).map(item => item.querySelector('.dshps-item-name')?.textContent)
const itemByName = (root: ParentNode, name: string) => {
  const match = items(root).find(item => item.querySelector('.dshps-item-name')?.textContent === name)
  assert.ok(match, `Expected menu item "${name}"`)
  return match
}

function open(client: ReturnType<typeof createClient>) {
  const button = trigger(client.render())
  assert.ok(button)
  client.act(() => { button.click() })
  return client.render()
}

test('apply replaces the shipped preset cell and releases the slot and locale namespace on unload', t => {
  const { plugin, ctx, translate, app, unload } = createClient(t)
  assert.deepEqual(new Set(plugin.inject), new Set([
    'locale', 'slots', 'sessions', 'inputTriggers', 'commandUi', 'conversation', 'remote', 'remote:agentPresets',
  ]))
  const slots = ctx.slots.entries('conversation.session.header.actions')
  assert.equal(slots.length, 1)
  assert.deepEqual(slots[0].options, {
    name: 'conversation.session.header.actions', id: 'agent-preset', order: -10, priority: -1,
    locale: 'dsh-agent-preset-switch',
  })
  assert.equal(translate('triggerTitle'), 'Switch agent preset')
  assert.equal(app.sources.size, 2)
  unload()
  assert.equal(translate('triggerTitle'), 'triggerTitle')
  assert.equal(ctx.slots.entries('conversation.session.header.actions').length, 0)
  assert.equal(app.sources.size, 1)
})

test('renders no header until the preset is recorded and no longer selectable in the composer', async t => {
  const { app, session, render, posts } = createClient(t)
  for (const current of [undefined, null]) {
    session.current = current
    assert.ok(!badge(render()))
  }
  session.current = 'standard'
  session.selectable = true
  assert.ok(!badge(render()))
  session.selectable = false
  assert.ok(badge(render()))
  assert.deepEqual(posts, [])
  await app.flush()
})

test('renders a direct-click preset badge without a trailing slide-out button', async t => {
  const { app, render } = createClient(t)
  const root = render()
  const button = trigger(root)
  assert.ok(button)
  assert.equal(badge(root), button)
  assert.equal(button.tagName, 'BUTTON')
  assert.ok(button.hasAttribute('data-header-badge'))
  assert.ok(button.hasAttribute('data-header-badge-trigger'))
  assert.equal(button.getAttribute('data-open'), 'false')
  assert.equal(button.className, 'dshps-badge dshps-trigger')
  assert.equal(button.getAttribute('aria-label'), 'Switch agent preset')
  assert.equal(button.getAttribute('aria-haspopup'), 'menu')
  assert.equal(button.getAttribute('aria-expanded'), 'false')
  assert.equal(button.getAttribute('title'), 'Default tools.')
  assert.equal(button.style.gap, '4px')
  assert.equal(button.style.height, '24px')
  assert.equal(button.style.getPropertyValue('--dsh-header-badge-color'), 'var(--dsw-alias-label-tertiary)')
  const svg = icon(root)?.querySelector('[data-primitive="IconAgentPresetOutlineRegular"]')
  assert.ok(svg)
  assert.equal(svg.getAttribute('size'), '14')
  const label = text(root)
  assert.ok(label)
  assert.equal(label.textContent, 'Standard')
  assert.match(label.getAttribute('style') ?? '', /max-width:\s*var\(--dsh-header-badge-max-width,\s*12em\)/)
  assert.equal(button.children.length, 2)
  assert.equal(button.querySelectorAll('[data-header-badge-action-slot]').length, 0)
  await app.flush()
})

test('right-clicking the badge opens and toggles the standard preset menu and dismisses open context menus', async t => {
  let closedContextMenus = 0
  const { app, render, posts, act, window } = createClient(t, {
    contextMenus: { close() { closedContextMenus += 1 } },
  })
  const root = render()
  const button = trigger(root)
  assert.ok(button)
  let propagated = 0
  const body = window.document.body
  const onParentContextMenu = () => { propagated += 1 }
  body.addEventListener('contextmenu', onParentContextMenu)
  t.after(() => { body.removeEventListener('contextmenu', onParentContextMenu) })
  const focus = t.mock.method(button, 'focus')
  const first = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  act(() => { button.dispatchEvent(first) })
  assert.equal(first.defaultPrevented, true)
  assert.equal(propagated, 0)
  assert.equal(focus.mock.callCount(), 1)
  assert.equal(closedContextMenus, 1)
  assert.ok(menu(root))
  assert.equal(trigger(root)?.getAttribute('aria-expanded'), 'true')
  await app.flush()
  assert.deepEqual(itemNames(root), ['Workshop', 'Minimal'])
  assert.deepEqual(posts, [preview])

  // Right-clicking again toggles the menu closed cleanly.
  const second = new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true })
  act(() => { button.dispatchEvent(second) })
  assert.ok(!menu(root))
  assert.equal(second.defaultPrevented, true)
  assert.equal(propagated, 0)
})

test('ships shared direct-trigger, narrow compact-icon, and reduced-motion styles', async t => {
  const { app, render } = createClient(t)
  const styles = render().querySelector('style')?.textContent ?? ''
  assert.match(styles, /nav:has\(\+ div > \[data-slot="conversation\.session\.header\.actions"\] \[data-header-badge\]\)/)
  assert.match(styles, /\[data-header-badge-trigger\]:hover:not\(:disabled\)/)
  assert.match(styles, /\[data-header-badge-trigger\]:focus-visible:not\(\[data-dsh-automatic-focus\]\)/)
  assert.match(styles, /@container \(max-width: 540px\)/)
  assert.match(styles, /--dsh-header-badge-pad-x:\s*0/)
  assert.match(styles, /\.dshps-badge > \[data-header-badge-text\] \{ display: none; \}/)
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/)
  assert.doesNotMatch(styles, /nIjNjW_label|data-slot-item|\.dshps-(?:backdrop|dialog|button|chip|chevron|compact-icon)\b/)
  await app.flush()
})

test('the badge resolves a custom name without opening and each open refreshes the roster from the live projection', async t => {
  const client = createClient(t)
  const { app, host, session, render, posts, act, menuProps } = client
  session.current = 'more' // The session-list summary still says standard.
  const root = render()
  await app.flush()
  assert.equal(text(root)?.textContent, 'Workshop')
  assert.equal(trigger(root)?.getAttribute('title'), 'More tools')
  assert.deepEqual(posts, [])
  open(client)
  assert.equal(badge(root)?.getAttribute('data-open'), 'true')
  assert.equal(trigger(root)?.getAttribute('aria-expanded'), 'true')
  const picker = menu(root)
  assert.ok(picker)
  assert.equal(picker.getAttribute('data-portal'), 'true')
  assert.equal(picker.getAttribute('data-align'), 'start')
  assert.equal(picker.getAttribute('data-side'), 'bottom')
  assert.equal(picker.className, 'dshps-menu')
  assert.deepEqual(items(root), [])
  await app.flush()
  assert.deepEqual(itemNames(root), ['Standard', 'Minimal'])
  act(() => { menuProps()?.onClose?.() })
  assert.ok(!menu(root))
  host.presets = [host.presets[0], { id: 'chat', impact: host.presets[1].impact }]
  assert.deepEqual(items(open(client)), [], 'the previous roster is not reused while loading')
  await app.flush()
  const rows = items(root)
  assert.deepEqual(itemNames(root), ['Chat mode'])
  assert.deepEqual(
    [rows[0].querySelector('.dshps-item-name')?.textContent, rows[0].querySelector('.dshps-item-desc')?.textContent],
    ['Chat mode', 'Lightweight conversation without tools.'],
  )
  assert.deepEqual(posts, Array(2).fill({ ...preview, from: 'more' }))
})

test('a late settlement cannot close a new picker or repeat a pending switch', async t => {
  const client = createClient(t)
  const { app, render, posts, host, session, act } = client
  const pending = Promise.withResolvers<unknown>()
  const respond = host.respond
  host.respond = request => request.target ? (pending.promise as never) : respond(request)
  open(client)
  await app.flush()
  const choice = itemByName(render(), 'Workshop')
  act(() => {
    choice.click()
    choice.click()
  })
  assert.equal(posts.filter(body => body.target).length, 1)
  session.current = 'minimal'
  open(client)
  await app.flush()
  pending.resolve({ kind: 'done' })
  await app.flush()
  assert.ok(menu(render()))
})

test('the header closes its menu for a warning, restores it on cancellation and commits only on confirmation', async t => {
  const client = createClient(t)
  const { app, render, posts, act, modalProps } = client
  open(client)
  await app.flush()
  const root = render()
  const choose = () => { act(() => { itemByName(root, 'Minimal').click() }) }
  choose()
  assert.equal(badge(root)?.getAttribute('data-open'), 'true')
  assert.equal(trigger(root)?.getAttribute('data-header-badge-active'), 'true')
  assert.ok(!menu(root))
  assert.equal(trigger(root)?.getAttribute('aria-expanded'), 'false')
  const dialog = modal(root)
  assert.ok(dialog)
  assert.equal(dialog.getAttribute('data-tone'), 'warning')
  assert.equal(dialog.getAttribute('aria-label'), 'Switch to Minimal?')
  assert.equal(modalProps()?.closeLabel, LABELS.en.confirmClose)
  assert.equal(dialog.querySelector('p')?.textContent, LABELS.en.confirmNote)
  assert.deepEqual(tags(dialog).map(tag => [tag.getAttribute('data-tone'), tag.textContent]), [
    ['danger', 'tool-fs'], ['danger', 'subagents'], ['neutral', 'extra'],
  ])
  const buttons = modalButtons(dialog)
  assert.deepEqual(buttons.map(button => button.getAttribute('data-variant')), ['ghost', 'primary'])
  assert.ok(buttons[0].hasAttribute('data-modal-autofocus'))
  act(() => { buttons[0].click() })
  await app.flush()
  assert.ok(!modal(root))
  assert.ok(menu(root))
  assert.deepEqual(posts, [preview])
  choose()
  const nextDialog = modal(root)
  assert.ok(nextDialog)
  act(() => { modalButtons(nextDialog)[1].click() })
  await app.flush()
  assert.deepEqual(posts, [preview, confirmed])
  assert.ok(!modal(root))
  assert.ok(!menu(root))
})

test('an additive choice skips confirmation and leaves a localized alert on host refusal', async t => {
  const client = createClient(t, { locale: 'zh' })
  const { app, render, posts, host, act } = client
  open(client)
  await app.flush()
  const root = render()
  host.respond = () => ({ kind: 'error', code: 'stale' })
  act(() => { itemByName(root, 'Workshop').click() })
  await app.flush()
  assert.deepEqual(posts, [preview, { ...preview, target: 'more' }])
  assert.ok(!modal(root))
  const picker = menu(root)
  assert.ok(picker)
  assert.equal(picker.querySelector('[role="alert"]')?.textContent, LABELS.zh.stale)
})
