/**
 * Settings — defaults, bounds, and the schema behind the Configure page.
 *
 * The Host validates a row's config against `Config`, so this file is the only
 * place a knob's default or range is written down: `BOUNDS` feeds both the schema
 * and the runtime clamp, and the schema's `.default()` calls read `DEFAULTS`.
 * Nothing here duplicates a number. The schema alone draws no form — `client.js`
 * claims the row's seat in `plugins.row.config` and renders the controls from the
 * values the Host hands it.
 *
 * `@deepseek-ai/schemastery` is supplied by the Harness at runtime, so it is
 * declared only as an optional peer dependency — a devDependency exists so the
 * test suite can resolve it. The plugin still ships no runtime dependencies.
 *
 * Every field is `.volatile()`, which means changing one in the row page does
 * not re-run `apply()`. The committed value arrives as a stable reference, so a
 * caller must resolve it per request through `normalizeSettings` and never
 * destructure `config` at mount time — that would freeze the knobs at boot.
 */

import z from '@deepseek-ai/schemastery'

/** What the plugin does when the row says nothing. */
export const DEFAULTS = Object.freeze({
  modelMode: 'auto',
  staticProvider: '',
  staticModel: '',
  maxInputChars: 20000,
  maxTokens: 1600,
  temperature: 0.2,
  timeoutMs: 60000,
  extraInstructions: '',
})

/** The only accepted values for `modelMode`. */
export const MODEL_MODES = Object.freeze(['auto', 'static'])

/** Hard limits the form and the runtime clamp both honour. */
export const BOUNDS = Object.freeze({
  maxInputChars: Object.freeze({ min: 1, max: 200000 }),
  maxTokens: Object.freeze({ min: 64, max: 16000 }),
  temperature: Object.freeze({ min: 0, max: 2 }),
  timeoutMs: Object.freeze({ min: 1000, max: 600000 }),
})

/** Longest `extraInstructions` kept, in characters. */
export const MAX_EXTRA_INSTRUCTIONS = 4000

/**
 * The row's config schema. Rendered as the plugin's Configure page.
 */
export const Config = z.object({
  modelMode: z
    .union([z.const('auto'), z.const('static')])
    .default(DEFAULTS.modelMode)
    .volatile()
    .description(
      'Which model does the rewrite. Auto follows whatever the chat composer has selected; Static always uses the model chosen below, whatever the chat is set to.',
    ),
  staticProvider: z
    .string()
    .default(DEFAULTS.staticProvider)
    .volatile()
    .description(
      'Provider route of the static model. Written together with the model by the Configure page; leave both empty to follow the chat.',
    ),
  staticModel: z
    .string()
    .default(DEFAULTS.staticModel)
    .volatile()
    .description(
      'Model id used when the mode is Static. Ignored in Auto mode, where the composer selection decides.',
    ),
  maxInputChars: z
    .number()
    .step(1)
    .min(BOUNDS.maxInputChars.min)
    .max(BOUNDS.maxInputChars.max)
    .default(DEFAULTS.maxInputChars)
    .volatile()
    .description(
      'Longest draft the button will accept, in characters. Raising it lets you improve a pasted document but costs input tokens; lowering it turns the button off for anything longer than a short request.',
    ),
  maxTokens: z
    .number()
    .step(1)
    .min(BOUNDS.maxTokens.min)
    .max(BOUNDS.maxTokens.max)
    .default(DEFAULTS.maxTokens)
    .volatile()
    .description(
      'Cap on the rewrite the model may produce, in output tokens. A detailed rewrite of a long draft needs headroom; a low cap can cut the improvement off mid-sentence.',
    ),
  temperature: z
    .number()
    .min(BOUNDS.temperature.min)
    .max(BOUNDS.temperature.max)
    .default(DEFAULTS.temperature)
    .volatile()
    .description(
      'How far the rewrite may depart from your wording. Near 0 keeps your vocabulary and structure and is the safest setting; higher values rephrase more freely and are less predictable.',
    ),
  timeoutMs: z
    .number()
    .step(1000)
    .min(BOUNDS.timeoutMs.min)
    .max(BOUNDS.timeoutMs.max)
    .default(DEFAULTS.timeoutMs)
    .volatile()
    .description(
      'How long to wait for the model before giving up, in milliseconds. Raise it for slow or reasoning-heavy models; lower it to fail fast when a provider is unresponsive.',
    ),
  extraInstructions: z
    .string()
    .default(DEFAULTS.extraInstructions)
    .volatile()
    .description(
      'Style rules added to the system prompt, such as house terminology, a preferred answer shape, or wording to avoid. Left empty, only the built-in rules apply.',
    ),
})

