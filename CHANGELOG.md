# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.1] — 2026-12-01

### Added

- A settings page for the plugin row: **Plugin Manager → Prompt Improver → Configure** shows all five
  knobs — `maxInputChars`, `maxTokens`, `temperature`, `timeoutMs`, `extraInstructions` — each with a
  description of what turning it does, validated on save. `config.js` exports the `Config` schema and
  `client.js` claims the row's seat in the `plugins.row.config` slot; before this release the row had
  neither, and the only way to change a value was to hand-edit `cordis.patch.yml`.
- Every knob is `volatile`, so it applies to the **next** rewrite without restarting the app or
  remounting the route. Previously settings were normalized once when the handler was built, so a change
  could not take effect until the plugin was remounted.
- `config.js` owns defaults, bounds and the clamping readers; the schema and the runtime clamp read the
  same table.
- Eleven more unit tests (29 total) covering the schema, volatile references, bounds, the Configure
  page's wiring, and two regressions: a knob moved after the handler was built still applies, and
  `temperature: 0` reaches the model instead of being replaced by the default.

### Changed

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