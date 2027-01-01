import assert from 'node:assert/strict'
import test from 'node:test'
import { request } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import { claim, type ConditionalStore, type RepositoryState } from '../../work-claims/src/claim.ts'
import { decide } from './decide.ts'
import { mayStartStep, reconcileTicket, reviewerKey, type ReconcileAuthority, type ReviewGrant, type ReviewHandoff,
  type TicketJournal, type TicketIntent } from './reconcile.ts'

// Simulated serial ticket authority, runner status and code host. A client owns no history.
const enumerated = { prerequisiteCoverage: 'complete', prerequisites: [] } as const
const ticket = { scope: 'team/repo', ref: 'T', generation: '3' }
const pull = { id: '8', base: 'b', head: 'h' }
const wake = { ...ticket, kind: 'wake', actor: 'writer', claimGeneration: '8', attempt: 'job', pull } as const

function journal(): TicketJournal {
  return {
    ...ticket, revision: 'v1', atMs: 10, attempt: 'job', publishedHead: 'h',
    evidence: {
      complete: true, closed: false, confirmedLaunch: true, attempt: 'stopped',
      owner: 'self', granted: true, ready: true, automatic: true, competingOffer: false,
      labels: [], steps: [{ ...enumerated, id: 'build' }], children: [], proof: null,
      prs: [{ ...pull, state: 'readyForReview', contribution: 'change' }],
    },
    holds: {}, receipts: new Map(), notifications: new Map(),
  }
}

type Host = ReconcileAuthority & {
  state: TicketJournal, lost: boolean, supported: boolean, before: () => void
  grant: Parameters<Parameters<ReconcileAuthority['transact']>[1]>[1]
}

function host(initial = journal()) {
  const site: Host = {
    state: initial, lost: false, supported: true, before: () => {},
    grant: {
      ...ticket, actor: 'writer', claimGeneration: '8', expiresAtMs: 20,
      actions: ['requestReview', 'repair', 'pause', 'resume', 'block', 'unblock'],
    },
    transact(_, apply) {
      site.before()
      const working = structuredClone(site.state)
      const next = site.supported ? working.revision + '+' : null
      const answer = apply(working, site.grant, next)
      site.state = working
      if (site.lost) throw Error('lost reply after commit')
      return answer
    },
  }
  return site
}

test('a cold client finds PR 8 after exit and recovers one review after losing the response', () => {
  const a = host()
  assert.equal(decide(a.state).action, 'requestReview')
  a.lost = true
  assert.equal(reconcileTicket(wake, a).status, 'uncertain')
  const b = host(structuredClone(a.state))
  const retry = reconcileTicket(wake, b)
  assert.equal(retry.status, 'recovered')
  assert.equal(retry.view?.phase, 'in_progress')
  assert.equal(b.state.notifications.size, 1)
  const [review] = b.state.notifications.values()
  assert.equal(review.kind, 'requestReview')
  assert.deepEqual(review.pull, pull)
  assert.equal(review.attempt, 'job')
  assert.equal(b.state.attempt, 'job')
  assert.equal(b.state.evidence.attempt, 'stopped')
})

const controller = { ...ticket, actor: 'writer', revision: 'v1' }
const pause = { ...controller, kind: 'pause', key: 'P', reason: 'operator' } as const
const block = { ...controller, kind: 'block', key: 'B', reason: 'outside approval' } as const
const resume = { ...controller, kind: 'resume', key: 'R', target: 'v1+' } as const
const unblock = { ...controller, kind: 'unblock', key: 'U', target: 'v1+' } as const

test('a delayed callback cannot release a pause or notify a worker outside the transaction', async () => {
  for (const command of [wake, { ...resume, revision: 'v1+' }]) {
    for (const broken of ['promise', 'throw', 'placeholder']) {
      const site = host()
      if (command.kind === 'resume') assert.equal(reconcileTicket(pause, site).status, 'applied')
      const before = structuredClone(site.state)
      type Apply = Parameters<ReconcileAuthority['transact']>[1]
      let called = false
      const late = (_: unknown, apply: Apply) => {
        const pending = Promise.resolve().then(() => {
          called = true
          return apply(site.state, site.grant, 'late')
        })
        if (broken === 'throw') throw Error('host lost')
        return broken === 'promise' ? pending : { status: 'applied' }
      }
      const result = reconcileTicket(command, { transact: late as ReconcileAuthority['transact'] })
      await Promise.resolve()
      assert.equal(called, true)
      assert.deepEqual(site.state, before, broken)
      assert.deepEqual(result, { status: 'uncertain' }, broken)
    }
  }
})

test('a transaction cannot replace a withheld decision or request a second decision', () => {
  for (const forged of [true, false]) {
    const site = host()
    let denied
    site.transact = (_, apply) => {
      denied = apply(site.state, null, null).status
      if (forged) return { status: 'applied', notification: 'invented' }
      return apply(site.state, site.grant, 'replacement')
    }
    assert.deepEqual(reconcileTicket(wake, site), { status: 'uncertain' })
    assert.equal(denied, 'withheld')
    assert.equal(site.state.notifications.size, 0)
  }
})

test('a promise cannot confirm a provisional notification, but a committed receipt can be recovered', () => {
  const site = host()
  const real = site.transact
  site.transact = (target, apply) => {
    const provisional = real(target, apply)
    return Object.assign(Promise.resolve(provisional), provisional)
  }
  assert.deepEqual(reconcileTicket(wake, site), { status: 'uncertain' })
  assert.equal(reconcileTicket(wake, host(site.state)).status, 'recovered')
  assert.equal(site.state.notifications.size, 1)
})

