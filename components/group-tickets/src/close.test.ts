import assert from 'node:assert/strict'
import test from 'node:test'
import { closeIfCurrent, type Closure, type Edit, type Proof, type Tracker } from './close.ts'
import { decide, type Snapshot } from './decide.ts'

// Ticket generation 5 and claim generation 8 are unrelated numbers.
const request: Closure = { ref: 'R/1', scope: 'R', generation: '5', proof: 'p', claim: { holder: 'A', generation: '8' } }
const landed = { id: 'pr', head: 'h', base: 'b', state: 'merged' } as const

// One simulated tracker with a revision check inside the write. No network.
function fixture(outcome: Proof['outcome'] = 'merged', evidence: Partial<Snapshot['evidence']> = {}) {
  const f = {
    ticket: { ref: 'R/1', scope: 'R', revision: 'r1', generation: '5', atMs: 10, evidence: {
      complete: true, closed: false, confirmedLaunch: true, attempt: 'stopped', owner: 'self', ready: true, automatic: true,
      granted: true, competingOffer: false, labels: [], steps: [], children: [], prs: outcome === 'merged' ? [landed] : [], proof: null, ...evidence,
    } } as Snapshot,
    proof: { ref: 'R/1', scope: 'R', generation: '5', outcome } as Proof | null,
    lease: { holder: 'A', generation: '8' } as { holder: string, generation: string } | null,
    allowed: [outcome] as string[], edits: [] as Edit[], closures: 0,
    onWrite: () => {}, onRead: () => {}, ignoreWrite: false, loseReply: false,
  }
  const tracker: Tracker = {
    async read() { f.onRead(); return structuredClone(f.ticket) },
    async proof(id) { assert.equal(id, 'p'); return f.proof },
    async claim() { return f.lease },
    async permitted(kind) { return f.allowed.includes(kind) },
    async close(edit) {
      f.edits.push(edit)
      f.onWrite()
      if (edit.expectedRevision !== f.ticket.revision || edit.expectedGeneration !== f.ticket.generation ||
          edit.claimGeneration !== f.lease?.generation) return 'stale'
      if (!f.ignoreWrite) {
        f.closures++
        f.ticket = { ...f.ticket, revision: 'r2', evidence: { ...f.ticket.evidence, closed: true, proof: edit.outcome } }
      }
      if (f.loseReply) throw new Error('reply lost')
      return 'changed'
    },
  }
  return { f, tracker, close: (change: Partial<Closure> = {}) => closeIfCurrent({ ...request, ...change }, tracker) }
}

test('a verified merge or no-change closes once, and a duplicate only reads it', async () => {
  for (const outcome of ['merged', 'noChange'] as const) {
    const { f, close } = fixture(outcome)
    assert.deepEqual(await close(), { kind: 'closed', wrote: true, delivered: true })
    assert.deepEqual(f.edits, [{ ref: 'R/1', scope: 'R', expectedRevision: 'r1', expectedGeneration: '5', claimGeneration: '8',
      outcome, proof: 'p', key: '["R","R/1","5","close","p"]' }])
    f.lease = null
    assert.deepEqual(await close(), { kind: 'closed', wrote: false, delivered: true })
    assert.equal(f.edits.length, 1)
  }
})

test('cancellation closes without delivery and releases no waiting child', async () => {
  const { f, close } = fixture('cancelled', { labels: ['aiur:blocked'], steps: [{ id: 'build' }], attempt: 'none' })
  const result = await close()
  assert.deepEqual(result, { kind: 'closed', wrote: true, delivered: false })
  assert.ok(result.kind === 'closed')
  for (const id of ['a', 'b', 'c']) {
    const child = decide({ ...f.ticket, ref: id, evidence: { ...f.ticket.evidence, closed: false, proof: null, labels: [], confirmedLaunch: false,
      steps: [{ id: 'use', prerequisites: [{ id: 'R/1', delivered: result.delivered }] }] } })
    assert.deepEqual([child.action, child.blockers.length], ['none', 1])
  }
  // A later merge callback cannot turn the cancellation into delivery.
  f.proof = { ...f.proof!, outcome: 'merged' }
  assert.deepEqual(await close(), { kind: 'closed', wrote: false, delivered: false })
  assert.equal(f.closures, 1)
})

test('a reopened ticket, another repository and an old proof write nothing', async () => {
  const cases: [Partial<Closure>, Partial<Proof>, string][] = [
    [{ generation: '4' }, { generation: '4' }, 'ticket generation'], [{}, { generation: '4' }, 'proof'], [{}, { scope: 'Q' }, 'proof'],
    [{}, { ref: 'R/2' }, 'proof'], [{ scope: 'Q' }, { scope: 'Q' }, 'ticket generation'], [{ ref: 'R/2' }, { ref: 'R/2' }, 'ticket generation'],
  ]
  for (const [change, proof, reason] of cases) {
    const { f, close } = fixture()
    f.proof = { ...f.proof!, ...proof }
    assert.deepEqual(await close(change), { kind: 'stale', reason })
    assert.equal(f.edits.length, 0)
  }
})

