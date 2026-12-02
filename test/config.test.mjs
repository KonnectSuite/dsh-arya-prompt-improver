import test from 'node:test'
import assert from 'node:assert/strict'

import { BOUNDS, Config, DEFAULTS, MAX_EXTRA_INSTRUCTIONS, normalizeSettings } from '../config.js'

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
  assert.deepEqual(Object.keys(result.value).sort(), [
    'extraInstructions',
    'maxInputChars',
    'maxTokens',
    'temperature',
    'timeoutMs',
  ])
  assert.deepEqual(normalizeSettings({}), {
    maxInputChars: DEFAULTS.maxInputChars,
    maxTokens: DEFAULTS.maxTokens,
    temperature: DEFAULTS.temperature,
    timeoutMs: DEFAULTS.timeoutMs,
    extraInstructions: DEFAULTS.extraInstructions,
  })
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

test('extra instructions are trimmed and capped, whatever the row holds', () => {
  const long = 'x'.repeat(MAX_EXTRA_INSTRUCTIONS + 500)
  assert.equal(normalizeSettings({ extraInstructions: long }).extraInstructions.length, MAX_EXTRA_INSTRUCTIONS)
  assert.equal(normalizeSettings({ extraInstructions: 42 }).extraInstructions, '')
})
