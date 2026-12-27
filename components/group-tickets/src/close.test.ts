import assert from 'node:assert/strict'
import test from 'node:test'
import { read } from '../../group-tracker/src/tracker.ts'
import { request, type Project } from '../../request/request-service/open.ts'
import { claim, type ConditionalStore, type RepositoryState } from '../../work-claims/src/claim.ts'
import { changeHolder } from '../../work-claims/src/transfer.ts'
import { decide } from './decide.ts'
import { closeIfCurrent, type CloseIntent, type CloseRecord, type CloseStore, type TerminalProof } from './close.ts'

// Simulated conditional tracker, authority time and verified landing receipts.
const ticket = { scope: 'team/repo', ref: 'T', revision: 'r1', generation: '3' }
const child = { ...ticket, ref: 'asset', revision: 'r7', generation: '2' }
const member = { id: '8', head: 'reviewed', base: 'base', commit: 'squash' }
const noChange = { ...ticket, kind: 'noChange', id: 'verified check', children: [] } as const
const merged = { ...ticket, kind: 'merged', id: 'landing proof', children: [child],
  target: 'main', members: [member] } as const
const cancelled = { ...ticket, kind: 'cancelled', id: 'owner decision' } as const

function intent(proof: TerminalProof = noChange): CloseIntent {
  return { ...ticket, holder: 'writer', claimGeneration: '8', key: 'operation', proof: structuredClone(proof) }
}

function record(proof: TerminalProof = noChange): CloseRecord {
  const landing = proof.kind === 'merged'
  return {
    ...ticket, atMs: 10, target: 'main', conditional: true, held: false,
    accepted: true, unpublished: false, postLanding: 'unverified',
    grant: { ...ticket, holder: 'writer', claimGeneration: '8', expiresAtMs: 20,
      action: proof.kind === 'cancelled' ? 'cancel' : 'close' },
    evidence: {
      complete: true, closed: false, confirmedLaunch: true, attempt: 'stopped',
      owner: 'self', granted: true, ready: false, automatic: false, competingOffer: false,
      labels: [], steps: [], proof: structuredClone(proof),
      children: landing ? [{ ...child, closed: true, delivered: true }] : [],
      prs: landing ? [{ ...member, state: 'merged' }] : [],
    },
  }
}

type Site = CloseStore & {
  state: CloseRecord, reads: number, transactions: number, writes: number,
  before: () => void, after: () => void, loseReply: boolean, readable: boolean,
}

function host(state = record()) {
  const site: Site = {
    state, reads: 0, transactions: 0, writes: 0, loseReply: false, readable: true,
    before: () => {}, after: () => {},
    read() {
      site.reads++
      return site.readable ? structuredClone(site.state) : null
    },
    transact(_, apply) {
      site.transactions++
      site.before()
      const working = structuredClone(site.state)
      apply(working, 'r2')
      if (!site.state.evidence.closed && working.evidence.closed) site.writes++
      site.state = working
      site.after()
      if (site.loseReply) throw Error('reply lost')
    },
  }
  return site
}

test('ticket 3 closes once under a current claim at 8, never an expired claim at 7', () => {
  const site = host()
  assert.equal(closeIfCurrent({ ...intent(), claimGeneration: '7' }, site).delivered, null)
  assert.equal(site.writes, 0)
  const answer = closeIfCurrent(intent(), site)
  assert.equal(answer.status, 'Done')
  assert.equal(answer.delivered, true)
  assert.equal(site.state.evidence.closed, true)
  assert.equal(site.state.revision, 'r2')
  assert.equal(site.writes, 1)
  assert.equal(site.reads, 3)
  assert.deepEqual(closeIfCurrent(intent(), site), answer)
  assert.equal(site.transactions, 1)
  assert.equal(site.writes, 1)
})

