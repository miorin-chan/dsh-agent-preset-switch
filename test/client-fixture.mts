import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { Children, createElement, forwardRef, useSyncExternalStore, type ReactNode } from 'react'
import {
  createObservableSource,
  createTestContext,
  installDomEnvironment,
  loadClientBundle,
  type MountedRoot,
} from '@miorin/dsh-plugin-test-kit'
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

interface MenuProps {
  open?: boolean
  onClose?: () => void
  portal?: boolean
  align?: string
  side?: string
  listClassName?: string
  anchor?: ReactNode
  children?: ReactNode
}

interface MenuItemButtonProps {
  icon?: ReactNode
  danger?: boolean
  disabled?: boolean
  className?: string
  onSelect?: () => void
  children?: ReactNode
}

interface ModalProps {
  open?: boolean
  onClose?: () => void
  title?: string
  closeLabel?: string
  tone?: string
  description?: string
  footer?: ReactNode
  className?: string
  contentClassName?: string
  children?: ReactNode
}

export function createClient(t: TestContext, { locale = 'en', contextMenus }: {
  locale?: string
  contextMenus?: { close: () => void }
} = {}) {
  const dom = installDomEnvironment({ fromUrl: import.meta.url })
  let menuState: MenuProps | undefined
  let modalState: ModalProps | undefined
  const bundle = loadClientBundle(new URL('../client.js', import.meta.url), {
    expectedId: '@miorin/dsh-agent-preset-switch',
    primitiveOverrides: {
      Menu: (props: MenuProps) => {
        menuState = props
        return createElement('span', null,
          props.anchor,
          props.open
            ? createElement('div', {
                role: 'menu',
                className: props.listClassName,
                'data-portal': props.portal ? 'true' : undefined,
                'data-align': props.align,
                'data-side': props.side,
              }, props.children)
            : null,
        )
      },
      MenuItemButton: forwardRef<HTMLButtonElement, MenuItemButtonProps>(
        ({ icon, danger, disabled, className, onSelect, children }, ref) => (
          createElement('button', {
            ref,
            type: 'button',
            role: 'menuitem',
            disabled,
            'data-danger': danger ? '' : undefined,
            className,
            onClick: () => { if (!disabled) onSelect?.() },
          }, icon, children)
        ),
      ),
      Modal: (props: ModalProps) => {
        modalState = props
        if (!props.open) return null
        return createElement('div', {
          role: 'dialog',
          'aria-label': props.title,
          'data-tone': props.tone,
          className: props.className,
        },
          createElement('h2', null, props.title),
          props.description ? createElement('p', null, props.description) : null,
          props.closeLabel
            ? createElement('button', { type: 'button', 'aria-label': props.closeLabel, onClick: props.onClose })
            : null,
          createElement('div', { className: props.contentClassName }, props.children),
          props.footer,
        )
      },
    },
  })
  const roots = bundle.createRootManager()
  const baseApp = createCommandTest({ locale, sessionId: preview.sessionId, catalog: [{ name: 'file', description: 'File' }] })
  const posts: SwitchRequest[] = []
  const host = {
    presets,
    respond(request: SwitchRequest): SwitchResult | Promise<SwitchResult> {
      return request.target ? { kind: 'done' } : { kind: 'ready', presets: host.presets }
    },
  }
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_path: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as SwitchRequest
    posts.push(body)
    return Response.json(await host.respond(body))
  })

  const sessionSource = createObservableSource({
    current: 'standard' as string | null | undefined,
    selectable: false,
  })
  let mounted: MountedRoot | undefined
  function updateSession(patch: Partial<{ current: string | null | undefined; selectable: boolean }>) {
    const next = { ...sessionSource.getSnapshot(), ...patch }
    if (mounted !== undefined) roots.act(() => { sessionSource.set(next) })
    else sessionSource.set(next)
  }
  const session = {
    get current() { return sessionSource.getSnapshot().current },
    set current(value: string | null | undefined) { updateSession({ current: value }) },
    get selectable() { return sessionSource.getSnapshot().selectable },
    set selectable(value: boolean) { updateSession({ selectable: value }) },
    projections: {
      faceOf(key: string) {
        assert.equal(key, 'agentPreset')
        return { getSnapshot: () => sessionSource.getSnapshot().current }
      },
    },
  }
  const binding = { sessionId: preview.sessionId, ctx: baseApp.actx, session }
  baseApp.locale.register('settings.agentPreset', { en: {
    presetStandardName: 'Standard', presetStandardDescription: 'Default tools.',
    presetChatName: 'Chat mode', presetChatDescription: 'Lightweight conversation without tools.',
  } })

  const ctx = createTestContext({
    services: {
      locale: baseApp.locale,
      commandUi: baseApp.commandUi,
      inputTriggers: baseApp.inputTriggers,
      conversation: { input: { for(actx: unknown) { assert.equal(actx, baseApp.actx); return baseApp.input } } },
      remote: { agentPresets: { list: async () => ({ ok: true, value: { presets: host.presets } }) } },
      sessions: {
        binding: (id: string) => id === preview.sessionId ? binding : undefined,
        sessionOf: (actx: unknown) => actx === baseApp.actx ? binding.session : undefined,
        subagentAddress: () => undefined,
      },
      ...(contextMenus !== undefined ? { contextMenus } : {}),
    },
  })

  const flush = () => (
    mounted !== undefined
      ? roots.act(async () => { await baseApp.flush() })
      : baseApp.flush()
  )
  const app = Object.create(baseApp, {
    flush: { value: flush, enumerable: true },
  }) as typeof baseApp

  function unmount() {
    roots.unmountAll()
    mounted = undefined
  }
  function unload() {
    unmount()
    ctx.disposeSync()
  }
  t.after(() => {
    unload()
    ctx.assertClean()
    baseApp.dispose()
    dom.restore()
    assert.deepEqual(baseApp.requests, [], 'switches never dispatch a Host slash command')
    for (const { arguments: [path, init] } of fetchMock.mock.calls) {
      assert.equal(path, PATH)
      assert.equal(init?.method, 'POST')
    }
  })

  bundle.plugin.apply(ctx)
  const slotEntry = ctx.slots.require('conversation.session.header.actions')
  const translate = baseApp.locale.bind(String(slotEntry.options.locale))
  const ownerProps = {
    sessionId: preview.sessionId,
    t: translate,
    useProjection: (key: string) => {
      assert.equal(key, 'agentPreset')
      return useSyncExternalStore(sessionSource.subscribe, () => sessionSource.getSnapshot().current)
    },
    useSessions: (select: (state: unknown) => unknown) => {
      const snap = useSyncExternalStore(sessionSource.subscribe, sessionSource.getSnapshot)
      return select({
        byId: {
          [preview.sessionId]: {
            projectionValues: {
              sessionListMetadata: { blank: false },
              agentPresetSelectable: snap.selectable,
              agentPreset: 'standard',
            },
          },
        },
      })
    },
  }
  function render() {
    if (mounted === undefined) {
      mounted = roots.mountSlot(slotEntry, { ownerProps })
    }
    return mounted.container
  }
  function modalAction(index: 0 | 1): () => void {
    const footer = modalState?.footer as { props?: { children?: unknown } } | undefined
    const button = Children.toArray(footer?.props?.children)[index] as { props?: { onClick?: () => void } } | undefined
    assert.equal(typeof button?.props?.onClick, 'function')
    return button.props.onClick
  }
  return {
    app,
    ctx,
    plugin: bundle.plugin,
    session,
    host,
    posts,
    render,
    act: roots.act,
    window: dom.window,
    menuProps: () => menuState,
    modalProps: () => modalState,
    modalAction,
    translate,
    unload,
    unmount,
  }
}

export function modal(root: ParentNode): HTMLElement | null {
  return root.querySelector<HTMLElement>('[role="dialog"]')
}

export function modalButtons(dialog: ParentNode): HTMLButtonElement[] {
  return [...dialog.querySelectorAll<HTMLButtonElement>('button[data-variant]')]
}

export function tags(dialog: ParentNode): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>('span[data-tone]')]
}
