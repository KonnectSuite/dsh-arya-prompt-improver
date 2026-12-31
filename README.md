# Prompt Improver

[![Version](https://img.shields.io/badge/version-1.1.0-informational.svg)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![DSH 0.4.0-rc.2](https://img.shields.io/badge/DSH-0.4.0--rc.2-6b4fbb.svg)

A DeepSeek Harness / AryaCode plugin that adds one button to the chat composer: it takes the
rough draft in the box, hands it to your configured model, and replaces it with a clearer, more
detailed prompt - without leaving the chat box, and with one-click undo.

## What it does

- **One button in the composer.** Type the draft you would normally send, press the Prompt
  Improver button, and the box is rewritten into a structured prompt.
- **One-click undo.** An undo arrow beside the button puts your original wording back.
- **Uses your own model.** The rewrite goes to the model configured in the plugin's model picker
  (by default the model you already chat with); no separate provider is needed.
- **Uses current chat context when available.** A bounded excerpt of recent user/assistant messages and
  the current working directory helps the rewrite stay relevant. System prompts, tool output, reasoning,
  and attachments are not included; if the live session is unavailable, the draft is improved on its own.
- **Shows what it changed.** The rewritten text stays an ordinary editable draft until you send
  it.
- **Tidy output.** Wrapping code fences, one pair of wrapping quotes, and a leading meta line are
  stripped; runaway output is capped; an empty or unusable answer leaves your draft alone.
- **Adjustable settings.** The configure page holds the model choice and the rewrite behaviour.

Before:

```text
fix the csv export, its slow and sometimes drops rows
```

After:

```text
Please fix the CSV export in this project. It is slow on large files and sometimes drops rows.
1. Locate the export code path ...
```

## Screenshots

![The composer holding a rough one-line draft, then the same box holding a structured multi-paragraph rewrite with an undo arrow beside the button.](docs/assets/demo.gif)

![The Prompt Improver button beside the composer send action](docs/assets/composer-button.png)

![The Prompt Improver configure page](docs/assets/configure-page.png)

![The model picker listing the models available for rewriting](docs/assets/model-picker.png)

## Requirements

| Component | Requirement |
| --- | --- |
| Host | DSH / AryaCode `>=0.2.1 <0.4.0 \|\| ^0.3.0-rc.2 \|\| ^0.4.0-rc.2` (supports AryaCode 0.4.0-rc.2) |
| Node.js | `>=20` |
| Host-provided peers | `@deepseek-ai/cordis` `>=4.0.4 <5.0.0`, `@deepseek-ai/schemastery` `>=3.18.4 <4` |

## Install into DSH / AryaCode

### From the Arya plugin index (Discover)

1. Open **Plugins -> Discover**.
2. Choose **Add index source** (or the index menu -> **Manage index sources...**) and add:

   ```text
   https://cdn.jsdelivr.net/gh/KonnectSuite/arya-plugin-index@main/index.json
   ```

3. Find **Prompt Improver**, open its page and press **Install**.

### From Plugin Manager (Git)

1. Open **Plugins -> Installed** and install a plugin from a Git spec.
2. Enter `github:KonnectSuite/dsh-arya-prompt-improver` (default branch) or pin a release tag:
   `github:KonnectSuite/dsh-arya-prompt-improver#v1.1.0`.
3. Confirm the install and restart AryaCode if the Plugins page asks.

### Not from npm

AryaCode plugins are distributed from GitHub and the plugin index above. This plugin is **no
longer installed from npm**; the registry copy may be missing or older.

## Usage

1. Open a chat and type a rough draft in the composer (do not send it yet).
2. Press the **Prompt Improver** button beside the send action.
3. Wait for the draft to be replaced by the rewritten prompt; edit it if you want, then send.
4. Press the **undo** arrow to restore your original draft.

## Configuration

Open the plugin's configure page from its row on the Plugins page. It holds the model choice
(with a model picker) and the rewrite settings. Settings are stored by the plugin; no environment
variable is required.

## Development

```powershell
npm ci
npm test        # node --test: 43 tests
npm run check
```

## Changelog

See [CHANGELOG.md](CHANGELOG.md). This release adds bounded current-session context to prompt
improvement and declares support for AryaCode 0.4.0-rc.2.

## License

[MIT](LICENSE).

## Credits

KonnectSuite.
