// Installed consumers. Provider, target history, clock, tracker and post-release check are local fixtures.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { measure } from '@aiur/group-delivery/measure'
import { closeIfCurrent } from '@aiur/group-tickets/close'
import { mayStartStep } from '@aiur/group-tickets/reconcile'
import { admitLanding } from '@aiur/merge-queue/admit'
import { allowsProtectedWrite, enqueueReviewed } from '@aiur/merge-queue/enqueue'
import { confirmLanding } from '@aiur/merge-queue/observe-landing'
import { resumeQueue } from '@aiur/merge-queue/resume'
import { reviewForLanding } from '@aiur/review-policy/findings'

const repo = 'team/game', branch = 'main', policyRev = 'P'
const suite = { name: 'tests', producer: 'ci' }
const first = { pr: 8, head: 'A', base: 'B' }, second = { pr: 9, head: 'C', base: 'B' }

function plan({ pr, head, base }, approved = head, tested = base) {
  const target = { repo, branch, base, policyRev }
  const review = reviewForLanding({
    repository: repo, pr, head, author: 'writer', provenance: 'internal', linked: [], findings: [], policyRev,
    policy: { repository: repo, revision: policyRev, threshold: 2, mode: 'required', humanOnly: true,
      owner: 'owner', humans: ['owner'], tickets: [] },
    approvals: [{ by: 'owner', head: approved }], coverage: { reviews: true, findings: true, threads: true },
  }, { branch, base, queued: true, dropsOldApprovals: true, objections: [] })
  assert.equal(review.kind, 'resolved')
  return {
    key: String(pr), provider: 'native', generation: 4, method: 'squash', mode: 'after_approval',
    authorityRef: 'grant', proofRefs: [approved, tested], authorized: true, paused: false,
    admission: { ...target, actor: 'maintainer', principals: [], allowAuthorMerge: false,
      current: true, protected: true, enforced: true, writers: ['native'], required: [suite],
      members: [{ pr, head, draft: false, internal: true, author: 'writer', carried: [], review: review.receipt,
        checks: [{ ...suite, ...target, base: tested, head, pr, result: 'success' }] }] },
  }
}

function client(file, provider) {
  return {
    provider: 'native', atomic: true,
    transact(apply) {
      const db = new DatabaseSync(file)
      try {
        db.exec('BEGIN IMMEDIATE')
        const journal = deserialize(db.prepare('SELECT data FROM journal').get().data)
        const answer = apply(journal)
        db.prepare('UPDATE journal SET data=?').run(serialize(journal))
        db.exec('COMMIT')
        return answer
      } finally {
        db.close()
      }
    },
    async enqueue(intent, allowed) {
      provider.sends.push(intent.key)
      const current = intent.key === '8' ? first : provider.current
      if (!allowed({ ...plan(current), key: intent.key })) return { intent, kind: 'refused', complete: true }
      const result = { intent, kind: 'queued', entry: 'E' + intent.key, complete: true }
      provider.entries.set(intent.key, structuredClone(result))
      if (intent.key === provider.lose) {
        provider.lose = null
        throw Error('after durable insert')
      }
      return result
    },
    async lookup(intent) {
      provider.reads.push(intent.key)
      return structuredClone(provider.entries.get(intent.key))
    },
  }
}

// With no local run to attach to, only the recovered PR prevents a second dispatch.
function offer(starts, record) {
  const intent = record?.intent, member = intent?.members[0]
  const binding = { scope: repo, ref: intent?.key ?? 'fresh', generation: '1', actor: 'writer', claimGeneration: '2' }
  const grant = { ...binding, actions: ['start'], expiresAtMs: 60 }
  const step = { id: 'build', prerequisiteCoverage: 'complete', prerequisites: [] }
  const prs = member ? [{ id: String(member.pr), head: member.head, base: intent.base, state: 'checks', contribution: null }] : []
  const ticket = { ...binding, revision: 't1', atMs: 10, attempt: null, publishedHead: member?.head ?? null,
    holds: {}, receipts: new Map(), notifications: new Map(),
    evidence: { complete: true, closed: false, owner: 'self', granted: true, ready: true, automatic: true,
      competingOffer: false, confirmedLaunch: false, attempt: 'none', labels: [], children: [], steps: [step], prs, proof: null } }
  if (mayStartStep(ticket, grant, { ...binding, kind: 'start', step: step.id })) starts.push(binding.ref)
}