test('one remote resume recovers its receipt, leaving a protected block, raw labels and derived waits', () => {
  const a = host()
  const labels = ['Aiur:PAUSED', 'AIUR:blocked', 'area:test']
  a.state.evidence.labels = labels
  a.state.evidence.steps = [{ ...enumerated, id: 'build', prerequisites: [{ id: 'asset', delivered: false }],
    requests: [{ id: 'required', required: true, answered: false }, { id: 'opinion', required: false, answered: false }] }]
  const p = reconcileTicket(pause, a)
  assert.equal(p.status, 'applied')
  assert.equal(p.receipt?.version, 'v1+')
  const stop = reconcileTicket({ ...block, revision: 'v1+' }, a)
  assert.equal(stop.status, 'applied')
  assert.equal(stop.view?.pauses.length, 2)
  assert.equal(stop.view?.blockers.length, 4)
  a.lost = true
  const release = { ...resume, revision: 'v1++' }
  assert.equal(reconcileTicket(release, a).status, 'uncertain')
  const b = host(structuredClone(a.state))
  const recovered = reconcileTicket(release, b)
  assert.equal(recovered.status, 'recovered')
  assert.deepEqual(recovered.receipt, { intent: release, version: 'v1+++' })
  assert.deepEqual(recovered.view?.pauses, [{ reason: 'aiur:paused' }])
  assert.deepEqual(recovered.view?.blockers.map(b => b.reason).sort(),
    ['aiur:blocked', 'outside approval', 'prerequisite:asset', 'request:required'])
  assert.deepEqual(b.state.holds.block, { version: 'v1++', actor: 'writer', reason: 'outside approval' })
  assert.equal(b.state.receipts.size, 3)
  assert.deepEqual(reconcileTicket(release, b), recovered)
  assert.equal(b.state.notifications.size, 0)
  assert.deepEqual(b.state.evidence.labels, labels)
  const cleared = reconcileTicket({ ...unblock, target: 'v1++', revision: 'v1+++' }, b)
  assert.equal(cleared.status, 'applied')
  assert.equal(cleared.view?.blockers.length, 3)
  assert.equal(b.state.notifications.size, 0)
})

test('a superseded hold cannot be released even with the latest ticket revision', () => {
  for (const [set, clear] of [[pause, resume], [block, unblock]] as const) {
    const site = host()
    assert.equal(reconcileTicket(set, site).status, 'applied')
    assert.equal(reconcileTicket({ ...set, key: 'new', revision: 'v1+' }, site).status, 'applied')
    for (const revision of ['v1+', 'v1++']) {
      const result = reconcileTicket({ ...clear, revision }, site)
      assert.equal(result.status, 'withheld')
      assert.equal(site.state.holds[set.kind]?.version, 'v1++')
    }
    assert.equal(reconcileTicket(wake, site).status, 'withheld')
    assert.equal(site.state.notifications.size, 0)
    assert.equal(reconcileTicket({ ...clear, revision: 'v1++', target: 'v1++' }, site).status, 'applied')
    assert.equal(site.state.notifications.size, 0)
    assert.equal(reconcileTicket(wake, site).status, 'applied')
  }
})

test('the exact command and actor must own the key, even after a retry changes client', () => {
  const a = host()
  const result = reconcileTicket(pause, a)
  assert.ok(result.receipt)
  result.receipt.intent.actor = 'changed client'
  const b = host(structuredClone(a.state))
  assert.equal(reconcileTicket(pause, b).receipt?.intent.actor, 'writer')
  assert.ok(b.grant)
  for (const mismatch of [
    { ...block, key: pause.key }, { ...pause, revision: 'v1+' }, { ...pause, reason: 'another' },
    { ...pause, generation: '4' }, { ...pause, scope: 'other' }, { ...pause, ref: 'other' },
    { ...pause, actor: 'other' },
  ]) {
    b.grant.actor = mismatch.actor
    assert.equal(reconcileTicket(mismatch, b).status, 'withheld')
  }
  assert.deepEqual(b.state, a.state)
})

// An independent table names the only permitted state transitions with one active P or B.
test('every action and version against a pause or block, including an unknown action', () => {
  const rows = [
    [pause, resume, true], [pause, unblock, false], [block, resume, false], [block, unblock, true],
  ] as const
  for (const [hold, release, allowed] of rows) {
    for (const target of ['v1+', 'wrong']) {
      const site = host()
      assert.equal(reconcileTicket(hold, site).status, 'applied')
      const before = structuredClone(site.state)
      const command = { ...release, revision: 'v1+', target }
      const bogus = { ...command, kind: 'release' } as unknown as TicketIntent
      assert.equal(reconcileTicket(bogus, site).status, 'withheld')
      assert.deepEqual(site.state, before)
      const expected = allowed && target === 'v1+'
      const result = reconcileTicket(command, site)
      assert.equal(result.status, expected ? 'applied' : 'withheld')
      assert.equal(site.state.holds[hold.kind] === undefined, expected)
      if (!expected) assert.deepEqual(site.state, before)
    }
  }
})

test('a release racing a replacement rechecks authority and the expected version under the lock', () => {
  for (const change of ['version', 'permission', 'actor', 'expiry', 'grant', 'support', 'scope', 'unknown'] as const) {
    const site = host()
    assert.equal(reconcileTicket(block, site).status, 'applied')
    site.before = () => {
      assert.ok(site.grant)
      switch (change) {
        case 'version': site.state.holds.block!.version = 'replacement'; break
        case 'permission': site.grant.actions = ['resume']; break
        case 'actor': site.grant.actor = 'visitor'; break
        case 'expiry': site.state.atMs = 20; break
        case 'grant': site.state.evidence.granted = false; break
        case 'support': site.supported = false; break
        case 'scope': site.grant.scope = 'other'; break
        case 'unknown': site.grant = null; break
      }
    }
    const denied = reconcileTicket({ ...unblock, revision: 'v1+' }, site)
    assert.equal(denied.status, 'withheld', change)
    assert.ok(site.state.holds.block)
    assert.equal(site.state.receipts.size, 1)
  }
})

const rejection = {
  step: 'build', head: 'h', base: 'b', revision: 'finding', contribution: 'change',
  actionable: true, handled: false,
}
const rejected = { ...pull, state: 'review', contribution: 'change', finding: rejection } as const
const event = { ...wake, finding: 'finding', wait: 'saved' }

function parked() {
  const site = host()
  site.state.evidence.attempt = 'waiting'
  site.state.evidence.prs = [rejected]
  site.state.wait = { id: 'saved', attempt: 'job', claimGeneration: '8' }
  return site
}

function reviewSite() {
  const site = host()
  site.state.repoId = site.grant!.repoId = 'repo-1'
  site.state.evidence.attempt = 'waiting'
  site.state.wait = { id: 'feedback', attempt: 'job', claimGeneration: '8' }
  return site
}

// Workflow supplies a current handoff only after checking the round. Its journal and grants are simulated.
function round(site: Host, number = 1, revision = pull) {
  const { notification } = reconcileTicket({ ...wake, pull: revision }, site)
  assert.ok(notification)
  const handoff: ReviewHandoff = {
    ...ticket, repoId: 'repo-1', claimGeneration: '8', definition: 'workflow-v2', step: 'review',
    pull: revision, round: number, notification, writer: 'writer', reviewer: 'reader', key: 'run-' + number,
  }
  const grant: ReviewGrant = { actor: 'reader', role: 'review', readOnly: true, expiresAtMs: 20, handoff: structuredClone(handoff) }
  return { handoff, grant, requested: structuredClone(handoff) }
}

