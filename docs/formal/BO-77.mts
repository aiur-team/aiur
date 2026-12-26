import assert from 'node:assert/strict'
import test from 'node:test'

// Component Tests. A model of its decisions, not a check of the shipped code.
export const contract = {
  owner: 'BO-77',
  scope: 'When saved evidence satisfies a required case, and what a missing, foreign, contested or simulated result can never do.',
  assumptions: [
    'The project authenticates who produced each observation and approves the producer and checker before the run.',
    'The project confirms the order of attempts. Arrival order means nothing.',
    'A reviewer chooses the required cases. This component never adds or removes one.',
  ],
  invariants: [
    'A case passes if and only if its latest confirmed attempt passed on the exact artifact, environment, kind of evidence, approved checker and approved producer.',
    'An unrelated observation changes no verdict.',
    'Each required case has exactly one verdict: passed, failed or unverified.',
    'Different content under one observation ID invalidates the whole report. So does an empty list of required cases.',
    'A missing package manager, host or positive control leaves its case unverified. It never passes it.',
    'Two clients match only when results and effects agree and each stays inside the allowed budget.',
  ],
  progress: 'One exact, ordered and passing observation is enough to move an unverified case to passed.',
  exclusions: [
    'Whether the chosen cases matter. A person judges that.',
    'Whether an approved checker is correct.',
    'Real installs, real clients and a real second host. This model cannot supply live evidence for them.',
    'The shipped assess compares no producer. Its caller must filter producers first (see the 25 December report).',
  ],
  tickets: {
    'V1-77-A': 'assess: exact matching in both directions, visible failures and gaps, and refusal of contradictions.',
    'V1-77-B': 'install: optional parts can go, a missing required service affects only its operation, and a missing manager is unverified.',
    'V1-77-C': 'compare: equal results and effects, an absolute budget and a positive control.',
    'V1-77-D': 'fleet: one grant for one scope, and only live evidence from every required host completes it.',
  },
} as const

export type Match = { digest: string, environment: string, kind: string, checker: string, producer: string }
export type Observation = Match & { id: string, order: number | null, result: 'pass' | 'fail' | 'skipped' }
export type Verdict = 'passed' | 'failed' | 'unverified'
const fields = ['digest', 'environment', 'kind', 'checker', 'producer'] as const

export function assess(required: readonly Match[], observations: readonly Observation[]): Verdict[] | 'invalid' {
  if (!required.length) return 'invalid'
  for (const a of observations) for (const b of observations) if (a.id === b.id && JSON.stringify(a) !== JSON.stringify(b)) return 'invalid'
  return required.map(wanted => {
    const rows = observations.filter((row, index) => fields.every(field => row[field] === wanted[field]) &&
      observations.findIndex(other => other.id === row.id) === index)
    if (!rows.length || (rows.length > 1 && rows.some(row => row.order === null))) return 'unverified'
    const latest = rows.filter(row => rows.every(other => (row.order ?? 0) >= (other.order ?? 0)))
    if (latest.length !== 1 || latest[0].result === 'skipped') return 'unverified'
    return latest[0].result === 'pass' ? 'passed' : 'failed'
  })
}

export type Install = { manager: boolean, outside: boolean, voice: boolean, service: boolean }
export function install({ manager, outside, voice, service }: Install) {
  if (!manager) return { status: 'unverified', speak: 'unverified', send: 'unverified' } as const
  // An import that only works inside the checkout breaks the package for everyone.
  if (!outside) return { status: 'failed', speak: 'failed', send: 'failed' } as const
  return { status: 'works', speak: voice ? 'works' : 'unavailable', send: service ? 'works' : 'unavailable' } as const
}

export type Trace = { result: string, writes: number, requests: number }
export function compare(a: Trace, b: Trace, budget: number, controlSeen: boolean): Verdict {
  if (a.result !== b.result || a.writes !== b.writes || a.requests !== b.requests) return 'failed'
  if (a.requests > budget) return 'failed'
  // Zero requests mean nothing if the counter would have missed one.
  return controlSeen ? 'passed' : 'unverified'
}