function initialize(file, record) {
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE journal (data BLOB NOT NULL)')
  db.prepare('INSERT INTO journal VALUES (?)').run(serialize(record))
  db.close()
}

async function recover(file, lose) {
  initialize(file, new Map())
  const starts = []
  offer(starts, null)
  const provider = { entries: new Map(), sends: [], reads: [], current: second, lose }
  const a = client(file, provider)
  const one = await enqueueReviewed(plan(first), a)
  const two = await enqueueReviewed(plan(second), a)
  assert.deepEqual([one.kind, two.kind], lose === '8' ? ['uncertain', 'blocked'] : ['queued', 'uncertain'])
  offer(starts, one)
  if (two.intent) offer(starts, two)
  const before = structuredClone(provider.entries)
  const b = client(file, provider)

  async function resume(candidate) {
    const record = await enqueueReviewed(plan(candidate), b)
    assert.equal(record.kind, 'queued')
    assert.equal(record.entry, 'E' + candidate.pr)
    offer(starts, record)
    return record
  }

  const queued = await resume(first)
  const pending = lose === '9' ? await resume(second) : null
  const newBase = follow(queued)
  const edited = checkNext(pending, newBase)
  if (!pending) {
    // The earlier uncertain entry blocked this submission. The target has advanced since then.
    provider.current = edited
    const staleCI = plan(edited, edited.head, second.base)
    assert.equal((await enqueueReviewed(staleCI, b)).kind, 'blocked')
    assert.equal((await enqueueReviewed(plan(edited, second.head), b)).kind, 'blocked')
    const fresh = await resume(edited)
    assert.equal(fresh.intent.base, newBase)
    assert.equal(fresh.intent.members[0].head, edited.head)
  }
  assert.deepEqual(starts, ['fresh'])
  assert.deepEqual(provider.sends, ['8', '9'])
  assert.deepEqual(provider.reads, [lose])
  assert.equal(provider.entries.size, 2)
  for (const [key, prior] of before) assert.deepEqual(provider.entries.get(key), prior)
}

function outcome(record, result, reached) {
  const request = { ...record.intent, entry: record.entry }
  const { base, members } = request
  const route = { kind: 'group', sha: 'group', entries: [request.entry] }
  const step = { parent: base, commit: 'S', tree: 'tested' }
  return confirmLanding(request, {
    history: { repo, branch, tip: reached ? step.commit : base, path: reached ? [step] : [] },
    mappings: [{
      test: { request, members, tree: step.tree, route, authorized: true, result },
      association: { repo, branch, base, commit: step.commit, route, members },
    }],
  })
}

function tracker(record) {
  const { base, members: [member], key } = record.intent
  const ticket = { scope: repo, ref: key, revision: 't1', generation: '1' }
  const writer = { holder: 'writer', claimGeneration: '2' }
  const pull = { id: String(member.pr), base, head: member.head, commit: 'S' }
  const expected = { ...ticket, kind: 'merged', id: record.entry, target: branch, members: [pull], children: [] }
  const intent = { ...ticket, ...writer, key: 'close-' + key, proof: expected }
  // Even a tracker that already says merged needs independent landing proof.
  const state = { ...ticket, atMs: 20, target: branch, conditional: true, held: false,
    accepted: true, unpublished: false, postLanding: 'unverified',
    grant: { ...ticket, ...writer, action: 'close', expiresAtMs: 60 },
    evidence: { complete: true, closed: false, confirmedLaunch: true, attempt: 'stopped',
      owner: 'self', granted: true, ready: false, automatic: false, competingOffer: false,
      labels: [], steps: [], proof: null, children: [], prs: [{ ...pull, state: 'merged' }] } }
  let writes = 0
  const close = () => closeIfCurrent(intent, {
    read: () => structuredClone(state),
    transact(_, apply) { apply(state, 't2'); writes++ },
  })
  function settle(read) {
    state.evidence.proof = read.kind === 'landed' ? {
      ...ticket, kind: 'merged', id: read.request.entry, target: read.request.branch, children: [],
      members: read.verifiedMembers.map(({ pr, head }) => ({ id: String(pr), head, base: read.request.base, commit: read.commit })),
    } : null
    return close()
  }
  return { state, settle, close, writes: () => writes }
}