test('a scoped request waits for the outstanding finding even after a partial fix changes the head', () => {
  const site = reviewSite()
  const first = round(site)
  const original = structuredClone(site.state)
  const receive = ({ handoff, grant, requested }: typeof first) =>
    reviewerKey(site.state, site.grant, grant, handoff, requested)
  assert.equal(receive(first), 'run-1')
  assert.deepEqual(site.state, original)
  const partial = { ...pull, head: 'h2' }
  site.state.publishedHead = partial.head
  site.state.evidence.prs = [{ ...partial, state: 'readyForReview', contribution: 'fixed F1',
    finding: { ...rejection, revision: 'F2' } }]
  assert.equal(decide(site.state).action, 'requestReview')
  assert.equal(reconcileTicket({ ...wake, pull: partial }, site).status, 'withheld')
  assert.equal(receive(first), null)
  assert.equal(site.state.notifications.size, 1)

  const final = { ...pull, head: 'h3' }
  site.state.publishedHead = final.head
  site.state.evidence.prs = [{ ...final, state: 'readyForReview', contribution: 'fixed both',
    finding: { ...rejection, revision: 'F2', handled: true } }]
  const last = round(site, 2, final)
  assert.equal(receive(first), null)
  assert.equal(receive({ ...last, requested: first.requested }), null)
  assert.equal(reviewerKey(site.state, site.grant, last.grant, null, last.requested), null)
  assert.equal(receive(last), 'run-2')
  assert.deepEqual(site.state.wait, original.wait)
  assert.equal(site.state.notifications.size, 2)
  site.state.evidence.prs[0].finding!.handled = false
  assert.equal(receive(last), null)
})

test('two readers and a lost reply offer only the Workflow identity and never admit the writer', async () => {
  const site = reviewSite()
  site.lost = true
  assert.equal(reconcileTicket(wake, site).status, 'uncertain')
  site.lost = false
  const { grant, handoff, requested } = round(site)
  const before = structuredClone(site.state)
  // Both callers read before the simulated destination reserves by key.
  const reservations = new Set<string>()
  async function offer(actor: string) {
    const key = reviewerKey(structuredClone(site.state), site.grant, { ...grant, actor }, handoff, requested)
    await Promise.resolve()
    if (!key || reservations.has(key)) return false
    reservations.add(key)
    return true
  }
  assert.deepEqual(await Promise.all(['writer', 'other', 'reader', 'reader'].map(offer)), [false, false, true, false])
  assert.deepEqual([...reservations], ['run-1'])
  assert.equal(await offer('reader'), false)
  assert.deepEqual(site.state, before)
})

test('a stopped writer stays stopped and an unrelated pause remains in force during a read-only review', () => {
  const site = reviewSite()
  site.state.evidence.attempt = 'stopped'
  site.state.wait = undefined
  site.state.evidence.steps = [{ ...enumerated, id: 'build', paused: 'owner' }]
  const { grant, handoff, requested } = round(site)
  const before = structuredClone(site.state)
  assert.equal(reviewerKey(site.state, site.grant, grant, handoff, requested), 'run-1')
  assert.equal(mayStartStep(site.state, site.grant, { ...wake, step: 'review' }), false)
  assert.deepEqual(site.state, before)
})

test('an extra step on a ticket block cannot narrow the block to the writer', () => {
  const site = reviewSite()
  const { grant, handoff, requested } = round(site)
  const manual = { version: 'v2', actor: 'owner', reason: 'manual', step: 'build' }
  site.state.holds.block = manual
  assert.equal(reviewerKey(site.state, site.grant, grant, handoff, requested), null)
  assert.equal(reconcileTicket(wake, site).status, 'withheld')
})

const approval = { id: 'approval', required: true, answered: false }
const buildHold = {
  version: 'd1', actor: 'owner', reason: 'device', step: 'build', reviewAtMs: 20,
  end: { kind: 'date', atMs: 30 }, priority: { rank: 1, decision: 'p1' },
} as const

test('an independent hold stays local and a required answer belongs to its own step', () => {
  const site = reviewSite()
  const { grant, handoff, requested } = round(site)
  const receive = () => reviewerKey(site.state, site.grant, grant, handoff, requested)
  const build = { ...enumerated, id: 'build', requests: [{ ...approval, id: 'device' }] }
  const review = { ...enumerated, id: 'review' }
  site.state.deferrals = [buildHold]
  site.state.evidence.steps = [build, { ...review, requests: [approval] }]
  assert.equal(receive(), null)
  site.state.evidence.steps = [build, { ...review, requests: [{ ...approval, answered: true }] }]
  assert.equal(receive(), 'run-1')
  site.state.deferrals = [{ ...buildHold, step: 'review' }]
  assert.equal(receive(), null)
})

// A JavaScript consumer can reload an invalid row or a sparse list from storage.
for (const [name, changes] of [
  ['answered as text', { requests: [{ ...approval, answered: 'false' }] }],
  ['missing required flag', { requests: [{ id: 'approval', answered: false }] }],
  ['missing request ID', { requests: [{ ...approval, id: '', answered: true }] }],
  ['null request', { requests: [null] }],
  ['sparse requests', { requests: Array(1) }],
  ['null request list', { requests: null }],
  ['invalid request list', { requests: {} }],
  ['null deferral', { deferrals: [null] }],
  ['sparse deferrals', { deferrals: Array(1) }],
  ['null deferral list', { deferrals: null }],
  ['invalid deferral list', { deferrals: {} }],
  ['missing deferral identity', { deferrals: [{ step: 'build' }] }],
  ['invalid deferral end', { deferrals: [{ ...buildHold, end: null }] }],
  ['invalid deferral priority', { deferrals: [{ ...buildHold, priority: null }] }],
  ['invalid ticket controls', { holds: [] }],
  ['null manual block', { holds: { block: null } }],
  ['null timed hold', { holds: { timed: null } }],
  ['invalid step pause', { paused: false }],
  ['invalid step deferral', { deferred: null }],
  ['missing step deferral reason', { deferredUntilMs: 30 }],
] as const) {
  test('a saved review waits on unreadable controls · ' + name, () => {
    const site = reviewSite()
    const { grant, handoff, requested } = round(site)
    const review = { ...enumerated, id: 'review' }
    site.state.evidence.steps = [review]
    Object.assign('deferrals' in changes || 'holds' in changes ? site.state : review, changes)
    const before = structuredClone(site.state)
    assert.equal(reviewerKey(site.state, site.grant, grant, handoff, requested), null)
    assert.deepEqual(site.state, before)
  })
}

