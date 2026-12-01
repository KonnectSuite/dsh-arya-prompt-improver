/**
 * Prompt improver — Host half.
 *
 * Owns one route the composer button calls, and turns the draft into a rewrite
 * through the profile's model service. No Harness package is imported here: a
 * workspace-authored bundle is linked into the profile, so bare specifiers
 * would resolve against the workspace rather than the profile's modules. The
 * services are reached through `ctx.get`, which keeps the plugin inert instead
 * of broken in a profile without them.
 */

import {
  assembleDraft,
  buildUserMessage,
  cleanOutput,
  isUnchanged,
  splitLeadingCommand,
  systemPrompt,
} from './prompt.js'

/** The route the Client half calls; document-relative on the browser side. */
export const ROUTE = '/api/prompt-improver.rewrite'

/** Tunable defaults; a row `config` overrides them without needing a schema. */
const DEFAULTS = Object.freeze({
  maxInputChars: 20000,
  maxTokens: 1600,
  temperature: 0.2,
  timeoutMs: 60000,
  extraInstructions: '',
})

/** The Host service this plugin cannot work without. */
export const inject = ['connection']

/**
 * Clamp one numeric setting.
 * @param {unknown} value - candidate value.
 * @param {number} fallback - default.
 * @param {number} min - lower bound.
 * @param {number} max - upper bound.
 * @returns {number} the clamped value.
 */
function numberSetting(value, fallback, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(Math.max(value, min), max)
}

/**
 * Merge a row config over the defaults.
 * @param {unknown} config - the plugin row's config.
 * @returns {{ maxInputChars: number, maxTokens: number, temperature: number, timeoutMs: number, extraInstructions: string }} settings.
 */
export function normalizeSettings(config) {
  const input = config !== null && typeof config === 'object' ? config : {}
  const extra = typeof input.extraInstructions === 'string' ? input.extraInstructions.trim().slice(0, 4000) : ''
  return {
    maxInputChars: Math.trunc(numberSetting(input.maxInputChars, DEFAULTS.maxInputChars, 1, 200000)),
    maxTokens: Math.trunc(numberSetting(input.maxTokens, DEFAULTS.maxTokens, 64, 16000)),
    temperature: numberSetting(input.temperature, DEFAULTS.temperature, 0, 2),
    timeoutMs: Math.trunc(numberSetting(input.timeoutMs, DEFAULTS.timeoutMs, 1000, 600000)),
    extraInstructions: extra,
  }
}

/**
 * One JSON answer.
 * @param {object} payload - body to serialize.
 * @param {number} [status] - HTTP status.
 * @returns {Response} the response.
 */
function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })
}

/**
 * Combine the browser's abort signal with a timeout.
 * @param {AbortSignal | undefined} parent - the request signal.
 * @param {number} timeoutMs - budget for the model call.
 * @returns {AbortSignal} the signal to pass to the adapter.
 */
function budgetSignal(parent, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs)
  if (parent === undefined || typeof AbortSignal.any !== 'function') return timeout
  return AbortSignal.any([parent, timeout])
}

/**
 * Resolve the provider/model pair for one rewrite.
 * @param {{ provider?: unknown, model?: unknown, reasoningEffort?: unknown }} payload - request body.
 * @param {() => ({ provider?: unknown, model?: unknown, reasoningEffort?: unknown } | null)} getSelection - default route reader.
 * @returns {{ provider: string, model: string, reasoningEffort?: string } | null} the route, or null when unknown.
 */
export function resolveRoute(payload, getSelection) {
  const provider = typeof payload.provider === 'string' ? payload.provider.trim() : ''
  const model = typeof payload.model === 'string' ? payload.model.trim() : ''
  const requested = typeof payload.reasoningEffort === 'string' ? payload.reasoningEffort.trim() : ''
  if (provider !== '' && model !== '') {
    return { provider, model, ...requested === '' ? {} : { reasoningEffort: requested } }
  }
  const selection = getSelection()
  if (selection === null || selection === undefined) return null
  const selectedProvider = typeof selection.provider === 'string' ? selection.provider : ''
  const selectedModel = typeof selection.model === 'string' ? selection.model : ''
  const selectedEffort = typeof selection.reasoningEffort === 'string' ? selection.reasoningEffort : ''
  if (selectedProvider === '' || selectedModel === '') return null
  return {
    provider: selectedProvider,
    model: selectedModel,
    ...selectedEffort === '' ? {} : { reasoningEffort: selectedEffort },
  }
}

/**
 * Turn a thrown model/adapter failure into an answer the composer can show.
 * @param {unknown} error - the thrown value.
 * @param {AbortSignal} signal - the budget signal.
 * @returns {Response} the failure response.
 */
