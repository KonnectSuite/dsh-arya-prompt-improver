import test from 'node:test'
import assert from 'node:assert/strict'

import { createHandler, createModelLister, resolveRoute } from '../index.js'

const URL = 'http://local/api/prompt-improver.rewrite'

/** Build a POST request carrying a JSON body. */
function post(body) {
  return new Request(URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/**
 * A stand-in model service: records what it was asked, yields fixed tokens.
 * @param {string[]} tokens - text deltas to emit.
 * @param {unknown} [reason] - the finish reason.
 */
function fakeLlm(tokens, reason = 'stop') {
  const calls = { prepare: [], stream: [] }
  return {
    calls,
    async prepareCall(config, signal) {
      calls.prepare.push({ config, signal })
      return {
        config,
        async *stream(options) {
          calls.stream.push(options)
          for (const token of tokens) yield { type: 'text-delta', index: 0, text: token }
          yield { type: 'finish', reason }
        },
      }
    },
  }
}

/** A handler wired to a fake model with a default selection. */
function handlerWith(llm, selection = { provider: 'test', model: 'test-model' }, settings = {}) {
  return createHandler({
    settings,
    getLlm: () => llm,
    getSelection: () => selection,
  })
}

test('rewrites the draft and reports the model route it used', async () => {
  const llm = fakeLlm(['Make the parser ', 'faster.', '\n\nSay which file to change.'])
  const answer = await handlerWith(llm)(post({ text: 'make the parser faster' }))
  assert.equal(answer.status, 200)
  const body = await answer.json()
  assert.deepEqual(body, {
    ok: true,
    text: 'Make the parser faster.\n\nSay which file to change.',
    unchanged: false,
  })
  assert.equal(llm.calls.prepare[0].config.provider, 'test')
  assert.equal(llm.calls.prepare[0].config.model, 'test-model')
})

test('keeps a leading slash command and sends only the body to the model', async () => {
  const llm = fakeLlm(['Make the parser faster.'])
  const answer = await handlerWith(llm)(post({ text: '/plan make the parser faster', provider: 'p', model: 'm' }))
  const body = await answer.json()
  assert.equal(body.text, '/plan Make the parser faster.')
  const sent = llm.calls.stream[0].messages[0].content[0].text
  assert.match(sent, /make the parser faster/)
  assert.doesNotMatch(sent, /\/plan/)
  assert.equal(llm.calls.prepare[0].config.provider, 'p')
})

test('reports an unchanged rewrite instead of inventing a difference', async () => {
  const answer = await handlerWith(fakeLlm(['make the parser faster']))(post({ text: 'make the parser faster' }))
  const body = await answer.json()
  assert.equal(body.ok, true)
  assert.equal(body.unchanged, true)
})

test('rejects the wrong method, bad JSON, and an empty draft', async () => {
  const handler = handlerWith(fakeLlm(['x']))
  assert.equal((await handler(new Request(URL, { method: 'GET' }))).status, 405)

  const badJson = new Request(URL, { method: 'POST', body: 'not json' })
  assert.equal((await handler(badJson)).status, 400)

  assert.equal((await handler(post({ text: '   ' }))).status, 400)
  assert.equal((await handler(post({ text: '/plan' }))).status, 400)
})

test('rejects a draft longer than the configured limit', async () => {
  const handler = handlerWith(fakeLlm(['x']), undefined, { maxInputChars: 10 })
  const answer = await handler(post({ text: 'a'.repeat(11) }))
  assert.equal(answer.status, 413)
  assert.match((await answer.json()).message, /longer than 10/)
})

test('fails clearly with no model service and with no route', async () => {
  const noService = createHandler({ settings: {}, getLlm: () => null, getSelection: () => null })
  assert.equal((await noService(post({ text: 'hi' }))).status, 503)

  const noRoute = handlerWith(fakeLlm(['x']), null)
  const answer = await noRoute(post({ text: 'hi' }))
  assert.equal(answer.status, 409)
  assert.match((await answer.json()).message, /Pick a model/)
})

test('surfaces a model failure and a timeout', async () => {
  const failed = handlerWith(fakeLlm(['partial'], { kind: 'error', failure: { message: 'quota exceeded' } }))
  const failure = await failed(post({ text: 'hi' }))
  assert.equal(failure.status, 502)
  assert.match((await failure.json()).message, /quota exceeded/)

  const hanging = createHandler({
    settings: { timeoutMs: 1000 },
    getLlm: () => ({
      prepareCall: (config, signal) => new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        })
      }),
    }),
    getSelection: () => ({ provider: 'p', model: 'm' }),
  })
  const timedOut = await (async () => {
    // AbortSignal.timeout() uses an unref'd timer, so on Node 20/22 nothing else keeps the
    // event loop alive while the handler waits for its budget to expire.
    const keepAlive = setTimeout(() => {}, 2000)
    try {
      return await hanging(post({ text: 'hi' }))
    } finally {
      clearTimeout(keepAlive)
    }
  })()
  assert.equal(timedOut.status, 504)
})

