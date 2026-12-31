/**
 * Prompt improver — Host half.
 *
 * Owns one route the composer button calls, and turns the draft into a rewrite
 * through the profile's model service. The services are reached through
 * `ctx.get`, which keeps the plugin inert instead of broken in a profile
 * without them. The only bare import is `./config.js`, whose own external is
 * the host-provided schema library — see that file and CONTRIBUTING rule 2.
 */

import {
  assembleDraft,
  buildUserMessage,
  cleanOutput,
  isUnchanged,
  splitLeadingCommand,
  systemPrompt,
} from './prompt.js'
import { normalizeSettings } from './config.js'

/** The route the Client half calls; document-relative on the browser side. */
export const ROUTE = '/api/prompt-improver.rewrite'

/**
 * The route the Configure page calls for the list a Static model is picked from.
 * `llm.listModels` is not a remote service, so the browser cannot call it itself
 * and the Host has to flatten it here.
 */
export const MODELS_ROUTE = '/api/prompt-improver.models'

/**
 * The row's config schema and the settings readers live in `./config.js`; they
 * are re-exported here so the published surface stays a superset of 1.0.0.
 */
export { Config, DEFAULTS, normalizeSettings } from './config.js'

/** The Host service this plugin cannot work without. */
export const inject = ['connection']

const SESSION_CONTEXT_MESSAGE_LIMIT = 8
const SESSION_CONTEXT_MESSAGE_CHARS = 1500
const SESSION_CONTEXT_TOTAL_CHARS = 6000
const SESSION_CONTEXT_CWD_CHARS = 500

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

/** Read only textual content blocks from one session message. */
function messageText(message) {
  if (message === null || typeof message !== 'object' || !Array.isArray(message.content)) return ''
  return message.content.map((block) => {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      return block.text
    }
    return ''
  }).join('').trim()
}

/**
 * Project a live Session into a small text-only context. Derivation and directory
 * reads are best-effort: context availability must never break a rewrite.
 * @param {object} session - a live Harness Session.
 * @param {(session: object) => unknown} getWorkingDirectory - optional service reader.
 * @returns {{cwd: string, messages: Array<{role: 'user'|'assistant', text: string}>}}
 */
function readSessionContext(session, getWorkingDirectory) {
  let cwd = ''
  try {
    const value = typeof getWorkingDirectory === 'function' ? getWorkingDirectory(session) : undefined
    if (typeof value === 'string') cwd = value.trim()
  } catch {
    // Fall through to the header's original directory.
  }
  if (cwd === '' && session.header !== null && typeof session.header === 'object' && typeof session.header.cwd === 'string') {
    cwd = session.header.cwd.trim()
  }

  const context = { cwd: cwd.slice(0, SESSION_CONTEXT_CWD_CHARS), messages: [] }
  if (typeof session.deriveMessages !== 'function') return context

  let messages
  try {
    messages = session.deriveMessages()
  } catch {
    return context
  }
  if (!Array.isArray(messages)) return context

  // Walk backwards so the character budget favors the most recent conversation.
  let remaining = SESSION_CONTEXT_TOTAL_CHARS
  for (let index = messages.length - 1; index >= 0 && context.messages.length < SESSION_CONTEXT_MESSAGE_LIMIT && remaining > 0; index -= 1) {
    const message = messages[index]
    if (message === null || typeof message !== 'object') continue
    if (message.role !== 'user' && message.role !== 'assistant') continue
    const text = messageText(message)
    if (text === '') continue
    const clipped = text.slice(0, Math.min(SESSION_CONTEXT_MESSAGE_CHARS, remaining))
    context.messages.unshift({ role: message.role, text: clipped })
    remaining -= clipped.length
  }
  return context
}

/** Resolve optional context from the session ID, never from a browser transcript. */
function contextForRequest(payload, getSession, getWorkingDirectory) {
  if (typeof payload.sessionId !== 'string' || payload.sessionId.trim() === '') return null
  try {
    const session = getSession(payload.sessionId)
    if (session === null || typeof session !== 'object') return null
    return readSessionContext(session, getWorkingDirectory)
  } catch {
    return null
  }
}

/**
 * The fixed model the row asks for, when it asks for one. A static route carries
 * no `reasoningEffort`: the chosen provider decides its own default, which is
 * what a user who pinned a model expects.
 * @param {{ modelMode?: string, staticProvider?: string, staticModel?: string } | undefined} settings - normalized settings.
 * @returns {{ provider: string, model: string } | null} the pinned route, or null to follow the chat.
 */
function staticRoute(settings) {
  if (settings === null || settings === undefined || settings.modelMode !== 'static') return null
  const provider = typeof settings.staticProvider === 'string' ? settings.staticProvider.trim() : ''
  const model = typeof settings.staticModel === 'string' ? settings.staticModel.trim() : ''
  if (provider === '' || model === '') return null
  return { provider, model }
}

/**
 * Resolve the provider/model pair for one rewrite. A row pinned to Static wins
 * over both the composer's selection and whatever route the request carries, so
 * the plugin keeps using its own model while the chat moves on to another.
 * @param {{ provider?: unknown, model?: unknown, reasoningEffort?: unknown }} payload - request body.
 * @param {() => ({ provider?: unknown, model?: unknown, reasoningEffort?: unknown } | null)} getSelection - default route reader.
 * @param {{ modelMode?: string, staticProvider?: string, staticModel?: string } | undefined} [settings] - normalized settings; absent means Auto.
 * @returns {{ provider: string, model: string, reasoningEffort?: string } | null} the route, or null when unknown.
 */
