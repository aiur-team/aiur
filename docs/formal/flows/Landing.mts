/**
 * One protected PR through review, a queue and one main-branch failure episode.
 * Read from docs/research/2026-12-15-aiur-v1-component-review/implementation/
 *   integration/VERIFICATION.md#match-the-approved-check   Verify → BO-77 → BO-10
 *   launch/REVIEW-CYCLE.md#review-and-merge-authority      BO-14 → BO-11
 *   integration/LANDING.md#before-a-delayed-retry          BO-34 → BO-19
 *   integration/QUEUE-PROVIDERS.md#confirm-every-member    BO-11 → BO-09
 *   launch/POST-MERGE.md#repair-a-red-build                BO-06 → BO-34 → BO-35 → BO-18
 * Also docs/spec/verify.md and SECURITY.md. No implementation imports or live effects.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

export const contract = {
  scope: 'One internal PR with independent cross-model review and three required checks. One protected target.',
  owners: {
    'V1-77-A': 'Assess each required case against its approved plan and subject.',
    'V1-10-A': 'Join required evidence to the exact revision and scope.',
    'V1-10-C': 'Order authenticated attempts before matching the approved checker.',
    'V1-48-A': 'Show only the permitted summary within the current viewer and generation.',
    'V1-14-A': 'Apply trusted review rules independently of writer or model preferences.',
    'V1-11-A': 'Admit only a covered candidate under current grants.',
    'V1-11-B': 'Keep one request and require host enforcement through completion.',
    'V1-11-C': 'Check association, ancestry and tested tree before confirming landing.',
    'V1-09-C': 'Require a current ticket generation and readback before reporting delivery.',
    'V1-06-A': 'Resolve required checks on the actual target separately from PR evidence.',
    'V1-34-B': 'Confirm an infrastructure recovery or regression against the matching control.',
    'V1-19-B': 'Debit the authorized retry together with its durable intent.',
    'V1-35-A': 'Retain one failure episode even when the target tip advances.',
    'V1-35-B': 'Require current recovery evidence for this episode.',
    'V1-18-A': 'Offer the linked correction to ordinary admission without opening another PR directly.',
  },
  assumptions: [
    'Trusted readers authenticate each job, its immutable evidence reference, identity and attempt order. They reject conflicting terminal reports and identify incomplete pages.',
    'BO-10 retains a checkpoint per pin. Readers supply it to both the decision and the public projection, including after restart.',
    'One protected path with one writer serializes each effect with durable intent and current authority.',
    'The same pinned tree reaches validation. Each job has one expected producer and at most two distinct attempts.',
    'Pin, grant and viewer identities stand for their complete immutable bindings. A native approval is independent.',
    'BO-14 adjudicates findings. BO-34 confirms causes. Repair admission includes claims, holds and limits.',
  ],
  invariants: [
    'An older passing attempt cannot authorize a newer revision, a narrower rerun or an unverified case.',
    'No merge request on evidence alone. Only exact target ancestry and association confirm a member.',
    'Uncertainty cannot spend another retry, duplicate a repair or turn a landing into a release.',
  ],
  progress: 'With stable inputs, complete receipts and fair reconciliation, a permitted request can reach confirmed landing. Persistent gaps wait.',
  exclusions: [
    'No proof of provider atomicity, transport delivery, approval authenticity or real deployment.',
    'Other review policies, composition of multiple PRs, unrelated incidents and new episodes use their own owners.',
  ],
} as const

// A revision includes the complete diff, writers, protected target rules and pinned inputs.
// A checkRef resolves to the approved claim, subject, producer, harness, tool and bounds.
type Pin = Readonly<{ repo: string, pr: number, ticket: number, generation: number,
  target: string, base: string, head: string,
  tree: string, policy: string, inputs: string }>
type Job = 'formal' | 'consumer' | 'ci'
type Run = Readonly<{ job: Job, pin: Pin, producer: 'trusted' | 'other', attempt: 'A' | 'B',
  order: 1 | 2 | 'unknown', evidence: string,
  kind: 'bounded' | 'model' | 'fixture', checkRef: 'approved' | 'weaker',
  result: 'pass' | 'fail' | 'cancelled' | 'pending', complete: boolean, witness: boolean, challenged: boolean,
  retryOf?: Pin }>
type Mode = 'human' | 'after_approval' | 'automatic'
type Snapshot = Readonly<{
  pin: Pin, runs: readonly Run[], pages: boolean, origin: 'internal' | 'outside' | 'unknown',
  review: Pin, independentFamily: boolean, bindingObjection: boolean, nativeApproval?: Pin,
  actor: 'human' | 'agent' | 'writer' | 'delegate', mode: Mode, authorsAllowed: boolean,
  requiresHuman: boolean, grant: boolean, enforceThroughWrite: boolean, openAndReady: boolean,
  targetHealth: 'green' | 'red' | 'unknown', held: boolean,
}>
function matches(a: Pin, b: Pin) {
  return a.repo === b.repo && a.pr === b.pr && a.ticket === b.ticket && a.generation === b.generation &&
    a.target === b.target && a.base === b.base &&
    a.head === b.head && a.tree === b.tree && a.policy === b.policy && a.inputs === b.inputs
}
function sameCheck(pin: Pin, r: Run, job: Job) {
  return r.job === job && r.producer === 'trusted' && r.pin.repo === pin.repo &&
    r.pin.pr === pin.pr && r.pin.head === pin.head
}
function sameCase(pin: Pin, r: Run) {
  return matches(pin, r.pin) && r.checkRef === 'approved' && r.kind === (r.job === 'formal' ? 'bounded' : 'fixture')
}
function latest(s: Snapshot, job: Job, seen: Checkpoint): Run | undefined {
  if (!s.pages || !matches(seen.pin, s.pin)) return
  const rows = s.runs.filter(r => sameCheck(s.pin, r, job))
  if (!rows.length || rows.some(r => r.order === 'unknown') ||
      new Set(rows.map(r => r.attempt)).size !== rows.length) return
  const last = rows.some(r => r.order === 2) ? 2 : 1
  if (last === 1 && seen.second.includes(job)) return
  if (seen.unresolved?.some(u => u.job === job && !rows.some(r => r.attempt === u.attempt))) return
  const newest = rows.filter(r => r.order === last)
  if (newest.length !== 1) return
  const r = newest[0]
  if (!sameCase(s.pin, r) || !r.evidence.trim()) return
  // BO-77 keeps prior failures. A later attempt must have its own evidence.
  if (r.result === 'pass' && (rows.some(f => sameCase(s.pin, f) && f.result === 'fail' && f.evidence === r.evidence) ||
      seen.failures?.some(f => f.job === job && f.evidence === r.evidence))) return
  return r.complete || r.result === 'fail' ? r : undefined
}

function formalResult(s: Snapshot, seen: Checkpoint) {
  const r = latest(s, 'formal', seen)
  if (r?.result === 'fail') return 'failed'
  return r?.result === 'pass' && r.witness && r.challenged ? 'passed' : 'unverified'
}

// The approved display labels are separate from native logs and counterexamples.
// BO-48 retires all prior readers even if the same viewer later regains access.
type View = Readonly<{ audience: string, generation: number, pin: Pin }>
export function project(s: Snapshot, requested: View, live: View | undefined, seen: Checkpoint) {
  if (!live || requested.audience !== live.audience || requested.generation !== live.generation ||
      !matches(requested.pin, live.pin) || !matches(live.pin, s.pin)) return undefined
  return { kind: 'bounded', status: formalResult(s, seen) } as const
}

export function decide(s: Snapshot, seen: Checkpoint): 'ready' | 'hold' {
  // BO-77 checks distinct required cases. A model or a diagram cannot replace a consumer.
  if (formalResult(s, seen) !== 'passed' ||
      latest(s, 'consumer', seen)?.result !== 'pass' || latest(s, 'ci', seen)?.result !== 'pass') return 'hold'

  // BO-14 evaluates independent review, BO-11 checks current permission at the effect.
  if (s.origin !== 'internal' || !s.openAndReady || !matches(s.pin, s.review) ||
      !s.independentFamily || s.bindingObjection || s.targetHealth !== 'green' || s.held ||
      !s.grant || !s.enforceThroughWrite) return 'hold'
  if (s.mode === 'human' && s.actor !== 'human') return 'hold'
  if ((s.actor === 'writer' || s.actor === 'delegate') && !s.authorsAllowed) return 'hold'
  if ((s.mode !== 'automatic' || s.requiresHuman) &&
      (!s.nativeApproval || !matches(s.pin, s.nativeApproval))) return 'hold'
  return 'ready'
}

// BO-10 remembers each authenticated rerun before comparing plan or outcome.
// Even a partial read can disprove freshness. It can never establish a pass.
// Each queued action carries those minimum attempts, including blocked actions.
const jobs = ['formal', 'consumer', 'ci'] as const
type Checkpoint = { pin: Pin, second: readonly Job[], unresolved?: readonly Pick<Run, 'job' | 'attempt'>[],
  failures?: readonly Pick<Run, 'job' | 'evidence'>[] }
type Queue =
  | (Checkpoint & { stage: 'open', retry?: Pin })
  | (Checkpoint & { stage: 'requested' | 'queued' | 'writing' })
  | { stage: 'landed', pin: Pin, commit: string }
type Action =
  | { op: 'retry', intended: Pin, live: Snapshot, recoveredInfra: boolean, permit: boolean }
  | { op: 'request', intended: Pin, live: Snapshot }
  | { op: 'entry', member: Pin, live: Snapshot }
  | { op: 'write', live: Snapshot, combinedPass: Pin }
  | { op: 'receipt', member: Pin, commit: string, testedTree: string, associated: boolean, ancestor: boolean }

export function step(q: Queue, a: Action): Queue {
  if (a.op !== 'receipt' && q.stage !== 'writing' && q.stage !== 'landed') {
    if (!matches(q.pin, a.live.pin)) return q
    for (const r of a.live.runs) {
      if (r.result !== 'fail' || !sameCheck(q.pin, r, r.job) || !sameCase(q.pin, r) || !r.evidence.trim()) continue
      if (!q.failures?.some(f => f.job === r.job && f.evidence === r.evidence))
        q = { ...q, failures: [...(q.failures ?? []), { job: r.job, evidence: r.evidence }] }
    }
    const previous = q.second
    const second = jobs.filter(job => {
      if (previous.includes(job)) return true
      const rows = a.live.runs.filter(r => sameCheck(a.live.pin, r, job))
      // Two authenticated identities already rule out a first-attempt-only page.
      return rows.some(r => r.order === 2) || new Set(rows.map(r => r.attempt)).size > 1
    })
    if (second.length > previous.length) q = { ...q, second }
    // A missing order is not the same as a missing identity. Require a complete
    // reconciliation of this exact run before trusting an old green page.
    const unresolved = [...(q.unresolved ?? [])]
    for (const r of a.live.runs) {
      if (r.order !== 'unknown' || !sameCheck(q.pin, r, r.job)) continue
      if (!unresolved.some(u => u.job === r.job && u.attempt === r.attempt))
        unresolved.push({ job: r.job, attempt: r.attempt })
    }
    if (unresolved.length) {
      if (!a.live.pages || unresolved.some(u => !a.live.runs.some(r =>
        sameCheck(a.live.pin, r, u.job) && r.attempt === u.attempt && r.order !== 'unknown')))
        return { ...q, unresolved }
      q = { ...q, unresolved: [] }
    }
    const seen = q
    if (second.some(job => latest(a.live, job, seen)?.order !== 2)) return q
  }
  switch (a.op) {
    case 'retry': {
      // BO-19. The model permits one retry *only* under an explicit allowance.
      // Permit includes scope, authority, fresh capacity and atomic exclusion of competing jobs.
      if (q.stage !== 'open' || q.retry || !matches(a.intended, a.live.pin) || !a.permit ||
          !a.recoveredInfra || a.live.held || a.live.origin !== 'internal' || !a.live.openAndReady) return q
      const r = latest(a.live, 'ci', q)
      if (r?.order !== 1 || r.result !== 'fail') return q
      return { ...q, retry: a.live.pin }
    }
    case 'request':
      if (q.stage !== 'open' || !matches(a.intended, a.live.pin) || decide(a.live, q) !== 'ready') return q
      if (q.retry) {
        const successor = latest(a.live, 'ci', q)
        if (!matches(q.retry, a.live.pin) || successor?.order !== 2 ||
            !successor.retryOf || !matches(q.retry, successor.retryOf)) return q
      }
      return { stage: 'requested', pin: a.live.pin, second: q.second, failures: q.failures }
    case 'entry':
      // The host accepts at this transition. Observers can recover this same entry.
      if (q.stage !== 'requested' || !matches(q.pin, a.member) || !matches(q.pin, a.live.pin) ||
          decide(a.live, q) !== 'ready') return q
      return { ...q, stage: 'queued' }
    case 'write':
      // Atomic host transition, including a fresh decision for the composed tree.
      if (q.stage !== 'queued' || !matches(q.pin, a.live.pin) || !matches(q.pin, a.combinedPass) ||
          decide(a.live, q) !== 'ready') return q
      return { ...q, stage: 'writing' }
    case 'receipt':
      // An observer can reconcile this record after a lost reply. The PR may have been squashed.
      if (q.stage !== 'writing' || !matches(q.pin, a.member) || !a.commit ||
          a.testedTree !== q.pin.tree || !a.associated || !a.ancestor) return q
      return { stage: 'landed', pin: q.pin, commit: a.commit }
  }
}

// BO-09 alone confirms its final accepted scope. No release or serving claim is implied.
type Close = Readonly<{ pin: Pin, ticket: number, current: number, final: boolean, grant: boolean, readBack?: string }>
export function delivered(q: Queue, c: Close) {
  return q.stage === 'landed' && matches(q.pin, c.pin) && c.final &&
    c.ticket === q.pin.ticket && c.current === q.pin.generation &&
    c.grant && c.readBack === q.commit
}

// Independent of any PR stage, including unresolved membership. One stream for one
// (project, target, required job, confirmed cause, open episode). A change of SHA
// is not a new episode. BO-06 supplies the latest authoritative target observation.
type Episode = 'none' | 'recorded' | 'notified' | 'requested' | 'repair' | 'recovered'
type Signal = Readonly<{
  tip: string, tipNow: string, newest: boolean, matchingEpisode: boolean,
  result: 'red' | 'green' | 'unknown', confirmedRegression: boolean,
  mode: 'off' | 'notify' | 'repair', admission: 'granted' | 'missing' | 'held', repairExists: boolean,
}>
function update(e: Episode, s: Signal): Episode {
  if (e === 'recovered' || !s.matchingEpisode || s.tip !== s.tipNow || !s.newest || s.result === 'unknown') return e
  if (s.result === 'green') return e === 'none' ? e : 'recovered'
  // BO-35 keeps a current red observation for diagnosis. Only a confirmed
  // regression may issue a repair or notification in this trace.
  if (!s.confirmedRegression) return e === 'none' ? 'recorded' : e
  if (e === 'repair') return e
  if (s.repairExists) return 'repair'
  if (s.mode === 'repair' && s.admission === 'granted') return 'repair'
  if (s.mode === 'repair' && s.admission === 'missing') return 'requested'
  if (s.mode === 'notify' && (e === 'none' || e === 'recorded')) return 'notified'
  return e === 'none' ? 'recorded' : e
}

export function follow(e: Episode, s: Signal) {
  const episode = update(e, s)
  const offerRepair = e !== 'repair' && episode === 'repair' && !s.repairExists
  return { episode, offerRepair }
}

const pin: Pin = { repo: 'a', pr: 8, ticket: 42, generation: 4, target: 'main',
  base: 'B', head: 'H', tree: 'T', policy: 'P', inputs: 'I' }
function run(job: Job, changes: Partial<Run> = {}): Run {
  const attempt = changes.order === 2 || changes.order === 'unknown' ? 'B' : 'A'
  return { job, pin, producer: 'trusted', attempt, evidence: job + attempt, order: 1, kind: job === 'formal' ? 'bounded' : 'fixture',
    checkRef: 'approved', result: 'pass', complete: true, witness: true, challenged: true, ...changes }
}
const base: Snapshot = {
  pin, runs: [run('formal'), run('consumer'), run('ci')], pages: true, origin: 'internal',
  review: pin, independentFamily: true, bindingObjection: false, nativeApproval: pin,
  actor: 'agent', mode: 'after_approval', authorsAllowed: false, requiresHuman: false,
  grant: true, enforceThroughWrite: true, openAndReady: true, targetHealth: 'green', held: false,
}

test('PR Check orders the producer’s attempts before matching Verify’s required scope', () => {
  assert.equal(decide(base, open), 'ready')
  const narrower = run('formal', { order: 2, checkRef: 'weaker' })
  const s = { ...base, runs: [narrower, ...base.runs] }
  // A selector that looks for any success under the approved plan resurrects run 1.
  assert.ok(s.runs.some(r => r.job === 'formal' && r.checkRef === 'approved' && r.result === 'pass'))
  assert.equal(decide(s, open), 'hold')
})

test('after a pass, check every second outcome, order, control and arrival permutation', () => {
  let explored = 0, accepted = 0
  for (const result of ['pass', 'fail', 'pending', 'cancelled'] as const)
  for (const order of [1, 2, 'unknown'] as const)
  for (let mask = 0; mask < 32; mask++) {
    const replacement = run('formal', {
      result, order, kind: mask & 1 ? 'model' : 'bounded', checkRef: mask & 2 ? 'weaker' : 'approved',
      complete: !(mask & 4), witness: !(mask & 8), challenged: !(mask & 16),
    })
    for (const runs of [[...base.runs, replacement], [replacement, ...base.runs]]) {
      const verdict = decide({ ...base, runs }, open)
      assert.equal(verdict, !mask && order === 2 && result === 'pass' ? 'ready' : 'hold')
      explored++
      if (verdict === 'ready') accepted++
    }
  }
  assert.deepEqual([explored, accepted], [768, 2])
  for (const job of ['formal', 'consumer', 'ci'] as const) {
    const sibling = base.runs.filter(r => r.job !== job)
    assert.equal(decide({ ...base, runs: sibling }, open), 'hold')
    assert.equal(decide({ ...base, runs: [...sibling, run(job, { producer: 'other' })] }, open), 'hold')
    assert.equal(decide({ ...base, runs: [...base.runs, run(job, { order: 2, result: 'fail' })] }, open), 'hold')
  }
})

test('a public summary is scoped to its reader and remains independent of approval', () => {
  const view: View = { audience: 'reviewer', generation: 1, pin }
  assert.equal(project(base, view, undefined, open), undefined)
  assert.equal(project(base, view, { ...view, audience: 'other' }, open), undefined)
  assert.equal(project(base, view, { ...view, generation: 3 }, open), undefined)
  assert.equal(project(base, view, { ...view, pin: { ...pin, head: 'H2' } }, open), undefined)
  const denied = { ...base, grant: false }
  assert.deepEqual(project(denied, view, view, open), { kind: 'bounded', status: 'passed' })
  assert.equal(decide(denied, open), 'hold')
  const fail = { ...run('formal', { result: 'fail', complete: false }), rawLog: 'private' }
  assert.deepEqual(project({ ...base, runs: [fail] }, view, view, open), { kind: 'bounded', status: 'failed' })
  const changedRule = run('formal', { order: 2, checkRef: 'weaker' })
  assert.equal(project({ ...base, runs: [...base.runs, changedRule] }, view, view, open)?.status, 'unverified')
})

test('reviewer independence and permission to merge remain separate across all 96 policy choices', () => {
  const routes = {
    human: ['human'],
    after_approval: ['human', 'agent', 'writer', 'delegate'],
    automatic: ['human', 'agent', 'writer', 'delegate'],
  }
  let count = 0
  for (const mode of ['human', 'after_approval', 'automatic'] as const)
  for (const actor of ['human', 'agent', 'writer', 'delegate'] as const)
  for (const authorsAllowed of [true, false])
  for (const requiresHuman of [true, false])
  for (const nativeApproval of [pin, undefined]) {
    const s = { ...base, mode, actor, authorsAllowed, requiresHuman, nativeApproval }
    const allowed = routes[mode].includes(actor) && (authorsAllowed || ['human', 'agent'].includes(actor)) &&
      (nativeApproval || (!requiresHuman && mode === 'automatic'))
    assert.equal(decide(s, open), allowed ? 'ready' : 'hold')
    assert.equal(decide({ ...s, independentFamily: false }, open), 'hold')
    count++
  }
  assert.equal(count, 96)
})

const request: Action = { op: 'request', intended: pin, live: base }
const entry: Action = { op: 'entry', member: pin, live: base }
const write: Action = { op: 'write', live: base, combinedPass: pin }
const receipt: Action = { op: 'receipt', member: pin, commit: 'S', testedTree: 'T', associated: true, ancestor: true }
const open = { stage: 'open', pin, second: [] } as const satisfies Queue
const pending = step(open, request)
const queued = step(pending, entry)
const writing = step(queued, write)
const landed = step(writing, receipt)
const changed: Pin[] = Object.keys(pin).map(k => ({
  ...pin, [k]: typeof pin[k as keyof Pin] === 'number' ? 99 : 'different',
}))

test('BO-77 requires a distinct capture for a passing rerun, even across a restart', () => {
  for (const job of jobs) {
    const sibling = base.runs.filter(r => r.job !== job)
    const failed = run(job, { result: 'fail', evidence: 'R' })
    const live = { ...base, runs: [...sibling, failed] }
    const prior: Queue = structuredClone(step(queued, { ...write, live }))
    assert.equal(prior.stage, 'queued')
    for (const evidence of ['R', ' ', '', 'S']) {
      const next = run(job, { order: 2, evidence })
      for (const rows of [[failed, next], [next, failed], [next]]) {
        const now = { ...base, runs: [...sibling, ...rows] }
        const before: Queue = rows.length === 1 ? prior : queued
        assert.equal(step(before, { ...write, live: now }).stage, evidence === 'S' ? 'writing' : 'queued')
      }
    }
  }
})

test('BO-48 reads BO-10’s checkpoint to prevent an old green summary after a rerun', () => {
  const view = { audience: 'reviewer', generation: 1, pin }
  for (const order of ['unknown', 2] as const) {
    const unfinished = run('formal', { order, result: 'pending' })
    const live = { ...base, runs: [...base.runs, unfinished] }
    const prior: Queue = structuredClone(step(queued, { ...write, live }))
    assert.equal(prior.stage, 'queued')
    assert.equal(project(base, view, view, prior)?.status, 'unverified')
    assert.equal(decide(base, prior), 'hold')
    const finished = { ...base, runs: [...base.runs, run('formal', { order: 2 })] }
    assert.equal(project(finished, view, view, prior)?.status, 'passed')
    assert.equal(decide(finished, prior), 'ready')
  }
})

test('admission and host completion recheck every pin, permission, evidence and review', () => {
  assert.deepEqual(landed, { stage: 'landed', pin, commit: 'S' })
  const holds: Partial<Snapshot>[] = [
    { pages: false }, { grant: false }, { held: true }, { enforceThroughWrite: false },
    { openAndReady: false }, { origin: 'outside' }, { origin: 'unknown' }, { bindingObjection: true },
    { targetHealth: 'red' }, { targetHealth: 'unknown' },
    { runs: [...base.runs, run('ci', { order: 2, result: 'pending' })] },
  ]
  for (const other of changed) {
    holds.push({ pin: other }, { review: other }, { nativeApproval: other },
      { runs: [run('formal', { pin: other }), run('consumer'), run('ci')] })
    assert.equal(step(open, { ...request, intended: other }), open)
    assert.equal(step(pending, { ...entry, member: other }), pending)
    assert.equal(step(queued, { ...write, combinedPass: other }), queued)
    assert.equal(step(writing, { ...receipt, member: other }), writing)
  }
  for (const change of holds) {
    const live = { ...base, ...change }
    assert.equal(step(open, { ...request, live }).stage, 'open')
    assert.equal(step(pending, { ...entry, live }).stage, 'requested')
    assert.equal(step(queued, { ...write, live }).stage, 'queued')
  }
  assert.equal(step(writing, { ...receipt, ancestor: false }), writing)
  assert.equal(step(writing, { ...receipt, associated: false }), writing)
  assert.equal(step(writing, { ...receipt, testedTree: 'untested' }), writing)
})

test('bounded queue trace. Only an ordered protected write plus its receipt establishes landing', () => {
  // Independent oracle: an accepted history contains Q E W L as a subsequence.
  // X is an unassociated squash. Duplicates and out-of-order messages may be delayed.
  const alphabet = { Q: request, E: entry, W: write, L: receipt, X: { ...receipt, associated: false } }
  let paths = 0, successes = 0
  function visit(q: Queue, word: string) {
    if (word.length === 6) {
      assert.equal(q.stage === 'landed', /Q.*E.*W.*L/.test(word), word)
      if (q.stage === 'landed') successes++
      paths++
      return
    }
    for (const [label, action] of Object.entries(alphabet)) visit(step(q, action), word + label)
  }
  visit(open, '')
  assert.deepEqual([paths, successes], [15625, 265])
  assert.equal(step(pending, request), pending)
  assert.equal(step(writing, write), writing)
  assert.equal(step(landed, receipt), landed)
  // Treating an entry as proof of landing would already be wrong after QE.
  assert.equal(queued.stage, 'queued')
})

test('BO-19 can spend one authorized CI retry. A timer and a hook share the same intent', () => {
  const failed = { ...base, runs: [run('formal'), run('consumer'), run('ci', { result: 'fail' })] }
  const retry: Action = { op: 'retry', intended: pin, live: failed, recoveredInfra: true, permit: true }
  const blocked = { ...open, failures: [{ job: 'ci', evidence: 'ciA' }] }
  assert.deepEqual(step(open, { ...retry, recoveredInfra: false }), blocked)
  assert.deepEqual(step(open, { ...retry, permit: false }), blocked)
  assert.deepEqual(step(open, { ...retry, intended: changed[0] }), blocked)
  const debited = step(open, retry)
  assert.deepEqual(debited, { ...blocked, retry: pin })
  assert.equal(step(debited, retry), debited)
  assert.equal(step(debited, request), debited)
  const other = { ...base, runs: [...failed.runs, run('ci', { order: 2, retryOf: changed[0] })] }
  assert.equal(step(debited, { ...request, live: other }).stage, 'open')
  for (const result of ['pass', 'pending', 'cancelled', 'fail'] as const) {
    const live = { ...base, runs: [...failed.runs, run('ci', { result, order: 2, retryOf: pin })] }
    const failures = result === 'fail' ? [...blocked.failures, { job: 'ci', evidence: 'ciB' }] : blocked.failures
    assert.deepEqual(step(open, { ...retry, live }), { ...open, failures, second: ['ci'] })
    assert.equal(step(debited, { ...request, live }).stage, result === 'pass' ? 'requested' : 'open')
  }
})

test('a disconnected observer cannot regress from a second successful attempt to the first', () => {
  for (const job of ['formal', 'consumer', 'ci'] as const) {
    const live = { ...base, runs: [...base.runs, run(job, { order: 2 })] }
    const requested = step(open, { ...request, live })
    assert.equal(requested.stage, 'requested')
    assert.equal(step(requested, entry), requested)
    const accepted = step(requested, { ...entry, live })
    assert.equal(accepted.stage, 'queued')
    assert.equal(step(accepted, write), accepted)
    assert.equal(step(accepted, { ...write, live }).stage, 'writing')
  }
})

test('a blocked reread also raises the attempt floor before any cold replay', () => {
  let paths = 0
  for (const [stage, effect] of [[open, request], [pending, entry], [queued, write]] as const) {
    for (const job of ['formal', 'consumer', 'ci'] as const)
    for (const changed of [
      { result: 'pending', complete: false }, { checkRef: 'weaker' }, { result: 'fail' },
      { result: 'cancelled' }, { complete: false },
    ] as const) {
      const rerun = run(job, { order: 2, ...changed })
      const live = { ...base, runs: [...base.runs, rerun] }
      const denied = step(stage, { ...effect, live })
      assert.equal(denied.stage, stage.stage)
      // A cold reader presents the old complete-looking page. No older pass can win.
      assert.equal(step(denied, effect).stage, stage.stage, job)
      // Only pending work can complete this same attempt in the trace.
      if ('result' in changed && changed.result === 'pending') {
        const finished = { ...base, runs: [...base.runs, run(job, { order: 2 })] }
        assert.equal(step(denied, { ...effect, live: finished }).stage, step(stage, effect).stage)
      }
      paths++
    }
  }
  assert.equal(paths, 45)
})

test('unknown run order survives a restart until the same producer resolves the disputed run', () => {
  for (const [stage, effect] of [[open, request], [pending, entry], [queued, write]] as const)
  for (const job of jobs) {
    const extra = run(job, { order: 'unknown', result: 'pending' })
    const live = { ...base, runs: [...base.runs, extra] }
    const waiting = structuredClone(step(stage, { ...effect, live }))
    assert.equal(waiting.stage, stage.stage)
    assert.equal(step(waiting, effect).stage, stage.stage, 'the previous page omitted the unresolved run')
    const outsider = run(job, { order: 2, producer: 'other' })
    const wrong = { ...base, runs: [...base.runs, outsider] }
    assert.equal(step(waiting, { ...effect, live: wrong }).stage, stage.stage)
    const renamed = { ...base, runs: base.runs.map(r => r.job === job ? run(job, { attempt: 'A', order: 2 }) : r) }
    assert.equal(step(waiting, { ...effect, live: renamed }).stage, stage.stage)
    const lostFirst = { ...base, runs: base.runs.map(r => r.job === job ? run(job, { attempt: 'B' }) : r) }
    assert.equal(step(waiting, { ...effect, live: lostFirst }).stage, stage.stage)
    const resolved = { ...base, runs: [...base.runs, run(job, { order: 2 })] }
    const partial = step(waiting, { ...effect, live: { ...resolved, pages: false } })
    assert.equal(step(partial, effect).stage, stage.stage)
    assert.equal(step(waiting, { ...effect, live: resolved }).stage, step(stage, effect).stage)
  }
  // No forced rerun when the only job in question was the first run.
  const single = { ...base, runs: [run('formal', { attempt: 'A', order: 'unknown' })] }
  const waiting = step(open, { ...request, live: single })
  assert.equal(waiting.stage, 'open')
  assert.equal(step(waiting, request).stage, 'requested')
})

test('replacement head H2 needs new checks, new review and new independent approval', () => {
  const h2 = { ...pin, head: 'H2', tree: 'T2' }
  const next = { ...open, pin: h2 }
  const live = { ...base, pin: h2, runs: base.runs.map(r => ({ ...r, pin: h2 })) }
  assert.equal(decide(live, next), 'hold')
  assert.equal(decide({ ...live, nativeApproval: h2 }, next), 'hold')
  assert.equal(decide({ ...live, review: h2 }, next), 'hold')
  assert.equal(decide({ ...live, review: h2, nativeApproval: h2 }, next), 'ready')
})

test('one repair per episode across advancing tips. Only current target evidence closes it', () => {
  const red: Signal = { tip: 'S', tipNow: 'S', newest: true, matchingEpisode: true, result: 'red',
    confirmedRegression: true, mode: 'repair', admission: 'granted', repairExists: false }
  const ambiguous = follow('none', { ...red, confirmedRegression: false })
  assert.deepEqual(ambiguous, { episode: 'recorded', offerRepair: false })
  assert.deepEqual(follow(ambiguous.episode, red), { episode: 'repair', offerRepair: true })
  assert.equal(update('none', { ...red, mode: 'off' }), 'recorded')
  assert.equal(update('none', { ...red, mode: 'notify' }), 'notified')
  const ask = update('none', { ...red, admission: 'missing' })
  assert.equal(ask, 'requested')
  assert.equal(update(ask, { ...red, admission: 'held' }), ask)
  const first = update(ask, red)
  assert.equal(first, 'repair')
  const next = { ...red, tip: 'S2', tipNow: 'S2' }
  assert.deepEqual(follow('none', red), { episode: 'repair', offerRepair: true })
  assert.equal(follow('none', { ...red, repairExists: true }).offerRepair, false)
  assert.deepEqual(follow(first, next), { episode: 'repair', offerRepair: false })
  assert.equal(update('none', { ...red, repairExists: true }), first)
  assert.equal(update(first, { ...next, result: 'unknown' }), first)
  for (const change of [{ tip: 'S' }, { newest: false }, { matchingEpisode: false }]) {
    assert.equal(update('none', { ...next, ...change }), 'none')
    assert.equal(update(first, { ...next, ...change, result: 'green' }), first)
  }
  const resolved = update(first, { ...next, result: 'green' })
  assert.equal(resolved, 'recovered')
  assert.equal(update(resolved, red), resolved)
  // A main failure starts an independent correction. Ticket delivery stays tied to the landing.
  const close = { pin, ticket: 42, current: 4, final: true, grant: true, readBack: 'S' }
  assert.equal(delivered(writing, close), false)
  for (const missed of [{ current: 5 }, { ticket: 5, current: 5 }, { pin: { ...pin, generation: 5 }, current: 5 },
    { ticket: 43 }, { pin: changed[0] },
    { final: false }, { grant: false }, { readBack: 'H' }]) {
    assert.equal(delivered(landed, { ...close, ...missed }), false)
  }
  assert.equal(delivered(landed, close), true)
})

test('bounded incident trace. Two gateways cannot each offer the same repair', () => {
  const red: Signal = { tip: 'S', tipNow: 'S', newest: true, matchingEpisode: true,
    result: 'red', confirmedRegression: true, mode: 'repair', admission: 'granted', repairExists: false }
  const events: Record<string, Signal> = {
    A: red, B: { ...red, tip: 'S2', tipNow: 'S2' },
    H: { ...red, admission: 'held' }, X: { ...red, newest: false }, O: { ...red, repairExists: true },
  }
  // The first authorized offer or observed owner wins. A hold or historical event does neither.
  let paths = 0
  function visit(e: Episode, word: string, offers: number) {
    if (word.length === 5) {
      const first = word.match(/[ABO]/)?.[0]
      assert.equal(offers, first === 'A' || first === 'B' ? 1 : 0, word)
      paths++
      return
    }
    for (const [event, observation] of Object.entries(events)) {
      const outcome = follow(e, observation)
      visit(outcome.episode, word + event, offers + Number(outcome.offerRepair))
    }
  }
  visit('none', '', 0)
  assert.equal(paths, 3125)
})
