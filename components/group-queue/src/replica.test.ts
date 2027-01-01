import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { commitQueue, type QueueCommit, type QueueReceipt, type QueueWriter } from './commit.ts'
import { syncQueue, type QueueAuthority, type QueueReplica, type ReplicaState } from './replica.ts'

const main = {
  queue: 'main', revision: 'r4', order: ['P/42', 'Q/42'], holds: [] as string[],
  weights: { P: 7, Q: 3 }, weeklyBps: { team: { P: 4000, Q: 6000 } },
  projects: { 'P/42': 'P', 'Q/42': 'Q' }, accounts: [{ alias: 'team', provider: 'one', accountRef: 'pool' }],
}
const query = { actor: 'Ada', queue: 'main', work: 'P/42', peers: ['A', 'B'], nowMs: 10, maxAgeMs: 5 }
const move: QueueCommit = {
  actor: 'Ada', queue: 'main', change: 'order', key: 'K', expected: 'r4', preview: false,
  order: ['Q/42', 'P/42'], holds: [], weights: main.weights, weeklyBps: main.weeklyBps,
}
const report = (peer: string | null, revision: string, observedMs: number) => ({ queue: 'main', peer, revision, observedMs })
const read = (value: ReturnType<typeof syncQueue>) => {
  assert.ok(typeof value === 'object', String(value))
  return value
}

function editor(actor = 'Ada') {
  const disk = new Map<string, ReplicaState>()
  const local: QueueReplica = {
    actor, allowed: queue => queue === 'main',
    read: id => disk.get(id), save: (id, state) => { disk.set(id, state) },
  }
  return { disk, local }
}

// Two editors use the same commit operation. Simulate the shared transaction and ordered revision names.
function shared() {
  let head: NonNullable<ReturnType<QueueAuthority['read']>> = structuredClone(main)
  const revisions = ['r4', 'r5', 'r6', 'r7', 'r8', 'r9', 'r10']
  const receipts = new Map<string, QueueReceipt>()
  const faults = { lost: false, calls: 0 }
  function connect(actor = 'Ada'): QueueAuthority {
    const allowed = (queue: string) => queue === head.queue
    const writer: QueueWriter = {
      transact(_queue, decide) {
        faults.calls++
        const result = decide({
          actor, allowed, read: () => head, nextRevision: revisions[receipts.size + 1],
          receipt: id => receipts.get(id),
          save(id, next, receipt) { head = { ...head, ...next }; receipts.set(id, receipt) },
        })
        if (faults.lost) throw Error('lost reply')
        return result
      },
    }
    return {
      actor, allowed, read: () => head, writer,
      compare(a, b) {
        if (revisions.includes(a) && revisions.includes(b)) return revisions.indexOf(a) - revisions.indexOf(b)
      },
    }
  }
  return { connect, receipts, faults, head: () => head }
}

test('one move for two peers. Show fresh lag, silence and late acknowledgements independently of acceptance', () => {
  const { connect } = shared()
  const { local } = editor()
  const authority = connect()
  assert.ok(typeof commitQueue(move, authority.writer!) === 'object')
  const reports = [report('A', 'r5', 8), report('B', 'r4', 9), report('A', 'r5', 8)]
  const initial = read(syncQueue({ ...query, reports }, local, authority))
  assert.deepEqual(initial.peers, [
    { peer: 'A', revision: 'r5', observedMs: 8, state: 'applied', coverage: 'fresh' },
    { peer: 'B', revision: 'r4', observedMs: 9, state: 'pending', coverage: 'fresh' },
  ])
  const quiet = read(syncQueue({ ...query, nowMs: 15 }, local, authority))
  assert.equal(quiet.peers[1].state, 'stale')
  assert.equal(quiet.peers[0].state, 'applied')
  assert.equal(quiet.peers[0].coverage, 'stale')
  const caught = report('B', 'r5', 16)
  read(syncQueue({ ...query, nowMs: 16, reports: [caught, caught] }, local, authority))
  const late = read(syncQueue({ ...query, nowMs: 22, reports: [report('B', 'r4', 11)] }, local, authority))
  assert.deepEqual(late.peers[1], { peer: 'B', revision: 'r5', observedMs: 16, state: 'applied', coverage: 'stale' })
  assert.deepEqual(late.head?.order, move.order)
})

