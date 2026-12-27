import assert from 'node:assert/strict'
import test from 'node:test'
import { planAction } from './plan.ts'
import { dueWindow, type Checkpoint, type Wake } from './windows.ts'

const HOUR = 3_600_000, NINE = Date.UTC(2026, 11, 21, 9)
const item = (id: string, digest: string, by = 'creator') => ({ id, digest, by })
// Fixtures: one hourly rule that watches a branch and a provider's model list.
const branch = { name: 'branch', items: [item('main', 'h1')] }, provider = { name: 'provider', items: [item('model-a', 'v1')] }
const wake: Wake = { enabled: true, period: 'hourly', nowMs: NINE + 60_000, sources: [branch, provider], ignoreBy: new Set(['aiur-audit']) }

function due(more: Partial<Wake> = {}): Checkpoint {
  const result = dueWindow({ ...wake, ...more })
  assert.ok(typeof result === 'object' && result.gap === undefined, JSON.stringify(result))
  const { windowUtcMs, evidence } = result
  return { windowUtcMs, evidence }
}
const first = due()

test('sleeping through two windows acts once, and only on new evidence', () => {
  assert.equal(first.windowUtcMs, NINE)
  const later = { checkpoint: first, nowMs: NINE + 2 * HOUR + 5 }
  assert.equal(dueWindow({ ...wake, ...later }), 'unchanged')
  const next = due({ ...later, sources: [{ name: 'branch', items: [item('main', 'h2')] }, provider] })
  assert.equal(next.windowUtcMs, NINE + 2 * HOUR)
  assert.notEqual(next.evidence, first.evidence)
  const missing = { ...wake, ...later, sources: [{ name: 'branch', items: null }, provider] }
  assert.deepEqual(dueWindow(missing), { gap: ['branch'] })
  // Three missed windows with a gap report the gap. A full read then gives only the last one.
  assert.deepEqual(dueWindow({ ...missing, nowMs: NINE + 3 * HOUR }), { gap: ['branch'] })
  assert.equal(due({ checkpoint: first, nowMs: NINE + 3 * HOUR, sources: [{ name: 'branch', items: [item('main', 'h2')] }, provider] }).windowUtcMs, NINE + 3 * HOUR)
})

test('one window gives one action, also when the clock moves back', () => {
  const sources = [{ name: 'branch', items: [item('main', 'h2')] }, provider]
  for (const nowMs of [NINE, NINE + HOUR - 1, NINE - HOUR]) assert.equal(dueWindow({ ...wake, checkpoint: first, sources, nowMs }), 'notDue')
  assert.equal(due({ checkpoint: first, sources, nowMs: NINE + HOUR }).windowUtcMs, NINE + HOUR)
})

test('a checkpoint restored from a row keeps its window and evidence', () => {
  class Row implements Checkpoint {
    get windowUtcMs() { return first.windowUtcMs }
    get evidence() { return first.evidence }
  }
  const changed = [{ name: 'branch', items: [item('main', 'h2')] }, provider]
  for (const nowMs of [NINE - HOUR, NINE, NINE + HOUR - 1, NINE + HOUR]) {
    for (const sources of [wake.sources, changed]) {
      const input = { ...wake, nowMs, sources }
      assert.deepEqual(dueWindow({ ...input, checkpoint: new Row() }), dueWindow({ ...input, checkpoint: first }))
    }
  }
})

test('a provider change is due without a new commit, once for a webhook and a timer', () => {
  const sources = [branch, { name: 'provider', items: [item('model-a', 'v2')] }], late = { checkpoint: first, sources, nowMs: NINE + HOUR }
  const webhook = due(late), timer = due({ ...late, nowMs: NINE + HOUR + 40 })
  assert.deepEqual(webhook, timer)
  const key = (due: Checkpoint, name: string, signalId: string) => {
    const plan = planAction({ scope: 'garden', target: 'check', subject: 'provider', revision: due.evidence, rule: { name, period: 'hourly' }, enabled: true,
      windowUtcMs: due.windowUtcMs, occurredMs: NINE + HOUR + 40, origin: name, signalId })
    assert.ok(typeof plan === 'object')
    return plan.operationKey
  }
  assert.equal(key(webhook, 'webhook', 'delivery-1'), key(timer, 'timer', 'fire-1'))
  assert.equal(dueWindow({ ...wake, ...late, checkpoint: webhook }), 'notDue')
  assert.equal(dueWindow({ ...wake, ...late, checkpoint: webhook, nowMs: NINE + 2 * HOUR }), 'unchanged')
})

test('a draft, readiness at H1 and another toggle give one review', () => {
  const pull = (head: string, held: boolean, checkpoint?: Checkpoint): Wake =>
    ({ ...wake, period: undefined, sources: [{ name: 'pr-12', items: [item('head', head)] }], held, checkpoint })
  assert.equal(dueWindow(pull('h1', true)), 'held')
  const review = due(pull('h1', false))
  assert.equal(review.windowUtcMs, 0)
  assert.equal(dueWindow(pull('h1', true, review)), 'unchanged')
  assert.equal(dueWindow(pull('h1', false, review)), 'unchanged')
  // New work during a hold is not lost. It is due when the hold ends.
  assert.equal(dueWindow(pull('h2', true, review)), 'held')
  assert.notEqual(due(pull('h2', false, review)).evidence, review.evidence)
  assert.equal(dueWindow({ ...pull('h1', false), enabled: false }), 'ignored')
})