test('the current receipt, exact notice and both grants are independently necessary', () => {
  let accepted = 0, previewErrors = 0
  for (let bits = 0; bits < 32; bits++) {
    const site = reviewSite()
    const { grant, handoff, requested } = round(site)
    const writer = bits & 1 ? site.grant : null
    const reader = bits & 2 ? grant : null
    const current = bits & 4 ? handoff : null
    if (!(bits & 8)) site.state.notifications.clear()
    if (!(bits & 16)) site.state.evidence.labels = ['aiur:paused']
    const key = reviewerKey(site.state, writer, reader, current, requested)
    const expected = bits === 31 ? 'run-1' : null
    assert.equal(key, expected, String(bits))
    if (key) accepted++
    if ((decide(site.state).action === 'requestReview') !== !!expected) previewErrors++
  }
  assert.deepEqual([accepted, previewErrors], [1, 15])
})

test('an old handoff or a grant for another receipt cannot ride a current round', () => {
  const site = reviewSite()
  const { grant, handoff, requested } = round(site)
  const receive = (owner = handoff, reader = grant, intent = requested) =>
    reviewerKey(site.state, site.grant, reader, owner, intent)
  for (const change of [
    { scope: 'elsewhere' }, { repoId: 'repo-2' }, { ref: 'other' }, { generation: '4' }, { claimGeneration: '9' },
    { pull: { ...pull, id: '9' } }, { pull: { ...pull, base: 'new' } }, { pull: { ...pull, head: 'new' } },
    { definition: 'new' }, { step: 'build' }, { round: 2 }, { writer: 'other' }, { reviewer: 'other' },
    { key: 'other' }, { notification: 'other' },
  ]) {
    const mixed = { ...handoff, ...change }
    assert.equal(receive(mixed), null)
    assert.equal(receive(handoff, { ...grant, handoff: mixed }), null)
    assert.equal(receive(handoff, grant, mixed), null)
  }
  for (const change of [
    { role: 'writer' }, { readOnly: false }, { readOnly: undefined }, { actor: 'other' },
    { expiresAtMs: 10 }, { expiresAtMs: NaN }, { handoff: null },
  ]) assert.equal(receive(handoff, { ...grant, ...change } as ReviewGrant), null)
  // Even agreement among the three inputs cannot make a malformed or self-review receipt valid.
  for (const change of [
    { reviewer: 'writer' }, { reviewer: '' }, { key: '' }, { step: ' ' }, { definition: '' },
    { round: 0 }, { round: 0.5 }, { round: 2 ** 53 }, { notification: 'invented' },
  ]) {
    const bad = { ...handoff, ...change }
    assert.equal(receive(bad, { ...grant, actor: bad.reviewer, handoff: bad }, bad), null)
  }
})

test('drafts, changed claims and holds invalidate a saved notice without consuming the writer wait', () => {
  const changes: ((site: Host) => void)[] = [
    s => { s.state.generation = '4' }, s => { s.state.repoId = 'other' },
    s => { s.state.attempt = 'other' }, s => { s.state.wait!.claimGeneration = '9' },
    s => { s.state.wait = undefined }, s => { s.state.publishedHead = 'h2' },
    s => { s.state.evidence.attempt = 'running' }, s => { s.state.evidence.owner = 'other' },
    s => { s.state.evidence.confirmedLaunch = false }, s => { s.state.evidence.proof = 'cancelled' },
    s => { s.state.evidence.granted = false }, s => { s.state.evidence.closed = true },
    s => { s.state.evidence.complete = false }, s => { s.state.evidence.competingOffer = true },
    s => { s.state.evidence.children = [null] }, s => { s.state.evidence.steps = [{ id: 'build' }] },
    s => { s.state.evidence.steps = [{ ...enumerated, id: 'review', paused: 'manual' }] },
    s => { s.state.evidence.prs[0].state = 'checks' }, s => { s.state.evidence.prs[0].state = 'merged' },
    s => { s.state.evidence.prs[0].state = 'draft' as never },
    s => { s.state.evidence.prs[0].base = 'new' }, s => { s.state.evidence.prs[0].head = 'h2' },
    s => { s.state.evidence.prs = [...s.state.evidence.prs, ...s.state.evidence.prs] },
    s => { s.state.evidence.prs = [null as never] }, s => { s.state.evidence.steps = [null as never] },
    s => { s.state.evidence.labels = ['AIUR:Blocked'] },
    s => { s.grant!.claimGeneration = '9' }, s => { s.grant!.expiresAtMs = 10 },
    s => { s.grant!.repoId = 'other' }, s => { s.grant!.actions = ['repair'] },
    s => { s.state.notifications = undefined as never }, s => { s.state.holds = undefined as never },
  ]
  for (const change of changes) {
    const site = reviewSite()
    const { grant, handoff, requested } = round(site)
    change(site)
    const before = structuredClone(site.state)
    assert.equal(reviewerKey(site.state, site.grant, grant, handoff, requested), null, String(change))
    assert.deepEqual(site.state, before)
  }
})

test('a legacy, mixed or repair notice cannot be promoted to an independent reviewer grant', () => {
  for (const change of [
    { repoId: undefined }, { repoId: 'another' }, { kind: 'repair' }, { pull: { ...pull, base: 'other' } },
    { wait: 'writer' }, { attempt: 'other' }, { claimGeneration: '7' }, { writer: 'other' }, { findings: ['f'] },
  ]) {
    const site = reviewSite()
    const { grant, handoff, requested } = round(site)
    const sent = site.state.notifications.get(handoff.notification)!
    Object.assign(sent, change)
    assert.equal(reviewerKey(site.state, site.grant, grant, handoff, requested), null)
    assert.equal(reconcileTicket(wake, site).status, 'withheld')
  }
  const site = host()
  const key = reconcileTicket(wake, site).notification!
  site.state.repoId = site.grant!.repoId = 'repo-1'
  assert.equal(reconcileTicket(wake, site).status, 'withheld')
  assert.equal(site.state.notifications.get(key)?.repoId, undefined)
})

