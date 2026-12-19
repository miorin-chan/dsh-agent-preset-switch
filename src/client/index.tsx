/**
 * Browser half of `dsh-agent-preset-switch`.
 *
 * Adds the switch affordance the shipped header lacks: the Agent-preset label
 * in the session header is static chrome, and the shipped selector lives only
 * on the new-task screen because the Host refuses a swap once a turn has run.
 * This module shadows the shipped `agent-preset` header cell at `priority: -1`
 * (`order: -10`) and renders the preset label together with its slide-out
 * chevron through `@miorin/dsh-header-badge`, sharing the exact geometry,
 * timing, and hover/focus state machine with `dsh-workspace-title-badge`.
 * Disabling or unloading the plugin restores the shipped read-only label.
 * The command and header share the owner's host preview and commit checks.
 * A mounted header also owns confirmation for typed preset ids. Losing the
 * session or its header cancels the outstanding question.
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { HEADER_BADGE_CSS, isHoverCapable, renderHeaderBadge, useHeaderBadgeReveal } from '@miorin/dsh-header-badge'
import {
  Button,
  IconAgentPresetOutlineRegular,
  IconChevronDownOutlineRegular,
  Menu,
  MenuItemButton,
  Modal,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { AgentPresetRow } from '@deepseek-ai/dsh-agent-preset-registry/types'
import type { ClientRemote } from '@deepseek-ai/dsh-api-remotes/client'
import type { Preset } from '../protocol.js'
import { NS, registerCommands, type Confirmation, type Services } from './commands.js'
import { LABELS, type LabelKey } from './labels.js'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type { PropsLocale, PropsRuntime, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'

interface ClientContext extends Services {
  readonly slots: SlotRegistry
  readonly remote: ClientRemote
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    [NS]: LabelKey
  }
}

const MENU_WIDTH = 320

/** Keep the preset label one shade quieter than the workspace badge, matching AgentPresetLabel. */
const PRESET_BADGE_STYLE: CSSProperties = {
  color: 'var(--dsw-alias-label-tertiary)',
}

const STYLES = `${HEADER_BADGE_CSS}
.dshps-compact-icon { display: none; }
/* Mirror AgentPresetLabel.module.css: drop the passive preset text first when
   the title row narrows past 540px, keeping a 24px preset-icon switcher. */
@container (max-width: 540px) {
  .dshps-badge > [data-header-badge-icon],
  .dshps-badge > [data-header-badge-text],
  .dshps-chevron { display: none !important; }
  .dshps-compact-icon { display: block; }
  .dshps-badge > [data-header-badge-action-slot] { width: 24px !important; margin-inline-start: 0 !important; }
  .dshps-badge [data-header-badge-action] { opacity: 1 !important; transform: none !important; pointer-events: auto !important; }
}
.dshps-trigger:focus-visible:not([data-dsh-automatic-focus]) { outline: 2px solid var(--dsw-alias-border-selected); outline-offset: -2px; }
.dshps-menu[role='menu'] {
  width: min(${MENU_WIDTH}px, calc(100vw - 24px));
  padding: 6px;
  overflow-wrap: anywhere;
}
/* The header sits inside the window frame's reserved strip, and the host's
   overlay top (48px clearance + 20px on macOS) would leave this picker up to a
   header's height below the chevron. Cap the margin at the trigger instead —
   the same rule the host's own header overlays apply — while keeping the
   viewport edge as the floor. */
.dshps-menu[role='menu'][data-anchor-side='bottom'] {
  top: max(12px, calc(anchor(bottom) + 6px));
}
.dshps-menu [role='menuitem'] {
  height: auto;
  padding: 8px 10px;
}
.dshps-menu [role='menuitem'] > span {
  overflow: visible;
  text-overflow: clip;
  white-space: normal;
}
.dshps-menu-head { padding: 6px 10px 8px; font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.dshps-note { padding: 8px 10px; font-size: 13px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.dshps-error { margin: 6px 4px 2px; padding: 8px 10px; border-radius: var(--dsw-radius-sm); font-size: 12px; line-height: 17px; color: var(--dsw-alias-state-error-primary); background: var(--dsw-alias-interactive-bg-hover-danger); }
.dshps-item { display: flex; flex-direction: column; gap: 2px; white-space: normal; overflow-wrap: anywhere; }
.dshps-item-name { font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary); }
.dshps-item-desc { font-size: 12px; line-height: 16px; color: var(--dsw-alias-label-secondary); }
.dshps-section + .dshps-section { margin-top: 12px; }
.dshps-section-title { font-size: 12px; line-height: 16px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.dshps-chips { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 0; padding: 0; list-style: none; }
.dshps-chips > li { min-width: 0; max-width: 100%; }
.dshps-tag { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.dshps-chips .dshps-tag[data-tone='danger'] {
  color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 55%, var(--dsw-alias-label-primary));
}
`

