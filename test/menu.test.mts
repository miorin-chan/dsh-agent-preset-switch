import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LABELS } from '../src/client/labels.ts'
import { command, confirmed, createClient, modal, modalButtons, preview } from './client-fixture.mts'

const token = `/${command}`
const more = { ...preview, target: 'more' }
async function claimLine(app, id) {
  await app.edit(`${token} ${id}`)
  const outcome = await app.adjudicate()
  assert.ok(outcome && outcome !== 'handled' && 'claim' in outcome)
  assert.equal(outcome.claim.name, command)
  assert.equal(outcome.claim.token, `${token} `)
  return outcome.claim
}

async function submitLine(app, id) {
  const claim = await claimLine(app, id)
  return claim.submit(id, app.actx, [])
}

test('one native row follows locale changes and matches both its localized title and the command name', async t => {
  const { app, posts } = createClient(t, { locale: 'zh-CN' })
  await app.edit('/')
  assert.equal(app.rows()[1].label, '切换智能体预设')
  for (const [locale, query] of Object.entries({
    zh: '预设', en: 'switch', ja: '切り替え', de: 'wechseln', es: 'preestablecido',
    fr: 'préréglage', pt: 'predefinição', ru: 'предустановку',
  })) {
    const labels = LABELS[locale]
    await app.setLocale(locale)
    assert.deepEqual(app.rows().map(row => [row.source, row.name, row.highlighted]), [
      ['command', 'file', true], ['command', command, false],
    ])
    const row = app.rows()[1]
    assert.equal(row.label, labels.triggerTitle)
    assert.equal(row.description, labels.commandDescription)
    assert.ok(row.icon)
    for (const keyword of [query, command]) {
      await app.edit(`/${keyword}`)
      assert.deepEqual(app.rows().map(item => item.name), [command], locale)
    }
    app.pick(command)
    await app.flush()
    const { searchLabels, options, active } = app.popupState()
    assert.deepEqual(searchLabels, { placeholder: labels.placeholder, empty: labels.empty, noResults: labels.noResults })
    assert.deepEqual(options.map(option => option.id), ['more', 'standard', 'minimal'])
    assert.equal(options[active].id, 'standard')
    assert.equal(options[active].active, true)
    assert.equal(options[0].label, 'Workshop')
    assert.equal(options[0].confirmation, undefined)
    const risk = options[2].confirmation
    assert.equal(risk.title, labels.confirmTitle.replace('{name}', 'Minimal'))
    assert.equal(risk.acknowledgeLabel, labels.acknowledge)
    assert.equal(risk.confirmLabel, labels.confirmApply)
    assert.equal(risk.cancelLabel, labels.confirmCancel)
    assert.equal((await app.controller.resolveClaim(token, new AbortController().signal))?.hint, labels.hint)
    app.popup.dismiss()
    await app.edit('/')
  }
  assert.deepEqual(posts, Array(8).fill(preview))
})

test('composition and Escape preserve the draft, arrows and Tab open the picker, Enter consumes only the trigger', async t => {
  const { app, posts } = createClient(t, { locale: 'zh' })
  const draft = () => app.input.state.getSnapshot().draft
  await app.edit('正文 /')
  assert.equal(app.key('enter', true), 'pass')
  assert.equal(app.key('down'), 'consumed')
  assert.equal(app.rows().find(item => item.highlighted)?.name, command)
  assert.equal(app.key('up'), 'consumed')
  assert.equal(app.rows().find(item => item.highlighted)?.name, 'file')
  assert.equal(app.key('escape'), 'consumed')
  assert.equal(draft(), '正文 /')
  assert.deepEqual(posts, [])
  await app.edit('正文 /预设')
  assert.equal(app.key('tab'), 'pick-highlighted')
  await app.flush()
  assert.equal(app.popupState().command, command)
  assert.equal(draft(), '正文 /预设')
  await app.popup.select(app.popupState().active)
  assert.deepEqual(posts, [preview], 'reselecting the current preset is a no-op')
  assert.equal(draft(), '正文 ')
  await app.edit('正文 /agent')
  assert.equal(app.key('enter'), 'pick-highlighted')
  await app.flush()
  app.popup.setSearch('Workshop')
  await app.popup.select(0)
  assert.deepEqual(posts, [preview, preview, more])
  assert.equal(app.popupState().open, false)
  assert.equal(draft(), '正文 ')
})

test('bare Enter opens the picker and failed loading can be retried without losing the command', async t => {
  const { app, host, posts } = createClient(t, { locale: 'zh' })
  const respond = host.respond
  host.respond = () => ({ kind: 'error', code: 'busy' })
  await app.edit(token)
  assert.equal(await app.adjudicate(), 'handled')
  await app.flush()
  assert.equal(app.popupState().status, 'failed')
  assert.equal(app.popupState().error, LABELS.zh.busy)
  assert.match(String(app.errors.shift()), /options failed.*会话正忙/)
  assert.equal(app.input.state.getSnapshot().draft, token)
  host.respond = respond
  app.popup.retry()
  await app.flush()
  assert.equal(app.popupState().status, 'ready')
  app.popup.setSearch('Workshop')
  await app.popup.select(0)
  assert.deepEqual(posts, [preview, preview, more])
  assert.equal(app.input.state.getSnapshot().draft, '')
})

