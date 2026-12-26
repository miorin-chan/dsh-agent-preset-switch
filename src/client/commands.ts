import type { Context } from '@deepseek-ai/cordis'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import type { CommandUiContract, SelectOption } from '@deepseek-ai/dsh-client-ui-commands/client'
import type { IConversation } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { CommandClaim, InputTriggerServiceContract } from '@deepseek-ai/dsh-client-ui-input-trigger/client'
import { IconAgentPresetOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import { requestJsonResult } from '@miorin/dsh-http-bridge/client'
import { PATH, lossy, type Impact, type Preset, type SwitchRequest, type SwitchResult } from '../protocol.js'

export const NS = 'dsh-agent-preset-switch'
const NAME = 'agent-preset-switch'
const TOKEN = `/${NAME}`

export interface Services {
  locale: LocaleRuntime
  sessions: ISessions
  commandUi: CommandUiContract
  conversation: Pick<IConversation, 'input'>
  inputTriggers: InputTriggerServiceContract
  effect: Context['effect']
}

export interface Confirmation {
  from: string
  preset: Preset
  resolve(accepted: boolean): void
}

const BUILTIN: Partial<Record<string, string>> = {
  standard: 'Standard', ptc: 'Ptc', minimal: 'Minimal', cordis: 'Cordis', chat: 'Chat',
}

type DisplayRow = Pick<Preset, 'id' | 'name' | 'description'>

function isPreset(value: unknown): value is Preset {
  if (!value || typeof value !== 'object') return false
  const { id, name, description, impact } = value as Partial<Preset>
  return typeof id === 'string' && id.length > 0 && (name === undefined || typeof name === 'string')
    && (description === undefined || typeof description === 'string') && !!impact
    && [impact.added, impact.removed, impact.disabled].every(rows =>
      Array.isArray(rows) && rows.every(row => typeof row === 'string'))
}

export function registerCommands(ctx: Services) {
  const lifetime = new AbortController()
  const t = ctx.locale.bind(NS)
  const official = ctx.locale.bind('settings.agentPreset')
  const builtin = (id: string, field: 'Name' | 'Description') => {
    if (!Object.hasOwn(BUILTIN, id)) return
    const key = `preset${BUILTIN[id]}${field}`
    const value = official(key)
    return value && value !== key ? value : undefined
  }
  const nameOf = (p: DisplayRow) => p.name ?? builtin(p.id, 'Name') ?? p.id
  const descriptionOf = (p: DisplayRow) => p.description ?? builtin(p.id, 'Description')
  const dialogs = new Map<SessionId, (request: Confirmation | null) => void>()
  const pending = new Map<SessionId, Confirmation>()

  function attach(sessionId: SessionId, render: (request: Confirmation | null) => void) {
    dialogs.set(sessionId, render)
    return () => {
      if (dialogs.get(sessionId) !== render) return
      dialogs.delete(sessionId)
      pending.get(sessionId)?.resolve(false)
    }
  }

  function ask(sessionId: SessionId, from: string, preset: Preset): Promise<boolean> {
    const render = dialogs.get(sessionId)
    if (!render) throw new Error(t('unavailable'))
    if (pending.has(sessionId)) throw new Error(t('busy'))
    return new Promise(resolve => {
      const request: Confirmation = {
        from, preset,
        resolve(accepted) {
          if (pending.get(sessionId) !== request) return
          pending.delete(sessionId)
          dialogs.get(sessionId)?.(null)
          resolve(accepted)
        },
      }
      pending.set(sessionId, request)
      render(request)
    })
  }

  function current(sessionId: SessionId) {
    if (lifetime.signal.aborted || ctx.sessions.subagentAddress(sessionId)) return
    const id = ctx.sessions.binding(sessionId)?.session.projections.faceOf('agentPreset').getSnapshot()
    return typeof id === 'string' ? id : undefined
  }

  async function request(body: SwitchRequest, signal?: AbortSignal) {
    const abort = signal ? AbortSignal.any([signal, lifetime.signal]) : lifetime.signal
    let result: SwitchResult
    try {
      const response = await requestJsonResult(PATH, {
        method: 'POST',
        signal: abort,
        json: body,
      })
      result = response.ok ? (response.data as SwitchResult) : { kind: 'error', code: 'unavailable' }
      abort.throwIfAborted()
    } catch {
      throw new Error(t('failed'))
    }
    if (result?.kind === 'error') {
      const codes = ['busy', 'compacting', 'stale', 'unavailable', 'invalid', 'failed']
      throw new Error(t(codes.includes(result.code) ? result.code : 'failed'))
    }
    if (result?.kind !== 'done' && result?.kind !== 'ready') throw new Error(t('failed'))
    return result
  }

  async function preview(sessionId: SessionId, signal?: AbortSignal) {
    const from = current(sessionId)
    if (!from) throw new Error(t('unavailable'))
    const result = await request({ sessionId, from }, signal)
    if (result.kind !== 'ready' || !Array.isArray(result.presets) || !result.presets.every(isPreset)) {
      throw new Error(t('loadFailed'))
    }
    if (current(sessionId) !== from) throw new Error(t('stale'))
    return { from, presets: result.presets }
  }

  async function commit(sessionId: SessionId, from: string, preset: Preset) {
    if (from !== current(sessionId)) throw new Error(t('stale'))
    if (preset.id === from) return
    const confirmed = lossy(preset.impact) ? preset.impact : undefined
    const result = await request({ sessionId, from, target: preset.id, confirmed })
    if (result.kind !== 'done') throw new Error(t('failed'))
  }

  async function choose(sessionId: SessionId, from: string, preset: Preset) {
    if (lossy(preset.impact) && !await ask(sessionId, from, preset)) return false
    await commit(sessionId, from, preset)
    return true
  }

  function groups(impact: Impact) {
    return ([
      { key: 'confirmRemoved', rows: impact.removed, tone: 'danger' },
      { key: 'confirmDisabled', rows: impact.disabled, tone: 'danger' },
      { key: 'confirmAdded', rows: impact.added, tone: 'neutral' },
    ] as const).filter(group => group.rows.length > 0)
  }

  // The popup returns the original option only after its native risk gate succeeds.
  const choices = new WeakMap<SelectOption, { sessionId: SessionId; from: string; preset: Preset }>()
  ctx.effect(() => {
    const off = ctx.commandUi.register({
      name: NAME, label: () => t('triggerTitle'), description: () => t('commandDescription'),
      icon: IconAgentPresetOutlineRegular,
      available: ({ sessionId }) => Boolean(current(sessionId)),
      ui: {
        kind: 'popupSelect',
        searchLabels: () => ({ placeholder: t('placeholder'), empty: t('empty'), noResults: t('noResults') }),
        async options({ sessionId }, signal) {
          const { from, presets } = await preview(sessionId, signal)
          return presets.map(preset => {
            const label = nameOf(preset)
            const description = descriptionOf(preset)
            const option: SelectOption = {
              id: preset.id, label, active: preset.id === from,
              detail: [label === preset.id ? undefined : preset.id, description].filter(Boolean).join(' · '),
              confirmation: lossy(preset.impact) ? {
                title: t('confirmTitle', { name: label }), acknowledgeLabel: t('acknowledge'),
                // RiskConfirmation collapses line breaks. Give each group a visible boundary.
                description: groups(preset.impact).map(g => t('impactGroup', {
                  action: t(g.key), plugins: g.rows.join(', '),
                })).join(' '),
                cancelLabel: t('confirmCancel'), confirmLabel: t('confirmApply'),
              } : undefined,
            }
            choices.set(option, { sessionId, from, preset })
            return option
          })
        },
        async onSelect(option, { sessionId }) {
          const choice = choices.get(option)
          if (choice?.sessionId !== sessionId) throw new Error(t('stale'))
          await commit(sessionId, choice.from, choice.preset)
        },
      },
    })
    return () => {
      lifetime.abort()
      for (const dialog of pending.values()) dialog.resolve(false)
      dialogs.clear()
      ctx.commandUi.dismiss(NAME)
      off()
    }
  }, `${NS}: picker`)

  // rc.4 preserves a submitted draft only on failure. It publishes the notice
  // before the settled input state, so use that transition to give cancellation
  // the same inline status slot as success, without rewriting the editor.
  function inlineCancellation(actx: Context, text: string, active: () => boolean) {
    if (!active()) return
    const input = ctx.conversation.input.for(actx)
    if (input.state.getSnapshot().phase !== 'submitting') return
    const off = input.state.subscribe(() => {
      if (input.state.getSnapshot().phase === 'submitting') return
      off()
      lifetime.signal.removeEventListener('abort', off)
      if (active()) input.notify('info', text)
    })
    lifetime.signal.addEventListener('abort', off, { once: true })
  }

  // A client popup handles bare Enter only. Claim the exact argument spelling
  // without contributing another menu row or a second executable host command.
  function claim(sessionId: SessionId): CommandClaim {
    return {
      name: NAME, token: `${TOKEN} `, hint: t('hint'),
      async submit(args, actx, attachments) {
        const id = args.trim()
        if (!id || /\s/u.test(id)) return { kind: 'error', text: t('invalid') }
        if (attachments.length) return { kind: 'error', text: t('attachments') }
        const session = ctx.sessions.sessionOf(actx)
        const live = () => session !== undefined && ctx.sessions.binding(sessionId)?.session === session && !lifetime.signal.aborted
        if (!live()) return { kind: 'error', text: t('unavailable') }
        try {
          const { from, presets } = await preview(sessionId)
          const preset = presets.find(p => p.id === id)
          if (!preset || !live()) return { kind: 'error', text: t('unavailable') }
          if (!await choose(sessionId, from, preset)) {
            const text = t('cancelled')
            inlineCancellation(actx, text, () => live() && dialogs.has(sessionId))
            return { kind: 'error', text }
          }
          return { kind: 'success', text: t('success') }
        } catch (error) {
          return { kind: 'error', text: error instanceof Error ? error.message : t('failed') }
        }
      },
    }
  }
  ctx.effect(() => ctx.inputTriggers.registerSource({
    trigger: '/', name: NS, candidates: async () => [], onPick: () => undefined,
    matchSpace: ({ sessionId }, token) => token === TOKEN ? { claim: claim(sessionId) } : undefined,
    matchClaim: async ({ sessionId }, token) => token === TOKEN ? claim(sessionId) : undefined,
    async matchEnter({ sessionId }, line, signal, envelope) {
      if (line === TOKEN && !current(sessionId)) throw new Error(t('unavailable'))
      if (!line.startsWith(TOKEN) || !/^\s/u.test(line.slice(TOKEN.length))) return
      signal.throwIfAborted()
      if (envelope.attachments) throw new Error(t('attachments'))
      return { claim: claim(sessionId) }
    },
  }), `${NS}: arguments`)
  return { preview, choose, attach, groups, nameOf, descriptionOf }
}