test('generation 4 proof after reopen to 5 closes nothing, current cancellation never releases dependents', () => {
  const obsolete = { ...merged, generation: '4' }
  const old = { ...intent(obsolete), generation: '4' }
  const current = { ...cancelled, generation: '5' }
  const next = { ...intent(current), generation: '5' }
  const site = host(record(current))
  site.state.generation = site.state.grant!.generation = '5'
  site.state.evidence.steps = [{ id: 'required' }]
  site.state.evidence.labels = ['aiur:paused']
  site.state.accepted = false
  assert.equal(closeIfCurrent(old, site).delivered, null)
  assert.equal(closeIfCurrent({ ...old, generation: '5' }, site).delivered, null)
  assert.equal(site.transactions, 0)
  assert.equal(site.writes, 0)
  const cancelledTicket = closeIfCurrent(next, site)
  assert.equal(cancelledTicket.status, 'Done')
  assert.equal(cancelledTicket.delivered, false)
  assert.equal(site.writes, 1)
  assert.deepEqual(closeIfCurrent(next, site), cancelledTicket)
  assert.equal(site.writes, 1)
  const dependent = record().evidence
  const prerequisites = [{ id: ticket.ref, delivered: cancelledTicket.delivered }]
  const three = decide({ ...ticket, atMs: 15, evidence: { ...dependent,
    steps: ['audio', 'physics', 'input'].map(id => ({ id, prerequisiteCoverage: 'complete' as const, prerequisites })), children: [], proof: null,
    ready: true, automatic: true, attempt: 'none', confirmedLaunch: false, owner: 'free' } })
  assert.deepEqual(three.runnable, [])
  assert.equal(three.blockers.length, 3)
  assert.equal(three.action, 'none')
})

test('one proven merge closes once after an ambiguous result, with an independent unverified production check', () => {
  const site = host(record(merged))
  site.loseReply = true
  const input = intent(merged)
  const result = closeIfCurrent(input, site)
  assert.equal(result.status, 'Done')
  assert.equal(result.delivered, true)
  assert.equal(result.postLanding, 'unverified')
  assert.equal(site.writes, 1)
  assert.equal(site.reads, 2)
  const other = host(structuredClone(site.state))
  assert.deepEqual(closeIfCurrent(input, other), result)
  assert.equal(other.transactions, 0)
  assert.equal(other.writes, 0)
  other.state.postLanding = 'failed'
  const later = closeIfCurrent(input, other)
  assert.equal(later.status, 'Done')
  assert.equal(later.delivered, true)
  assert.equal(later.postLanding, 'failed')
  assert.equal(other.writes, 0)
})

test('no result from a missing readback, then one exact receipt on a cold client', () => {
  const site = host(record(merged))
  site.after = () => { site.readable = false }
  const lost = closeIfCurrent(intent(merged), site)
  assert.deepEqual(lost, { status: 'uncertain', delivered: null })
  assert.equal(site.writes, 1)
  const other = host(structuredClone(site.state))
  const replay = closeIfCurrent(intent(merged), other)
  assert.equal(replay.status, 'Done')
  assert.equal(other.writes, 0)
  replay.receipt.intent.proof.id = 'copy'
  assert.equal(other.state.receipt?.intent.proof.id, merged.id)
})

test('a late close cannot write after a transaction returns or throws', async () => {
  for (const broken of ['promise', 'throw', 'empty']) {
    const site = host()
    const before = structuredClone(site.state)
    let called = false
    site.transact = (_, apply) => {
      const pending = Promise.resolve().then(() => {
        called = true
        apply(site.state, 'later')
      })
      if (broken === 'throw') throw Error('connection lost')
      if (broken === 'promise') return pending
    }
    assert.deepEqual(closeIfCurrent(intent(), site), { status: 'uncertain', delivered: null })
    await Promise.resolve()
    assert.equal(called, true)
    assert.deepEqual(site.state, before, broken)
  }
})

test('an asynchronous adapter cannot report a provisional write as Done', async () => {
  const site = host()
  site.transact = async (_, apply) => {
    const saved = structuredClone(site.state)
    apply(site.state, 'tentative')
    await Promise.resolve()
    site.state = saved
  }
  const result = closeIfCurrent(intent(), site)
  await Promise.resolve()
  assert.equal(site.state.evidence.closed, false)
  assert.deepEqual(result, { status: 'uncertain', delivered: null })
})

test('promise fields are neither a live grant nor proof of committed closure', () => {
  for (const delay of [1, 2]) {
    const site = host()
    const read = site.read
    site.read = ticket => {
      const snapshot = read(ticket)
      if (site.reads !== delay) return snapshot
      assert.ok(snapshot)
      return Object.assign(Promise.resolve(null), snapshot)
    }
    assert.deepEqual(closeIfCurrent(intent(), site), { status: 'uncertain', delivered: null })
    assert.equal(site.writes, delay - 1)
    site.read = read
    assert.equal(closeIfCurrent(intent(), site).status, 'Done')
    assert.equal(site.writes, 1)
  }
})

