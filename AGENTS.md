# Agent Guidelines

Bundle-specific rules for `@miorin/dsh-agent-preset-switch`, supplementing the enclosing workspace `AGENTS.md`,
`AGENTS.local.md`, `plugins/AGENTS.md`, and `.agents/skills/`.

## Scope

This bundle lets the owner switch an idle session’s agent preset in Desktop or Web.
Keep the existing `dsh-preset-switch` toggle ID.

## Documentation and locales

- Read [DESIGN.md](DESIGN.md) before changing product behavior, and index implementation notes
  and verification records in [docs/README.md](docs/README.md).
- Keep pending changes under `Unreleased` in `CHANGELOG.md`.
- Screenshots are defined in `scripts/shots.mts`; refresh them with `npx @miorin/dsh-plugin-shots --write`.

## Structure and boundaries

- All three switching paths use the owner-only Fetch route in `src/host/index.ts`,
  with the shared contract in `src/protocol.ts`.
  Do not register a Host command.
- Reuse `@deepseek-ai/dsh-client-ui-primitives` at runtime, inline `@miorin/dsh-header-badge` at build time,
  and keep other DSH imports type-only.
- Keep `@deepseek-ai/dsh-compaction/types` in the program: the session-log scan reads the `SessionEvent` union,
  which needs it for the `compaction/*` members.
- Keep Client service types local, because the shared tsconfig merges different Host
  and Client `ctx.sessions` contracts.
- Test the Client in `test/client.test.mts`, the Host route in `test/command.test.mts`,
  and native slash menu behavior in `test/menu.test.mts`.
