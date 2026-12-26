# Changelog

## 0.1.8 — 2026-12-26

- Support the DSH 0.4.0 release line.
- Switch to `@miorin/dsh-header-badge`'s default direct-click mode: left-clicking
  or right-clicking the preset badge opens and toggles the standard preset switcher menu directly
  without sliding out a trailing chevron button (and right-clicking dismisses any open context menu cleanly).
- Simplify the `<= 540px` narrow header state so the badge itself collapses into a 24×24 preset-icon button.

## 0.1.7 — 2026-12-22

- Adopt shared `HEADER_BADGE_CSS` and the tighter `12em` default badge cap from `@miorin/dsh-header-badge`
  so the session title keeps its width ahead of header actions and hover-reveal does not shift the title.
- Show the Agent preset icon instead of a bare chevron in the compact `<= 540px` header button.
- Expose the native plugin switch to Atlas, shorten the plugin detail page, and align localized copy
  across eight locales.

## 0.1.6 — 2026-12-19

- Rename the package to `@miorin/dsh-agent-preset-switch` and move the GitHub repository
  to `miorin-chan/dsh-agent-preset-switch`, keeping the `dsh-preset-switch` toggle ID.
  Require DSH `>=0.3.0-rc.4 <0.3.1-0`.
- Replace the Host command and aliases with one localized `/agent-preset-switch` picker
  and exact `/agent-preset-switch <preset-id>` input for the owner in Desktop and Web.
  Old drafts are not migrated. Unrecognized commands may be sent as chat messages.
- Use the same preset inventory and Host checks for the header, picker and direct input.
  Exclude broken presets and require confirmation only when an enabled plugin row would be removed or disabled.
- Keep the draft and focus on cancellation.
  An immediate retry replaces the cancellation notice with its result.
  Improve impact tag contrast, separate risk groups and shorten the Spanish menu description.

## 0.1.5 — 2026-12-17

- Shadow the shipped `agent-preset` header cell (`order: -10`, `priority: -1`) and share `@miorin/dsh-header-badge`
  with `dsh-workspace-title-badge`, restoring hover-reveal slide-out on DSH 0.3 `list` slot item roots
  and removing horizontal spacing and menu-anchor offsets.
- Hide the header badge while `agentPresetSelectable` keeps preset selection in the composer.

## 0.1.4 — 2026-12-15

- Support the DSH 0.3.0 release line.

- Localize the `/preset-switch` description, argument hint, usage, and results in eight languages.
  The command follows the saved language preference, with English as the fallback.
- Offer localized command names in the typed slash menu, and accept them as alternatives to `/preset-switch`.
- Open the picker 6px below the chevron by capping its top margin at the trigger:
  the window frame's overlay top (48px clearance + 20px on macOS)
  otherwise parks the menu a header's height below the control.
- Draw the picker, the confirmation dialog, and their controls
  with the shared `@deepseek-ai/dsh-client-ui-primitives` components: the confirmation leads with the warning icon
  and closes from a header button, impact items are capsule `Tag`s, the chevron uses the host's 1px-stroke arrow,
  and the menu paints the native translucent surface.

## 0.1.0

- Add the session-header chevron that opens the Agent-mode picker for an idle session.
- Add the `/preset-switch <preset-id>` Host command; it refuses open turns and running compactions,
  then recomposes the session and records `agent-preset/selected`.
- Compare the current and target declarations by plugin row and confirm only when the target removes or disables a row.
- Build both halves from the TypeScript sources in `src/`; `index.js` and `client.js` are committed artifacts now.
- Hide the header chevron when the session's `agentPreset` projection is `null`, which records no preset.
  The pre-migration script tested only `undefined`, so a preset-free deployment showed the chevron.
- Drop the runtime `undefined` guards around `ctx.slots` and `ctx.remote.agentPresets`;
  the injected services guarantee both.
- Inject `remote.agentPresets`: without it Cordis refuses the namespace lookup,
  so the header slot crashed on every started session and the chevron never rendered.
  Found by driving the running Web UI against a disposable profile.
- Ignore picker-outside pointer events whose target is not a DOM `Node`; real pointer events always carry one.
- Rest the chevron collapsed and slide it out when the header is hovered or focused,
  following the Workspace label's animation; devices without hover keep it visible.
- Portal the picker and confirmation dialog to `document.body`, so the header's clipping
  and transform cannot hide or crop them.
- Re-read the preset roster every time the picker opens, and show the Remote error message when that read fails.
- Treat a pointer inside the portaled picker or dialog as inside: outside-click no longer dismisses the picker
  before a row's click runs.
- Cancel the header actions strip's 10px gap around the resting slot and reveal the chevron 4px after the preset pill,
  matching the Workspace label's ellipsis spacing.
- Redraw the bundle icon from DSH's `agent-preset` glyph: three presets on a ring,
  with an arrow sweeping into the teal active preset, in the official plugin-icon palette.