test('a refused close cannot run again against a different grant inside one transaction', () => {
  const site = host()
  site.transact = (_, apply) => {
    apply({ ...site.state, grant: null }, 'refused')
    apply(site.state, 'replacement')
  }
  assert.equal(closeIfCurrent(intent(), site).status, 'uncertain')
  assert.equal(site.state.evidence.closed, false)
})

test('proof, children, sibling PRs and authority are independently rechecked at the effect', () => {
  const cases: Record<string, (t: CloseRecord) => void> = {
    'missing authority': t => { t.grant = null },
    'another writer': t => { t.grant!.holder = 'other' },
    'same holder after transfer': t => { t.grant!.claimGeneration = '9' },
    'other scope': t => { t.grant!.scope = 'another' },
    'cancellation only': t => { t.grant!.action = 'cancel' },
    'authority revoked': t => { t.evidence.granted = false },
    'claim expired': t => { t.atMs = 20 },
    'invalid clock': t => { t.atMs = -1 },
    'unsupported': t => { t.conditional = false },
    'wrong repository': t => { t.scope = 'foreign' },
    'another ticket': t => { t.ref = 'other' },
    'new tracker revision': t => { t.revision = 'new' },
    'reopened': t => { t.generation = '4' },
    'removed proof': t => { t.evidence.proof = null },
    'new proof': t => { t.evidence.proof!.id = 'new' },
    'proof for another ticket': t => { t.evidence.proof!.ref = 'Z' },
    'another proof kind': t => { t.evidence.proof = noChange },
    'same proof id, changed verified commit': t => {
      const proof = t.evidence.proof
      assert.ok(proof?.kind === 'merged')
      proof.members[0].commit = 'other'
    },
    'missing child listing': t => { t.evidence.children = [] },
    'unclosed child': t => { t.evidence.children[0].closed = false },
    'unknown child state': t => { t.evidence.children[0].closed = null },
    'cancelled child': t => { t.evidence.children[0].delivered = false },
    'reopened child': t => { t.evidence.children[0].generation = '3' },
    'different child': t => { t.evidence.children[0].ref = 'new' },
    'child revision moved': t => { t.evidence.children[0].revision = 'later' },
    'new required child': t => { t.evidence.children = [...t.evidence.children, { ...child, ref: 'new', closed: true, delivered: true }] },
    'incomplete sibling listing': t => { t.evidence.complete = false },
    'unlisted PR': t => { t.evidence.prs = [] },
    'extra sibling': t => { t.evidence.prs = [...t.evidence.prs, { ...member, id: '9', state: 'review' }] },
    'another merged member': t => { t.evidence.prs = [...t.evidence.prs, { ...member, id: '9', state: 'merged' }] },
    'not landed': t => { t.evidence.prs[0].state = 'review' },
    'head drift': t => { t.evidence.prs[0].head = 'new' },
    'base drift': t => { t.evidence.prs[0].base = 'new' },
    'other target': t => { t.target = 'feature' },
    'missing target commit': t => { t.evidence.prs[0].commit = undefined },
    'other squash': t => { t.evidence.prs[0].commit = 'other' },
    'protected hold': t => { t.held = true },
    'hold unknown': t => { t.held = null },
    'native pause': t => { t.evidence.labels = ['Aiur:Paused'] },
    'native block': t => { t.evidence.labels = ['aiur:blocked'] },
    'remaining work': t => { t.evidence.steps = [{ id: 'unpublished' }] },
    'offline worker with edits': t => { t.unpublished = true },
    'offline worker with no report': t => { t.unpublished = null },
    'unaccepted scope': t => { t.accepted = false },
    'acceptance unknown': t => { t.accepted = null },
    'worker state unknown': t => { t.evidence.attempt = 'unknown' },
    'invalid worker status': t => { t.evidence.attempt = 'offline' as 'unknown' },
  }
  for (const [name, change] of Object.entries(cases)) {
    for (const when of ['read', 'write']) {
      const site = host(record(merged))
      if (when === 'read') change(site.state)
      else site.before = () => change(site.state)
      const answer = closeIfCurrent(intent(merged), site)
      assert.equal(answer.delivered, null, when + ' ' + name)
      assert.equal(site.transactions, when === 'read' ? 0 : 1, when + ' ' + name)
      assert.equal(site.writes, 0, when + ' ' + name)
      assert.equal(site.state.evidence.closed, false, name)
      assert.equal(site.state.receipt, undefined)
    }
  }
})