function follow(record) {
  const { state, settle, close, writes } = tracker(record)
  const { key } = record.intent
  for (const read of [outcome(record, 'cancelled', false), outcome(record, 'cancelled', true), outcome(record, 'success', false)]) {
    assert.equal(read.kind, 'uncertain')
    assert.deepEqual(settle(read), { status: 'withheld', delivered: null })
  }
  assert.equal(writes(), 0)
  const landed = outcome(record, 'success', true)
  assert.equal(landed.kind, 'landed')
  const done = settle(landed)
  assert.equal(done.delivered, true)
  assert.equal(done.postLanding, 'unverified')
  const scope = ['factory', repo, branch]
  const event = (kind, source, at) => ({ scope, subject: key, source, kind, occurredMs: at, observedMs: at })
  const facts = [event('requested', 'request', 1), event('created', 'ticket', 5),
    event('merged', done.receipt.intent.proof.id, state.atMs)]
  function report() {
    const result = measure({ scope, fromMs: 0, untilMs: 60, facts, definitions: [], evidenceDigest: 'read-' + facts.length },
      visible => visible[1] === repo && visible[2] === branch)
    assert.deepEqual(result.gaps, [])
    return result.tickets.map(row => [row.subject, row.status, row.mergeMs, row.verificationMs])
  }
  assert.deepEqual(report(), [[key, 'merged', 15, null]])
  state.atMs = 45
  state.postLanding = 'passed'
  if (close().postLanding === 'passed') facts.push(event('verified', 'release-' + landed.commit, state.atMs))
  assert.deepEqual(report(), [[key, 'verified', 15, 44]])
  assert.equal(writes(), 1)
  return landed.commit
}

function checkNext(record, base) {
  const original = plan(second)
  const moved = { ...second, base }
  const now = plan(moved)
  if (record) {
    assert.equal(allowsProtectedWrite(record.intent, original), true)
    assert.equal(allowsProtectedWrite(record.intent, now), false)
  }
  assert.equal(admitLanding({ ...original.admission, base }).kind, 'stale')
  assert.equal(admitLanding(plan(moved, moved.head, second.base).admission).kind, 'blocked')
  assert.equal(admitLanding(now.admission).kind, 'preview')
  const edited = { ...moved, head: 'new' }
  assert.equal(admitLanding(plan(edited, second.head).admission).kind, 'blocked')
  assert.equal(admitLanding(plan(edited).admission).kind, 'preview')
  return edited
}

test('SIZE-15, OPS-17 and LAND-02 recover each lost reply, recheck after landing, reconcile a verified exit and hold a shared squash', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'landing-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const lost of ['8', '9']) await recover(join(dir, lost), lost)
  await recoverExit(join(dir, 'exit'))
  await shareSquash(dir)
  await interruptExit(join(dir, 'interrupted'))
  await waitForOwnRead(join(dir, 'unconfirmed'))
})

