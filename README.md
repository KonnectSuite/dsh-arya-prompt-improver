# Prompt Improver

A [DeepSeek Harness](https://github.com/deepseek-ai) (DSH / AryaCode) plugin that adds one button to the
chat composer: it takes the rough draft in the box, hands it to your configured model, and replaces it
with a clearer, more detailed prompt — without leaving the chat box, and with one-click undo.

![The composer holding a rough one-line draft, then the same box holding a structured multi-paragraph rewrite with an undo arrow beside the button.](docs/assets/demo.gif)

You type:

```text
fix the csv export, its slow and sometimes drops rows
```

You press **Improve prompt** and the draft becomes:

```text
Fix the CSV export: it's slow and sometimes drops rows. Find the export code path first (assuming it's
the main CSV export, not an ad-hoc script), then work out why rows go missing and where the time goes
before changing anything — keep the existing output format and column order intact.

Done means a large export contains every row and runs noticeably faster. If the target speed or the size
of a typical export isn't clear from the code, report what you find and ask me before picking a threshold.
```

Nothing is sent. The rewrite is an edit to the draft: you still press send yourself.

---

## Why

Most bad prompts fail in the same way: the goal is implied, the constraints are missing, and there is no
definition of done. That is exactly the information a model can supply from your one-line draft — and
exactly what is tedious to write by hand every time. This plugin does that one job, in place, reversibly.

## Features

| Feature | Behaviour |
| --- | --- |
| **Improve** | Rewrites the draft in place; caret lands at the end; the draft is a single undoable edit in the plugin's own undo slot. |
| **Enabled only when useful** | Disabled on an empty draft, on whitespace, on a bare `/command`, and on drafts containing `@` reference chips (a full-draft write would erase them). |
| **Undo** | Restores the exact text you had. Only offered while the draft still equals the rewritten text, so it can never discard fresh typing. |
| **Cancel** | Clicking while it thinks aborts the request; the button returns to idle. |
| **Nothing to improve** | When the model says the draft is already clear, the draft is left alone and a 2 s "Already clear" chip explains why. |
| **Concurrent typing** | If you edit while the request is in flight, the rewrite is dropped and a "Draft changed" chip appears instead of overwriting you. |
| **Failure is visible** | The button turns red and the reason (no model, timeout, provider error, draft too long) is in its tooltip. |
| **Slash commands survive** | A leading `/plan`, `/goal`, … stays first; only the body is rewritten. |
| **Keyboard** | `Ctrl+Alt+Enter` (`` Cmd+Alt+Enter `` on macOS) runs the same action from inside the composer. |

The rewrite keeps your goal, scope, language and identifiers; it is allowed to state an assumption
explicitly, but not to invent files, APIs or requirements. Output is capped at 1.5× the input length and
4000 characters.

## Install

The plugin ships as a DSH bundle: a Host half (registers one HTTP route) and a Client half (renders the
button). Install it into a DSH profile with the Plugin Manager, the same way any other bundle is
installed — a git spec is enough, so no registry account is involved:

- **From GitHub** — `github:KonnectSuite/dsh-arya-prompt-improver`, or pin a release with
  `github:KonnectSuite/dsh-arya-prompt-improver#v1.0.0`. The full repository URL works too.
- **From a local checkout** — install the absolute directory containing `package.json`.
- **From npm, if it has been published** — `@aryacode/dsh-arya-prompt-improver@1.0.0`.

A git install is a normal `pnpm` dependency of the profile: it needs `git` on the machine and access to
GitHub, and the same spec can be written into the profile manifest by hand.

In an AryaCode / DSH session, ask the agent to install it, or use the Plugin Manager surface directly.
After install, confirm the row is active:

```text
# the profile lists the row as enabled and active
include:prompt-improver  @aryacode/dsh-arya-prompt-improver  active
```

A page refresh is not required: the client half loads over the harness' client module loader. If you are
on a build without hot reload, restart the app once.

### Requirements

- A DSH build whose conversation UI exposes the `conversation.input.right` slot (any current AryaCode /
  DeepSeek Harness release).
- A model configured in the composer. The rewrite uses the model selected for that conversation and
  falls back to the profile's default model selection.
- Node.js ≥ 20 on the Host side (the plugin ships **zero runtime dependencies**). The settings form needs
  a harness that provides `@deepseek-ai/schemastery` **≥ 3.18.4 < 4** for `volatile()` fields; on an older
  build the row's config cannot be saved, and every other feature still works.

## Usage

1. Type or paste a draft into the composer.
2. Press the sparkle button in the composer toolbar (or `Ctrl+Alt+Enter`).
3. The draft is replaced. If you liked the previous version, press the undo arrow that appears beside
   the button.

![The composer toolbar with the Improve prompt sparkle button between the mode switch and the model picker; an arrow points to it from the label "Improve prompt — Ctrl+Alt+Enter".](docs/assets/composer-button.png)

The plugin never sends a message, never edits a sent message, and never writes to session history. The
only state it keeps is an in-memory `{before, after}` pair per open session, for undo.

**Privacy:** pressing the button sends the draft text to the LLM provider configured for that
conversation, under that provider's own terms. Nothing else is transmitted, and nothing is persisted by
the plugin.

> **Placeholder — recording pending.** The loop at the top of this file is cut from two stills (draft,
> then rewrite with the undo arrow), because the machine it was captured on has no screen recorder. A
> proper take would be ~10 s at 1264×625 showing the in-flight state, a rewrite, an undo, and one
> failure. Save it as `docs/assets/demo.mp4` (H.264, under 2 MB), embed with
> `<video src="docs/assets/demo.mp4" width="750" autoplay muted loop playsinline></video>`, and drop the
> GIF.

## Configuration

The plugin has a settings page: **Plugin Manager → Prompt Improver → Configure** shows the settings
below, each with a description of what turning it does. Values are validated on save — an out-of-range
number is refused rather than stored — and every field is *volatile*, so moving a knob applies to the
next rewrite without restarting the app or remounting the route.

![The Configure page showing Maximum draft length, Maximum output tokens, Temperature and Request timeout, each with its current value and a sentence of guidance beneath it.](docs/assets/configure-page.png)

**Model** is the one control with two keys behind it. Auto follows whatever the chat composer has
selected; Static pins one model for every rewrite, and the picker lists exactly what this profile can
route to — the plugin asks the Host for its providers and models rather than keeping a list of its own.
A pinned provider that is later uninstalled fails the rewrite with a message naming it instead of an
opaque adapter error.

> **Placeholder — screenshot pending.** `docs/assets/model-picker.png`: the same page with *Model* set to
> **Static** and the picker open, showing providers grouped and one model selected. It needs a running
> Host whose half serves `/api/prompt-improver.models` — relaunch the app after installing 1.0.1, or the
> control renders but lists nothing. Replace this block with:
>
> ```markdown
> ![Model set to Static with the picker open, listing the providers installed in this profile.](docs/assets/model-picker.png)
> ```

Defaults and bounds live in `config.js` (`DEFAULTS`, `BOUNDS`), and both the schema and the runtime
clamp read that one table, so the form and the code cannot drift apart.

| Key | Default | Range | Meaning |
| --- | --- | --- | --- |
| `modelMode` | `"auto"` | `auto` \| `static` | Whether the rewrite follows the chat's model or the pinned one below. |
| `staticProvider` | `""` | provider id | Provider of the pinned model. Written together with `staticModel`; empty means follow the chat. |
| `staticModel` | `""` | model id | Model used when `modelMode` is `static`. Ignored while it is `auto`. |
| `maxInputChars` | `20000` | 1–200000 | Longest accepted draft (HTTP 413 beyond it). |
| `maxTokens` | `1600` | 64–16000 | Completion budget for the rewrite. |
| `temperature` | `0.2` | 0–2 | Sampling temperature; low by design, this is an editing task. `0` is honoured, not swapped for the default. |
| `timeoutMs` | `60000` | 1000–600000 | Request deadline (HTTP 504 beyond it). |
| `extraInstructions` | `""` | up to 4000 chars | House-style line appended to the rewrite instructions, e.g. tone, spelling, or a required output shape. |

`staticProvider` and `staticModel` are stored as a pair but written as two values, so a model id
containing a slash survives; a `static` mode with either half missing is demoted to `auto` on read
rather than guessed at.

Hand-editing still works: a `config` block on the plugin's row in the profile's `cordis.patch.yml`
overrides these per profile, and is what a git-installed row starts with.

```yaml
- id: prompt-improver
  name: "@aryacode/dsh-arya-prompt-improver"
  config:
    modelMode: static
    staticProvider: deepseek
    staticModel: deepseek-chat
    timeoutMs: 60000
    extraInstructions: Prefer British spelling.
```

Values outside the range are clamped on read rather than trusted, so a typo in a hand-edited row cannot
disable the timeout.

## How it works

```text
composer draft ──► Client half (client.js) ──POST /api/prompt-improver.rewrite──► Host half (index.js)
      ▲                                                                                  │
      └──────────────────────── draft replaced, undo recorded ◄──── rewritten text ◄── ctx.llm
```

- **Host half** (`index.js`) registers `POST /api/prompt-improver.rewrite` through
  `ctx.connection.fetch`. The route is authenticated by the same browser session as the page, so no
  separate token is needed. It builds the instruction with `prompt.js`, calls `ctx.llm.prepareCall` /
  `stream` with the model selection sent by the composer, and returns
  `{ ok: true, text, unchanged }`.
- **Client half** (`client.js`) registers a button into `conversation.input.right` and talks to that
  route with `fetch`. It is loaded through the harness' module loader, not bundled with the app.
- **Why an HTTP route and not the Typert Remote bridge:** a hand-authored bundle cannot generate a
  Typert Remote namespace (that requires the deployment's compiler), but `ctx.connection.fetch.register`
  is a stable, documented Host surface for exactly this case.
- **`prompt.js`** is pure and dependency-free: it splits a leading slash command, assembles the final
  draft, cleans the model's output (fences, stray quotes, "here is your prompt:" openers), and decides
  whether the result is effectively unchanged. The unit tests target this file, `config.js`, and the route
  handler.

Status codes returned by the route: `400` malformed or empty draft, `405` non-POST, `409` no model
selected or a pinned provider that is no longer installed, `413` draft too long, `502` provider failure, `503` no LLM service, `504` timeout.

## Development

```bash
npm ci            # installs the schema library the tests resolve
npm run check     # syntax-check the four modules
npm test          # 36 unit tests (node:test)
npm pack --dry-run   # inspect exactly what would be published
```

There is no build step and no bundler: the files in this repository are the files that ship. The plugin
has no runtime dependencies — `@deepseek-ai/schemastery` comes from the Host, and is only a devDependency
here so the test run can build the schema.

To iterate against a live harness, install the checkout's absolute directory with the Plugin Manager.
pnpm links it, so edits are picked up — but replacing an already-installed bundle's code needs a fresh
module generation: restart the app once (and refresh the page) after changing `index.js` or `config.js`.
A client-half change usually needs only the refresh.

Layout:

```text
index.js           Host half: route, model call
config.js          Settings: defaults, bounds, Configure-page schema, clamping readers
prompt.js          Pure drafting/cleaning logic (unit-tested)
client.js          Client half: the button, undo, shortcut, styles, the Configure page
cordis.patch.yml   The bundle row installed into a profile
locale/*.json      Display metadata (title, description) for the plugin list
icon.svg           Display icon
LICENSE            MIT license text
test/*.test.mjs    node:test suites
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the coding rules that matter here (no new runtime
dependencies, keep `prompt.js` pure, client factories side-effect free, settings arrive as references).

## Distribution

There is no publish step: installs come straight from git. The Plugin Manager turns
`github:KonnectSuite/dsh-arya-prompt-improver` into a `pnpm` install of that repository, so all a release
needs is a tag.

1. Edit `CHANGELOG.md`, then bump the version: `npm version patch` (or `minor` / `major`), which also
   creates the `v*` tag.
2. `git push --follow-tags` — people pin that tag with `#v1.0.0`.

`package.json` is still a complete npm manifest, so publishing to the `@aryacode` scope later needs only
a token and `npm publish`; `prepack` re-runs the checks and `files` decides what ships. Nothing in the
install path depends on it.

## Versioning

[SemVer](https://semver.org/). The public contract is: the bundle row id (`prompt-improver`), the
`dsh` manifest fields in `package.json`, the config keys in the table above, and the UI affordances
described here. Internal file names may change in a minor release.

## License

MIT — see [LICENSE](LICENSE). Copyright © 2026 KonnectSuite.