test('malformed preview and unknown failure codes cannot bypass confirmation or leak diagnostics', async t => {
  const { app, host, posts } = createClient(t, { locale: 'zh' })
  host.respond = () => ({ kind: 'ready', presets: [{ id: 'minimal', impact: {} }] })
  assert.deepEqual(await submitLine(app, 'minimal'), { kind: 'error', text: LABELS.zh.loadFailed })
  host.respond = () => ({ kind: 'error', code: 'unexpected diagnostic' })
  assert.deepEqual(await submitLine(app, 'minimal'), { kind: 'error', text: LABELS.zh.failed })
  assert.deepEqual(posts, [preview, preview])
})

test('native confirmation requires acknowledgement, can be cancelled and submits the reviewed impact once', async t => {
  const { app, posts } = createClient(t)
  await app.edit(token)
  app.pick(command)
  await app.flush()
  const { popup, popupState } = app
  popup.setSearch('Minimal')
  await popup.select(0)
  const option = popupState().confirming
  assert.equal(option.id, 'minimal')
  assert.equal(option.confirmation.description,
    '[Removed] tool-fs. [Disabled] subagents. [Added] extra.')
  assert.match(option.confirmation.acknowledgeLabel, /next turn/)
  await popup.confirm()
  assert.equal(popupState().confirming, option)
  popup.acknowledge(true)
  popup.cancelConfirmation()
  assert.equal(popupState().confirming, null)
  assert.equal(popupState().search, 'Minimal')
  assert.equal(app.input.state.getSnapshot().draft, token)
  assert.deepEqual(posts, [preview])
  await popup.select(0)
  assert.equal(popupState().acknowledged, false)
  popup.acknowledge(true)
  await Promise.all([popup.confirm(), popup.confirm()])
  assert.deepEqual(posts, [preview, confirmed])
  assert.equal(popupState().open, false)
  assert.equal(app.input.state.getSnapshot().draft, '')
})

test('a rejected switch keeps search and draft intact, and a changed session projection blocks reusing the preview', async t => {
  const { app, host, posts, session } = createClient(t)
  await app.edit(token)
  app.pick(command)
  await app.flush()
  host.respond = () => ({ kind: 'error', code: 'compacting' })
  app.popup.setSearch('Workshop')
  await app.popup.select(0)
  assert.equal(app.popupState().error, LABELS.en.compacting)
  assert.match(String(app.errors.shift()), /onSelect failed.*compacted/)
  session.current = 'minimal'
  await app.popup.select(0)
  assert.equal(app.popupState().error, LABELS.en.stale)
  assert.match(String(app.errors.shift()), /onSelect failed.*changed/)
  assert.deepEqual(posts, [preview, more])
  assert.equal(app.popupState().search, 'Workshop')
  assert.equal(app.input.state.getSnapshot().draft, token)
})

test('Space, restored claims and direct ID entry share one localized claim and reject invalid input', async t => {
  const { app, posts } = createClient(t, { locale: 'zh' })
  await app.edit(token)
  assert.equal(app.controller.onSpace(), true)
  assert.equal(app.claim?.token, `${token} `)
  assert.equal(app.claim?.hint, LABELS.zh.hint)
  const claim = await app.controller.resolveClaim(token, new AbortController().signal)
  assert.equal(claim?.name, command)
  for (const args of ['', 'more another']) {
    assert.deepEqual(await claim.submit(args, app.actx, []), { kind: 'error', text: LABELS.zh.invalid })
  }
  assert.deepEqual(await claim.submit('more', app.actx, [{}]), { kind: 'error', text: LABELS.zh.attachments })
  assert.deepEqual(await claim.submit('more', {}, []), { kind: 'error', text: LABELS.zh.unavailable })
  await app.edit(`${token} more`, ['attachment'])
  await assert.rejects(app.adjudicate(), { message: LABELS.zh.attachments })
  assert.deepEqual(app.input.state.getSnapshot().attachmentIds, ['attachment'])
  assert.deepEqual(posts, [])
  assert.deepEqual(await submitLine(app, 'unknown'), { kind: 'error', text: LABELS.zh.unavailable })
  assert.deepEqual(await submitLine(app, 'more'), { kind: 'success', text: LABELS.zh.success })
  assert.deepEqual(posts, [preview, preview, more])
  assert.equal(app.popupState().open, false)
})