async function recoverExit(file) {
  initialize(file, { operations: new Map() })
  const edited = { ...first, head: 'revised', base: 'next' }
  const provider = { entries: new Map(), sends: [], reads: [], current: edited, lose: '8' }
  const fresh = { ...plan(edited), key: 'again' }
  let complete = false
  async function landing(request) {
    const tip = edited.base
    return {
      history: { repo, branch, tip, path: [{ parent: first.base, commit: tip, tree: 'other' }] }, mappings: [],
      exit: { request, tip, complete, active: [], open: true, removedWithoutLanding: true, reason: 'returned to draft' },
    }
  }
  function resume(next = []) {
    const store = client(file, provider)
    return resumeQueue(store, { ...store, landing }, next)
  }
  assert.equal((await resume([plan(first)]))[0].state, 'uncertain')
  assert.deepEqual((await resume([fresh])).map(r => r.state), ['queued', 'blocked'])
  complete = true
  const [left] = await resume()
  assert.equal(left.state, 'left')
  assert.deepEqual(left.followUp, {
    key: JSON.stringify([repo, branch, 'native', 4, '8', 'E8']), reason: 'returned to draft',
  })
  assert.deepEqual(await resume([plan(first)]), [left])
  const saved = client(file, provider).transact(({ operations }) => operations.get('8'))
  assert.deepEqual(saved.request, plan(first))
  assert.equal(saved.observation.kind, 'queued')
  assert.deepEqual(saved.settlement.followUp, left.followUp)
  const ticket = tracker(saved.observation)
  assert.deepEqual(ticket.settle(saved.settlement), { status: 'withheld', delivered: null })
  assert.equal(ticket.writes(), 0)
  for (const stale of [plan(edited, first.head), plan(edited, edited.head, first.base)])
    assert.equal((await resume([{ ...stale, key: fresh.key }])).at(-1).state, 'blocked')
  assert.deepEqual(provider.sends, ['8'])
  assert.deepEqual(provider.reads, ['8'])
  const admitted = await resume([fresh])
  assert.deepEqual(admitted.map(r => r.state), ['left', 'queued'])
  assert.deepEqual(admitted[0], left)
  assert.deepEqual(provider.sends, ['8', 'again'])
}

// One squash reported for two requests closes no further ticket, and the first receipt stays visible.
async function shareSquash(dir) {
  for (const together of [true, false]) {
    const file = join(dir, 'shared-' + together)
    initialize(file, { operations: new Map() })
    const provider = { entries: new Map(), sends: [], reads: [], current: second }
    async function resume(readers, next = []) {
      const store = client(file, provider)
      return resumeQueue(store, { ...store, async landing(request) {
        if (!readers.includes(request.key)) return
        const { base, members } = request, commit = 'S', tree = 'tested'
        const route = { kind: 'group', sha: 'group-' + request.key, entries: [request.entry] }
        return { history: { repo, branch, tip: commit, path: [{ parent: base, commit, tree }] },
          mappings: [{ test: { request, members, tree, route, authorized: true, result: 'success' },
            association: { repo, branch, base, commit, route, members } }] }
      } }, next)
    }
    const tickets = new Map()
    function close(lines) {
      for (const { key, state } of lines) {
        const { observation, settlement } = client(file, provider).transact(({ operations }) => operations.get(key))
        if (!tickets.has(key)) tickets.set(key, tracker(observation))
        if (state === 'landed') tickets.get(key).settle(settlement)
      }
      return [...tickets.values()].map(ticket => ticket.writes())
    }
    assert.deepEqual((await resume([], [plan(first), plan(second)])).map(r => r.state), ['queued', 'queued'])
    if (!together) assert.deepEqual(close(await resume(['8'])), [1, 0])
    const lines = await resume(['8', '9'])
    assert.deepEqual(lines.map(r => [r.state, r.commit, r.contest.receipt]),
      [['contested', undefined, together ? undefined : 'landed'], ['contested', undefined, undefined]])
    assert.deepEqual(close(lines), [together ? 0 : 1, 0])
    assert.deepEqual(await resume(['8', '9']), lines)
    assert.deepEqual(provider.sends, ['8', '9'])
  }
}