export function resolveRoute(payload, getSelection, settings) {
  const pinned = staticRoute(settings)
  if (pinned !== null) return pinned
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
 *
 * Settings are resolved once per request from `getSettings()` rather than once
 * at build time: a volatile knob commits without re-running `apply`, so a
 * handler built at mount would otherwise keep the value it read at boot.
 * `settings` is accepted for callers with no volatile config — the tests, and
 * any hand-built handler.
 * @param {{ getLlm: () => unknown, getSelection: () => unknown, getSession?: (id: string) => unknown, getWorkingDirectory?: (session: object) => unknown, settings?: unknown, getSettings?: () => unknown }} options - service readers and settings.
 * @returns {(request: Request) => Promise<Response>} the handler.
 */
export function createHandler(options) {
  const readSettings = options.getSettings ?? (() => options.settings)
  const getLlm = options.getLlm
  const getSelection = options.getSelection
  const getSession = options.getSession ?? (() => undefined)
  const getWorkingDirectory = options.getWorkingDirectory ?? (() => undefined)

  return async function handle(request) {
    if (request.method !== 'POST') {
      return json({ ok: false, code: 'method_not_allowed', message: 'POST only.' }, 405)
    }

    const settings = normalizeSettings(readSettings())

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

    const route = resolveRoute(
      payload,
      () => {
        const selected = getSelection()
        return selected === null || typeof selected !== 'object' ? null : selected
      },
      settings,
    )
    if (route === null) {
      return json({ ok: false, code: 'no_model', message: 'Pick a model in the composer first.' }, 409)
    }
    // A pinned provider that has since been removed would otherwise fail with an
    // adapter error naming nothing the user can act on.
    if (
      settings.modelMode === 'static' &&
      typeof llm.listProviders === 'function' &&
      !llm.listProviders().some((info) => info !== null && info.id === route.provider)
    ) {
      return json({
        ok: false,
        code: 'unknown_provider',
        message: `The model provider "${route.provider}" is not installed in this profile. Choose another model on the plugin's settings page, or switch Model back to Auto.`,
      }, 409)
    }

    const signal = budgetSignal(request.signal, settings.timeoutMs)
    const context = contextForRequest(payload, getSession, getWorkingDirectory)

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
        messages: [{ role: 'user', content: [{ type: 'text', text: buildUserMessage(rest, context) }] }],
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
 * Build the handler that answers the Configure page with every model this
 * profile can route to. Providers are asked one at a time and a provider that
 * throws is skipped: one unresponsive endpoint must not empty the list the user
 * needs in order to fix their setting.
 * @param {{ getLlm: () => unknown }} options - service readers.
 * @returns {(request: Request) => Promise<Response>} the handler.
 */
export function createModelLister(options) {
  const getLlm = options.getLlm

  return async function handle(request) {
    if (request.method !== 'GET') {
      return json({ ok: false, code: 'method_not_allowed', message: 'GET only.' }, 405)
    }

    const llm = getLlm()
    if (llm === null || llm === undefined || typeof llm.listProviders !== 'function') {
      return json({ ok: false, code: 'no_llm', message: 'This profile has no model service.' }, 503)
    }

    const providers = []
    const models = []
    for (const info of llm.listProviders()) {
      if (info === null || typeof info !== 'object' || typeof info.id !== 'string' || info.id === '') continue
      const providerName = typeof info.name === 'string' && info.name.trim() !== '' ? info.name.trim() : info.id
      providers.push({ id: info.id, name: providerName })
      if (typeof llm.listModels !== 'function') continue
      let advertised
      try {
        advertised = await llm.listModels(info.id)
      } catch {
        continue
      }
      for (const model of Array.isArray(advertised) ? advertised : []) {
        if (model === null || typeof model !== 'object' || typeof model.id !== 'string' || model.id === '') continue
        models.push({
          provider: info.id,
          providerName,
          id: model.id,
          name: typeof model.name === 'string' && model.name.trim() !== '' ? model.name.trim() : model.id,
        })
      }
    }

    return json({ ok: true, providers, models })
  }
}

/**
 * Mount the Host half.
 * @param {import('@deepseek-ai/cordis').Context} ctx - plugin context.
 * @param {unknown} [config] - the row's config.
 */
export function apply(ctx, config) {
  // `config` is handed over as a reader, not a snapshot. Nothing is cached per
  // config here, so the `loader/volatile-update` event needs no listener: the
  // next request simply resolves the values the loader just committed.
  const getLlm = () => (typeof ctx.get === 'function' ? ctx.get('llm', false) ?? null : null)
  const handler = createHandler({
    getSettings: () => config,
    getLlm,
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
    getSession: (id) => {
      if (typeof ctx.get !== 'function') return undefined
      const sessions = ctx.get('sessions', false)
      return typeof sessions?.get === 'function' ? sessions.get(id) : undefined
    },
    getWorkingDirectory: (session) => {
      if (typeof ctx.get !== 'function') return undefined
      const workingDirectory = ctx.get('workingDirectory', false)
      return typeof workingDirectory?.get === 'function' ? workingDirectory.get(session) : undefined
    },
  })

  ctx.effect(() => ctx.connection.fetch.register({
    path: ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handler,
  }))

  const listModels = createModelLister({ getLlm })
  // `requestBody` is required on every route, GET included: the carrier reads it to
  // decide how to admit the body, and a route without it is answered 400 before the
  // handler runs. Do not "optimize" it away because this method has no body.
  ctx.effect(() => ctx.connection.fetch.register({
    path: MODELS_ROUTE,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: listModels,
  }))
}
