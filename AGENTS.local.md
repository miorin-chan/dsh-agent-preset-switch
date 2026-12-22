# AGENTS.local

Read [AGENTS.md](AGENTS.md) first.
These project rules take precedence where the two conflict.

## Scope

`@miorin/dsh-agent-preset-switch` lets the owner switch an idle session’s agent preset in Desktop or Web.
Keep the existing `dsh-preset-switch` toggle ID; the source repository lives at `miorin-chan/dsh-agent-preset-switch`.

## Project documentation

- Keep installation, commands and limits in [README.md](README.md) and [README.zh.md](README.zh.md).
- [DESIGN.md](DESIGN.md) is the product design entry point.
  Read it before changing product behavior.
  It explains the user problem, intended experience, scope, and observable success criteria.
- Keep implementation contracts, proposals, and verification records separate from the product design.
  Use [docs/README.md](docs/README.md) as the index (starting with [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md)).
  Verification records say what was actually tested.
- `CHANGELOG.md` records changes by version.
  Keep progress, schedules, and debugging notes in task records.
  Before closing a task, update the product design with approved decisions and link back to it.
- Keep the plugin page to a short `meta.description` plus one image and a guide link in `docs/DETAIL.md` (English)
  and `docs/DETAIL.zh.md` (Chinese); other locales fall back to English.

## Language

- For the main README, prefer English and provide a Chinese version.
- Prefer Chinese for designs and documentation.
- Keep user-facing text translatable through the project's localization mechanism,
  and maintain all eight locales (`en`, `zh`, `ja`, `de`, `es`, `fr`, `pt`, `ru`) together.
- Use English for code identifiers and keep established technical terms in English when helpful
  for precision or searchability.

## Structure

`npm run build:tools` compiles `.mts` tooling in `scripts/` to adjacent ignored `.mjs` files.
Node.js 22.18 or newer runs the `.test.mts` files directly.

- `src/client/index.tsx` owns the header entry and the native confirmation dialog.
  `src/client/commands.ts` provides one localized `/agent-preset-switch` picker
  and handles exact ID input without adding another candidate.
  Keep UI text in `src/client/labels.ts` and plugin metadata in `locale/*.json`.
- `src/protocol.ts` defines the shared contract.
  `src/host/index.ts` handles the owner-only Fetch route, preset inventory, impact checks and commit.
  Use this route for all three paths.
  Do not register a Host command.
- `node scripts/build.mjs` generates `client.js` and `index.js`.
  Edit the TypeScript sources only.
- `tsconfig.json`, `scripts/build.mts`, and `scripts/sync-types.mts` are the TypeScript base copied
  from the workspace `tools/dsh-plugin-ts/` template.
  Reuse `@deepseek-ai/dsh-client-ui-primitives` at runtime and inline `@miorin/dsh-header-badge` at build time.
  Keep other DSH imports type-only.
- The session-log scan reads the typed `SessionEvent` union from `@deepseek-ai/dsh-session`.
  Keep `@deepseek-ai/dsh-compaction/types` in the program for the `compaction/*` members.
- Keep Client service types local.
  The shared tsconfig merges different Host and Client `ctx.sessions` contracts.
- Check the Client in `test/client.test.mts`, the Host route in `test/command.test.mts`,
  and native slash menu behavior in `test/menu.test.mts`.
- `docs/scripts/reflow` is the standalone documentation formatter and requires Python 3.11 or newer.

## Reusing native DSH UI

- Prefer native DSH components, behavior, theme tokens, and layouts from comparable screens
  to reduce code and maintenance.
- Prefer runtime reuse through supported slots, component factories,
  or host-provided modules when performance is acceptable.
  Let the host supply the implementation and write only the code needed to fill gaps in existing components
  and extension points.
- When statically importing or bundling official code or assets, annotate the reference
  with the upstream package, version or commit, source path, and symbol name.
  Keep applicable licenses and attribution so future updates can be traced to the source.

## Implementation

- Keep the bundle independently installable and toggleable.
  Keep runtime modules private to this bundle and put shared tools in the workspace `tools/` directory.
- Implement new behavior through supported DSH plugin APIs and extension points.
  Keep DSH source and installed files intact.
  Do not patch global behavior or override DSH internals.
  When an extension point is missing, report the gap and stay within supported scope.
- Use TypeScript for plugin source unless otherwise specified.
  Reuse the DSH type declarations for the supported runtime version.
  Retain types across interfaces, configuration, and events, validate and narrow unknown inputs,
  and keep type dependencies in sync.
- Keep the factory free of side effects.
  Register resources in `apply` with `ctx.effect` or `ctx.on` and return cleanup functions.
- Prefer recognizable icons for common action buttons, and use visible text only
  when an icon alone would leave the action unclear.
- Replace the placeholder icon with original artwork and update the title and description
  in all eight locale files before release.
- Resolve every scaffold placeholder before release.

## Versioning

Follow [the release rules](AGENTS.md#release-versioning).
Keep pending changes under `Unreleased` in `CHANGELOG.md`.

## Verification

- Run `pnpm install --frozen-lockfile` in a fresh checkout before `npm run check`.
  The check runs `node --test`, `tsc -p tsconfig.json`, `node scripts/build.mjs --check`,
  and `node scripts/sync-types.mjs --check` to verify behavior, types, artifact freshness,
  and the pinned type packages in that order.
  Use `npm run build` to regenerate artifacts after editing the source.
- After a DSH upgrade, run `node scripts/sync-types.mjs` to repin the type packages, then `npm run check`.
- From the workspace root, run `node tools/new-dsh-plugin/cli.mts --check plugins/dsh-agent-preset-switch`.
- Use a disposable profile for installation tests.
  Distinguish fixture results from observations in the UI.
- After a DSH upgrade, run the tests and verify the behavior in the running UI.
  Record what to verify.
- Run `docs/scripts/reflow md <path>` to format edited Markdown.
  The command requires Python 3.11 or newer.
- Run `prek install` once per checkout to format staged Markdown at commit time.
  Keep the generated `AGENTS.md` byte-for-byte identical to the shared template.
- When committing in the DSH sandbox, use `PREK_HOME="${TMPDIR:?}/prek-dsh" git commit -m "<commit message>"`
  to run the reflow hook with a writable cache and log directory.
- Feature screenshots are defined in `scripts/shots.mts` and captured
  with [`@miorin/dsh-plugin-shots`](https://github.com/miorin-chan/dsh-plugin-shots) (`npx @miorin/dsh-plugin-shots`,
  or `--write` to update `docs/assets/screenshots/` in place).
