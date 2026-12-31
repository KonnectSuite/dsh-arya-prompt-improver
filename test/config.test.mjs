import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { BOUNDS, Config, DEFAULTS, MAX_EXTRA_INSTRUCTIONS, normalizeSettings } from '../config.js'
import { MODELS_ROUTE } from '../index.js'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const CLIENT = readFileSync(path.join(ROOT, 'client.js'), 'utf8')
const HOST = readFileSync(path.join(ROOT, 'index.js'), 'utf8')
const MANIFEST = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

/** Run the schema the way the Host does, through the Standard Schema contract. */
function validate(value) {
  return Config['~standard'].validate(value)
}

/**
 * Every node in the schema's serialized graph that carries field metadata.
 * `toJSON` returns a flat `{ uid, refs }` graph, so the shape is walked rather
 * than indexed.
 */
function annotated() {
  const nodes = []
  const seen = new Set()
  const walk = (value) => {
    if (value === null || typeof value !== 'object' || seen.has(value)) return
    seen.add(value)
    if (typeof value.meta === 'object' && value.meta !== null && 'default' in value.meta) nodes.push(value)
    for (const child of Object.values(value)) walk(child)
  }
  walk(Config.toJSON())
  return nodes
}

test('an empty row is accepted and every setting falls back to its default', () => {
  const result = validate({})
  assert.equal(result.issues, undefined)
  // The schema and `DEFAULTS` must describe the same surface: a setting added to
  // one and not the other is invisible to the form or unsaved by it.
  assert.deepEqual(Object.keys(result.value).sort(), Object.keys(DEFAULTS).sort())
  assert.deepEqual(normalizeSettings({}), { ...DEFAULTS })
})

test('the form rejects a value outside its bounds instead of storing it', () => {
  const rejected = [
    ['maxInputChars', 0],
    ['maxInputChars', 200001],
    ['maxTokens', 63],
    ['maxTokens', 16001],
    ['temperature', 2.5],
    ['temperature', -0.1],
    ['timeoutMs', 999],
    ['timeoutMs', 600001],
  ]
  for (const [field, value] of rejected) {
    const issues = validate({ [field]: value }).issues
    assert.ok(Array.isArray(issues), `${field}=${value} was accepted`)
    assert.ok(
      issues.some((issue) => Array.isArray(issue.path) && issue.path.includes(field)),
      `${field}=${value} reported ${JSON.stringify(issues)}`,
    )
  }
})

test('every knob is volatile and defaults to the shared constant, not a literal', () => {
  const nodes = annotated()
  for (const [key, expected] of Object.entries(DEFAULTS)) {
    const node = nodes.find((candidate) => candidate.meta.default === expected)
    assert.ok(node, `no schema field carries ${key}'s default of ${JSON.stringify(expected)}`)
    assert.equal(node.meta.volatile, true, `${key} is not volatile, so moving it would need a remount`)
    assert.ok(typeof node.meta.description === 'string' && node.meta.description.length > 20, `${key} has no description`)
    if (BOUNDS[key] !== undefined) {
      assert.equal(node.meta.min, BOUNDS[key].min, `${key} min disagrees with BOUNDS`)
      assert.equal(node.meta.max, BOUNDS[key].max, `${key} max disagrees with BOUNDS`)
    }
  }
})

test('defaults sit inside the bounds the form enforces', () => {
  for (const [key, bounds] of Object.entries(BOUNDS)) {
    assert.ok(DEFAULTS[key] >= bounds.min && DEFAULTS[key] <= bounds.max, `${key} default is outside its bounds`)
  }
})

test('a volatile reference is resolved on every read', () => {
  assert.equal(normalizeSettings({ temperature: { get: () => 0 } }).temperature, 0)
  assert.equal(normalizeSettings({ maxTokens: { get: () => 400 } }).maxTokens, 400)
  assert.equal(normalizeSettings({ maxInputChars: { get: () => undefined } }).maxInputChars, DEFAULTS.maxInputChars)
  assert.equal(
    normalizeSettings({ extraInstructions: { get: () => '  use imperative voice  ' } }).extraInstructions,
    'use imperative voice',
  )
})

test('a hand-edited or stale config is clamped rather than trusted', () => {
  const clamped = normalizeSettings({ maxInputChars: 999999, maxTokens: 0, temperature: 5, timeoutMs: 1 })
  assert.deepEqual(clamped, {
    modelMode: DEFAULTS.modelMode,
    staticProvider: '',
    staticModel: '',
    maxInputChars: BOUNDS.maxInputChars.max,
    maxTokens: BOUNDS.maxTokens.min,
    temperature: BOUNDS.temperature.max,
    timeoutMs: BOUNDS.timeoutMs.min,
    extraInstructions: '',
  })
  assert.deepEqual(
    normalizeSettings({ maxInputChars: '20000', temperature: null, maxTokens: Number.NaN }),
    normalizeSettings({}),
  )
  assert.deepEqual(normalizeSettings(undefined), normalizeSettings({}))
  assert.deepEqual(normalizeSettings('nonsense'), normalizeSettings({}))
})

