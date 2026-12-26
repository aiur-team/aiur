import assert from 'node:assert/strict'
import test from 'node:test'

// Release Manager. A model of its decisions, not a check of shipped code.
// Sources: components/BO-57.md, reviews V1-57-A to V1-57-C, the V1-57-B row of
// methods.json, and the joint check handoff on V1-57-A.
// Domains: every combination of saved evidence; every five-event history of one
// host while it is being checked; every six-event history of one operator who
// can lose a reply, be overtaken, and ask for a rollback.
export const contract = {
  owner: 'BO-57',
  scope: 'What proves that one approved host runs the intended build, and what an operator may do after losing a reply.',
  assumptions: [
    'The controller history is shared, complete and survives the machine that started a rollout.',
    'Every change of the serving build or its exposure gets a new revision number, even if it is undone later.',
    'The probe reaches the intended host and route, and says which kind of session ran it.',
  ],
  invariants: [
    'Verified means the expected build served only its approved exposure, without any change, from the first look to the last, and an ordinary session used it in between.',
    'A deployment record, a healthy status or a matching digest alone verifies nothing.',
    'One operation key starts at most one rollout, even when no record of it can be found.',
    'A rollback needs its own grant and one matching record that is still the newest on that host.',
    'A rollback is reported as recovery only after the prior build passed the same check.',
  ],
  progress: 'With one matching record, a stable approved host and one passing ordinary probe, the next check is verified.',
  exclusions: [
    'Who may try a build, and whether the probe is a meaningful task. A person judges both.',
    'Publishing or promoting an artifact (BO-43), and choosing an authorized host (BO-38).',
    'A real controller, real traffic and a real probe. This model cannot supply live evidence for them.',
    'A key whose rollout never arrived stays on hold. Someone with authority has to settle it.',
  ],
  tickets: {
    'V1-57-A': 'judge and watch: record, digest, exposure and probe are all required, for each host of a joint check.',
    'V1-57-B': 'operate: a lost reply is looked up by host and key, and never answered with a second rollout.',
    'V1-57-C': 'judge a rollback: recovery needs the prior build to pass. If it does not, the state is unresolved.',
  },
} as const

export type Evidence = {
  operation: 'rollout' | 'rollback'
  matches: number // records with this host and operation key
  newest: boolean // the matching record is the latest one on this host
  digest: 'expected' | 'prior' | 'other'
  exposure: boolean // exactly the approved routes
  steady: boolean // no new revision between the first look and the last
  probe: 'passed' | 'failed' | 'none'
  ordinary: boolean // an independent session with ordinary rights
}
export type Verdict = 'verified' | 'rollback_verified' | 'held' | 'unresolved'

export function judge(evidence: Evidence): Verdict {
  const { operation, matches, newest, digest, exposure, steady, probe, ordinary } = evidence
  if (matches !== 1 || !newest || !exposure || !steady || probe === 'none' || !ordinary) return 'held'
  if (probe === 'passed' && digest === (operation === 'rollout' ? 'expected' : 'prior')) return operation === 'rollout' ? 'verified' : 'rollback_verified'
  return operation === 'rollout' ? 'held' : 'unresolved'
}
// Every host of a joint check has to pass on its own.
export const joint = (hosts: readonly Evidence[]) => hosts.length > 0 && hosts.every(host => judge(host) === 'verified') ? 'verified' : 'held'

// What a checker can see of a host: a look before, a probe, and a look after.
export type Host = { digest: 'expected' | 'prior', approved: boolean, revision: number }
export type Change = 'serve expected' | 'serve prior' | 'widen' | 'narrow' | 'probe'
export function watch(first: Host, changes: readonly Change[], look: (before: Host, after: Host) => boolean = (before, after) => before.revision === after.revision) {
  const moments = [first]
  let probe = 'none' as Evidence['probe']
  for (const change of changes) {
    const now = moments.at(-1)!
    // The task works on the expected build only.
    if (change === 'probe') probe = now.digest === 'expected' && probe !== 'failed' ? 'passed' : 'failed'
    else if (change === 'serve expected' || change === 'serve prior') moments.push({ ...now, digest: change === 'serve prior' ? 'prior' : 'expected', revision: now.revision + 1 })
    else moments.push({ ...now, approved: change === 'narrow', revision: now.revision + 1 })
  }
  const last = moments.at(-1)!
  return { moments, evidence: { operation: 'rollout', matches: 1, newest: true, digest: last.digest, exposure: first.approved && last.approved,
    steady: look(first, last), probe, ordinary: true } satisfies Evidence as Evidence }
}

export type Operator = { sent: boolean, history: readonly ('ours' | 'other' | 'undo')[] }
export type Move = 'roll out' | 'roll out, reply lost' | 'roll out, never arrived' | 'other rollout' | 'undo' | 'undo without grant'
export function operate(state: Operator, move: Move): Operator {
  if (move === 'other rollout') return { ...state, history: [...state.history, 'other'] }
  if (move === 'undo' || move === 'undo without grant') {
    // Once overtaken or undone, our record is no longer the newest.
    return move === 'undo' && state.history.at(-1) === 'ours' ? { ...state, history: [...state.history, 'undo'] } : state
  }
  // After one attempt, look in the history. An empty answer is not permission.
  if (state.sent) return state
  return { ...state, sent: true, history: move === 'roll out, never arrived' ? state.history : [...state.history, 'ours'] }
}

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}
const good: Evidence = { operation: 'rollout', matches: 1, newest: true, digest: 'expected', exposure: true, steady: true, probe: 'passed', ordinary: true }
const idle: Operator = { sent: false, history: [] }

test('allowed: the approved host serves the new build and an ordinary session uses it', () => {
  assert.equal(judge(good), 'verified')
  assert.equal(joint([good, good]), 'verified')
})

