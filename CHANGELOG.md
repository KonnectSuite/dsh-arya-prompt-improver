# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] — 2026-12-31

### Added

- **Current-session context for prompt improvement.** The composer sends its session ID to the Host, which
  derives a bounded text-only excerpt of recent user/assistant messages and the current working directory.
  The rewrite model receives that background as data rather than instructions. Missing sessions retain the
  previous draft-only behavior, and optional context-read failures do not block the rewrite. The declared DSH
  range now includes `0.4.0-rc.2`.

## [1.0.2] — 2026-12-16

### Fixed

- **The bundle loads on AryaCode 0.3.0-rc.2.** `cordis.patch.yml` carried a UTF-8 byte-order
  mark; the 0.3.0 YAML parser failed on it with `Unexpected scalar at node end` and the row never
  registered. The BOM is gone.

### Changed

- `engines.dsh` now reads `>=0.2.1 <0.4.0 || ^0.3.0-rc.2` and the `@deepseek-ai/cordis` peer widened
  from `~4.0.4` to `>=4.0.4 <5.0.0`, so the plugin is offered on a 0.3.0 host.
- README.md follows the standard shape: what it does, screenshots, requirements, install from the
  plugin index or the Git spec, usage, configuration, development. No behaviour changed.

## [1.0.1] — 2026-12-01

### Added

- A settings page for the plugin row: **Plugin Manager → Prompt Improver → Configure** shows every
  setting — `modelMode`, `staticProvider`, `staticModel`, `maxInputChars`, `maxTokens`, `temperature`,
  `timeoutMs`, `extraInstructions` — each with a description of what turning it does, validated on save.
  `config.js` exports the `Config` schema and `client.js` claims the row's seat in the
  `plugins.row.config` slot; before this release the row had neither, and the only way to change a value
  was to hand-edit `cordis.patch.yml`.
- A **Model** setting: *Auto* follows whatever model the chat composer has selected, *Static* pins one
  model for every rewrite. The picker lists the providers and models this profile can actually route to —
  the Host half exposes them over `/api/prompt-improver.models`, because `llm.listProviders` /
  `llm.listModels` are not services the browser can call. A pinned provider that is no longer installed
  fails the rewrite with HTTP 409 naming it, rather than an opaque adapter error.
- Documentation visuals: a looping before/after of the composer at the top of the README, a callout of the
  button in the toolbar, and a crop of the Configure page, all under `docs/assets/`. Two captures are
  placeholders with instructions for replacing them — a proper screen recording, and the model picker,
  which needs a relaunched Host to list anything.
- Every knob is `volatile`, so it applies to the **next** rewrite without restarting the app or
  remounting the route. Previously settings were normalized once when the handler was built, so a change
  could not take effect until the plugin was remounted.
- `config.js` owns defaults, bounds and the clamping readers; the schema and the runtime clamp read the
  same table.
- Seventeen more unit tests (36 total) covering the schema, volatile references, bounds, the Configure
  page's wiring, the pinned-model route (including *Static* with a half-filled pair and a provider that
  has gone away), the model list flattening providers that fail to answer, and two regressions: a knob
  moved after the handler was built still applies, and `temperature: 0` reaches the model instead of
  being replaced by the default.

### Changed

- `resolveRoute` takes the row's settings as a third argument so a pinned model can win over the request
  body and the chat's selection. The argument is optional, so existing callers are unaffected.

- Relicensed from `UNLICENSED` to the MIT License; added a `LICENSE` file.
- `normalizeSettings`, `DEFAULTS` and the new `Config` are re-exported from `index.js`, so the published
  surface stays a superset of 1.0.0.
- CI installs devDependencies (`npm ci`) before checking and testing, since the schema library is now
  resolved by the test run.
- `package.json`: `@deepseek-ai/schemastery` (and `@deepseek-ai/cordis` for types) are declared as
  **optional peer** dependencies with a devDependency for tests — never a runtime dependency, so the
  plugin still ships nothing but its own files and resolves the host's copy.

## [1.0.0] — 2026-12-01

Initial public release.

### Added

- Composer toolbar button that rewrites the current draft into a clearer, more detailed prompt and
  replaces it in place.
- `Undo rewrite` control that restores the exact previous draft, offered only while the draft still
  matches the rewrite.
- Leading slash commands (`/plan`, `/goal`, …) are preserved and only their body is rewritten.
- Inline `@` reference drafts are left untouched, because a full-draft write would drop their chips.
- "Already clear" and "Draft changed" outcomes instead of pointless or destructive rewrites.
- Cancel-in-flight, visible failure states with the reason in the tooltip, and `Ctrl+Alt+Enter` /
  `` Cmd+Alt+Enter `` keyboard shortcut.
- Host route `POST /api/prompt-improver.rewrite` (registered through `ctx.connection.fetch`) that calls
  `ctx.llm` with the conversation's selected model.
- Per-profile configuration: `maxInputChars`, `maxTokens`, `temperature`, `timeoutMs`,
  `extraInstructions`.
- English and Chinese display metadata for the plugin list.
- 18 dependency-free unit tests (`node:test`) covering the drafting logic and the route handler.
