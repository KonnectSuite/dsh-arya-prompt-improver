# Contributing

Thanks for taking a look. This is a small plugin; the rules below exist because two of them protect things
that are easy to break and hard to notice.

## Getting started

```bash
git clone <this repository>
cd prompt-improver
npm ci            # installs the schema library the tests need (see rule 2)
npm test          # 36 unit tests
npm run check     # syntax-check the four runtime modules
```

There is no build step and no bundler. The plugin ships **no runtime dependencies**: the one external it
uses, `@deepseek-ai/schemastery`, is supplied by the Host at load time and is declared only as an
optional peer, with a devDependency so `npm test` can resolve it here.

## Layout and where a change goes

| File | Responsibility |
| --- | --- |
| `index.js` | Host half: the HTTP route and the LLM call |
| `config.js` | Settings: defaults, bounds, the Configure-page schema, and the tolerant clamping readers |
| `prompt.js` | Pure text logic: command split, instruction text, output cleaning, unchanged detection |
| `client.js` | Client half: the button, undo, shortcut, styles, and the row's Configure page |
| `cordis.patch.yml` | The single bundle row installed into a profile |

If a change is about *what the rewrite says*, it belongs in `prompt.js`. If it is about *when the plugin
refuses*, it belongs in `index.js` (server-side reason) or the `canRun` rule in `client.js` (UI side). A
new **knob** goes in `config.js` — add it to `DEFAULTS` and `BOUNDS` there, give it `.default(...)`,
`.volatile()` and a user-facing `.description(...)`, read it through `normalizeSettings`, and draw it in
`client.js`'s `KNOBS` list (rule 7). A knob that is not `.volatile()` would need the plugin remounted to
take effect, and `test/config.test.mjs` fails if one is dropped. One control may write two keys — the
pinned model is stored as `staticProvider` + `staticModel` rather than a `provider/model` string, because
a model id can contain a slash and nothing here parses a stored value back apart (rule 8).

## Rules

1. **Keep `prompt.js` pure.** No `ctx`, no I/O, no clock, no randomness. It is the only fully unit-tested
   surface, and that is what makes it safe to iterate on the prompt wording.
2. **No new runtime dependencies.** The Host half is loadable from any profile without packaging work,
   and that is the point. The one exemption is a package the Harness itself provides — currently
   `@deepseek-ai/cordis` (types only) and `@deepseek-ai/schemastery` (the config schema). Declare those
   as `peerDependencies` with `peerDependenciesMeta.optional: true` plus a `devDependency` for the test
   run, and **never** under `dependencies`: a real runtime dependency of a linked bundle resolves against
   the workspace, not the profile, which is exactly how a plugin ends up shipping a second copy of the
   host's library. Anything else needs an issue first.
3. **Client factories stay side-effect free.** Everything `client.js` does at load time must be inside
   `apply(ctx)` and registered with `ctx.effect(...)`, so hot reload and unload are clean.
4. **Never write the whole draft around user state you did not read.** Rewrites go through
   `InputActions.setDraft` only when the draft revision still matches the request, and never when the
   draft contains `@` reference chips.
5. **Status codes and messages are part of the contract.** See the table in the README; keep the UI's
   copy in sync with `client.js`'s message map.
6. **Settings arrive as volatile references.** Never destructure `config` inside `apply` and never cache
   normalized settings outside the request: a volatile change commits without re-running `apply`, so a
   build-time snapshot serves stale values forever. Read per request through `normalizeSettings`, which
   also tolerates plain objects so tests and hand-edited rows keep working.
7. **A knob needs two halves.** The `Config` schema alone draws nothing. The row on the Plugins page gains
   a Configure control only when `client.js` registers into the `plugins.row.config` slot under key
   `<package name>#<row id>`; the Host validates and stores the values and hands them to that page, but it
   renders no form of its own. Inside the page, look the form up by the **row id alone** — the seat key
   carries the package and the Host's form lookup does not, so asking with the full key finds nothing and
   fails quietly. `test/config.test.mjs` pins both halves.
8. **Never store a composite value.** A pinned model is two keys, not `"provider/model"`, because a model id
   may itself contain a slash, and the pair is reassembled only for display. Anything the user picks is
   resolved through a lookup built in the same render, never parsed back out of what was stored.
9. **The model vocabulary belongs to the Host.** `llm.listProviders` / `llm.listModels` are not remote
   services, so the browser half cannot call them: it asks the Host over `MODELS_ROUTE`. Keep a provider
   that fails to answer listed with no models under it — the user needs to see it exists in order to
   understand why the picker is empty.

## Tests

```bash
npm test                                  # everything
node --test "test/*.test.mjs"             # same thing, without npm
node --test test/prompt.test.mjs          # one file
```

Add a test for every behaviour change in `prompt.js`, a status code in `index.js`, or a knob in
`config.js`. Tests must not call a real model: `test/handler.test.mjs` injects a fake `llm` whose
`prepareCall` returns a generator of `text-delta` chunks followed by `finish`.

Two things about validating the schema, learned the hard way: the contract is
`Config['~standard'].validate(value)`, whose `issues` is `undefined` (not `[]`) when the input is good,
and a `.volatile()` field parses to a reference object rather than its value — so assert through
`normalizeSettings` or the schema's `toJSON()` metadata, never by deep-equaling the parsed value.

## Docs assets

Screenshots and the demo loop live in `docs/assets/` and are referenced from the README by relative path.
Keep each one in the tens of kilobytes, name it for what it shows (`composer-button.png`, not
`shot1.png`), and write alt text that describes the picture on its own — that text is all a screen
reader gets, and all that survives a broken link.

Capture from a **new session** screen rather than a conversation: the composer hero carries the same
chrome with nothing in it to redact. Draft text in a screenshot is public, so use the README's own
example rather than something you were really working on. The harness GUI listens on a loopback port that
changes with each launch (`netstat` shows it); drive it with a headless browser, screenshot at 1:1
device-pixel ratio, and crop after the fact rather than resizing the window. Annotate only where a
callout genuinely helps — one arrow, one label, no wash of colour over the UI.

The GIF is two stills of the same composer, before and after, at about 1.7 s per frame; no screen
recorder was available where it was made. A real take would replace it, as the placeholder in the README
says. Anything that cannot be captured yet goes in as a blockquote placeholder naming the file, the exact
state to capture, and the markdown to drop in — but never reference an image that does not exist, because
a broken link looks exactly like a working one until someone notices.

## Commit style

Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`). One logical change per commit. Update
`CHANGELOG.md` under `## [Unreleased]` for user-visible changes.

## Reporting bugs

Include the harness version, the model in use, what you typed, what came back, and — if the button showed
an error — the tooltip text. Do not paste private draft content you would not share publicly.

## License

This project is released under the MIT License — see [LICENSE](LICENSE). By contributing you agree that
your contribution is licensed under the same terms.