test('two findings in either order only wake the writer for the runnable repair', () => {
  const docs = { ...rejected, id: '9', finding: { ...rejection, revision: 'docs-change', step: 'docs' } }
  const target = { ...event, pull: { ...pull, id: '9' }, step: 'docs', finding: 'docs-change' }
  for (const prs of [[rejected, docs], [docs, rejected]]) {
    const site = parked()
    site.state.evidence.steps = [
      { id: 'build', prerequisiteCoverage: 'complete', prerequisites: [{ id: 'base', delivered: false }] },
      { id: 'docs', prerequisiteCoverage: 'complete', prerequisites: [] },
    ]
    site.state.evidence.prs = prs
    assert.equal(JSON.parse(decide(site.state).key!)[4], '9')
    const mayRun = (intent = target) => mayStartStep(site.state, site.grant, intent)
    assert.equal(mayRun(), false)
    assert.equal(reconcileTicket(event, site).status, 'withheld')
    assert.equal(reconcileTicket(target, site).status, 'applied')
    assert.equal(mayRun(), true)
    assert.equal(mayRun({ ...target, step: 'build' }), false)
    assert.equal(mayRun({ ...target, generation: 'old' }), false)
    site.state.evidence.steps = [{ id: 'docs' }]
    assert.equal(mayRun(), false)
    site.state.evidence.steps = [{ id: 'docs', prerequisiteCoverage: 'complete', prerequisites: [] }]
    site.state.evidence.prs = [{ ...docs, finding: { ...docs.finding, revision: 'newer' } }]
    assert.equal(mayRun(), false)
    const fresh = { ...target, finding: 'newer' }
    assert.equal(mayRun(fresh), false)
    assert.equal(reconcileTicket(fresh, site).status, 'recovered')
    assert.equal(mayRun(fresh), true)
    assert.equal(site.state.notifications.size, 1)
    site.grant!.claimGeneration = '9'
    assert.equal(mayRun(fresh), false)
  }
})

test('webhook and sweep reserve one repair for the saved wait and retain later findings', () => {
  const a = parked()
  assert.equal(decide(a.state).action, 'repair')
  a.lost = true
  assert.equal(reconcileTicket(event, a).status, 'uncertain')
  const b = host(structuredClone(a.state))
  const sweep = { ...event, finding: undefined }
  assert.equal(reconcileTicket(sweep, b).status, 'recovered')
  b.state.evidence.prs = [{ ...rejected, finding: { ...rejection, revision: 'other' } }]
  assert.equal(reconcileTicket(event, b).status, 'withheld')
  reconcileTicket({ ...event, finding: 'other' }, b)
  reconcileTicket(sweep, b)
  assert.equal(b.state.notifications.size, 1)
  const [notice] = b.state.notifications.values()
  assert.deepEqual(notice, { kind: 'repair', pull, attempt: 'job', writer: 'writer',
    wait: 'saved', claimGeneration: '8', findings: ['finding', 'other'] })
  assert.equal(b.state.evidence.attempt, 'waiting')
})

test('the view lists every finding saved for this wait, at once and after a restart, and keeps the current one apart', () => {
  let site = parked()
  const post = (revision: string) => { site.state.evidence.prs = [{ ...rejected, finding: { ...rejection, revision } }] }
  const raise = (revision: string) => { post(revision); return reconcileTicket({ ...event, finding: revision }, site) }
  // A wake without a pull request only reads.
  const look = () => {
    site = host(structuredClone(site.state))
    const before = structuredClone(site.state), { status, notification, view } = reconcileTicket({ ...wake, pull: undefined }, site)
    assert.deepEqual([status, notification, site.state], ['withheld', undefined, before])
    return view?.repair && [view.repair.findings, view.repair.current]
  }
  post('F1')
  // Posted, and nothing is saved for this wait.
  assert.deepEqual(look(), [[], undefined])
  const first = raise('F1')
  assert.deepEqual([first.status, first.view?.repair], ['applied', { notification: first.notification, findings: ['F1'], current: 'F1' }])
  assert.deepEqual(raise('F2').view?.repair?.findings, ['F1', 'F2'])
  post('F3')
  // F3 is posted and not saved yet.
  assert.deepEqual(look(), [['F1', 'F2'], 'F3'])
  assert.deepEqual(raise('F3').view?.repair?.findings, ['F1', 'F2', 'F3'])
  const again = raise('F2')
  assert.deepEqual([again.status, again.view?.repair], ['recovered', { notification: first.notification, findings: ['F1', 'F2', 'F3'], current: 'F2' }])
  // Work on F3 alone removes nothing.
  site.state.evidence.prs = [{ ...rejected, finding: { ...rejection, revision: 'F3', handled: true } }]
  assert.deepEqual(look(), [['F1', 'F2', 'F3'], 'F3'])
  site.state.evidence.prs = [{ ...rejected, finding: undefined }]
  assert.deepEqual(look(), [['F1', 'F2', 'F3'], undefined])
  // A pause holds the next wake. What is saved stays visible.
  const paused = reconcileTicket(pause, site)
  assert.deepEqual([paused.status, paused.view?.repair?.findings], ['applied', ['F1', 'F2', 'F3']])
  again.view!.repair!.findings.push('mine')
  assert.deepEqual(look()?.[0], ['F1', 'F2', 'F3'])
  assert.equal(site.state.notifications.size, 1)
})

