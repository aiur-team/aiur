import assert from 'node:assert/strict'
import test from 'node:test'

// Release Manager. A model of its decisions, not a check of shipped code.
// Sources: components/BO-57.md, reviews V1-57-A to V1-57-C, the V1-57-B row of
// methods.json, and the joint check handoff on V1-57-A.
// Domains: 864 combinations of saved evidence; 5,184 joint checks of two
// required hosts; 12,500 five-event histories of one host while it is being
// checked; 235,298 histories of six steps from two starts, where records can be
// missing, operators are replaced, and older tools left records behind.
export const contract = {
  owner: 'BO-57',
  scope: 'What proves that one approved host runs the intended build, and what an operator may do after losing a reply.',
  assumptions: [
    'The controller history is shared, survives the machine that started a rollout, and says whether it is complete.',
    'An operator writes the intent, with its key, to a shared store before asking for a rollout or a rollback.',
    'Every change of the serving build or its exposure gets a new revision number, even if it is undone later.',
    'The probe reaches the intended host and route, and says which kind of session ran it.',
  ],
  invariants: [
    'Verified means the expected build served only its approved exposure, without any change, from the first look to the last, and an ordinary session used it in between.',
    'A deployment record, a healthy status or a matching digest alone verifies nothing.',
    'A joint check needs every required host once, all used by the same probe. A second report of one host never stands in for another.',
    'One operation key starts at most one rollout, whoever asks and whatever they remember. An intent or a record is enough to stop a second.',
    'A rollback has its own key and grant, and needs a complete history with one matching record that is still the newest.',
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
    'V1-57-A': 'judge, watch and joint: record, digest, exposure and probe are all required, for each required host of a joint check.',
    'V1-57-B': 'operate: a lost reply is looked up by host and key in shared records, also by a new operator, and never answered with a second rollout.',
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
export type HostCheck = { host: string, probe: string, evidence: Evidence }
export function joint(required: readonly string[], checks: readonly HostCheck[]) {
  const wanted = new Set(required), mine = checks.filter(check => wanted.has(check.host))
  return mine.length === wanted.size && new Set(mine.map(check => check.host)).size === wanted.size
    && new Set(mine.map(check => check.probe)).size === 1 && mine.every(check => judge(check.evidence) === 'verified') ? 'verified' : 'held'
}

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

// Only what every operator can read. Nothing here depends on one machine.
export type Shared = { rollout: boolean, rollback: boolean, complete: boolean, history: readonly ('ours' | 'other' | 'undo')[] }
export type Move = 'roll out' | 'roll out, never arrived' | 'undo' | 'undo, never arrived' | 'undo without grant' | 'other rollout' | 'history cut or restored'
export const rules = {
  mayRollOut: (shared: Shared) => shared.complete && !shared.rollout && !shared.history.includes('ours'),
  mayUndo: (shared: Shared, grant: boolean) => grant && shared.complete && !shared.rollback &&
    shared.history.filter(record => record === 'ours').length === 1 && shared.history.at(-1) === 'ours',
}
export function operate(shared: Shared, move: Move, { mayRollOut, mayUndo } = rules): Shared {
  if (move === 'history cut or restored') return { ...shared, complete: !shared.complete }
  if (move === 'other rollout') return { ...shared, history: [...shared.history, 'other'] }
  const undo = move.startsWith('undo')
  if (undo ? !mayUndo(shared, move !== 'undo without grant') : !mayRollOut(shared)) return shared
  // The intent is saved first, so it is there even if the request got lost.
  const history = move.endsWith('never arrived') ? shared.history : [...shared.history, undo ? 'undo' as const : 'ours' as const]
  return { ...shared, history, ...(undo ? { rollback: true } : { rollout: true }) }
}

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}
const good: Evidence = { operation: 'rollout', matches: 1, newest: true, digest: 'expected', exposure: true, steady: true, probe: 'passed', ordinary: true }
const idle: Shared = { rollout: false, rollback: false, complete: true, history: [] }
const check = (host: string, change: Partial<Evidence> = {}, probe = 'p1'): HostCheck => ({ host, probe, evidence: { ...good, ...change } })

test('allowed: the approved host serves the new build and an ordinary session uses it', () => {
  assert.equal(judge(good), 'verified')
  assert.equal(joint(['A', 'B'], [check('A'), check('B')]), 'verified')
})

test('refused: a record without a probe, a wrong route, and a build that changed and came back', () => {
  assert.equal(judge({ ...good, probe: 'none' }), 'held')
  assert.equal(judge({ ...good, exposure: false }), 'held')
  assert.equal(joint(['A', 'B'], [check('A'), check('B', { digest: 'prior' })]), 'held')
  // Two reports of A say nothing about B, and two probes are not one joint check.
  assert.equal(joint(['A', 'B'], [check('A'), check('A')]), 'held')
  assert.equal(joint(['A', 'B'], [check('A'), check('B', {}, 'p2')]), 'held')
  const { evidence } = watch({ digest: 'expected', approved: true, revision: 1 }, ['probe', 'serve prior', 'serve expected'])
  assert.deepEqual([evidence.digest, evidence.probe, joint(['A', 'B'], [check('A'), check('B', evidence)])], ['expected', 'passed', 'held'])
})

test('recovery: a lost reply is found by its key, and a failed restore stays unresolved', () => {
  // The reply is lost and the operator's machine is gone. A new one sees the record.
  const lost = operate(idle, 'roll out')
  assert.deepEqual([operate(lost, 'roll out'), operate(lost, 'undo').history], [lost, ['ours', 'undo']])
  // Or it sees only the intent, because the request never arrived. Both stop a second rollout.
  const silent = operate(idle, 'roll out, never arrived')
  assert.deepEqual([silent.history, operate(silent, 'roll out')], [[], silent])
  // An older tool left a record without an intent. That stops it as well.
  assert.deepEqual(operate({ ...idle, history: ['ours'] }, 'roll out').history, ['ours'])
  // Two matching records name no single deployment to undo.
  assert.deepEqual(operate({ ...idle, history: ['ours', 'ours'] }, 'undo').history, ['ours', 'ours'])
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

function checkJoint(rule: typeof joint) {
  const states: Partial<Evidence>[] = [{}, { digest: 'prior' }, { probe: 'none' }]
  const reports = ['A', 'B', 'C'].flatMap(host => ['p1', 'p2'].flatMap(probe => states.map(change => check(host, change, probe))))
  let cases = 0
  // Any two reports, alone or with a good third one from A, B, or a host nobody asked for.
  for (const [first, second] of choices(reports, 2)) for (const extra of [null, 'A', 'B', 'C']) for (const required of [['A', 'B'], ['A'], [], ['B', 'A']]) {
    const checks = [first, second, ...extra ? [check(extra)] : []]
    // Name the one good report each required host must have.
    const only = required.map(host => checks.filter(item => item.host === host)), clean = only.every(list => list.length === 1 && Object.entries(list[0].evidence).every(([key, value]) => good[key as keyof Evidence] === value))
    const expected = required.length > 0 && clean && only.every(list => list[0].probe === only[0][0].probe)
    assert.equal(rule(required, checks), expected ? 'verified' : 'held')
    cases++
  }
  return cases
}

function checkOperators(change: typeof rules) {
  const moves: Move[] = ['roll out', 'roll out, never arrived', 'undo', 'undo, never arrived', 'undo without grant', 'other rollout', 'history cut or restored']
  // Fresh, or with a record that an older tool wrote without an intent.
  const starts: Shared[] = [idle, { ...idle, history: ['ours'] }]
  let histories = 0
  for (const start of starts) for (const history of choices(moves, 6)) {
    let shared = start, rollouts = start.history.length, rollbacks = 0, visible = true, latest = start.history.length ? 'ours' : ''
    for (const move of history) {
      const undo = move.startsWith('undo')
      if (move === 'history cut or restored') visible = !visible
      else if (move === 'other rollout') latest = 'other'
      else if (undo ? change.mayUndo(shared, move !== 'undo without grant') : change.mayRollOut(shared)) {
        // Count every request, because a lost one may still have worked.
        if (undo) {
          assert.ok(move !== 'undo without grant', 'undone without a grant')
          assert.equal(latest, 'ours', 'undone after being overtaken')
          assert.equal(++rollbacks, 1, 'undone twice')
        } else assert.equal(++rollouts, 1, 'rolled out twice')
        assert.ok(visible, 'acted on an incomplete history')
        if (!move.endsWith('never arrived')) latest = undo ? 'undo' : 'ours'
      }
      shared = operate(shared, move, change)
    }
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

test('exhaustive: all 5,184 joint checks and 235,298 six-step operator histories', () => {
  assert.equal(checkJoint(joint), 18 ** 2 * 4 * 4)
  assert.equal(checkOperators(rules), 2 * 7 ** 6)
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // Trusting the deployment record, and trusting an administrator's own look.
  caught(() => checkEvidence(evidence => judge({ ...evidence, probe: 'passed' })))
  caught(() => checkEvidence(evidence => judge({ ...evidence, ordinary: true })))
  // Comparing only the first and last build and routes.
  caught(() => checkWatches((before, after) => before.digest === after.digest && before.approved === after.approved))
  // Two reports of one host for two hosts, and two probes for one joint check.
  caught(() => checkJoint((required, checks) => checks.length > 0 && required.length > 0 && checks.every(item => judge(item.evidence) === 'verified') ? 'verified' : 'held'))
  caught(() => checkJoint((required, checks) => joint(required, checks.map(item => ({ ...item, probe: 'p1' })))))
  // The unchanged rules pass in the same wrapper.
  assert.equal(checkOperators({ ...rules }), 2 * 7 ** 6)
  const weaker: [Partial<typeof rules>, RegExp][] = [
    // Rolling out again because no record is found, or because no intent is.
    [{ mayRollOut: shared => rules.mayRollOut({ ...shared, rollout: false }) }, /rolled out twice/],
    [{ mayRollOut: shared => rules.mayRollOut({ ...shared, history: [] }) }, /rolled out twice/],
    // Acting on a history that is known to be incomplete.
    [{ mayRollOut: shared => rules.mayRollOut({ ...shared, complete: true }) }, /incomplete history/],
    [{ mayUndo: (shared, grant) => rules.mayUndo({ ...shared, complete: true }, grant) }, /incomplete history/],
    // Undoing without a grant, after being overtaken, or again after a lost reply.
    [{ mayUndo: shared => rules.mayUndo(shared, true) }, /without a grant/],
    [{ mayUndo: (shared, grant) => rules.mayUndo({ ...shared, history: shared.history.filter(record => record !== 'other') }, grant) }, /being overtaken/],
    [{ mayUndo: (shared, grant) => rules.mayUndo({ ...shared, rollback: false }, grant) }, /undone twice/],
  ]
  for (const [change, reason] of weaker) assert.throws(() => checkOperators({ ...rules, ...change }), { name: 'AssertionError', message: reason })
})