test('tracker time cannot move backwards between the grant check and closure', () => {
  const site = host()
  site.before = () => { site.state.atMs-- }
  assert.equal(closeIfCurrent(intent(), site).status, 'uncertain')
  assert.equal(site.writes, 0)
})

test('a competing closure never counts as this intent, even with the same proof and key', () => {
  for (const competitor of [
    { ...intent(merged), holder: 'second writer' },
    { ...intent(merged), claimGeneration: '9' },
    { ...intent(merged), key: 'a different operation' },
    { ...intent(merged), scope: 'another repo' },
    { ...intent(merged), proof: { ...merged, id: 'a different proof' } },
    undefined,
  ]) {
    const site = host(record(merged))
    site.before = () => {
      site.state.evidence.closed = true
      site.state.revision = 'r2'
      if (competitor) site.state.receipt = { intent: competitor, revision: 'r2' }
    }
    const result = closeIfCurrent(intent(merged), site)
    assert.equal(site.writes, 0)
    assert.deepEqual(result, { status: 'uncertain', delivered: null })
    assert.deepEqual(closeIfCurrent(intent(merged), site), result)
    assert.equal(site.transactions, 1)
  }
})

test('readback binds the actual write revision, complete proof and delivery of each required child', () => {
  const changes: Record<string, (t: CloseRecord) => void> = {
    'no receipt': t => { t.receipt = undefined },
    'writer changed': t => { t.receipt!.intent.holder = 'B' },
    'different operation': t => { t.receipt!.intent.key = 'alien' },
    'reopened': t => { t.generation = '4' },
    'open': t => { t.evidence.closed = false },
    'another scope': t => { t.scope = 'other repo' },
    'stale receipt': t => { t.revision = 'other' },
    'substituted revision': t => { t.revision = t.receipt!.revision = 'later' },
    'different decision': t => { t.evidence.proof = cancelled },
    'another verified result': t => { t.evidence.proof!.id = 'new' },
    'child still open': t => { t.evidence.children[0].closed = false },
    'child cancelled': t => { t.evidence.children[0].delivered = false },
    'partial membership': t => { t.evidence.complete = false },
    'unpublished work found': t => { t.unpublished = true },
    'new claim waiting to launch': t => { t.evidence.attempt = 'queued' },
    'work resumed': t => { t.evidence.attempt = 'running' },
    'waiting for review': t => { t.evidence.attempt = 'waiting' },
    'native hold': t => { t.evidence.labels = ['AIUR:Blocked'] },
    'protected hold': t => { t.held = true },
    'target changed': t => { t.target = 'feature' },
    'head changed': t => { t.evidence.prs[0].head = 'other' },
  }
  for (const [name, change] of Object.entries(changes)) {
    const site = host(record(merged))
    site.after = () => change(site.state)
    const result = closeIfCurrent(intent(merged), site)
    assert.equal(site.writes, 1, name)
    assert.deepEqual(result, { status: 'uncertain', delivered: null }, name)
  }
})

test('in-place substitution cannot change the agreed proof during the transaction or on readback', () => {
  const site = host(record(merged))
  const input = intent(merged)
  site.state.evidence.proof = input.proof
  site.before = () => {
    const proof = input.proof
    assert.ok(proof.kind === 'merged')
    proof.members[0].commit = 'substitution'
    site.state.evidence.prs[0].commit = 'substitution'
  }
  assert.equal(closeIfCurrent(input, site).delivered, null)
  assert.equal(site.writes, 0)
  const after = host(record(merged))
  const original = intent(merged)
  after.after = () => {
    original.proof.id = 'replacement'
    after.state.receipt!.intent.proof.id = 'replacement'
    after.state.evidence.proof!.id = 'replacement'
  }
  assert.equal(closeIfCurrent(original, after).delivered, null)
  assert.equal(after.writes, 1)
})