test('an expired, moved or renumbered claim writes nothing', async () => {
  for (const lease of [null, { holder: 'B', generation: '8' }, { holder: 'A', generation: '9' }]) {
    const { f, close } = fixture()
    f.lease = lease
    assert.deepEqual(await close(), { kind: 'stale', reason: 'claim' })
    assert.equal(f.edits.length, 0)
  }
  const { f, close } = fixture('noChange')
  assert.equal((await close({ claim: { holder: 'A', generation: '7' } })).kind, 'stale')
  assert.equal(f.edits.length, 0)
})

test('permission is separate for delivery and cancellation', async () => {
  for (const [outcome, other] of [['merged', 'cancelled'], ['cancelled', 'merged']] as const) {
    const { f, close } = fixture(outcome)
    f.allowed = [other]
    assert.deepEqual(await close(), { kind: 'forbidden', reason: outcome })
    assert.equal(f.edits.length, 0)
  }
})

test('unfinished work stays open even with a merge proof', async () => {
  for (const evidence of [{ prs: [landed, { ...landed, id: 'two', state: 'checks' }] }, { prs: [] }, { steps: [{ id: 'docs' }] }, { children: [false] },
    { children: [null] }, { complete: false }, { attempt: 'running' }, { labels: ['aiur:paused'] }] as Partial<Snapshot['evidence']>[]) {
    const { f, close } = fixture('merged', evidence)
    assert.equal((await close()).kind, 'held', JSON.stringify(evidence))
    assert.equal(f.edits.length, 0)
  }
  for (const evidence of [{ complete: false }, { attempt: 'running' }, { attempt: 'queued' }, { attempt: 'unknown' }] as Partial<Snapshot['evidence']>[]) {
    const { f, close } = fixture('cancelled', evidence)
    assert.equal((await close()).kind, 'held')
    assert.equal(f.edits.length, 0)
  }
})

test('without a conditional write or readable evidence nothing is closed', async () => {
  const { f, tracker } = fixture()
  assert.deepEqual(await closeIfCurrent(request, { ...tracker, close: undefined }), { kind: 'unsupported', reason: 'conditional close' })
  const fail = async () => { throw new Error('offline') }
  for (const [change, kind] of [[{ read: fail }, 'uncertain'], [{ proof: fail }, 'uncertain'], [{ proof: async () => null }, 'uncertain'],
    [{ claim: fail }, 'stale'], [{ permitted: fail }, 'forbidden']] as [Partial<Tracker>, string][]) {
    assert.equal((await closeIfCurrent(request, { ...tracker, ...change })).kind, kind)
  }
  assert.equal(f.edits.length, 0)
})

test('a reopen or handoff just before the write is refused by the tracker', async () => {
  for (const move of ['ticket', 'claim']) {
    const { f, close } = fixture()
    f.onWrite = () => {
      if (move === 'ticket') f.ticket = { ...f.ticket, generation: '6', revision: 'r9' }
      else f.lease = { holder: 'B', generation: '9' }
    }
    assert.deepEqual(await close(), { kind: 'stale', reason: 'changed before the write' })
    assert.equal(f.closures, 0)
  }
})

test('a lost reply is settled by reading back and never sent twice', async () => {
  const lost = fixture()
  lost.f.loseReply = true
  assert.deepEqual(await lost.close(), { kind: 'closed', wrote: true, delivered: true })
  assert.equal(lost.f.edits.length, 1)
  // The tracker said yes, but the ticket is still open.
  const ignored = fixture()
  ignored.f.ignoreWrite = true
  assert.deepEqual(await ignored.close(), { kind: 'uncertain', reason: 'closure not confirmed' })
  assert.equal(ignored.f.edits.length, 1)
  // A saved proof on a ticket that is still open is not a closure either.
  const open = fixture('merged', { proof: 'merged' })
  open.f.ignoreWrite = true
  assert.equal((await open.close()).kind, 'uncertain')
  // Reopened, or closed for another reason, before the readback.
  for (const change of [{ generation: '6' }, { proof: 'cancelled' }]) {
    const { f, close } = fixture()
    let reads = 0
    f.onRead = () => {
      if (++reads < 2) return
      const { proof, ...rest } = change as { proof?: 'cancelled', generation?: string }
      f.ticket = { ...f.ticket, ...rest, evidence: { ...f.ticket.evidence, ...(proof && { proof }) } }
    }
    assert.equal((await close()).kind, 'uncertain')
  }
  const unread = fixture()
  let reads = 0
  unread.f.onRead = () => { if (++reads === 2) throw new Error('offline') }
  assert.equal((await unread.close()).kind, 'uncertain')
})