test('an offline proposal survives restart and a lost reply. Resend only the original key after explicit replay', t => {
  const root = mkdtempSync(join(tmpdir(), 'queue-replica-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const path = join(root, 'editor.json')
  function restart(): QueueReplica {
    return {
      actor: 'Ada', allowed: id => id === 'main',
      read: () => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined,
      save(_id, state) {
        writeFileSync(path + '.new', JSON.stringify(state))
        renameSync(path + '.new', path)
      },
    }
  }
  const { connect, head, receipts, faults } = shared()
  const authority = connect()
  const first = read(syncQueue(query, restart(), authority))
  assert.equal(first.eligibility, 'free')
  const draft = read(syncQueue({ ...query, proposal: move }, restart()))
  assert.equal(draft.eligibility, 'unknown')
  assert.equal(draft.submission, 'pending-local')
  assert.deepEqual(draft.pending, move)
  assert.equal(head().revision, 'r4')
  assert.equal(faults.calls, 0)
  faults.lost = true
  const relay = { ...query, replay: true } as const
  const lost = read(syncQueue(relay, restart(), authority))
  assert.equal(head().revision, 'r5')
  assert.equal(lost.pending?.key, 'K')
  assert.equal(lost.submission, 'pending-local')
  faults.lost = false
  const reconnect = read(syncQueue(query, restart(), authority))
  assert.deepEqual(reconnect.pending, move)
  assert.equal(faults.calls, 1)
  const replace = { ...move, key: 'other', expected: 'r5', order: main.order }
  assert.equal(syncQueue({ ...query, proposal: replace }, restart(), authority), 'conflict')
  const settled = read(syncQueue(relay, restart(), authority))
  assert.deepEqual(settled.submission, [...receipts.values()][0])
  assert.equal(settled.pending, undefined)
  assert.deepEqual(settled.peers.map(row => row.state), ['never reported', 'never reported'])
  assert.equal(read(syncQueue(relay, restart(), authority)).pending, undefined)
  assert.equal(faults.calls, 2)
  assert.equal(receipts.size, 1)
})

test('lose A and its disk. Empty B reads the current hold. An older offline release cannot erase it', () => {
  const { connect, head, receipts } = shared()
  const a = editor(), b = editor('Bo'), offline = editor('Cyd')
  const ada = connect(), bo = connect('Bo'), cyd = connect('Cyd')
  read(syncQueue(query, a.local, ada))
  for (const proposal of [move, {
    ...move, expected: 'r5', change: 'hold' as const, key: 'H', holds: ['P/42'],
  }]) {
    const result = read(syncQueue({ ...query, proposal, replay: true }, a.local, ada))
    assert.equal(typeof result.submission, 'object')
  }
  const cq = { ...query, actor: 'Cyd' }
  read(syncQueue(cq, offline.local, cyd))
  const release: QueueCommit = { ...move, change: 'release', key: 'old', actor: 'Cyd', expected: 'r6' }
  read(syncQueue({ ...cq, proposal: release }, offline.local))
  const weeklyBps = { team: { P: 5000, Q: 5000 } }
  const share: QueueCommit = { ...move, expected: 'r6', key: 'share', change: 'weeklyBps', holds: ['P/42'], weeklyBps }
  read(syncQueue({ ...query, proposal: share, replay: true }, a.local, ada))
  a.disk.clear()
  assert.equal(b.disk.size, 0)
  const bq = { ...query, actor: 'Bo' }
  assert.equal(read(syncQueue(bq, b.local)).eligibility, 'unknown')
  const recovered = read(syncQueue(bq, b.local, bo))
  assert.deepEqual(recovered.head, {
    queue: 'main', revision: 'r7', order: move.order, weights: move.weights, holds: ['P/42'], weeklyBps,
  })
  assert.equal(recovered.eligibility, 'held')
  assert.equal(read(syncQueue(bq, b.local)).eligibility, 'unknown')
  const stale = read(syncQueue({ ...cq, replay: true }, offline.local, cyd))
  assert.equal(stale.submission, 'conflict')
  assert.deepEqual(stale.pending, release)
  assert.deepEqual(stale.head, recovered.head)
  assert.deepEqual(head().holds, ['P/42'])
  assert.equal(receipts.size, 3)
})

test('a confirmed hold cannot look free through an older or inconsistent authority response', () => {
  const { connect, head } = shared()
  const authority = connect()
  const { local } = editor()
  const initial = head()
  read(syncQueue(query, local, authority))
  const proposal: QueueCommit = { ...move, change: 'hold', order: main.order, holds: ['P/42'] }
  const delayed = { ...authority, read: () => initial }
  const saved = read(syncQueue({ ...query, replay: true, proposal }, local, delayed))
  assert.equal(typeof saved.submission, 'object')
  assert.equal(saved.eligibility, 'unknown')
  assert.equal(read(syncQueue(query, local, delayed)).eligibility, 'unknown')
  assert.equal(read(syncQueue(query, local, authority)).eligibility, 'held')
  for (const readHead of [
    () => initial, () => undefined, () => { throw Error('offline') },
    () => ({ ...head(), queue: 'elsewhere' }), () => ({ ...head(), holds: [] }),
    () => ({ ...head(), revision: 'unmapped', holds: [] }),
  ]) {
    const result = read(syncQueue(query, local, { ...authority, read: readHead }))
    assert.equal(result.eligibility, 'unknown')
    assert.equal(result.head, undefined)
  }
  assert.equal(read(syncQueue(query, local, authority)).eligibility, 'held')
})

test('scope and access changes block local reads, replay and delayed results', () => {
  const { connect, faults } = shared()
  const authority = connect()
  const { local, disk } = editor()
  read(syncQueue(query, local, authority))
  const submit = { ...query, replay: true } as const
  let reads = 0
  const spy = { ...local, read(id: string) { reads++; return local.read(id) } }
  assert.equal(syncQueue({ ...query, actor: 'Bo' }, spy), 'denied')
  assert.equal(syncQueue({ ...query, queue: 'other' }, spy), 'denied')
  assert.equal(syncQueue({ ...query, proposal: { ...move, actor: 'Bo' } }, local), 'denied')
  assert.equal(syncQueue({ ...query, proposal: { ...move, queue: 'other' } }, local), 'denied')
  read(syncQueue({ ...query, proposal: move }, local))
  const before = structuredClone(disk)
  // @ts-expect-error A malformed proposal cannot trigger replay of a different pending edit.
  assert.equal(syncQueue({ ...submit, proposal: null }, local, authority), 'invalid')
  assert.equal(syncQueue(submit, spy, connect('Bo')), 'denied')
  assert.equal(syncQueue(submit, spy, { ...authority, allowed: () => false }), 'denied')
  assert.equal(reads, 0)
  let allowed = true
  assert.equal(syncQueue(query, local, {
    ...authority, allowed: () => allowed, read(id) { allowed = false; return authority.read(id) },
  }), 'denied')
  const swapped = { ...local, read(id: string) {
    const state = local.read(id)!
    return { ...state, pending: { ...move, queue: 'second' } }
  } }
  assert.equal(syncQueue(submit, swapped, authority), 'denied')
  assert.equal(faults.calls, 0)
  assert.deepEqual(disk, before)
})

test('an editor losing access during the final local save cannot see the result', () => {
  const { local } = editor()
  const { connect } = shared()
  local.save = () => { local.actor = 'Bo' }
  assert.equal(syncQueue(query, local, connect()), 'denied')
})

test('no remote effect without a durable proposal. A failed final save recovers from the original receipt', () => {
  const { connect, faults, receipts } = shared()
  const { local } = editor()
  const authority = connect()
  read(syncQueue(query, local, authority))
  const blocked = { ...local, save() { throw Error('disk full') } }
  const replay = { ...query, replay: true } as const
  assert.equal(syncQueue({ ...replay, proposal: move }, blocked, authority), 'unavailable')
  assert.equal(faults.calls, 0)
  read(syncQueue({ ...query, proposal: move }, local))
  assert.equal(syncQueue(replay, blocked, authority), 'unavailable')
  assert.equal(receipts.size, 1)
  assert.deepEqual(read(syncQueue(query, local)).pending, move)
  const recovered = read(syncQueue(replay, local, authority))
  assert.deepEqual(recovered.submission, [...receipts.values()][0])
  assert.equal(receipts.size, 1)
})

test('a newer observation after disk loss supersedes the old revision. Ambiguous reports never confirm application', () => {
  const { connect } = shared()
  const authority = connect()
  assert.ok(typeof commitQueue(move, authority.writer!) === 'object')
  const { local } = editor()
  const check = (reports: ReturnType<typeof report>[]) => read(syncQueue({ ...query, reports }, local, authority)).peers[1]
  assert.equal(check([report('B', 'r5', 3)]).state, 'applied')
  assert.equal(check([report('B', 'r4', 5)]).state, 'pending')
  assert.equal(check([report('B', 'r5', 5)]).revision, null)
  assert.equal(check([report('B', 'r7', 6)]).state, 'unknown')
  assert.equal(check([report('B', 'r5', 7), report(null, 'r4', 8)]).state, 'unknown')
  assert.equal(check([report('B', 'r5', 10)]).state, 'applied')
  assert.equal(check([report('B', 'r4', 11)]).coverage, 'unknown')
})

test('a repaired clock can report again after a named or anonymous future observation', () => {
  for (const peer of ['B', null]) {
    const { local, disk } = editor()
    const owner = shared().connect()
    const reports = [report('B', 'r4', 9), report(peer, 'r5', 100000)]
    const now = read(syncQueue({ ...query, reports }, local, owner))
    assert.equal(now.peers[1].coverage, 'unknown')
    const restart = editor()
    for (const [id, state] of disk) restart.disk.set(id, structuredClone(state))
    const repaired = read(syncQueue({ ...query, nowMs: 11, reports: [report('B', 'r4', 11)] }, restart.local, owner))
    assert.equal(repaired.peers[1].state, 'applied')
    assert.equal(repaired.peers[1].observedMs, 11)
    assert.equal(repaired.peers[0].state, 'never reported')
  }
})

test('a local clock correction does not erase a previously valid peer observation', () => {
  const { local } = editor()
  const owner = shared().connect()
  const reports = [report('A', 'r4', 9)]
  assert.equal(read(syncQueue({ ...query, reports }, local, owner)).peers[0].state, 'applied')
  assert.equal(read(syncQueue({ ...query, nowMs: 7 }, local, owner)).peers[0].state, 'unknown')
  assert.equal(read(syncQueue(query, local, owner)).peers[0].state, 'applied')
})

test('reject malformed clocks or reports from a different queue without refreshing coverage', () => {
  const { local, disk } = editor()
  const { connect } = shared()
  const authority = connect()
  const wrong = { ...report('A', 'r4', 8), queue: 'other' }
  for (const invalid of [
    { reports: [wrong] }, { reports: [report('B', '', 7)] }, { reports: [report('A', 'r4', NaN)] },
    { nowMs: NaN }, { maxAgeMs: -1 }, { work: '' },
  ]) assert.equal(syncQueue({ ...query, ...invalid }, local, authority), 'invalid')
  assert.equal(disk.size, 0)
})

test('a confirmed conflict requires a fresh review and a new key. Receipt replay alone cannot rebase a pending move', () => {
  const { connect, faults, head } = shared()
  const { local } = editor()
  const authority = connect()
  read(syncQueue(query, local, authority))
  read(syncQueue({ ...query, proposal: move }, local))
  const weights = { P: 6, Q: 4 }
  const other: QueueCommit = { ...move, actor: 'Bo', change: 'weights', weights, order: main.order }
  assert.ok(typeof commitQueue(other, connect('Bo').writer!) === 'object')
  const replay = { ...query, replay: true } as const
  assert.equal(read(syncQueue(replay, local, authority)).submission, 'conflict')
  assert.equal(read(syncQueue(replay, local, authority)).submission, 'conflict')
  const reviewed = { ...move, expected: 'r5', weights }
  assert.equal(syncQueue({ ...replay, proposal: reviewed }, local, authority), 'conflict')
  assert.equal(faults.calls, 2)
  const fresh = read(syncQueue({ ...replay, proposal: { ...reviewed, key: 'new' } }, local, authority))
  assert.equal(typeof fresh.submission, 'object')
  assert.equal(fresh.pending, undefined)
  assert.deepEqual(head(), { ...main, revision: 'r6', order: move.order, weights })
})

/** Ada moved P/2 up at r4 and the queue refused it, because somebody else had decided again about both tasks. */
function refused() {
  const head = { ...main, order: ['P/1', 'P/2', 'P/3'], projects: { 'P/1': 'P', 'P/2': 'P', 'P/3': 'P' } as Record<string, string> }, receipts = new Map<string, QueueReceipt>()
  const host = { decision: 'd2', revision: 'r4', hidden: '', denied: false }, { local, disk } = editor()
  const authority: QueueAuthority = {
    actor: 'Ada', allowed: () => true, read: () => ({ ...head, revision: host.revision }), compare: (a, b) => Number(a.slice(1)) - Number(b.slice(1)),
    writer: { transact: (_, decide) => decide({
      actor: 'Ada', allowed: () => !host.denied, read: () => ({ ...head, revision: host.revision }), nextRevision: 'r' + (Number(host.revision.slice(1)) + 1),
      receipt: id => { if (host.hidden && id.includes(host.hidden)) throw Error('no answer'); return receipts.get(id) },
      priorities: (project, keys) => keys.map(work => ({ project, work, generation: '1', decision: host.decision, setter: 'Cy' })),
      save(id, next, receipt) { host.revision = next.revision; receipts.set(id, receipt) },
    }) },
  }
  const change = (key: string, decision: string, more: Partial<QueueCommit> = {}): QueueCommit => ({ ...move, key, order: ['P/2', 'P/1', 'P/3'],
    priority: { project: 'P', reason: 'Urgent', prior: { 'P/1': { generation: '1', decision }, 'P/2': { generation: '1', decision } } }, ...more })
  const replay = { ...query, work: 'P/2', replay: true } as const, old = change('old', 'd1'), saved = () => disk.get('["main","Ada"]')!
  read(syncQueue(replay, local, authority))
  const first = read(syncQueue({ ...replay, proposal: old }, local, authority))
  assert.deepEqual([first.submission, first.pending], ['conflict', old])
  return { host, local, authority, change, replay, old, saved, receipts, send: (proposal: QueueCommit, replaces?: QueueCommit) => syncQueue({ ...replay, proposal, replaces }, local, authority) }
}

test('only a new review of exactly the refused move replaces it at the same queue revision', () => {
  const { old, change, saved, send, receipts } = refused(), before = structuredClone(saved())
  const { priority, ...plain } = change('plain', 'd2')
  const wrong: [string, QueueCommit, QueueCommit?][] = [
    ['no word of the older one', change('new', 'd2')], ['another older one', change('new', 'd2'), change('other', 'd1')], ['the used key', change('old', 'd2'), old],
    ['another move', change('new', 'd2', { order: ['P/2', 'P/3', 'P/1'] }), old], ['no priority', plain, old], ['another project', change('new', 'd2', { priority: { ...priority!, project: 'Q' } }), old],
    ['another kind of edit', { ...plain, change: 'hold', order: ['P/1', 'P/2', 'P/3'], holds: ['P/1'] }, old], ['another kind with a review', { ...change('new', 'd2'), change: 'hold' }, old],
  ]
  for (const [name, proposal, replaces] of wrong) {
    assert.equal(send(proposal, replaces), 'conflict', name)
    assert.deepEqual(saved(), before, name)
  }
  // The queue refuses the old evidence again, and the next review still replaces it.
  const stale = change('stale', 'd1')
  assert.equal(read(send(stale, old)).submission, 'conflict')
  assert.deepEqual([saved().pending, saved().replaced, receipts.size], [stale, [old], 0])
  const done = read(send(change('new', 'd2'), stale))
  assert.ok(typeof done.submission === 'object')
  assert.deepEqual([done.submission.key, done.pending, saved().replaced, receipts.size], ['new', undefined, undefined, 1])
  // Nothing is saved any more, so there is nothing to replace.
  assert.equal(send(change('third', 'd2', { expected: 'r5' }), old), 'conflict')
})

test('a refused move is only looked up, never sent again, also if the queue would take it now', () => {
  const { host, local, authority, old, replay, saved, receipts } = refused()
  host.decision = 'd1'
  for (let i = 0; i < 2; i++) assert.equal(read(syncQueue(replay, local, authority)).submission, 'conflict')
  assert.deepEqual([saved().pending, host.revision, receipts.size], [old, 'r4', 0])
})

test('an unsent or unclear replacement keeps both moves, and an invalid one gives the older one back', () => {
  const { host, local, authority, old, change, replay, saved, receipts } = refused(), next = change('new', 'd2')
  assert.equal(read(syncQueue({ ...query, work: 'P/2', proposal: next, replaces: old }, local)).submission, 'pending-local')
  const both = () => assert.deepEqual([saved().pending, saved().replaced, saved().conflict, receipts.size], [next, [old], undefined, 0])
  both()
  // It is not refused yet, so it cannot be replaced.
  assert.equal(syncQueue({ ...replay, proposal: change('third', 'd3'), replaces: next }, local, authority), 'conflict')
  // The queue could take the new one now, but it cannot tell whether it has the older one.
  for (const [fault, answer] of [[{ hidden: 'old' }, 'pending-local'], [{ hidden: 'new' }, 'pending-local'], [{ denied: true }, 'denied']] as const) {
    Object.assign(host, fault)
    assert.equal(read(syncQueue(replay, local, authority)).submission, answer)
    both()
    Object.assign(host, { hidden: '', denied: false })
  }
  host.decision = 'd3'
  assert.equal(read(syncQueue(replay, local, authority)).submission, 'conflict')
  assert.deepEqual([saved().pending, saved().replaced, saved().conflict], [next, [old], true])
  const bad = change('bad', 'd3', { priority: { ...next.priority!, prior: { 'P/1': { generation: '1', decision: 'd3' } } } })
  assert.equal(read(syncQueue({ ...replay, proposal: bad, replaces: next }, local, authority)).submission, 'invalid')
  assert.deepEqual([saved().pending, saved().replaced, saved().conflict], [next, [old], true])
  // The older ones can no longer be accepted once the queue has moved on.
  host.revision = 'r5'
  assert.equal(read(syncQueue(replay, local, authority)).submission, 'conflict')
  assert.deepEqual([saved().pending, saved().replaced], [next, undefined])
  assert.equal(receipts.size, 0)
})

test('a saved receipt for a different proposal cannot acknowledge the outbox', () => {
  const { connect } = shared()
  const { local } = editor()
  const authority = connect()
  const writer: QueueWriter = {
    transact(queue, decide) {
      const committed = authority.writer!.transact(queue, decide)
      if (typeof committed === 'object') committed.digest = 'wrong'
      return committed
    },
  }
  const answer = read(syncQueue({ ...query, proposal: move, replay: true }, local, { ...authority, writer }))
  assert.equal(answer.submission, 'pending-local')
  assert.deepEqual(answer.pending, move)
  assert.equal(read(syncQueue({ ...query, replay: true }, local, authority)).pending, undefined)
})