export type Host = { evidence: 'live' | 'simulated' | 'none', granted: boolean, legacy: boolean }
export function fleet(hosts: readonly Host[]): Verdict {
  if (hosts.some(host => host.legacy) || hosts.filter(host => host.granted).length > 1) return 'failed'
  return hosts.length > 0 && hosts.every(host => host.evidence === 'live') && hosts.some(host => host.granted) ? 'passed' : 'unverified'
}

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}
const exact: Match = { digest: 'new', environment: 'gateway-a', kind: 'live', checker: 'v2', producer: 'ci' }
const seen = (id: string, change: Partial<Observation> = {}): Observation => ({ ...exact, id, order: null, result: 'pass', ...change })

test('allowed: an exact pass counts, and an optional part can be left out', () => {
  assert.deepEqual(assess([exact], [seen('1')]), ['passed'])
  assert.deepEqual(install({ manager: true, outside: true, voice: false, service: true }), { status: 'works', speak: 'unavailable', send: 'works' })
  assert.equal(compare({ result: 'ok', writes: 1, requests: 0 }, { result: 'ok', writes: 1, requests: 0 }, 0, true), 'passed')
})

test('refused: old bytes, a fixture, a weaker checker or a contradiction prove nothing', () => {
  const local = { ...exact, environment: 'local', kind: 'fixture' }
  assert.deepEqual(assess([local, exact], [seen('1', local), seen('2', { digest: 'old' }), seen('3', { result: 'skipped' })]), ['passed', 'unverified'])
  assert.deepEqual(assess([exact], [seen('1', { checker: 'v1' })]), ['unverified'])
  assert.equal(assess([exact], [seen('1'), seen('1', { result: 'fail' })]), 'invalid')
  assert.equal(assess([], [seen('1')]), 'invalid')
  // Equal traces can still both be too expensive.
  assert.equal(compare({ result: 'ok', writes: 0, requests: 3 }, { result: 'ok', writes: 0, requests: 3 }, 0, true), 'failed')
})

test('recovery: a confirmed rerun replaces a failure, whichever arrives first', () => {
  const rerun = [seen('1', { order: 1, result: 'fail' }), seen('2', { order: 2 })]
  assert.deepEqual([assess([exact], rerun), assess([exact], rerun.toReversed())], [['passed'], ['passed']])
  assert.deepEqual(assess([exact], rerun.map(row => ({ ...row, order: null }))), ['unverified'])
  const host = { evidence: 'live', granted: false, legacy: false } as const
  assert.equal(fleet([{ ...host, granted: true }, { ...host, evidence: 'none' }]), 'unverified')
  assert.equal(fleet([{ ...host, granted: true }, host]), 'passed')
})

// Two observations that match in any set of fields, with any result and order,
// under the same or another ID.
function checkEvidence(decide: typeof assess) {
  const rows = [...choices([false, true], fields.length)].flatMap(same => (['pass', 'fail', 'skipped'] as const).flatMap(result => [null, 1, 2].map(order =>
    ({ ...Object.fromEntries(fields.map((field, index) => [field, same[index] ? exact[field] : 'other'])), result, order, same: same.every(Boolean) }))))
  let cases = 0
  for (const first of rows) for (const second of rows) for (const id of ['1', '2']) {
    const list = [{ ...first, id: '1' }, { ...second, id }] as unknown as Observation[], verdict = decide([exact], list)
    const repeat = id === '1', equal = first === second
    if (repeat && !equal) assert.equal(verdict, 'invalid')
    else {
      const matching = (repeat ? [first] : [first, second]).filter(row => row.same)
      const [a, b] = matching
      // Written as a table of what a reader would accept.
      const deciding = !a ? null : !b ? a : a.order === null || b.order === null || a.order === b.order ? null : a.order > b.order ? a : b
      const expected = !deciding || deciding.result === 'skipped' ? 'unverified' : deciding.result === 'pass' ? 'passed' : 'failed'
      assert.deepEqual(verdict, [expected])
      assert.deepEqual(decide([exact], list.toReversed()), [expected])
    }
    cases++
  }
  return cases
}

