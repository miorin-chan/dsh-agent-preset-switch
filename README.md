# Agent preset switch

[简体中文](README.zh.md)

Change the agent preset for the next turn without starting a new session.
Only the owner can switch presets in DSH Desktop or Web.
Wait for the current turn and any compaction to finish.

## Switch presets

- Hover over or focus the preset name in the session header, then use the arrow to choose a preset.
- Run `/agent-preset-switch` to search the preset list.
  The slash menu shows one entry in your interface language.
- If you know the ID, enter `/agent-preset-switch <preset-id>` on its own, for example `/agent-preset-switch standard`.

If the switch removes or disables an enabled plugin row, review the changes before confirming.
The slash picker uses a checkbox. The header and direct ID entry open the same dialog.
If the preset only adds plugins, the switch takes effect immediately.

The switcher skips broken presets and presets with conditional plugin rows.
Earlier turns keep their history.
Removing a plugin does not stop or migrate its goals, plans, background jobs, terminals or subagents.

**Check old drafts before sending.** Old commands are no longer recognized.
Drafts are not migrated. Replace the old spelling to avoid sending the draft as a chat message.

## Install from source

`@miorin/dsh-agent-preset-switch` requires DeepSeek Harness `>=0.3.0-rc.4 <0.3.1-0`.
Run `pnpm install --frozen-lockfile` in the source directory, then select it under **Plugins → Add plugin**.

## Screenshots from an earlier version (Chinese)

**Header menu**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/entry-dark.png"> <img width="326"
alt="Earlier header preset switcher menu in Chinese" src="docs/assets/screenshots/entry-light.png"> </picture>

**Confirmation**

<picture> <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/main-dark.png">
<img width="390" alt="Earlier preset switch confirmation listing removed and added plugin rows in Chinese"
src="docs/assets/screenshots/main-light.png"> </picture>

[Project documentation](docs/README.md)