// An observer stops after it saved an exit. The landing that the next one reads closes no ticket.
async function interruptExit(file) {
  initialize(file, { operations: new Map() })
  const provider = { entries: new Map(), sends: [], reads: [], current: second }
  function resume(landing, next = []) {
    const store = client(file, provider)
    return resumeQueue(store, { ...store, landing }, next)
  }
  await resume(async () => undefined, [plan(first), plan(second)])
  const waiting = Promise.withResolvers()
  void resume(async request => {
    if (request.key === '8') return { history: { repo, branch, tip: 'X', path: [{ parent: first.base, commit: 'X', tree: 'other' }] }, mappings: [],
      exit: { request, tip: 'X', complete: true, active: [], open: true, removedWithoutLanding: true, reason: 'removed' } }
    waiting.resolve()
    return new Promise(() => {})
  })
  await waiting.promise
  const [line] = await resume(async request => {
    if (request.key !== '8') return
    const { base, members } = request, commit = 'S', tree = 'tested', route = { kind: 'group', sha: 'group', entries: [request.entry] }
    return { history: { repo, branch, tip: commit, path: [{ parent: base, commit, tree }] },
      mappings: [{ test: { request, members, tree, route, authorized: true, result: 'success' },
        association: { repo, branch, base, commit, route, members } }] }
  })
  assert.deepEqual([line.state, line.commit, line.followUp, line.contest.exit.reason], ['contested', undefined, undefined, 'removed'])
  const saved = client(file, provider).transact(({ operations }) => operations.get('8'))
  const ticket = tracker(saved.observation)
  // The record holds no landing that a caller could pass on by mistake.
  assert.notEqual(saved.settlement?.kind, 'landed')
  if (line.state === 'landed') ticket.settle(saved.settlement)
  assert.equal(ticket.writes(), 0)
}

// An observer stops after it saved a green chain. The next one closes no ticket before its own read proves the landing.
async function waitForOwnRead(file) {
  initialize(file, { operations: new Map() })
  const provider = { entries: new Map(), sends: [], reads: [], current: second }, tickets = new Map()
  async function resume(landing, next = []) {
    const store = client(file, provider), lines = await resumeQueue(store, { ...store, landing }, next)
    for (const { key, state } of lines) {
      const { observation, settlement } = client(file, provider).transact(({ operations }) => operations.get(key))
      if (!tickets.has(key)) tickets.set(key, tracker(observation))
      if (state === 'landed') tickets.get(key).settle(settlement)
    }
    return lines.map(({ key, state, check }) => [key, state, check?.commit, check?.result, tickets.get(key).writes()])
  }
  const admissions = []
  await resume(async request => { admissions.push(request) }, [plan(first), plan(second)])
  await resume(async request => { admissions.push(request) })
  const [a, b] = admissions.slice(-2), members = [...a.members, ...b.members], entries = [a.entry, b.entry]
  const chain = result => ({ admissions: [a, b], history: { repo, branch, tip: 'T',
    path: [{ parent: a.base, commit: 'S', tree: 'one' }, { parent: 'S', commit: 'T', tree: 'two' }] },
  mappings: [a, b].map((request, i) => {
    const route = { kind: 'group', sha: 'group-' + i, entries: entries.slice(0, i + 1) }
    return { test: { request, members: members.slice(0, i + 1), tree: ['one', 'two'][i], route, authorized: true, result: i ? result : 'success' },
      association: { repo, branch, base: a.base, commit: ['S', 'T'][i], route, members: request.members } }
  }) })
  const waiting = Promise.withResolvers()
  void resume(async request => {
    if (request.key === '8') return chain('success')
    waiting.resolve()
    return new Promise(() => {})
  })
  await waiting.promise
  assert.deepEqual(await resume(async () => undefined), [['8', 'queued', 'S', 'success', 0], ['9', 'queued', 'T', 'success', 0]])
  // The own read comes back red for 9. Only 8 is closed, once.
  const late = [['8', 'landed', 'S', 'success', 1], ['9', 'contested', 'T', 'failure', 0]]
  assert.deepEqual(await resume(async () => chain('failure')), late)
  assert.deepEqual(await resume(async () => undefined), late)
}
