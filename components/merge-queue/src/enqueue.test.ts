import assert from 'node:assert/strict'
import test from 'node:test'
import type { Admission } from './admit.ts'
import { enqueueReviewed, type Entry, type Intent, type Operation, type QueueClient, type Reply, type Store } from './enqueue.ts'

const target = { repo: 'example/project', branch: 'main', base: 'B', policyRev: 'p1' }
const intent: Intent = { key: 'K', ...target, pr: 4, head: 'H', generation: '7' }
const entry: Entry = { id: 'E', repo: target.repo, branch: 'main', pr: 4, head: 'H' }
function admission(change: Partial<Admission> = {}, revision: Partial<Intent> = {}): Admission {
  const bound = { ...target, pr: 4, head: 'H', ...revision }
  return { repo: bound.repo, branch: bound.branch, base: bound.base, policyRev: bound.policyRev, current: true, protected: true, required: [{ name: 'build', producer: 'ci' }],
    writers: ['native'], enforced: true, actor: 'operator', principals: [], allowAuthorMerge: false,
    members: [{ pr: bound.pr, head: bound.head, draft: false, internal: true, author: 'writer', review: { ...bound, approved: true, independentHuman: true },
      checks: [{ ...bound, name: 'build', producer: 'ci', result: 'success' }], carried: [] }], ...change }
}

// A fake queue and a shared record. There is no direct merge call to make.
function fixture() {
  const saved = new Map<string, string>()
  const f = {
    live: { base: 'B', generation: '7', hold: false }, entries: [] as Entry[], submits: 0, finds: 0, complete: true, failSave: 0, saves: 0,
    before: () => {}, answer: (reply: Reply): Reply => reply,
    state: (key = 'K') => (JSON.parse(saved.get('ops') ?? '{}')[key] as Operation | undefined)?.state.kind,
    queue: {
      enforces: ['head', 'base', 'policyRev', 'generation', 'hold'],
      async submit(wanted) {
        assert.equal(f.state(wanted.key), 'sent', 'saved before sending')
        f.submits++
        f.before()
        const { base, generation, hold } = f.live
        if (wanted.base !== base || wanted.generation !== generation || hold) return f.answer({ refused: 'conditions changed' })
        const made = { ...entry, id: 'E' + f.submits, pr: wanted.pr, head: wanted.head, key: wanted.key }
        f.entries.push(made)
        return f.answer({ entry: made })
      },
      async find(wanted) { f.finds++; return { entries: f.entries.filter(row => row.pr === wanted.pr), complete: f.complete } },
    } as QueueClient,
    store: { transact(at, decide) {
      assert.deepEqual(at, { repo: target.repo, branch: 'main' })
      const operations = new Map<string, Operation>(Object.entries(JSON.parse(saved.get('ops') ?? '{}')))
      const result = decide(operations)
      if (++f.saves === f.failSave) throw new Error('disk full')
      saved.set('ops', JSON.stringify(Object.fromEntries(operations)))
      return result
    } } as Store,
    run: (change: Partial<Intent> = {}, view = admission({}, change)) => enqueueReviewed({ intent: { ...intent, ...change }, admission: view }, f.queue, f.store),
  }
  return f
}
const queued = { kind: 'queued', key: 'K', entry: 'E1', head: 'H' }, uncertain = { kind: 'uncertain', key: 'K' }

test('one reviewed revision is queued once, and a repeat returns the same entry', async () => {
  const f = fixture()
  assert.deepEqual(await f.run(), queued)
  assert.deepEqual(await f.run({}, admission({ current: false })), queued)
  assert.deepEqual([f.submits, f.finds, f.entries.length], [1, 0, 1])
  assert.equal((await f.run({ head: 'H2' })).kind, 'conflict')
  assert.deepEqual(await f.run({ key: 'K2' }), { kind: 'blocked', key: 'K2', reason: 'Already queued by operation K' })
  assert.equal((await f.run({ key: 'K2', generation: '8' })).kind, 'blocked', 'a new claim does not queue it twice')
  assert.equal(f.submits, 1)
  assert.equal((await f.run({ key: 'K3', pr: 5, head: 'other' })).kind, 'queued')
})

test('a wrong entry, a partial error or an odd reply is uncertain and is never sent again', async () => {
  const replies: Reply[] = [{ entry: { ...entry, head: 'other' } }, { entry: { ...entry, pr: 5 } }, { entry: { ...entry, repo: 'fork/project' } }, { entry: { ...entry, branch: 'dev' } },
    { entry: { ...entry, id: ' ' } }, { entry: { ...entry, key: 'other' } }, { entry, errors: ['partial failure'] }, { entry, refused: 'protected branch' },
    { requestId: 'q', errors: ['late'] }, { refused: 'no', errors: ['late'] }, { requestId: ' ' }, { entry: null }, {}]
  for (const reply of replies) {
    const f = fixture()
    f.answer = () => { f.entries = []; return reply }
    assert.deepEqual(await f.run(), uncertain, JSON.stringify(reply))
    assert.deepEqual(await f.run(), uncertain)
    assert.deepEqual([f.submits, f.state()], [1, 'sent'])
    assert.deepEqual(await f.run({ key: 'K2', pr: 5, head: 'other' }), { kind: 'blocked', key: 'K2', reason: 'Reconcile operation K first' })
  }
})

