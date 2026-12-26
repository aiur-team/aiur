import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveSettings, type Input, type Owner } from './resolve.ts'

const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) > 0
const oneOf = (...allowed: string[]) => (value: unknown) => typeof value === 'string' && allowed.includes(value)
const workspace: Owner = { id: 'workspace', revision: 'w1', fields: {
  slots: { default: 1, valid: count },
  'retention.idle_hours': { default: 24, valid: count },
  'retention.mode': { default: 'report', valid: oneOf('report', 'apply') },
} }
const providers: Owner = { id: 'providers', revision: 'p1', fields: {
  'complexity.level_5.model': { default: 'base', valid: value => typeof value === 'string' },
  'complexity.level_5.effort': { default: 'low', valid: oneOf('low', 'medium', 'high') },
} }
const review: Owner = { id: 'review', revision: 'r1', fields: {
  merge: { default: 'owner', valid: oneOf('owner', 'reviewed'), last: 'project' } } }

const base: Input = { project: 'garden', owners: [workspace], activeRun: 'run-1', nowMs: 100,
  profile: { revision: 'profile-4', values: { workspace: { slots: 2 } } },
  projectValues: { revision: 'project-7', values: { workspace: { slots: 3 } } } }
const run = (values: object, more = {}) =>
  ({ id: 'run-1', project: 'garden', expiresMs: 200, revision: 'run-r1', values: { ...values }, ...more })
const project = (values: object, revision = 'project-7') => ({ revision, values: { ...values } })

function resolve(change: Partial<Input> = {}) {
  const result = resolveSettings({ ...base, ...change })
  assert.ok(result.error === undefined, JSON.stringify(result))
  return result
}
const slots = (change: Partial<Input> = {}) => resolve(change).effective.workspace.slots
const refusal = (change: Partial<Input>) => {
  const result = resolveSettings({ ...base, ...change })
  assert.ok(result.error !== undefined)
  return [result.error, result.key, result.layer]
}

test('project 3 overrides profile 2 and every omitted value keeps its default', () => {
  const result = resolve()
  assert.deepEqual(result.effective, { workspace: { slots: 3, retention: { idle_hours: 24, mode: 'report' } } })
  assert.deepEqual(result.source.find(({ key }) => key === 'workspace.slots'), { key: 'workspace.slots', layer: 'project', revision: 'project-7',
    replaced: [{ layer: 'default', revision: 'w1' }, { layer: 'profile', revision: 'profile-4' }] })
  assert.deepEqual(result.source.find(({ key }) => key === 'workspace.retention.mode'),
    { key: 'workspace.retention.mode', layer: 'default', revision: 'w1', replaced: [] })
  assert.equal(slots({ projectValues: project({}) }), 2)
  assert.equal(slots({ projectValues: project({}), profile: { revision: 'x', values: {} } }), 1)
})

test('broken provider options stay unread until providers is in use', () => {
  const broken = { complexity: 'nonsense', future: { on: true } }
  const projectValues = project({ workspace: { slots: 3 }, providers: broken })
  const saved = structuredClone(projectValues)
  const result = resolve({ projectValues })
  assert.deepEqual(result.ignored, ['providers'])
  assert.deepEqual(result.effective, resolve().effective)
  assert.equal(result.revision, resolve().revision)
  assert.deepEqual(refusal({ projectValues, owners: [workspace, providers] }), ['invalidKey', 'providers.complexity', 'project'])
  assert.deepEqual(projectValues, saved)
})

test('an unknown key or bad value in a used section is refused by name only', () => {
  const at = (values: unknown) => refusal({ projectValues: project({ workspace: values }) })
  assert.deepEqual(at({ slot: 3 }), ['invalidKey', 'workspace.slot', 'project'])
  assert.deepEqual(at({ retention: { hours: 1 } }), ['invalidKey', 'workspace.retention.hours', 'project'])
  assert.deepEqual(at({ 'retention.idle_hours': 1 }), ['invalidKey', 'workspace.retention.idle_hours', 'project'])
  for (const section of [null, 3, [], 'on']) assert.deepEqual(at(section), ['invalidKey', 'workspace', 'project'])
  assert.deepEqual(at(JSON.parse('{"__proto__":{"slots":9}}')), ['invalidKey', 'workspace.__proto__', 'project'])
  assert.deepEqual(at({ constructor: 1 }), ['invalidKey', 'workspace.constructor', 'project'])
  assert.deepEqual(at({ slots: 'secret-token' }), ['invalidValue', 'workspace.slots', 'project'])
  assert.deepEqual(at({ retention: { mode: 'purge' } }), ['invalidValue', 'workspace.retention.mode', 'project'])
  // A bad shared value is reported even when the project replaces it.
  assert.deepEqual(refusal({ profile: { revision: 'x', values: { workspace: { slots: -1 } } } }), ['invalidValue', 'workspace.slots', 'profile'])
})

