# Changelog

All notable changes to this project are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Relicensed from `UNLICENSED` to the MIT License; added a `LICENSE` file.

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