test('each linked PR needs its own verified landing, even in a jointly passing batch', () => {
  const second = { id: '9', head: 'sibling', base: 'base', commit: 'same squash' }
  const both = { ...merged, members: [member, second] }
  const proofCases = [
    [both, true],
    [merged, false],
    [{ ...merged, members: [member, member] }, false],
    [{ ...merged, members: [{ ...member, head: 'other' }, second] }, false],
    [{ ...merged, members: [member, { ...second, commit: '' }] }, false],
    [{ ...merged, members: [member, second], target: 'feature' }, false],
    [{ ...merged, members: [], target: 'main' }, false],
  ] as const
  for (const [proof, allowed] of proofCases) {
    const site = host(record(proof))
    site.state.evidence.prs = [{ ...second, state: 'merged' }, { ...member, state: 'merged' }]
    for (let i = 0; i < 2; i++) {
      const answer = closeIfCurrent(intent(proof), site)
      assert.equal(answer.delivered, allowed ? true : null)
      assert.equal(site.writes, allowed ? 1 : 0)
    }
  }
  const unknown = host(record(both))
  unknown.state.evidence.prs = [{ ...member, state: 'merged' }, { ...second, state: 'checks' }]
  assert.equal(closeIfCurrent(intent(both), unknown).delivered, null)
  assert.equal(unknown.writes, 0)
  unknown.state.evidence.prs[1].state = 'merged'
  assert.equal(closeIfCurrent(intent(both), unknown).delivered, true)
  assert.equal(unknown.writes, 1)
})

test('no-change needs complete evidence of no remaining work, including unpublished edits', () => {
  for (const change of [
    (t: CloseRecord) => { t.evidence.prs = [{ ...member, state: 'merged' }] },
    (t: CloseRecord) => { t.evidence.steps = [{ id: 'work' }] },
    (t: CloseRecord) => { t.evidence.proof = null },
    (t: CloseRecord) => { t.evidence.complete = false },
    (t: CloseRecord) => { t.unpublished = true },
    (t: CloseRecord) => { t.unpublished = null },
    (t: CloseRecord) => { t.evidence.attempt = 'running' },
    (t: CloseRecord) => { t.evidence.owner = 'unknown' },
    (t: CloseRecord) => { t.grant!.expiresAtMs = 10 },
    (t: CloseRecord) => { t.grant!.expiresAtMs = Number.NaN },
    (t: CloseRecord) => { t.conditional = false },
  ]) {
    const site = host()
    change(site.state)
    assert.equal(closeIfCurrent(intent(), site).delivered, null)
    assert.equal(site.transactions, 0)
    assert.equal(site.writes, 0)
  }
})

test('cancellation is separately authorized and bound to the current revision at the write', () => {
  const cases: ((t: CloseRecord) => void)[] = [
    t => { t.grant!.action = 'close' }, t => { t.grant!.holder = 'other' },
    t => { t.grant!.generation = '4' }, t => { t.grant!.claimGeneration = '9' },
    t => { t.conditional = false }, t => { t.evidence.granted = false },
    t => { t.evidence.proof = null }, t => { t.evidence.proof = noChange },
    t => { t.revision = 'later' }, t => { t.grant = null },
  ]
  for (const change of cases) {
    const site = host(record(cancelled))
    site.before = () => change(site.state)
    assert.equal(closeIfCurrent(intent(cancelled), site).delivered, null)
    assert.equal(site.transactions, 1)
    assert.equal(site.writes, 0)
  }
})

test('the tracker identity follows a real claim transfer, one close and a separate follow-up Request', async () => {
  const target = { provider: 'github', instance: 'github.com', project: ticket.scope, nativeId: '7' }
  const native = await read({ ...target, fields: [] }, async () => ({
    ...target, generation: '3', revision: 'r1', state: 'open', values: {},
    labels: { items: [], coverage: 'complete' },
  }))
  assert.ok(native.kind === 'ok' && native.generation && native.labels)
  const binding = { scope: target.project, ref: native.ref, generation: native.generation, revision: native.revision }
  const verified = { ...merged, ...binding }
  const repository: RepositoryState = { leases: new Map(), receipts: new Map() }
  const leases: ConditionalStore = { transact: (_, apply) => apply(repository, 10) }
  const work = { repoId: target.project, workKey: native.ref, holder: 'writer', scopes: ['ticket'], ttlMs: 10 }
  const initial = claim({ ...work, action: 'acquire', op: 'acquire', expectedGeneration: '0' }, leases)
  assert.ok(typeof initial === 'object')
  const first = { ...intent(verified), ...binding, claimGeneration: initial.generation }
  const site = host({ ...record(verified), ...binding })
  site.state.evidence.labels = native.labels
  site.state.evidence.closed = native.lifecycle === 'Done'
  site.state.evidence.complete = native.coverage.labels === 'complete' && native.coverage.incarnation === 'complete'
  const refresh = () => {
    const grant = repository.leases.get(native.ref)
    assert.ok(grant && grant.scopes.includes('ticket'))
    site.state.grant = { ...binding, holder: grant.holder, claimGeneration: grant.generation,
      expiresAtMs: grant.expiresAtMs, action: 'close' }
  }
  refresh()
  site.before = () => {
    changeHolder({ ...work, action: 'transfer', nextHolder: 'successor',
      op: 'transfer', expectedGeneration: initial.generation }, leases)
    refresh()
  }
  assert.equal(closeIfCurrent(first, site).delivered, null)
  assert.equal(site.writes, 0)
  assert.equal(site.state.grant?.holder, 'successor')
  site.before = refresh
  const second = { ...first, key: 'finish', holder: 'successor', claimGeneration: site.state.grant.claimGeneration }
  const project: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  for (let i = 0; i < 2; i++) {
    const result = closeIfCurrent(second, site)
    assert.ok(result.status === 'Done' && result.delivered)
    assert.equal(result.postLanding, 'unverified')
    const receipt = request.open({ transact: (_, apply) => apply(project, second.holder, 12) }, {
      request_id: 'check/' + native.ref, key: result.receipt.intent.key, revision: 1,
      evidenceHash: result.receipt.intent.proof.id, question: 'Verify the production result?',
      blocking: false, provisionalOption: 'unverified', options: ['passed', 'unverified'],
      responder: { user: 'operator' },
    })
    assert.ok(typeof receipt === 'object')
  }
  assert.equal(site.writes, 1)
  assert.equal(project.notifications.size, 1)
  assert.equal(closeIfCurrent(first, site).delivered, null)
})