test('exhaustive: all 165,888 pairs of observations', () => {
  // 32 sets of matching fields, 3 results, 3 orders. Every pair, with one ID or two.
  assert.equal(checkEvidence(assess), (32 * 3 * 3) ** 2 * 2)
})

function checkInstalls(decide: typeof install) {
  let cases = 0
  for (const [manager, outside, voice, service] of choices([false, true], 4)) {
    const result = decide({ manager, outside, voice, service })
    if (!manager) assert.deepEqual(Object.values(result), Array(3).fill('unverified'))
    else {
      assert.equal(result.status, outside ? 'works' : 'failed')
      // Each missing part can be seen only in its own operation.
      const withVoice = decide({ manager, outside, voice: true, service }), withService = decide({ manager, outside, voice, service: true })
      assert.deepEqual([withVoice.status, withVoice.send], [result.status, result.send])
      assert.deepEqual([withService.status, withService.speak], [result.status, result.speak])
      if (outside) assert.deepEqual([result.speak === 'works', result.send === 'works'], [voice, service])
    }
    cases++
  }
  return cases
}

function checkTraces(decide: typeof compare) {
  const traces = ['ok', 'no'].flatMap(result => [0, 1].flatMap(writes => [0, 1, 2].map(requests => ({ result, writes, requests }))))
  let cases = 0
  for (const a of traces) for (const b of traces) for (const budget of [0, 1, 2]) for (const control of [false, true]) {
    const verdict = decide(a, b, budget, control)
    assert.equal(verdict, decide(b, a, budget, control))
    assert.equal(verdict === 'passed', JSON.stringify(a) === JSON.stringify(b) && a.requests <= budget && control)
    // A missing control hides nothing that was seen to differ or overspend.
    assert.equal(verdict === 'failed', decide(a, b, budget, !control) === 'failed')
    cases++
  }
  return cases
}

function checkFleets(decide: typeof fleet) {
  const hosts = (['live', 'simulated', 'none'] as const).flatMap(evidence => [false, true].flatMap(granted => [false, true].map(legacy => ({ evidence, granted, legacy }))))
  let cases = 0
  for (const length of [0, 1, 2, 3]) for (const group of choices(hosts, length)) {
    const verdict = decide(group), grants = group.filter(host => host.granted).length
    if (grants > 1 || group.some(host => host.legacy)) assert.equal(verdict, 'failed')
    else if (group.some(host => host.evidence !== 'live')) assert.equal(verdict, 'unverified')
    else assert.equal(verdict, grants === 1 ? 'passed' : 'unverified')
    cases++
  }
  return cases
}

test('exhaustive: 16 installs, 864 client pairs and 1,885 fleets of up to three hosts', () => {
  assert.deepEqual([checkInstalls(install), checkTraces(compare), checkFleets(fleet)], [2 ** 4, 12 * 12 * 3 * 2, 1 + 12 + 144 + 1728])
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // Dropping any one field from the match lets other evidence pass.
  for (const field of fields) {
    caught(() => checkEvidence((required, rows) => assess(required, rows.map(row => ({ ...row, [field]: exact[field] })))))
  }
  // Taking the last arrival as the latest attempt.
  caught(() => checkEvidence((required, rows) => assess(required, rows.map((row, index) => ({ ...row, order: index })))))
  // Passing a missing manager, equal but costly clients, or a simulated host.
  caught(() => checkInstalls(input => install({ ...input, manager: true })))
  caught(() => checkTraces((a, b, _budget, control) => compare(a, b, Infinity, control)))
  caught(() => checkFleets(hosts => fleet(hosts.map(host => ({ ...host, evidence: host.evidence === 'none' ? 'none' : 'live' })))))
})