test('a run preference applies to its own run and project until it expires or is removed', () => {
  const values = { workspace: { slots: 5 } }
  assert.deepEqual([slots({ run: run(values) }), resolve({ run: run(values) }).runApplied], [5, true])
  for (const more of [{ id: 'run-0' }, { project: 'flight' }, { expiresMs: 100 }, { expiresMs: NaN }]) {
    const result = resolve({ run: run(values, more) })
    assert.deepEqual([result.effective.workspace.slots, result.runApplied, result.revision], [3, false, resolve().revision])
  }
  assert.equal(slots({ run: undefined }), 3)
  assert.equal(slots({ run: run({ workspace: { slots: 'broken' } }, { expiresMs: 99 }) }), 3)
  assert.deepEqual(refusal({ run: run({ workspace: { slots: 0 } }) }), ['invalidValue', 'workspace.slots', 'run'])
})

test('the project replaces one model and keeps the shared effort with its own source', () => {
  const level = (values: object) => ({ providers: { complexity: { level_5: values } } })
  const result = resolve({ owners: [workspace, providers], profile: { revision: 'gateway-2', values: level({ model: 'opus', effort: 'medium' }) },
    projectValues: project(level({ model: 'fable' })) })
  assert.deepEqual(result.effective.providers, { complexity: { level_5: { model: 'fable', effort: 'medium' } } })
  assert.deepEqual(result.source.filter(({ key }) => key.startsWith('providers')).map(({ key, layer, revision }) => [key.split('.').at(-1), layer, revision]),
    [['effort', 'profile', 'gateway-2'], ['model', 'project', 'project-7']])
})

test('a run cannot grant itself merge rights', () => {
  const owners = [review]
  assert.deepEqual(resolve({ owners, projectValues: project({ review: { merge: 'reviewed' } }) }).effective, { review: { merge: 'reviewed' } })
  assert.deepEqual(refusal({ owners, run: run({ review: { merge: 'reviewed' } }) }), ['lockedKey', 'review.merge', 'run'])
  assert.deepEqual(refusal({ owners, projectValues: project({ review: { merge: 'anyone' } }) }), ['invalidValue', 'review.merge', 'project'])
})

test('the revision follows effective values, not a style note or the order of packages', () => {
  const now = resolve().revision
  const note = (text: string) => project({ workspace: { slots: 3 }, guidance: { style: text } }, 'project-' + text)
  assert.equal(resolve({ projectValues: note('soft') }).revision, now)
  assert.deepEqual(resolve({ projectValues: note('bold') }).effective, resolve().effective)
  assert.notEqual(resolve({ project: 'flight' }).revision, now)
  assert.notEqual(resolve({ projectValues: project({ workspace: { slots: 4 } }) }).revision, now)
  const newer = { ...workspace, fields: { ...workspace.fields, 'retention.idle_hours': { default: 48, valid: count } } }
  assert.notEqual(resolve({ owners: [newer] }).revision, now)
  assert.equal(resolve({ owners: [workspace, providers] }).revision, resolve({ owners: [providers, workspace] }).revision)
  const table: Owner = { id: 't', revision: '1', fields: { map: { default: {}, valid: () => true } } }
  const saved = (map: object) => resolve({ owners: [table], projectValues: project({ t: { map } }) }).revision
  assert.equal(saved({ a: 1, b: 2 }), saved({ b: 2, a: 1 }))
})

test('a value that JSON cannot hold is refused by name, never merged into another revision', () => {
  const loop: Record<string, unknown> = {}
  loop.again = loop
  const table: Owner = { id: 't', revision: '1', fields: { map: { default: {}, valid: () => true } } }
  const at = (map: unknown) => refusal({ owners: [table], projectValues: project({ t: { map } }) })
  for (const bad of [NaN, Infinity, undefined, 1n, new Date(0), new Map(), new Set([1])]) {
    assert.deepEqual(at(bad), ['invalidValue', 't.map', 'project'])
    assert.deepEqual(at({ deep: [1, bad] }), ['invalidValue', 't.map.deep.1', 'project'])
  }
  assert.deepEqual(at([, 1]), ['invalidValue', 't.map.0', 'project'])
  assert.match(String(at(loop)[1]), /^t\.map\.again/)
  // A function cannot be copied, so the whole section is named.
  assert.deepEqual(at(() => 1), ['invalidValue', 't', 'project'])
  for (const section of [new Map([['slots', 9]]), new Date(0)]) {
    assert.deepEqual(refusal({ projectValues: project({ workspace: section }) }), ['invalidValue', 'workspace', 'project'])
    assert.deepEqual(refusal({ projectValues: { revision: 'x', values: section as never } }), ['invalidValue', 'project', 'project'])
  }
  assert.deepEqual(refusal({ owners: [{ ...table, fields: { map: { default: NaN, valid: () => true } } }] }), ['invalidValue', 't.map', 'default'])
  const nested = { a: null, b: [true, 'x', { c: 1.5 }] }
  assert.deepEqual(resolve({ owners: [table], projectValues: project({ t: { map: nested } }) }).effective.t.map, nested)
})