test('saved findings that are not available are left out, and never look like an empty list', () => {
  const site = parked()
  assert.equal(reconcileTicket(event, site).status, 'applied')
  const saved = structuredClone(site.state), pr = (change: object) => (s: Host) => { s.state.evidence.prs = [{ ...rejected, ...change }] }
  const read = (change: (s: Host) => void, as: object = {}) => {
    const own = host(structuredClone(saved))
    change(own)
    return reconcileTicket({ ...wake, pull: undefined, ...as }, own)
  }
  const writer = (actor: string) => (s: Host) => { s.grant!.actor = actor }
  const others: [string, (s: Host) => void, object?][] = [
    ['no wait', s => { delete s.state.wait }], ['no journal', s => { s.state.notifications = undefined as never }],
    ['attempt of the wait', s => { s.state.wait!.attempt = 'job-2' }],
    ['claim', s => { s.grant!.claimGeneration = s.state.wait!.claimGeneration = '9' }],
    ['claim of the caller', s => { s.grant!.claimGeneration = '9' }],
    ['claim of the wait', s => { s.state.wait!.claimGeneration = '9' }],
    ['writer', writer('other'), { actor: 'other' }],
    ['published head', s => { s.state.publishedHead = 'h2' }], ['pull head', pr({ head: 'h2' })], ['pull base', pr({ base: 'b2' })],
    ['pull', pr({ id: '9' })], ['two of them', s => { s.state.evidence.prs = [rejected, rejected] }], ['no pull', s => { s.state.evidence.prs = [] }],
    ['review notice', s => { for (const notice of s.state.notifications.values()) notice.kind = 'requestReview' }],
    ['empty notice', s => { for (const key of s.state.notifications.keys()) s.state.notifications.set(key, undefined as never) }],
    ['blank wait', s => { s.state.wait!.id = ' ' }], ['wait without an ID', s => { s.state.wait!.id = undefined as never }],
    ...[{ pull: undefined }, { findings: undefined }, { findings: [] }, { wait: 'other' }, { attempt: 'other' }, ...[' ', null, 7].map(bad => ({ findings: ['finding', bad] })), { findings: new Array(1) }].map((damage): [string, (s: Host) => void] => ['damaged notice', s => {
      for (const notice of s.state.notifications.values()) Object.assign(notice, damage)
    }]),
  ]
  for (const [name, change, as] of others) {
    const { status, view } = read(change, as)
    assert.ok(view, name)
    assert.deepEqual([status, 'repair' in view], ['withheld', false], name)
  }
  // Without a present right there is no view at all.
  for (const refuse of [(s: Host) => { s.grant = null }, writer('other'), (s: Host) => { s.grant!.expiresAtMs = 10 }])
    assert.deepEqual(read(refuse), { status: 'withheld' })
  // A new wait or attempt of this writer has nothing saved yet. The finding of the old one is not shown for it.
  for (const change of [(s: Host) => { s.state.wait!.id = 'later' }, (s: Host) => { s.state.attempt = s.state.wait!.attempt = 'job-2' },
    (s: Host) => { s.state.notifications.clear() }]) assert.deepEqual(read(change).view?.repair, { findings: [] })
  assert.deepEqual(read(s => { for (const { findings } of s.state.notifications.values()) findings.push('finding') }).view?.repair?.findings, ['finding'])
  // Notices of other waits are saved before and after it, and another pull request with its own finding comes first.
  const beside = read(s => {
    const [[key, notice]] = s.state.notifications, other = (wait: string) => s.state.notifications.set(wait, { ...notice, wait, findings: ['old'] })
    s.state.notifications.clear()
    other('before')
    s.state.notifications.set(key, notice)
    other('after')
    s.state.evidence.prs = [{ ...rejected, id: '9', finding: { ...rejection, revision: 'elsewhere' } }, { ...rejected, finding: { ...rejection, head: 'older', handled: true } }]
  })
  assert.deepEqual([beside.view?.repair?.findings, beside.view?.repair?.current], [['finding'], 'finding'])
  // A second ticket has its own notice.
  const second = parked()
  second.state.ref = second.grant!.ref = 'T2'
  second.state.evidence.prs = [{ ...rejected, finding: { ...rejection, revision: 'its own' } }]
  const own = reconcileTicket({ ...event, ref: 'T2', finding: 'its own' }, second)
  assert.deepEqual([own.status, own.view?.repair?.findings], ['applied', ['its own']])
  assert.notEqual(own.view?.repair?.notification, [...saved.notifications.keys()][0])
})

test('repair checks the affected step even when the preview identifies a finding', () => {
  for (const hold of [
    { prerequisites: [{ id: 'dependency', delivered: null }] },
    { prerequisites: [{ id: 'dependency', delivered: false }] },
    { requests: [{ id: 'approval', required: true, answered: false }] },
    { deferred: 'test stand', deferredUntilMs: 11 },
  ]) {
    for (const step of ['build', 'misspelled', undefined]) {
      const site = parked()
      site.state.evidence.steps = [{ ...enumerated, id: 'build', ...hold }, { ...enumerated, id: 'independent' }]
      site.state.evidence.prs = [{ ...rejected, finding: { ...rejection, step } }]
      assert.equal(decide(site.state).action, 'repair')
      assert.equal(reconcileTicket(event, site).status, 'withheld')
      assert.equal(site.state.notifications.size, 0)
    }
  }
  const other = parked()
  other.state.evidence.steps = [{ ...enumerated, id: 'build' }, { ...enumerated, id: 'independent', paused: 'manual' }]
  assert.equal(reconcileTicket(event, other).status, 'applied')
})

test('a real Request answer and a live Work Claims grant permit one repair on a clean host', () => {
  const state: RepositoryState = { leases: new Map(), receipts: new Map() }
  const store: ConditionalStore = { transact: (_, apply) => apply(state, 10) }
  const lease = claim({ repoId: ticket.scope, workKey: ticket.ref, scopes: ['build'], holder: 'writer',
    op: 'take', action: 'acquire', expectedGeneration: '0', ttlMs: 5 }, store)
  assert.ok(typeof lease === 'object')
  const project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const opened = request.open({ transact: (_, apply) => apply(project, 'writer', 10) }, {
    request_id: 'review', key: 'ask', revision: 1, evidenceHash: 'change', question: 'Repair?',
    options: ['yes', 'wait'], responder: { user: 'owner' }, blocking: true,
    requiredEffect: { step: 'build', reason: 'approval' },
  })
  assert.ok(typeof opened === 'object')
  const site = parked()
  assert.ok(site.grant && site.state.wait)
  site.grant.claimGeneration = site.state.wait.claimGeneration = lease.generation
  site.grant.expiresAtMs = lease.expiresAtMs
  const fromSession = { ...event, claimGeneration: lease.generation }
  const refresh = () => {
    const current = request.read({ transact: (_, apply) => apply(project, 'owner', 10,
      { kind: 'user', id: 'owner' }) }, opened.request_id)
    assert.ok(typeof current === 'object' && current.requiredEffect)
    site.state.evidence.steps = [{ ...enumerated, id: current.requiredEffect.step, requests: [
      { id: current.request_id, required: current.blocking, answered: current.command?.choice === 'yes' },
      { id: 'optional', required: false, answered: false },
    ] }]
  }
  refresh()
  assert.deepEqual(reconcileTicket(fromSession, site).view?.blockers, [{ step: 'build', reason: 'request:review' }])
  assert.equal(site.state.notifications.size, 0)
  const accepted = answers.respond({ transact: (_, apply) => apply(project, { kind: 'user', id: 'owner' }) },
    { request_id: opened.request_id, key: 'answer', revision: 1, choice: 'yes' })
  assert.ok(typeof accepted === 'object')
  refresh()
  assert.equal(reconcileTicket(event, site).status, 'withheld')
  assert.equal(reconcileTicket(fromSession, site).status, 'applied')
  assert.equal(site.state.notifications.size, 1)
  site.state.atMs = lease.expiresAtMs
  assert.equal(reconcileTicket(fromSession, site).status, 'withheld')
})