test('falls back to the selection when the body carries no route', () => {
  assert.deepEqual(
    resolveRoute({}, () => ({ provider: 'a', model: 'b', reasoningEffort: 'low' })),
    { provider: 'a', model: 'b', reasoningEffort: 'low' },
  )
  assert.equal(resolveRoute({}, () => null), null)
  assert.deepEqual(resolveRoute({ provider: 'x', model: 'y' }, () => null), { provider: 'x', model: 'y' })
})

test('a knob moved after the handler was built applies to the next rewrite', async () => {
  // A volatile setting commits without re-running `apply`, so the handler must
  // re-read its config per request; a snapshot taken at build time would keep
  // rejecting drafts against a limit the user has already raised.
  let config = { maxInputChars: 10 }
  const llm = fakeLlm(['Improved.'])
  const handler = createHandler({
    getSettings: () => config,
    getLlm: () => llm,
    getSelection: () => ({ provider: 'test', model: 'test-model' }),
  })

  const rejected = await handler(post({ text: 'a'.repeat(11) }))
  assert.equal(rejected.status, 413)
  assert.match((await rejected.json()).message, /longer than 10/)

  config = { maxInputChars: 50 }
  const accepted = await handler(post({ text: 'a'.repeat(11) }))
  assert.equal(accepted.status, 200)
})

test('a temperature of zero reaches the model instead of the default', async () => {
  const llm = fakeLlm(['Improved.'])
  const answer = await handlerWith(llm, undefined, { temperature: 0 })(post({ text: 'hi' }))
  assert.equal(answer.status, 200)
  assert.equal(llm.calls.prepare[0].config.temperature, 0)
  assert.equal(llm.calls.stream[0].temperature, 0)
})

test('a row pinned to Static rewrites with that model whatever the chat uses', async () => {
  // The point of Static: the conversation may move to another model and the rewrite
  // must not follow it. The pinned route also carries no reasoning effort, so the
  // provider decides its own default instead of inheriting the chat's.
  const llm = fakeLlm(['Improved.'])
  const handler = handlerWith(llm, { provider: 'openai', model: 'gpt-4o', reasoningEffort: 'low' }, {
    modelMode: 'static',
    staticProvider: 'deepseek',
    staticModel: 'deepseek-chat',
  })
  const answer = await handler(post({ text: 'hi' }))
  assert.equal(answer.status, 200)
  assert.equal(llm.calls.prepare[0].config.provider, 'deepseek')
  assert.equal(llm.calls.prepare[0].config.model, 'deepseek-chat')
  assert.equal('reasoningEffort' in llm.calls.prepare[0].config, false)
})

test('Static with an incomplete pair still follows the chat', async () => {
  const llm = fakeLlm(['Improved.'])
  const handler = handlerWith(llm, undefined, { modelMode: 'static', staticProvider: 'deepseek', staticModel: '' })
  const answer = await handler(post({ text: 'hi' }))
  assert.equal(answer.status, 200)
  assert.equal(llm.calls.prepare[0].config.provider, 'test')
  assert.equal(llm.calls.prepare[0].config.model, 'test-model')
})

test('a pinned provider that has gone away is named, not guessed at', async () => {
  // Without this the adapter fails with an error that names nothing the user can act on.
  const llm = fakeLlm(['Improved.'])
  llm.listProviders = () => [{ id: 'other', name: 'Other' }]
  const handler = handlerWith(llm, undefined, { modelMode: 'static', staticProvider: 'deepseek', staticModel: 'deepseek-chat' })
  const answer = await handler(post({ text: 'hi' }))
  assert.equal(answer.status, 409)
  const body = await answer.json()
  assert.equal(body.code, 'unknown_provider')
  assert.match(body.message, /deepseek/)
})

test('the model list flattens providers and survives one endpoint failing', async () => {
  const listModels = createModelLister({
    getLlm: () => ({
      listProviders: () => [
        { id: 'openai', name: 'OpenAI' },
        null,
        { id: '', name: 'ignored' },
        { id: 'broken', name: 'Broken endpoint' },
      ],
      async listModels(provider) {
        if (provider === 'broken') throw new Error('offline')
        return [{ id: 'gpt-4o', name: 'GPT-4o' }, { id: 'o', name: 'o' }, null]
      },
    }),
  })
  const answer = await listModels(new Request('http://local/api/prompt-improver.models'))
  assert.equal(answer.status, 200)
  const body = await answer.json()
  assert.equal(body.ok, true)
  assert.deepEqual(body.providers, [{ id: 'openai', name: 'OpenAI' }, { id: 'broken', name: 'Broken endpoint' }])
  // The provider stays listed even though its models failed: the user needs to see
  // it exists in order to understand why the picker has nothing under it.
  assert.deepEqual(body.models, [{ provider: 'openai', providerName: 'OpenAI', id: 'gpt-4o', name: 'GPT-4o' }, { provider: 'openai', providerName: 'OpenAI', id: 'o', name: 'o' }])
})

test('the model list refuses the wrong method and says so without a model service', async () => {
  const listModels = createModelLister({ getLlm: () => null })
  const wrongMethod = await listModels(new Request('http://local/api/prompt-improver.models', { method: 'POST' }))
  assert.equal(wrongMethod.status, 405)
  const noService = await listModels(new Request('http://local/api/prompt-improver.models'))
  assert.equal(noService.status, 503)
})