test('an independent read can confirm an unclear reply', async () => {
  const f = fixture()
  // This provider reports no operation key, but the read finds the same entry ID.
  f.answer = () => { f.entries = [entry]; return { entry, errors: ['partial failure'] } }
  assert.deepEqual(await f.run(), { ...queued, entry: 'E' })
  const hidden = fixture()
  hidden.answer = () => ({ refused: 'protected branch' })
  assert.deepEqual(await hidden.run(), queued, 'a refusal can hide an existing entry')
  for (const entries of [[{ ...entry, id: 'other' }], [entry, { ...entry, id: 'second' }], [{ ...entry, head: 'other' }], [{ ...entry, key: 'other' }]]) {
    const g = fixture()
    g.answer = () => { g.entries = entries; return { entry, errors: ['partial failure'] } }
    assert.deepEqual(await g.run(), uncertain, JSON.stringify(entries))
  }
})

test('a lost reply is recovered by the original key, even after the base moves', async () => {
  const f = fixture()
  f.answer = () => { f.complete = false; throw new Error('timeout') }
  assert.deepEqual(await f.run(), uncertain)
  f.live.base = 'B2'
  assert.deepEqual(await f.run(), uncertain, 'a missing page settles nothing')
  f.complete = true
  const [real] = f.entries
  for (const change of [{ key: undefined }, { key: 'other' }, { head: 'other' }]) {
    f.entries = [{ ...real, ...change }]
    assert.deepEqual(await f.run(), uncertain)
  }
  f.entries = [real]
  assert.deepEqual(await f.run({}, admission({ base: 'B2' })), queued)
  assert.equal(f.submits, 1)
})

test('a base move, claim transfer or pause during submission queues nothing', async () => {
  for (const change of [{ base: 'A' }, { generation: '8' }, { hold: true }]) {
    const f = fixture()
    f.before = () => { Object.assign(f.live, change) }
    const refused = { kind: 'refused', key: 'K', reason: 'conditions changed' }
    assert.deepEqual(await f.run(), refused)
    assert.deepEqual(await f.run(), refused, 'a second host does not repeat it')
    assert.equal((await f.run({ key: 'K2' })).kind, 'blocked')
    assert.deepEqual([f.submits, f.entries.length], [1, 0])
  }
  // Only fresh evidence for the new base can be sent.
  const f = fixture()
  f.live.base = 'A'
  await f.run()
  assert.equal((await f.run({ key: 'K2', base: 'A' })).kind, 'queued')
  // A refusal without a complete read is not a confirmed refusal.
  const partial = fixture()
  partial.live.hold = true
  partial.complete = false
  assert.deepEqual(await partial.run(), uncertain)
})

test('nothing is sent without full enforcement, a native queue and a matching admission', async () => {
  for (const missing of ['head', 'base', 'policyRev', 'generation', 'hold']) {
    const f = fixture()
    f.queue.enforces = f.queue.enforces.filter(guard => guard !== missing)
    assert.equal((await f.run()).kind, 'unsupported')
    assert.equal(f.submits, 0)
  }
  const [member] = admission().members, other = admission({}, { pr: 5, head: 'other' }).members[0]
  for (const [view, kind] of [[admission({ writers: [] }), 'unsupported'], [admission({ writers: ['external'] }), 'blocked'], [admission({ protected: false }), 'blocked'],
    [admission({ actor: 'writer' }), 'blocked'], [admission({ members: [{ ...member, carried: [3] }] }), 'blocked'], [admission({ base: 'B2' }), 'stale'],
    [admission({ members: [member, other] }), 'stale'], ...[{ base: 'B2' }, { policyRev: 'p2' }, { head: 'H2' }, { pr: 5 }].map(change => [admission({}, change), 'stale'])] as [Admission, string][]) {
    const f = fixture()
    assert.equal((await f.run({}, view)).kind, kind)
    assert.deepEqual([f.submits, f.state()], [0, undefined])
  }
  for (const change of [{ key: ' ' }, { generation: '' }]) {
    const f = fixture()
    assert.equal((await f.run(change, admission())).kind, 'blocked')
    assert.equal(f.submits, 0)
  }
})

test('a pending request is not an entry, and a failed save is never reported as queued', async () => {
  const f = fixture()
  f.answer = () => ({ requestId: 'q1' })
  assert.deepEqual(await f.run(), { kind: 'pending', key: 'K', requestId: 'q1' })
  const [real] = f.entries
  f.entries = []
  assert.deepEqual(await f.run(), { kind: 'pending', key: 'K', requestId: 'q1' })
  assert.equal((await f.run({ key: 'K2', pr: 5, head: 'other' })).kind, 'blocked')
  f.entries = [real]
  assert.deepEqual(await f.run(), queued)
  const unsaved = fixture()
  unsaved.failSave = 1
  assert.equal((await unsaved.run()).kind, 'unavailable')
  assert.equal(unsaved.submits, 0)
  const late = fixture()
  late.failSave = 2
  assert.deepEqual(await late.run(), uncertain)
  assert.deepEqual(await late.run(), queued)
  assert.equal(late.submits, 1)
})