test('a model mode or pair that cannot be honoured falls back to following the chat', () => {
  // A row that names Static without a complete pair must not silently rewrite with
  // an undefined route, and a typo in a hand-edited row must not disable the plugin.
  assert.equal(normalizeSettings({ modelMode: 'static' }).modelMode, 'auto')
  assert.equal(normalizeSettings({ modelMode: 'always' }).modelMode, DEFAULTS.modelMode)
  assert.equal(normalizeSettings({ modelMode: 7 }).modelMode, DEFAULTS.modelMode)
  assert.equal(normalizeSettings({ modelMode: { get: () => 'static' }, staticProvider: ' openai ', staticModel: ' gpt-4o ' }).modelMode, 'static')
  const pinned = normalizeSettings({ modelMode: 'static', staticProvider: 'openai', staticModel: 'gpt-4o' })
  assert.deepEqual([pinned.staticProvider, pinned.staticModel], ['openai', 'gpt-4o'])
  assert.equal(normalizeSettings({ staticProvider: 42, staticModel: null }).staticModel, '')
  assert.ok(validate({ modelMode: 'always' }).issues !== undefined, 'the schema accepted an unknown model mode')
})

test('extra instructions are trimmed and capped, whatever the row holds', () => {
  const long = 'x'.repeat(MAX_EXTRA_INSTRUCTIONS + 500)
  assert.equal(normalizeSettings({ extraInstructions: long }).extraInstructions.length, MAX_EXTRA_INSTRUCTIONS)
  assert.equal(normalizeSettings({ extraInstructions: 42 }).extraInstructions, '')
})

test('the browser half claims this package row\'s Configure seat', () => {
  // The seat key is `<package name>#<row id>`; if either half of it changes, the
  // control silently disappears from the Plugins page rather than failing loudly.
  const seat = `${MANIFEST.name}#prompt-improver`
  assert.ok(CLIENT.includes(`inject('plugins.row.config'`), 'client.js does not register into plugins.row.config')
  assert.ok(CLIENT.includes(`'${seat}'`), `client.js does not claim the seat ${seat}`)
})

test('the page draws every knob, with bounds that agree with the schema', () => {
  // Every stored setting has to be reachable from the page. The model pair is one
  // visible control that writes two keys, so it is checked as a pair rather than
  // demanding a field per key.
  for (const key of Object.keys(DEFAULTS)) {
    assert.ok(CLIENT.includes(`'${key}'`), `client.js never mentions ${key}`)
  }
  assert.ok(CLIENT.includes("key: 'modelMode'"), 'client.js draws no Model control')
  assert.ok(CLIENT.includes("key: 'staticModel'"), 'client.js draws no static model picker')
  for (const [key, bounds] of Object.entries(BOUNDS)) {
    const start = CLIENT.indexOf(`key: '${key}'`)
    assert.ok(start >= 0, `client.js renders no field for ${key}`)
    const entry = CLIENT.slice(start, start + 500)
    assert.ok(entry.includes(`min: ${bounds.min}`), `${key}: the field min does not match BOUNDS`)
    assert.ok(entry.includes(`max: ${bounds.max}`), `${key}: the field max does not match BOUNDS`)
  }
})

test('the browser half asks the Host for models instead of guessing them', () => {
  // `llm.listModels` is not a remote service, so only the Host half can read it.
  // A client that invents the path, or the server one that registers it, drifting
  // would leave the picker permanently empty rather than failing loudly.
  assert.equal(MODELS_ROUTE, '/api/prompt-improver.models')
  assert.ok(CLIENT.includes("'api/prompt-improver.models'"), 'client.js does not fetch the model list route')
})

test('the browser sends the live session id and the Host reads optional context services', () => {
  assert.ok(CLIENT.includes('sessionId: current.sessionId'), 'client.js does not send the composer session id')
  assert.ok(HOST.includes("ctx.get('sessions', false)"), 'index.js does not read the optional sessions service')
  assert.ok(HOST.includes("ctx.get('workingDirectory', false)"), 'index.js does not read the optional working-directory service')
  assert.ok(MANIFEST.engines.dsh.includes('^0.4.0-rc.2'), 'manifest excludes the running Host release line')
})

test('every registered route declares how its request body is read', () => {
  // `requestBody` is required on `ConnectionFetchRoute`. A route registered without
  // it is answered 400 by the carrier before the handler runs, so the browser half
  // sees a failure that names neither the route nor the missing option.
  const registrations = [...HOST.matchAll(/fetch\.register\(\{([\s\S]*?)\}\)/g)]
  assert.ok(registrations.length >= 2, 'expected both the rewrite and the model list route')
  for (const [, body] of registrations) {
    const path = /path: ([A-Z_]+)/.exec(body)?.[1] ?? 'unknown'
    assert.ok(
      /requestBody: '(?:buffered|streaming)'/.test(body),
      `route ${path} is registered without requestBody and would be answered 400`,
    )
  }
})