test('an updated base, even with a new head, never resolves an unchanged contribution', () => {
  const moved = { ...pull, head: 'rebased', base: 'new' }
  const live = { ...wake, pull: moved }
  const site = host()
  site.state.publishedHead = moved.head
  for (const contribution of ['change', null]) {
    site.state.evidence.prs = [{ ...moved, state: 'readyForReview', finding: rejection, contribution }]
    assert.equal(decide(site.state).action, 'requestReview')
    assert.equal(reconcileTicket(live, site).status, 'withheld')
    assert.equal(site.state.notifications.size, 0)
  }
  site.state.evidence.prs = [{ ...moved, state: 'readyForReview', finding: rejection, contribution: 'fix' }]
  assert.equal(reconcileTicket(event, site).status, 'withheld')
  assert.equal(reconcileTicket({ ...live, finding: rejection.revision }, site).status, 'withheld')
  assert.equal(reconcileTicket(live, site).status, 'applied')
  assert.equal(site.state.notifications.size, 1)
})

test('a moved base or changed head at the destination invalidates the original request', () => {
  for (const change of [{ head: 'new' }, { base: 'new' }]) {
    const site = host()
    site.before = () => {
      const current = { ...pull, ...change }
      site.state.publishedHead = current.head
      site.state.evidence.prs = [{ ...current, state: 'readyForReview', contribution: 'fix' }]
    }
    assert.equal(reconcileTicket(wake, site).status, 'withheld')
    assert.equal(site.state.notifications.size, 0)
    assert.equal(reconcileTicket({ ...wake, pull: { ...pull, ...change } }, site).status, 'applied')
  }
})

test('no notice for a stale claim, expired wait, held ticket, superseded review or uncertain launch', () => {
  const changes: ((s: Host) => void)[] = [
    s => { s.state.wait = undefined }, s => { s.state.wait!.attempt = 'old' },
    s => { s.state.wait!.claimGeneration = '7' }, s => { s.state.wait!.id = 'new' },
    s => { s.grant!.actions = ['requestReview'] }, s => { s.grant!.claimGeneration = '9' },
    s => { s.state.attempt = 'other' }, s => { s.state.publishedHead = 'other' },
    s => { s.state.evidence.owner = 'other' }, s => { s.state.evidence.attempt = 'unknown' },
    s => { s.state.evidence.attempt = 'queued' }, s => { s.state.evidence.attempt = 'running' },
    s => { s.state.evidence.complete = false }, s => { s.state.evidence.labels = ['Aiur:Blocked'] },
    s => { s.state.evidence.labels = ['aiur:paused'] }, s => { s.state.evidence.children = [null] },
    s => { s.state.evidence.steps = [{ ...enumerated, id: 'build', paused: 'manual' }] },
    s => { s.state.evidence.prs = [rejected, rejected] },
    s => { s.state.evidence.prs = [{ ...rejected, finding: { ...rejection, handled: true } }] },
    s => { s.state.evidence.prs = [{ ...rejected, finding: { ...rejection, actionable: false } }] },
    s => { s.state.evidence.prs = [{ ...rejected, finding: { ...rejection, head: 'old' } }] },
    s => { s.state.evidence.prs = [{ ...rejected, finding: { ...rejection, base: 'old' } }] },
  ]
  for (const change of changes) {
    const site = parked()
    site.before = () => change(site)
    assert.equal(reconcileTicket(event, site).status, 'withheld', String(change))
    assert.equal(site.state.notifications.size, 0)
  }
})

test('a timed hold with a missing owner is flagged until expiry, leaving a manual hold', () => {
  const site = host()
  site.state.holds.timed = { version: 'timer', actor: 'old owner', reason: 'maintenance', untilMs: 11, ownerExited: true }
  reconcileTicket(pause, site)
  const first = reconcileTicket(wake, site)
  assert.equal(first.view?.orphaned, 'timer')
  assert.equal(first.view?.pauses.length, 2)
  site.state.atMs = 11
  const next = reconcileTicket(wake, site)
  assert.equal(next.view?.orphaned, undefined)
  assert.equal(next.view?.pauses.length, 1)
  assert.equal(site.state.notifications.size, 0)
})

test('an invalid timed hold deadline is not evidence of expiry', () => {
  for (const untilMs of [-1, NaN]) {
    const site = host()
    site.state.holds.timed = { version: 'clock', actor: 'owner', reason: 'review', untilMs, ownerExited: true }
    const result = reconcileTicket(wake, site)
    assert.equal(result.status, 'withheld')
    assert.equal(result.view?.orphaned, 'clock')
    assert.equal(site.state.notifications.size, 0)
  }
})

test('all six interleavings of two hold and release pairs, retried at each position', () => {
  const orders = [
    ['PRBU', ['P', '', 'B', '']],
    ['PBRU', ['P', 'PB', 'B', '']],
    ['PBUR', ['P', 'PB', 'P', '']],
    ['BUPR', ['B', '', 'P', '']],
    ['BPUR', ['B', 'PB', 'P', '']],
    ['BPRU', ['B', 'PB', 'B', '']],
  ] as const
  for (const [order, expected] of orders) {
    const site = host()
    for (const [index, op] of [...order].entries()) {
      const command = { ...({
        P: pause, B: block,
        R: { ...resume, target: site.state.holds.pause?.version ?? '' },
        U: { ...unblock, target: site.state.holds.block?.version ?? '' },
      })[op as 'P' | 'B' | 'R' | 'U'], revision: site.state.revision }
      assert.equal(reconcileTicket(command, site).status, 'applied', order)
      const first = structuredClone(site.state)
      const replay = reconcileTicket(command, site)
      assert.equal(replay.status, 'recovered', order)
      assert.deepEqual(site.state, first)
      const actual = (first.holds.pause ? 'P' : '') + (first.holds.block ? 'B' : '')
      assert.equal(actual, expected[index], order)
      assert.equal(first.receipts.size, index + 1)
      assert.equal(first.notifications.size, 0)
      assert.equal(reconcileTicket(wake, host(first)).status, actual ? 'withheld' : 'applied')
    }
  }
})

test('seven queued checks and an old change request cannot cancel a check or replace the worker', () => {
  const site = host()
  site.state.evidence.prs = Array.from({ length: 7 }, (_, i) => ({
    ...pull, id: String(8 + i), state: 'checks', contribution: 'current',
  }))
  const before = structuredClone(site.state)
  for (const pr of before.evidence.prs) {
    const old = { ...event, pull: { id: pr.id, base: pr.base, head: 'superseded' } }
    assert.equal(reconcileTicket(old, site).status, 'withheld')
    assert.equal(reconcileTicket({ ...wake, pull: { ...pull, id: pr.id } }, site).status, 'withheld')
  }
  assert.deepEqual(site.state, before)
})