test('direct ID entry uses the mounted header dialog and keeps the draft on cancellation', async t => {
  const { app, render, posts, act } = createClient(t, { locale: 'zh' })
  const root = render()
  await app.flush()
  for (const accept of [false, true]) {
    const claim = await claimLine(app, 'minimal')
    let result!: ReturnType<typeof claim.submit>
    await act(async () => {
      result = claim.submit('minimal', app.actx, [])
      await app.flush()
    })
    const dialog = modal(root)
    assert.ok(dialog)
    assert.equal(dialog.getAttribute('aria-label'), '切换到「Minimal」？')
    assert.deepEqual(posts, accept ? [preview, preview] : [preview])
    const buttons = modalButtons(dialog)
    act(() => { buttons[accept ? 1 : 0].click() })
    assert.deepEqual(await result, accept
      ? { kind: 'success', text: LABELS.zh.success }
      : { kind: 'error', text: LABELS.zh.cancelled })
    if (!accept) assert.equal(app.input.state.getSnapshot().draft, `${token} minimal`)
    assert.ok(!modal(root))
  }
  assert.deepEqual(posts, [preview, preview, confirmed])
})

test('immediate retry replaces the inline cancellation without clearing or rewriting the draft', async t => {
  const { app, render, posts, act } = createClient(t)
  const root = render()
  await app.flush()
  const claim = await claimLine(app, 'minimal')
  const { state } = app.input
  const before = state.getSnapshot()
  const notify = t.mock.method(app.input, 'notify')
  for (const accept of [false, true]) {
    state.set({ ...before, phase: 'submitting' })
    let pending!: ReturnType<typeof claim.submit>
    await act(async () => {
      pending = claim.submit('minimal', app.actx, [])
      await app.flush()
    })
    const dialog = modal(root)
    assert.ok(dialog)
    act(() => { modalButtons(dialog)[Number(accept)].click() })
    const outcome = await pending
    assert.equal(outcome.kind, accept ? 'success' : 'error')
    if (accept) assert.equal(outcome.text, LABELS.en.success)
    state.set({ ...state.getSnapshot(), phase: 'plain' })
    if (!accept) assert.deepEqual(state.getSnapshot(), before)
    assert.deepEqual(notify.mock.calls.map(call => call.arguments), [['info', LABELS.en.cancelled]])
  }
  assert.deepEqual(posts, [preview, preview, confirmed])
})

test('losing the header cancels a pending question and prevents a subsequent lossy switch', async t => {
  const { app, render, posts, unmount, modalAction, act } = createClient(t)
  const root = render()
  await app.flush()
  const claim = await claimLine(app, 'minimal')
  let pending!: ReturnType<typeof claim.submit>
  await act(async () => {
    pending = claim.submit('minimal', app.actx, [])
    await app.flush()
  })
  assert.ok(modal(root))
  const staleConfirm = modalAction(1)
  unmount()
  assert.deepEqual(await pending, { kind: 'error', text: LABELS.en.cancelled })
  staleConfirm()
  assert.deepEqual(await submitLine(app, 'minimal'), { kind: 'error', text: LABELS.en.unavailable })
  assert.deepEqual(posts, [preview, preview])
})

test('old spellings, translated titles and partial matches cannot execute or restore an argument claim', async t => {
  const { app, posts } = createClient(t, { locale: 'zh' })
  for (const old of ['/preset-switch', '/切换预设', '/プリセット切替', '/切换智能体预设', `${token}er`]) {
    await app.edit(old)
    assert.equal(app.controller.onSpace(), false)
    assert.equal(await app.controller.resolveClaim(old, new AbortController().signal), undefined)
    assert.equal(await app.adjudicate(), undefined)
    await app.edit(`${old} more`)
    assert.equal(await app.adjudicate(), undefined, 'unclaimed legacy drafts may fall through to chat')
  }
  assert.equal(app.popupState().open, false)
  assert.deepEqual(posts, [])
})

test('missing presets hide the row and reject the canonical command without dispatching a request', async t => {
  const { app, posts, session } = createClient(t)
  session.current = null
  await app.edit('/')
  assert.deepEqual(app.rows().map(row => row.name), ['file'])
  await app.edit(token)
  await assert.rejects(app.adjudicate(), { message: LABELS.en.unavailable })
  assert.deepEqual(await submitLine(app, 'more'), { kind: 'error', text: LABELS.en.unavailable })
  assert.deepEqual(posts, [])
})

test('plugin disposal dismisses pending confirmation, removes both entry points and leaves the native menu usable', async t => {
  const { app, posts, unload } = createClient(t)
  await app.edit(token)
  app.pick(command)
  await app.flush()
  app.popup.setSearch('Minimal')
  await app.popup.select(0)
  assert.ok(app.popupState().confirming)
  unload()
  assert.equal(app.popupState().open, false)
  assert.equal(app.input.state.getSnapshot().draft, token)
  assert.deepEqual([...app.sources].map(source => source.name), ['command'])
  await app.edit('/')
  assert.deepEqual(app.rows().map(row => row.name), ['file'])
  await app.edit(`${token} more`)
  assert.equal(await app.adjudicate(), undefined)
  assert.deepEqual(posts, [preview])
})