/**
 * Read one field, tolerating a volatile reference, a plain value, or absence.
 * @param {unknown} input - the field as it arrives from the loader.
 * @param {unknown} fallback - value to use when the field is absent.
 * @returns {unknown} the resolved value.
 */
function read(input, fallback) {
  const current = input !== null && typeof input === 'object' && typeof input.get === 'function' ? input.get() : input
  return current === undefined ? fallback : current
}

/**
 * Clamp one numeric setting into its bounds.
 * @param {unknown} input - the field as it arrives from the loader.
 * @param {number} fallback - default used for absent or non-numeric values.
 * @param {{ min: number, max: number }} bounds - accepted range.
 * @returns {number} the clamped value.
 */
function numberSetting(input, fallback, bounds) {
  const value = read(input, fallback)
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(Math.max(value, bounds.min), bounds.max)
}

/**
 * Resolve a row config into the settings one request should use. Handles both
 * volatile references and plain objects, so a hand-edited patch, an older host,
 * and the test suite all keep working. Values outside `BOUNDS` are clamped
 * rather than trusted, a `modelMode` that is neither of `MODEL_MODES` falls back
 * to `auto`, and `static` is demoted to `auto` unless both halves of the pinned
 * pair are present — the safe answer in every doubtful case is to follow the chat.
 * @param {unknown} config - the plugin row's config.
 * @returns {{ modelMode: string, staticProvider: string, staticModel: string, maxInputChars: number, maxTokens: number, temperature: number, timeoutMs: number, extraInstructions: string }} settings.
 */
export function normalizeSettings(config) {
  const input = config !== null && typeof config === 'object' ? config : {}
  const extra = read(input.extraInstructions, '')
  const staticProvider = textSetting(read(input.staticProvider, ''))
  const staticModel = textSetting(read(input.staticModel, ''))
  const mode = read(input.modelMode, DEFAULTS.modelMode)
  return {
    // Static is only a real choice when the pair is complete; anything else follows
    // the chat. Deciding it here means no consumer has to guard the half-filled case.
    modelMode: MODEL_MODES.includes(mode) && staticProvider !== '' && staticModel !== '' ? mode : DEFAULTS.modelMode,
    staticProvider,
    staticModel,
    maxInputChars: Math.trunc(numberSetting(input.maxInputChars, DEFAULTS.maxInputChars, BOUNDS.maxInputChars)),
    maxTokens: Math.trunc(numberSetting(input.maxTokens, DEFAULTS.maxTokens, BOUNDS.maxTokens)),
    temperature: numberSetting(input.temperature, DEFAULTS.temperature, BOUNDS.temperature),
    timeoutMs: Math.trunc(numberSetting(input.timeoutMs, DEFAULTS.timeoutMs, BOUNDS.timeoutMs)),
    extraInstructions: typeof extra === 'string' ? extra.trim().slice(0, MAX_EXTRA_INSTRUCTIONS) : '',
  }
}

/**
 * A model id or provider route as the plugin should hold it: trimmed, empty when
 * it is not a usable string. No length cap — the Host owns the vocabulary here.
 * @param {unknown} value - the resolved field value.
 * @returns {string} the cleaned identifier.
 */
function textSetting(value) {
  return typeof value === 'string' ? value.trim() : ''
}
