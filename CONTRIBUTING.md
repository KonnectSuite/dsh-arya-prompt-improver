# Contributing

Thanks for taking a look. This is a small plugin; the rules below exist because two of them protect things
that are easy to break and hard to notice.

## Getting started

```bash
git clone <this repository>
cd prompt-improver
npm test          # 18 unit tests, no install step, no dependencies
npm run check     # syntax-check the three runtime modules
```

There is no build step, no bundler and no dependencies. `npm install` is only needed if you add tooling,
which the project currently does not use.

## Layout and where a change goes

| File | Responsibility |
| --- | --- |
| `index.js` | Host half: the HTTP route, the LLM call, settings clamping |
| `prompt.js` | Pure text logic: command split, instruction text, output cleaning, unchanged detection |
| `client.js` | Client half: the button, undo, shortcut, styles |
| `cordis.patch.yml` | The single bundle row installed into a profile |

If a change is about *what the rewrite says*, it belongs in `prompt.js`. If it is about *when the plugin
refuses*, it belongs in `index.js` (server-side reason) or the `canRun` rule in `client.js` (UI side).

## Rules

1. **Keep `prompt.js` pure.** No `ctx`, no I/O, no clock, no randomness. It is the only fully unit-tested
   surface, and that is what makes it safe to iterate on the prompt wording.
2. **No new runtime dependencies.** The Host half intentionally imports nothing, so it stays loadable
   from any profile without packaging work. If you think you need one, open an issue first.
3. **Client factories stay side-effect free.** Everything `client.js` does at load time must be inside
   `apply(ctx)` and registered with `ctx.effect(...)`, so hot reload and unload are clean.
4. **Never write the whole draft around user state you did not read.** Rewrites go through
   `InputActions.setDraft` only when the draft revision still matches the request, and never when the
   draft contains `@` reference chips.
5. **Status codes and messages are part of the contract.** See the table in the README; keep the UI's
   copy in sync with `client.js`'s message map.

## Tests

```bash
npm test                                  # everything
node --test "test/*.test.mjs"             # same thing, without npm
node --test test/prompt.test.mjs          # one file
```

Add a test for every behaviour change in `prompt.js` or a status code in `index.js`. Tests must not call
a real model: `test/handler.test.mjs` injects a fake `llm` whose `prepareCall` returns a generator of
`text-delta` chunks followed by `finish`.

## Commit style

Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`). One logical change per commit. Update
`CHANGELOG.md` under `## [Unreleased]` for user-visible changes.

## Reporting bugs

Include the harness version, the model in use, what you typed, what came back, and — if the button showed
an error — the tooltip text. Do not paste private draft content you would not share publicly.

## License

This project is released under the MIT License — see [LICENSE](LICENSE). By contributing you agree that
your contribution is licensed under the same terms.