test('the parent needs both closed and delivered for each child in either observation order', () => {
  const sibling = { ...child, ref: 'second' }
  const both = { ...merged, children: [child, sibling] }
  const outcomes = [
    { closed: true, delivered: true }, { closed: true, delivered: false },
    { closed: false, delivered: true }, { closed: false, delivered: false },
    { closed: null, delivered: true }, { closed: true, delivered: null },
    { closed: null, delivered: null }, { closed: false, delivered: null }, { closed: null, delivered: false },
  ]
  let cases = 0
  for (const [a, left] of outcomes.entries()) for (const [b, right] of outcomes.entries()) {
    for (const reverse of [false, true]) {
      const site = host(record(both))
      const children = [{ ...child, ...left }, { ...sibling, ...right }]
      site.state.evidence.children = reverse ? children.reverse() : children
      const result = closeIfCurrent(intent(both), site)
      const expected = a === 0 && b === 0
      assert.equal(result.delivered, expected ? true : null)
      assert.equal(site.writes, expected ? 1 : 0)
      cases++
    }
  }
  assert.equal(cases, 162)
})

test('malformed identities, duplicate children or an unrecognized proof cannot authorize an effect', () => {
  const malformed: TerminalProof[] = [
    { ...merged, members: [{ ...member, id: '' }] },
    { ...merged, members: [{ ...member, base: '' }] },
    { ...merged, members: [{ ...member, head: '' }] },
    { ...merged, members: [{ ...member, commit: '' }] },
    { ...merged, target: ' ' },
    { ...merged, children: [child, child] },
    { ...merged, id: '' },
    { ...merged, kind: 'exit' } as unknown as TerminalProof,
  ]
  for (const proof of malformed) {
    const site = host(record(proof))
    if (proof.kind === 'merged') {
      site.state.evidence.children = proof.children.map(c => ({ ...c, closed: true, delivered: true }))
      site.state.evidence.prs = proof.members.map(p => ({ ...p, state: 'merged' }))
      site.state.target = proof.target
    }
    assert.equal(closeIfCurrent(intent(proof), site).delivered, null)
    assert.equal(site.writes, 0)
  }
  for (const change of [{ ref: '' }, { scope: ' ' }, { holder: '' }, { claimGeneration: '' },
    { generation: '' }, { revision: '' }, { key: '' }]) {
    const site = host()
    assert.equal(closeIfCurrent({ ...intent(), ...change }, site).delivered, null)
    assert.equal(site.transactions, 0)
  }
})

test('no revision of a parent can serve as its own proof of child delivery', () => {
  for (const basis of [merged, noChange]) for (const item of [ticket, { ...child, ref: ticket.ref }, { ...ticket, scope: 'other/repo' }]) {
    const proof = { ...basis, children: [item] }
    const site = host(record(proof))
    site.state.evidence.children = [{ ...item, closed: true, delivered: true }]
    const result = closeIfCurrent(intent(proof), site)
    const independent = item.scope !== ticket.scope
    assert.equal(result.delivered, independent ? true : null)
    assert.equal(site.writes, Number(independent))
  }
})