test('current evidence wins over an obsolete label, prior approval or a wake for another generation', () => {
  const site = parked()
  site.state.evidence.closed = true
  site.state.evidence.labels = ['in progress', 'aiur:paused']
  const done = reconcileTicket(event, site)
  assert.equal(done.view?.phase, 'closed')
  assert.equal(done.view?.delivered, null)
  site.state.evidence.closed = false
  site.state.evidence.labels = []
  site.state.generation = '4'
  site.grant!.generation = '4'
  assert.equal(reconcileTicket(event, site).status, 'withheld')
  site.state.evidence.prs = [{ ...pull, state: 'review', contribution: 'fix' }]
  assert.equal(reconcileTicket({ ...event, generation: '4' }, site).status, 'withheld')
  site.state.evidence.proof = 'merged'
  site.state.evidence.prs = [{ ...pull, state: 'merged', contribution: 'fix' }]
  site.state.evidence.steps = []
  site.state.evidence.closed = true
  assert.equal(reconcileTicket({ ...event, generation: '4' }, site).view?.delivered, true)
  assert.equal(site.state.notifications.size, 0)
})

test('a client without local history recovers the branch and original attempt without granting a retry', () => {
  for (const attempt of ['queued', 'unknown', 'running', 'stopped'] as const) {
    const site = host()
    site.state.evidence.prs = []
    site.state.evidence.attempt = attempt
    site.state.evidence.confirmedLaunch = attempt === 'running' || attempt === 'stopped'
    const read = reconcileTicket({ ...wake, pull: undefined }, site)
    assert.equal(read.view?.attempt, 'job')
    assert.equal(read.view?.publishedHead, 'h')
    assert.equal(read.view?.disposition, attempt)
    assert.equal(read.status, 'withheld')
    assert.equal(site.state.notifications.size, 0)
    assert.equal(site.state.receipts.size, 0)
  }
})

test('incomplete authority or launch facts never clear a stop or grant a review', () => {
  const changes: ((s: Host) => void)[] = [
    s => { s.state.evidence.owner = 'unknown' },
    s => { s.state.evidence.attempt = 'unknown' },
    s => { s.state.evidence.children = [null] },
    s => { s.state.evidence.complete = false },
    s => { s.state.evidence.granted = false },
    s => { s.grant = null },
    s => { s.grant!.actions = 'unblock requestReview' as unknown as ['unblock', 'requestReview'] },
    s => { s.grant!.expiresAtMs = Number.NaN },
    s => { s.supported = false },
  ]
  for (const change of changes) {
    const site = host()
    reconcileTicket(block, site)
    change(site)
    const before = structuredClone(site.state)
    assert.equal(reconcileTicket({ ...unblock, revision: 'v1+' }, site).status, 'withheld', String(change))
    assert.deepEqual(site.state, before)
    const free = host()
    change(free)
    assert.equal(reconcileTicket(wake, free).status, 'withheld')
    assert.equal(free.state.notifications.size, 0)
  }
})

test('a replacement wait cannot spend a second turn on the same finding', () => {
  const site = parked()
  assert.equal(reconcileTicket(event, site).status, 'applied')
  site.state.wait!.id = 'later'
  assert.equal(reconcileTicket({ ...event, wait: 'later' }, site).status, 'withheld')
  assert.equal(site.state.notifications.size, 1)
  site.state.evidence.prs = [{ ...rejected, finding: { ...rejection, revision: 'new' } }]
  assert.equal(reconcileTicket({ ...event, wait: 'later', finding: 'new' }, site).status, 'applied')
  assert.equal(site.state.notifications.size, 2)
})

test('an unverified finding cannot wake the writer even if preview treats it as actionable', () => {
  const site = parked()
  site.state.evidence.prs = [{ ...rejected, finding: { ...rejection, handled: undefined as unknown as boolean } }]
  assert.equal(decide(site.state).action, 'repair')
  assert.equal(reconcileTicket(event, site).status, 'withheld')
  assert.equal(site.state.notifications.size, 0)
})

test('another worker sees a persisted pause or block before any action, with no new tracker label', () => {
  for (const intent of [pause, block]) {
    const site = host()
    Object.assign(site.state.evidence, { confirmedLaunch: false, owner: 'free', attempt: 'none', prs: [] })
    assert.equal(decide(site.state).action, 'start')
    const stopped = reconcileTicket(intent, site)
    assert.equal(stopped.status, 'applied')
    const fresh = decide(structuredClone(site.state))
    assert.deepEqual([fresh.action, fresh.eligible, fresh.runnable], ['none', false, []])
    assert.deepEqual([fresh.pauses, fresh.blockers], [stopped.view?.pauses, stopped.view?.blockers])
    assert.deepEqual(site.state.evidence.labels, [])
  }
})

test('the same journal blocks a fresh review until a valid timed stop has elapsed', () => {
  const state = journal()
  const held = { version: 'v0', actor: 'owner', reason: 'maintenance' }
  for (const untilMs of [11, -1, NaN, 0.5, Infinity, 10]) {
    state.holds.timed = { ...held, untilMs, ownerExited: true }
    assert.equal(decide(structuredClone(state)).action, untilMs === 10 ? 'requestReview' : 'none')
  }
  state.holds.pause = held
  assert.equal(decide(structuredClone(state)).action, 'none')
})

test('reusing a past control revision would allow an old release to clear a new stop', () => {
  for (const [put, release] of [[pause, resume], [block, unblock]] as const) {
    const a = host()
    assert.equal(reconcileTicket(put, a).status, 'applied')
    assert.equal(reconcileTicket({ ...release, revision: 'v1+' }, a).status, 'applied')
    const next = { ...put, revision: 'v1++', key: 'replacement' }
    for (const revision of ['v1', 'v1+']) {
      const stale: ReconcileAuthority = { transact(_, apply) { return apply(a.state, a.grant, revision) } }
      assert.equal(reconcileTicket(next, stale).status, 'withheld')
      assert.equal(a.state.revision, 'v1++')
    }
    assert.equal(reconcileTicket(next, a).status, 'applied')
    assert.equal(reconcileTicket({ ...release, revision: 'v1+++', key: 'late' }, a).status, 'withheld')
    assert.equal(a.state.holds[put.kind]?.version, 'v1+++')
  }
})

test('a reviewer can reopen a finished step when no stop could apply to the finding', () => {
  for (const steps of [[], [{ ...enumerated, id: 'other' }], [{ ...enumerated, id: 'other', deferred: 'waiting' }]]) {
    const site = parked()
    site.state.evidence.steps = steps
    site.state.evidence.prs = [{ ...rejected, finding: { ...rejection, step: 'completed' } }]
    const allowed = !steps.some(step => 'deferred' in step)
    assert.equal(reconcileTicket(event, site).status, allowed ? 'applied' : 'withheld')
    assert.equal(site.state.notifications.size, Number(allowed))
  }
})