test('its own audit records are no new work', () => {
  const audit = item('comment-7', 'text', 'aiur-audit'), later = { checkpoint: first, nowMs: NINE + HOUR }
  const noted = [{ name: 'branch', items: [...branch.items, audit] }, provider]
  assert.equal(dueWindow({ ...wake, ...later, sources: noted }), 'unchanged')
  assert.equal(due({ ...later, sources: [{ name: 'branch', items: [...branch.items, { ...audit, by: 'creator' }] }, provider] }).windowUtcMs, NINE + HOUR)
  // With nothing saved yet, an empty source or audit alone starts nothing.
  assert.equal(dueWindow({ ...wake, sources: [{ name: 'branch', items: [audit] }, { name: 'provider', items: [] }] }), 'unchanged')
  // Removing the last item is a change.
  assert.notEqual(due({ ...later, sources: [branch, { name: 'provider', items: [] }] }).evidence, first.evidence)
})

test('the order of a read does not matter and an unclear read is a gap', () => {
  const two = [item('a', '1'), item('b', '2')], read = (items: typeof two) => ({ sources: [provider, { name: 'branch', items }] })
  assert.deepEqual(due(read(two)), due(read([two[1], two[0], two[1]])))
  assert.deepEqual(due({ sources: [provider, branch] }), first)
  for (const bad of [item('a', '9'), item('', '1'), item('c', ' '), item('c', '1', ''), item('c\ud800', '1')]) {
    assert.deepEqual(dueWindow({ ...wake, ...read([...two, bad]) }), { gap: ['branch'] }, JSON.stringify(bad))
  }
  // The writer does not matter for that, and neither does the order.
  const mixed = [item('a', '1', 'aiur-audit'), item('a', '2'), item('b', '1')]
  for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    assert.deepEqual(dueWindow({ ...wake, ...read(order.map(n => mixed[n])) }), { gap: ['branch'] }, order.join())
  }
  // One version from two writers is one item, and it counts.
  const shared = [item('a', '1', 'aiur-audit'), item('a', '1')]
  assert.deepEqual(due(read(shared)), due(read([shared[1], shared[0]])))
  assert.deepEqual(due(read(shared)), due(read([item('a', '1')])))
  assert.deepEqual(dueWindow({ ...wake, sources: [{ name: 'z', items: null }, { name: 'y', items: null }] }), { gap: ['y', 'z'] })
  // The same item in another source is other evidence.
  assert.notEqual(due({ sources: [{ name: 'x', items: two }, { name: 'y', items: [] }] }).evidence, due({ sources: [{ name: 'x', items: [] }, { name: 'y', items: two }] }).evidence)
})

test('a disabled rule or a broken input plans nothing', () => {
  for (const enabled of [false, 'true', 1, undefined]) assert.equal(dueWindow({ ...wake, enabled } as unknown as Wake), 'ignored')
  for (const more of [{ sources: [] }, { sources: [branch, branch] }, { sources: [{ name: ' ', items: [] }] }, { nowMs: NaN }, { nowMs: 1.5, period: undefined }, { period: 'yearly' }, { held: 'no' },
    { checkpoint: null }, { checkpoint: { evidence: 'x' } }, { checkpoint: { windowUtcMs: null, evidence: 'x' } },
    { checkpoint: { windowUtcMs: NaN, evidence: 'x' } }, { checkpoint: { windowUtcMs: 0, evidence: '' } }]) {
    assert.equal(dueWindow({ ...wake, ...more } as unknown as Wake), 'invalidInput', JSON.stringify(more))
  }
})

test('bounded: every history of up to six steps acts once for each change it could see', () => {
  // A wake saves its checkpoint only when it is due.
  const steps = ['hour', 'change', 'back', 'audit', 'gap', 'hold', 'wake'] as const
  const counts: Record<string, number> = {}
  let histories = 0
  function walk(path: readonly typeof steps[number][]) {
    if (path.at(-1) === 'wake') {
      histories++
      const acted: { hour: number, head: number }[] = []
      let hour = 0, head = 0, audits = 0, gap = false, held = false, checkpoint: Checkpoint | undefined
      for (const step of path) {
        if (step === 'hour') hour++
        else if (step === 'change') head++
        else if (step === 'back') head = 0
        else if (step === 'audit') audits++
        else if (step === 'gap') gap = !gap
        else if (step === 'hold') held = !held
        else {
          const items = [item('main', 'h' + head), ...Array.from({ length: audits }, (_, n) => item('note-' + n, 'x', 'aiur-audit'))]
          const result = dueWindow({ ...wake, nowMs: NINE + hour * HOUR + 7, sources: [{ name: 'branch', items: gap ? null : items }], checkpoint, held })
          // What must be true, from what happened so far.
          const last = acted.at(-1)
          const expected: string = gap ? 'gap' : last?.hour === hour ? 'notDue' : last?.head === head ? 'unchanged' : held ? 'held' : 'due'
          const got = typeof result === 'string' ? result : result.gap ? 'gap' : 'due'
          if (got !== expected) assert.fail(JSON.stringify([path, got, expected]))
          counts[got] = (counts[got] ?? 0) + 1
          if (typeof result === 'object' && !result.gap) {
            assert.equal(result.windowUtcMs, NINE + hour * HOUR)
            checkpoint = { windowUtcMs: result.windowUtcMs, evidence: result.evidence }
            acted.push({ hour, head })
          }
        }
      }
      assert.equal(new Set(acted.map(({ hour }) => hour)).size, acted.length)
    }
    if (path.length < 6) for (const step of steps) walk([...path, step])
  }
  walk([])
  // Every history that ends with a wake: 7^0 + 7^1 + ... + 7^5.
  assert.equal(histories, 19_608)
  assert.deepEqual(Object.keys(counts).sort(), ['due', 'gap', 'held', 'notDue', 'unchanged'])
})