function failure(error, signal) {
  if (signal.aborted) {
    return json({ ok: false, code: 'timeout', message: 'The model took too long — try again.' }, 504)
  }
  const message = error instanceof Error && error.message !== '' ? error.message : 'The model call failed.'
  return json({ ok: false, code: 'model_failed', message: message.slice(0, 500) }, 502)
}

/**
 * Build the route handler. Kept separate from `apply` so tests can drive it
 * with a stub model service and no Harness runtime.
 * @param {{ getLlm: () => unknown, getSelection: () => unknown, settings?: unknown }} options - service readers and settings.
 * @returns {(request: Request) => Promise<Response>} the handler.
 */
export function createHandler(options) {
  const settings = normalizeSettings(options.settings)
  const getLlm = options.getLlm
  const getSelection = options.getSelection

  return async function handle(request) {
    if (request.method !== 'POST') {
      return json({ ok: false, code: 'method_not_allowed', message: 'POST only.' }, 405)
    }

    let payload
    try {
      payload = await request.json()
    } catch {
      return json({ ok: false, code: 'bad_request', message: 'The body must be JSON.' }, 400)
    }
    if (payload === null || typeof payload !== 'object') {
      return json({ ok: false, code: 'bad_request', message: 'The body must be an object.' }, 400)
    }

    const draft = typeof payload.text === 'string' ? payload.text : ''
    if (draft.trim() === '') {
      return json({ ok: false, code: 'empty', message: 'There is nothing to improve yet.' }, 400)
    }
    if (draft.length > settings.maxInputChars) {
      return json({
        ok: false,
        code: 'too_long',
        message: `The draft is longer than ${settings.maxInputChars} characters.`,
      }, 413)
    }

    const { command, rest } = splitLeadingCommand(draft)
    if (rest.trim() === '') {
      return json({ ok: false, code: 'command_only', message: 'Add a request after the command first.' }, 400)
    }

    const llm = getLlm()
    if (llm === null || llm === undefined || typeof llm.prepareCall !== 'function') {
      return json({ ok: false, code: 'no_llm', message: 'This profile has no model service.' }, 503)
    }

    const route = resolveRoute(payload, () => {
      const selected = getSelection()
      return selected === null || typeof selected !== 'object' ? null : selected
    })
    if (route === null) {
      return json({ ok: false, code: 'no_model', message: 'Pick a model in the composer first.' }, 409)
    }

    const signal = budgetSignal(request.signal, settings.timeoutMs)

    let prepared
    try {
      prepared = await llm.prepareCall({
        ...route,
        maxTokens: settings.maxTokens,
        temperature: settings.temperature,
      }, signal)
    } catch (error) {
      return failure(error, signal)
    }

    let raw = ''
    let finish
    try {
      const callOptions = {
        ...prepared.config,
        messages: [{ role: 'user', content: [{ type: 'text', text: buildUserMessage(rest) }] }],
        system: systemPrompt(settings),
        maxTokens: settings.maxTokens,
        temperature: settings.temperature,
        signal,
      }
      for await (const chunk of prepared.stream(callOptions)) {
        if (chunk === null || typeof chunk !== 'object') continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') raw += chunk.text
        else if (chunk.type === 'finish') finish = chunk.reason
      }
    } catch (error) {
      return failure(error, signal)
    }

    if (finish !== null && typeof finish === 'object') {
      if (finish.kind === 'error') {
        const message = typeof finish.failure?.message === 'string' ? finish.failure.message : 'The model failed.'
        return json({ ok: false, code: 'model_failed', message: message.slice(0, 500) }, 502)
      }
      if (finish.kind === 'aborted') {
        return json({ ok: false, code: 'timeout', message: 'The model took too long — try again.' }, 504)
      }
    }

    const cleaned = cleanOutput(raw)
    if (cleaned === '') {
      return json({ ok: false, code: 'empty_result', message: 'The model returned nothing usable — try again.' }, 502)
    }

    return json({ ok: true, text: assembleDraft(command, cleaned), unchanged: isUnchanged(cleaned, rest) })
  }
}

/**
 * Mount the Host half.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {unknown} [config] - the row's config.
 */
export function apply(ctx, config) {
  const handler = createHandler({
    settings: config,
    getLlm: () => (typeof ctx.get === 'function' ? ctx.get('llm', false) ?? null : null),
    getSelection: () => {
      if (typeof ctx.get !== 'function') return null
      const service = ctx.get('agentDefaultModel', false)
      if (service === null || service === undefined || typeof service.currentSelection !== 'function') return null
      try {
        return service.currentSelection()
      } catch {
        return null
      }
    },
  })

  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handler,
  }))
}