test('a simulated host applies a confirmed preference only for its user, project and area', () => {
  // The host owns this list. It selects by all three and drops an expired row.
  type Saved = { user: string, project: string, area: string, expiresMs: number, options: object }
  let confirmed: Saved[] = [{ user: 'ana', project: 'garden', area: 'workspace', expiresMs: 200, options: { slots: 5 } }]
  function use(user: string, name: string, area: string, nowMs = 100) {
    const row = confirmed.find(saved => saved.user === user && saved.project === name && saved.area === area)
    return resolveSettings({ ...base, project: name, owners: [workspace, review], nowMs,
      run: row && { id: 'run-1', project: row.project, expiresMs: row.expiresMs, revision: 'pref-1', values: { [row.area]: row.options } } })
  }
  const slotsFor = (user: string, name: string, area: string, nowMs?: number) => {
    const result = use(user, name, area, nowMs)
    assert.ok(result.error === undefined)
    return [result.effective.workspace.slots, result.effective.review.merge]
  }
  assert.deepEqual(slotsFor('ana', 'garden', 'workspace'), [5, 'owner'])
  for (const [user, name, area] of [['ben', 'garden', 'workspace'], ['ana', 'flight', 'workspace'], ['ana', 'garden', 'review']]) {
    assert.deepEqual(slotsFor(user, name, area), [3, 'owner'], user + name + area)
  }
  assert.deepEqual(slotsFor('ana', 'garden', 'workspace', 200), [3, 'owner'], 'expired between two uses')
  confirmed = []
  assert.deepEqual(slotsFor('ana', 'garden', 'workspace'), [3, 'owner'], 'reset')
  confirmed = [{ user: 'ana', project: 'garden', area: 'review', expiresMs: 200, options: { merge: 'reviewed' } }]
  assert.equal(use('ana', 'garden', 'review').error, 'lockedKey')
})

test('switching retention to report is visible and stops the next simulated move', () => {
  const mode = (value: string) => resolve({ profile: { revision: 'x', values: { workspace: { retention: { mode: 'apply' } } } },
    projectValues: project({ workspace: { retention: { mode: value } } }) })
  assert.deepEqual(mode('report').effective.workspace.retention, { idle_hours: 24, mode: 'report' })
  assert.equal(mode('report').source.find(({ key }) => key === 'workspace.retention.mode')?.layer, 'project')
  assert.notEqual(mode('report').revision, mode('apply').revision)
  // A simulated cleanup reads the mode again before each move.
  let saved = 'apply'
  const moved: string[] = []
  for (const path of ['a', 'b', 'c']) {
    const retention = mode(saved).effective.workspace.retention as { mode: string }
    if (retention.mode === 'apply') moved.push(path)
    saved = 'report'
  }
  assert.deepEqual(moved, ['a'])
})

test('a package listed twice or with a broken schema is refused, and results are copies', () => {
  assert.deepEqual(refusal({ owners: [workspace, workspace] }), ['duplicateOwner', 'workspace', 'default'])
  const field = { default: 1, valid: count }
  assert.deepEqual(refusal({ owners: [{ ...workspace, fields: { a: field, 'a.b': field } }] }), ['invalidSchema', 'workspace.a', 'default'])
  for (const path of ['', 'a.', '.a', 'a..b', '__proto__.slots', 'constructor.name', 'a.toString', 'a b', '1']) {
    assert.deepEqual(refusal({ owners: [{ ...workspace, fields: { [path]: field } }] }), ['invalidSchema', path ? 'workspace.' + path : 'workspace', 'default'], path)
  }
  // With dotted ids, a.b + c and a + b.c would name the same setting.
  for (const id of ['', 'a.b', '__proto__', 'constructor']) assert.deepEqual(refusal({ owners: [{ ...workspace, id }] }), ['invalidSchema', id, 'default'])
  assert.equal(Object.hasOwn(Object.prototype, 'slots'), false)
  assert.deepEqual(refusal({ owners: [{ ...workspace, fields: { slots: { ...field, default: 0 } } }] }), ['invalidValue', 'workspace.slots', 'default'])
  const list: Owner = { id: 'l', revision: '1', fields: { items: { default: [], valid: Array.isArray } } }
  const items = ['a'], result = resolve({ owners: [list], projectValues: project({ l: { items } }) })
  items.push('b')
  assert.deepEqual(result.effective.l.items, ['a'])
})