test('refused: a record without a probe, a wrong route, and a build that changed and came back', () => {
  assert.equal(judge({ ...good, probe: 'none' }), 'held')
  assert.equal(judge({ ...good, exposure: false }), 'held')
  assert.equal(joint([good, { ...good, digest: 'prior' }]), 'held')
  assert.equal(joint([]), 'held')
  const { evidence } = watch({ digest: 'expected', approved: true, revision: 1 }, ['probe', 'serve prior', 'serve expected'])
  assert.deepEqual([evidence.digest, evidence.probe, joint([good, evidence])], ['expected', 'passed', 'held'])
})

test('recovery: a lost reply is found by its key, and a failed restore stays unresolved', () => {
  const lost = operate(idle, 'roll out, reply lost')
  assert.deepEqual([operate(lost, 'roll out').history, operate(lost, 'undo').history], [['ours'], ['ours', 'undo']])
  // Someone else has rolled out since, so the old record no longer allows an undo.
  assert.deepEqual(operate(operate(lost, 'other rollout'), 'undo').history, ['ours', 'other'])
  const restored: Evidence = { ...good, operation: 'rollback', digest: 'prior' }
  assert.deepEqual([judge(restored), judge({ ...restored, probe: 'failed' }), judge({ ...restored, digest: 'expected' })], ['rollback_verified', 'unresolved', 'unresolved'])
})

function checkEvidence(decide: typeof judge) {
  let cases = 0
  const flags = [false, true]
  for (const operation of ['rollout', 'rollback'] as const) for (const matches of [0, 1, 2]) for (const digest of ['expected', 'prior', 'other'] as const)
    for (const probe of ['passed', 'failed', 'none'] as const) for (const [newest, exposure, steady, ordinary] of choices(flags, 4)) {
      const evidence = { operation, matches, newest, digest, exposure, steady, probe, ordinary }, verdict = decide(evidence)
      // Count what is missing. Only a case with nothing missing is a success.
      const doubts = [matches !== 1, !newest, !exposure, !steady, !ordinary, probe !== 'passed', digest !== (operation === 'rollout' ? 'expected' : 'prior')].filter(Boolean).length
      assert.equal(verdict === (operation === 'rollout' ? 'verified' : 'rollback_verified'), doubts === 0)
      assert.ok(verdict !== (operation === 'rollout' ? 'rollback_verified' : 'verified'))
      // Unresolved is a finding about a finished restore, never about missing evidence.
      if (verdict === 'unresolved') assert.ok(operation === 'rollback' && matches === 1 && newest && exposure && steady && ordinary && probe !== 'none')
      cases++
    }
  return cases
}

function checkWatches(look?: (before: Host, after: Host) => boolean) {
  let histories = 0, verified = 0
  for (const digest of ['expected', 'prior'] as const) for (const approved of [false, true])
    for (const changes of choices<Change>(['serve expected', 'serve prior', 'widen', 'narrow', 'probe'], 5)) {
      const { moments, evidence } = watch({ digest, approved, revision: 1 }, changes, look), verdict = judge(evidence)
      // Look at every moment, which the checker cannot do.
      const always = moments.every(moment => moment.digest === 'expected' && moment.approved)
      if (verdict === 'verified') { assert.ok(always && changes.includes('probe'), changes.join()); verified++ }
      if (always && moments.length === 1 && changes.includes('probe')) assert.equal(verdict, 'verified')
      histories++
    }
  return { histories, verified }
}

function checkOperators(decide: typeof operate) {
  const moves: Move[] = ['roll out', 'roll out, reply lost', 'roll out, never arrived', 'other rollout', 'undo', 'undo without grant']
  let histories = 0
  for (const history of choices(moves, 6)) {
    let state = idle
    const real: string[] = []
    for (const [at, move] of history.entries()) {
      const before = state
      state = decide(state, move)
      const added = state.history.slice(before.history.length)
      assert.deepEqual(state.history.slice(0, before.history.length), before.history)
      if (added.includes('undo')) assert.ok(move === 'undo' && real.at(-1) === 'ours', history.join())
      if (added.includes('ours')) assert.ok(!history.slice(0, at).some(earlier => earlier.startsWith('roll out')), history.join())
      real.push(...added)
    }
    assert.ok(real.filter(record => record === 'ours').length <= 1 && real.filter(record => record === 'undo').length <= 1)
    histories++
  }
  return histories
}

test('exhaustive: all 864 combinations of evidence', () => {
  assert.equal(checkEvidence(judge), 2 * 3 * 3 * 3 * 2 ** 4)
})

test('exhaustive: all 12,500 histories of a host during a check', () => {
  // Exactly one can be verified: five probes on a steady, approved, expected host.
  assert.deepEqual(checkWatches(), { histories: 2 * 2 * 5 ** 5, verified: 1 })
})

test('exhaustive: all 46,656 six-step operator histories', () => {
  assert.equal(checkOperators(operate), 6 ** 6)
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // Trusting the deployment record, and trusting an administrator's own look.
  caught(() => checkEvidence(evidence => judge({ ...evidence, probe: 'passed' })))
  caught(() => checkEvidence(evidence => judge({ ...evidence, ordinary: true })))
  // Comparing only the first and last build and routes.
  caught(() => checkWatches((before, after) => before.digest === after.digest && before.approved === after.approved))
  // Rolling out again when no record is found, and undoing after being overtaken.
  caught(() => checkOperators((state, move) => operate({ ...state, sent: state.history.includes('ours') }, move)))
  caught(() => checkOperators((state, move) => move === 'undo' && state.history.includes('ours')
    ? { ...state, history: [...state.history, 'undo'] } : operate(state, move)))
})