type RosterState =
  | { status: 'loading' }
  | { status: 'ready'; from: string; presets: Preset[] }
  | { status: 'error'; error: string }

function createModeButton(ctx: ClientContext, alwaysVisible: boolean, commands: ReturnType<typeof registerCommands>) {
  const { nameOf, descriptionOf } = commands
  let cachedPresets: readonly AgentPresetRow[] = []

  return function ModeButton(props: ModeButtonProps): ReactNode {
    const t: TranslateNS<typeof NS> = props.t ?? ctx.locale.bind(NS)
    const sessionId = props.sessionId
    // The per-session projection updates before the session list summary.
    const currentPresetId = props.useProjection('agentPreset')
    // Mirror AgentPresetLabel: while the composer chip still lets a started
    // session change its preset natively, the header label is hidden and no
    // header badge should appear beside the title.
    const readSessions = typeof props.useSessions === 'function' ? props.useSessions : undefined
    const selectableInComposer = readSessions !== undefined
      ? readSessions((state) => {
          const values = state.byId[sessionId]?.projectionValues
          return values?.sessionListMetadata?.blank === false && values?.agentPresetSelectable === true
        })
      : false
    const hasPreset = typeof currentPresetId === 'string' && !selectableInComposer && !ctx.sessions.subagentAddress(sessionId)

    const [open, setOpen] = useState(false)
    const [roster, setRoster] = useState<RosterState>({ status: 'loading' })
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [confirm, setConfirm] = useState<Confirmation | null>(null)
    const [labelPresets, setLabelPresets] = useState<readonly AgentPresetRow[]>(() => cachedPresets)
    const triggerRef = useRef<HTMLButtonElement>(null)
    const activeChoice = useRef<symbol | null>(null)

    const menuOpen = open && confirm === null
    const reveal = useHeaderBadgeReveal({
      enabled: hasPreset,
      alwaysVisible,
      expanded: menuOpen,
      keepRevealed: confirm !== null,
      disabled: busy,
    })

    useEffect(() => {
      // Load the roster once a session reports a preset so custom presets show
      // their display name and description in the header without waiting for
      // the user to open the menu.
      if (!hasPreset) return undefined
      let alive = true
      ctx.remote.agentPresets.list().then((result) => {
        if (!alive || !result.ok) return
        cachedPresets = result.value.presets
        setLabelPresets(result.value.presets)
      }, () => undefined)
      return () => { alive = false }
    }, [hasPreset, currentPresetId])

    useEffect(() => {
      if (!hasPreset) return
      return commands.attach(sessionId, setConfirm)
    }, [sessionId, currentPresetId, hasPreset])

    useEffect(() => {
      setOpen(false)
      setConfirm(null)
      setBusy(false)
      setError(null)
      setRoster({ status: 'loading' })
      return () => { activeChoice.current = null }
    }, [sessionId, currentPresetId, hasPreset])

    useEffect(() => {
      if (!open || !hasPreset) return
      const controller = new AbortController()
      commands.preview(sessionId, controller.signal).then(result => {
        if (!controller.signal.aborted) setRoster({ status: 'ready', ...result })
      }, (failure: unknown) => {
        if (!controller.signal.aborted) setRoster({ status: 'error', error: failure instanceof Error ? failure.message : t('loadFailed') })
      })
      return () => controller.abort()
    }, [open, sessionId, currentPresetId, hasPreset])

    const close = (): void => {
      setOpen(false)
      setError(null)
    }

    const toggle = (): void => {
      if (busy || triggerRef.current === null) return
      if (open) {
        close()
        return
      }
      setError(null)
      // Reset before the first open render, while the roster read runs in the effect.
      setRoster({ status: 'loading' })
      setOpen(true)
    }

    const choose = async (preset: Preset): Promise<void> => {
      if (activeChoice.current || roster.status !== 'ready' || roster.from !== currentPresetId) return
      const choice = Symbol()
      activeChoice.current = choice
      setError(null)
      setBusy(true)
      try {
        const switched = await commands.choose(sessionId, roster.from, preset)
        if (switched && activeChoice.current === choice) close()
      } catch (failure) {
        if (activeChoice.current === choice) setError(failure instanceof Error ? failure.message : t('failed'))
      } finally {
        if (activeChoice.current === choice) {
          activeChoice.current = null
          setBusy(false)
        }
      }
    }

    if (!hasPreset) return null
    const knownPresets = roster.status === 'ready' ? roster.presets : labelPresets
    const currentRow = knownPresets.find(preset => preset.id === currentPresetId) ?? { id: currentPresetId }
    const currentName = nameOf(currentRow)
    const currentDescription = descriptionOf(currentRow) ?? t('triggerTitle')
    const others = roster.status === 'ready' ? roster.presets.filter(preset => preset.id !== currentPresetId) : []

    const impactGroups = confirm ? commands.groups(confirm.preset.impact) : []

    const badge = renderHeaderBadge(reveal, {
      className: 'dshps-badge',
      style: PRESET_BADGE_STYLE,
      icon: <IconAgentPresetOutlineRegular size={14} />,
      label: currentName,
      labelTitle: currentDescription,
      rootProps: {
        'data-session-preset-label': '',
        'data-open': open || confirm !== null,
      },
      action: {
        icon: (
          <>
            <IconChevronDownOutlineRegular size={14} className="dshps-chevron" />
            <IconAgentPresetOutlineRegular size={14} className="dshps-compact-icon" />
          </>
        ),
        label: t('triggerTitle'),
        expanded: menuOpen,
        keepRevealed: confirm !== null,
        alwaysVisible,
        disabled: busy,
        buttonRef: triggerRef,
        buttonClassName: 'dshps-trigger',
        onClick: toggle,
        wrapButton: trigger => (
          <Menu
            open={menuOpen}
            onClose={close}
            portal
            align="start"
            side="bottom"
            listClassName="dshps-menu"
            anchor={trigger}
          >
            <div className="dshps-menu-head">{t('menuTitle')}</div>
            {roster.status === 'loading' && <div className="dshps-note">{t('loading')}</div>}
            {roster.status === 'error' && <div className="dshps-note">{t('loadFailed')}</div>}
            {roster.status === 'error' && <div className="dshps-error" role="alert">{roster.error}</div>}
            {roster.status === 'ready' && others.length === 0 && <div className="dshps-note">{t('empty')}</div>}
            {others.map(preset => (
              <MenuItemButton
                key={preset.id}
                disabled={busy}
                onSelect={() => { void choose(preset) }}
              >
                <span className="dshps-item">
                  <span className="dshps-item-name">{nameOf(preset)}</span>
                  <span className="dshps-item-desc">{descriptionOf(preset) ?? t('noDescription')}</span>
                </span>
              </MenuItemButton>
            ))}
            {busy && <div className="dshps-note">{t('switching')}</div>}
            {error !== null && <div className="dshps-error" role="alert">{error}</div>}
          </Menu>
        ),
      },
    })

    return (
      <>
        <style>{STYLES}</style>
        {badge}
        <Modal
          open={confirm !== null}
          onClose={() => { confirm?.resolve(false) }}
          title={confirm !== null ? t('confirmTitle', { name: nameOf(confirm.preset) }) : ''}
          closeLabel={t('confirmClose')}
          tone="warning"
          description={t('confirmNote')}
          footer={(
            <>
              <Button
                variant="ghost"
                data-modal-autofocus=""
                onClick={() => { confirm?.resolve(false) }}
              >
                {t('confirmCancel')}
              </Button>
              <Button
                variant="primary"
                onClick={() => { confirm?.resolve(true) }}
              >
                {t('confirmApply')}
              </Button>
            </>
          )}
        >
          {impactGroups.map(group => (
            <div key={group.key} className="dshps-section">
              <div className="dshps-section-title">{t(group.key)}</div>
              <ul className="dshps-chips">
                {group.rows.map((row, index) => (
                  <li key={index}>
                    <Tag tone={group.tone} className="dshps-tag">{row}</Tag>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Modal>
      </>
    )
  }
}

/** Props the header actions slot composes for this entry. */
type ModeButtonProps = PropsRuntime<'conversation.session.header.actions'> & PropsLocale<typeof NS>

/** Services this module needs before `apply` runs. */
export const inject = ['locale', 'slots', 'sessions', 'commandUi', 'conversation', 'inputTriggers', 'remote', 'remote.agentPresets']

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, LABELS), `${NS}: locale`)
  const commands = registerCommands(ctx)
  const hoverCapable = isHoverCapable()
  ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions',
    id: 'agent-preset',
    // Shadow the shipped read-only AgentPresetLabel (priority 0, order -10) so
    // the label and its slide-out chevron live inside one HeaderBadge.
    order: -10,
    priority: -1,
    locale: NS,
  }, createModeButton(ctx, !hoverCapable, commands))), `${NS}: header action`)
}
