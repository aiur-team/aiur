import assert from 'node:assert/strict'
import test from 'node:test'
import type { Snapshot } from './decide.ts'
import { reconcileTicket, type Controls, type Notice, type Ports, type Request } from './reconcile.ts'

const pr = { id: '8', head: 'h1', base: 'b1', state: 'readyForReview' } as const
const finding = { revision: 'f1', head: 'h1', base: 'b1', actionable: true, handled: false }
// A replacement worker holds the claim. The first worker is confirmed dead and PR 8 is open.
const evidence: Snapshot['evidence'] = {
  complete: true, closed: false, confirmedLaunch: true, attempt: 'stopped', owner: 'self', ready: true, automatic: true, granted: true,
  competingOffer: false, labels: [], steps: [{ id: 'build' }], children: [], prs: [pr], proof: null,
}

// Fake ticket, PR and reviewer records. The control record survives as text, so each call acts like a new host.
function fixture(change: Partial<Snapshot['evidence']> = {}) {
  let saved = JSON.stringify({ generation: 'g1', revision: 3, holds: [], receipts: {}, notices: {} } satisfies Controls)
  const f = {
    atMs: 10, generation: 'g1', evidence: { ...evidence, ...change }, exited: [] as string[], allowed: true as boolean | null,
    sent: [] as Notice[], lookups: 0, writes: 0, failWrite: 0, loseWrite: 0, before: () => {}, reply: (value: string) => value,
    controls: () => JSON.parse(saved) as Controls,
    edit: (update: (state: Controls) => void) => { const state = f.controls(); update(state); saved = JSON.stringify(state) },
    ports: {
      conditional: true,
      async transact(ref, change) {
        assert.equal(ref, 'R/1')
        const state = f.controls(), result = change(state, () => f.allowed)
        if (++f.writes === f.failWrite) throw new Error('store offline')
        saved = JSON.stringify(state)
        if (f.writes === f.loseWrite) throw new Error('reply lost')
        return result
      },
      async read(ref) {
        return { snapshot: { ref, revision: 'r1', generation: f.generation, scope: 'R', atMs: f.atMs, evidence: f.evidence }, controls: f.controls(), exited: f.exited }
      },
      async notify(notice) {
        assert.equal(f.controls().notices[notice.key], 'sent', 'saved before sending')
        f.before()
        if (f.evidence.prs[0].head !== notice.head) return 'refused'
        f.sent.push(notice)
        return f.reply('done') as 'done'
      },
      async notified(key) { f.lookups++; return f.sent.some(notice => notice.key === key) },
    } as Ports,
    ask: (request: object) => reconcileTicket({ ref: 'R/1', generation: 'g1', ...request } as Request, f.ports),
    wake: (more: object = {}) => f.ask({ kind: 'wake', ...more }),
    set: (control: string, op: string, more: object = {}) => f.ask({ kind: 'control', control, op, actor: 'owner', reason: 'wait', ...more }),
    clear: (control: string, op: string, hold: number, more: object = {}) => f.ask({ kind: 'control', control, op, actor: 'owner', hold, ...more }),
    held: () => f.controls().holds.map(hold => hold.kind + hold.revision),
  }
  return f
}
const kind = async (result: ReturnType<typeof reconcileTicket>) => (await result).kind

test('a dead worker with an open PR gets one review request, and repeated events launch nobody', async () => {
  const f = fixture()
  const first = await f.wake()
  assert.equal(first.kind, 'notified')
  assert.deepEqual(f.sent.map(({ key, ...rest }) => rest), [{ action: 'requestReview', pr: '8', base: 'b1', head: 'h1' }])
  for (let i = 0; i < 2; i++) assert.equal(await kind(f.wake()), 'already')
  assert.deepEqual([f.sent.length, f.lookups], [1, 0])
  // Missing evidence or another owner sends nothing and releases nothing.
  for (const change of [{ attempt: 'unknown' }, { owner: 'unknown' }, { owner: 'other' }, { owner: 'free' }, { complete: false }] as const) {
    const g = fixture(change)
    assert.equal(await kind(g.wake()), 'none', JSON.stringify(change))
    assert.equal(g.sent.length, 0)
  }
})

test('a base-only push keeps the finding open, and a new head needs a fresh review', async () => {
  const f = fixture({ prs: [{ ...pr, base: 'b2', finding }] })
  const base = await f.wake()
  assert.equal(base.kind, 'none')
  assert.deepEqual('view' in base && base.view?.unresolved, [{ pr: '8', head: 'h1', finding: 'f1' }])
  assert.equal(f.sent.length, 0)
  f.evidence.prs = [{ ...pr, head: 'h2', finding }]
  const fixed = await f.wake()
  assert.equal(fixed.kind, 'notified')
  assert.deepEqual('view' in fixed && fixed.view?.unresolved, [])
  assert.deepEqual([f.sent[0].action, f.sent[0].head], ['requestReview', 'h2'])
  // Handled, advisory and merged findings are not open work.
  for (const prs of [[{ ...pr, finding: { ...finding, handled: true } }], [{ ...pr, finding: { ...finding, actionable: false } }], [{ ...pr, state: 'merged', finding }]] as const) {
    const result = await fixture({ prs }).wake()
    assert.deepEqual('view' in result && result.view?.unresolved, [])
  }
})

test('one change request seen by webhook and sweep wakes the parked writer once', async () => {
  const f = fixture({ attempt: 'waiting', prs: [{ ...pr, state: 'review', finding }] })
  const both = await Promise.all([f.wake(), f.wake()])
  assert.deepEqual(both.map(result => result.kind).sort(), ['already', 'notified'])
  assert.deepEqual(f.sent.map(({ key, ...rest }) => rest), [{ action: 'repair', pr: '8', base: 'b1', head: 'h1', finding: 'f1' }])
  // An old request against an approved replacement, a closed ticket or an earlier generation does nothing.
  for (const change of [{ prs: [{ ...pr, state: 'review', head: 'h2', finding }] }, { closed: true, labels: ['aiur:in_progress'] }] as const) {
    const g = fixture({ attempt: 'waiting', ...change })
    assert.equal(await kind(g.wake()), 'none')
    assert.equal(g.sent.length, 0)
  }
  const g = fixture()
  g.generation = 'g2'
  assert.equal(await kind(g.wake()), 'stale')
  assert.equal(await kind(g.wake({ generation: 'g2' })), 'stale', 'the control record still belongs to g1')
  g.generation = 'g1'
  g.edit(state => { state.generation = 'g2' })
  assert.equal(await kind(g.wake()), 'stale')
  assert.deepEqual([g.sent.length, g.writes], [0, 0])
  // An answer about another ticket is not evidence for this one.
  const h = fixture(), { read } = h.ports
  h.ports.read = () => read('R/2')
  assert.equal(await kind(h.wake()), 'stale')
  assert.equal(h.writes, 0)
})

test('a lost notice is found by its key and never sent again', async () => {
  const f = fixture()
  f.reply = () => { throw new Error('timeout') }
  assert.equal(await kind(f.wake()), 'uncertain')
  assert.equal(await kind(f.wake()), 'already')
  assert.equal(await kind(f.wake()), 'already')
  assert.deepEqual([f.sent.length, f.lookups, Object.values(f.controls().notices)], [1, 1, ['done']])
  const g = fixture()
  g.before = () => { throw new Error('timeout') }
  for (let i = 0; i < 3; i++) assert.equal(await kind(g.wake()), 'uncertain')
  assert.deepEqual([g.sent.length, g.lookups], [0, 2])
  const odd = fixture()
  odd.reply = () => 'maybe'
  assert.equal(await kind(odd.wake()), 'uncertain')
  assert.deepEqual(Object.values(odd.controls().notices), ['sent'])
  // A failed first save sends nothing.
  const h = fixture()
  h.failWrite = 1
  assert.equal(await kind(h.wake()), 'uncertain')
  assert.equal(h.sent.length, 0)
  assert.equal(await kind(h.wake()), 'notified')
})

test('a hold or a new head that arrives during recovery stops the notice', async () => {
  const f = fixture(), { read } = f.ports
  f.ports.read = async ref => { const seen = await read(ref); await f.set('pause', 'late'); return seen }
  assert.equal(await kind(f.wake()), 'stale')
  f.ports.read = async ref => { const seen = await read(ref); f.edit(state => { state.holds = []; state.revision = seen!.controls.revision; state.generation = 'g2' }); return seen }
  assert.equal(await kind(f.wake()), 'none')
  f.edit(state => { state.generation = 'g1' })
  assert.equal(await kind(f.wake()), 'stale')
  assert.equal(f.sent.length, 0)
  const g = fixture()
  g.before = () => { g.evidence.prs = [{ ...pr, head: 'h2' }] }
  assert.equal(await kind(g.wake()), 'stale')
  g.before = () => {}
  assert.equal(await kind(g.wake()), 'notified')
  // The refused notice can be sent later if that head becomes current again.
  g.evidence.prs = [pr]
  assert.equal(await kind(g.wake()), 'notified')
  assert.deepEqual(g.sent.map(notice => notice.head), ['h2', 'h1'])
})

test('a stale resume cannot clear a newer pause or any block', async () => {
  const f = fixture()
  f.loseWrite = 1
  assert.equal(await kind(f.set('pause', 'p4')), 'uncertain')
  // Another host retries with the same key and finds one hold.
  assert.deepEqual(await f.set('pause', 'p4'), { kind: 'applied', control: 'pause', hold: 4, revision: 4 })
  assert.deepEqual(await f.set('block', 'b5'), { kind: 'applied', control: 'block', hold: 5, revision: 5 })
  assert.equal(await kind(f.clear('resume', 'wrong', 5)), 'stale')
  assert.equal(await kind(f.clear('unblock', 'wrong', 4)), 'stale')
  const resumed = { kind: 'applied', control: 'resume', hold: 4, revision: 6 }
  for (let i = 0; i < 2; i++) assert.deepEqual(await f.clear('resume', 'r6', 4), resumed)
  assert.deepEqual(f.held(), ['block5'])
  await f.set('pause', 'p7')
  assert.equal(await kind(f.clear('resume', 'late', 4)), 'stale')
  assert.deepEqual(await f.clear('resume', 'r6', 4), resumed, 'an old receipt clears nothing new')
  assert.deepEqual(f.held(), ['block5', 'pause7'])
  assert.equal(await kind(f.clear('resume', 'r8', 7)), 'applied')
  const view = await f.wake()
  assert.equal(view.kind, 'none')
  assert.deepEqual('view' in view && view.view?.holds, [{ revision: 5, kind: 'block', reason: 'wait', actor: 'owner', orphaned: false }])
  assert.equal(f.sent.length, 0, 'a resume launches and notifies nobody while a block remains')
  assert.equal(await kind(f.clear('unblock', 'u9', 5)), 'applied')
  // Two pauses are two causes. Each needs its own release.
  await f.set('pause', 'p10')
  await f.set('pause', 'p11')
  await f.clear('resume', 'r12', 11)
  assert.deepEqual(f.held(), ['pause10'])
  await f.clear('resume', 'r13', 10)
  assert.equal(await kind(f.wake()), 'notified')
})

test('protected holds, raw labels, prerequisites and required Requests stay independent', async () => {
  const steps = [{ id: 'build', prerequisites: [{ id: 'native', delivered: false }], requests: [{ id: 'color', required: false, answered: false }] }]
  const f = fixture({ labels: ['aiur:paused'], steps })
  await f.set('pause', 'p4')
  await f.clear('resume', 'r5', 4)
  const result = await f.wake()
  assert.equal(result.kind, 'none')
  assert.ok('view' in result && result.view)
  assert.deepEqual([result.view.holds, result.view.decision.pauses, result.view.decision.blockers],
    [[], [{ reason: 'aiur:paused' }], [{ step: 'build', reason: 'prerequisite:native' }]])
  // An optional Request alone holds nothing.
  assert.equal(await kind(fixture({ steps: [{ id: 'build', requests: steps[0].requests }] }).wake()), 'notified')
})

test('a timed hold ends alone, and an exited holder is flagged but not cleared', async () => {
  const f = fixture()
  await f.set('pause', 'timed', { untilMs: 100, holder: 'lane' })
  await f.set('pause', 'manual', { holder: 'lane' })
  f.exited = ['lane']
  const holds = async () => { const result = await f.wake(); return 'view' in result && result.view?.holds.map(hold => [hold.revision, hold.orphaned]) }
  f.atMs = 99
  assert.deepEqual(await holds(), [[4, true], [5, false]])
  f.exited = ['another']
  assert.deepEqual(await holds(), [[4, false], [5, false]])
  f.atMs = 100
  assert.deepEqual(await holds(), [[5, false]])
  assert.equal(f.sent.length, 0)
})

test('unknown authority, an unsupported write and reused keys never report success', async () => {
  const f = fixture()
  await f.set('pause', 'p4')
  for (const [allowed, expected] of [[false, 'denied'], [null, 'unknown']] as const) {
    f.allowed = allowed
    assert.equal(await kind(f.clear('resume', 'r', 4)), expected)
    assert.equal(await kind(f.set('pause', 'p4')), expected)
  }
  f.allowed = true
  for (const more of [{ reason: 'other' }, { actor: 'peer' }, { untilMs: 5 }, { holder: 'lane' }, { control: 'block' }, { generation: 'g2' }])
    assert.equal(await kind(f.set('pause', 'p4', more)), 'conflict', JSON.stringify(more))
  assert.equal(await kind(f.clear('resume', 'p4', 4)), 'conflict')
  assert.equal(await kind(f.set('pause', 'new', { generation: 'g2' })), 'stale')
  const writes = f.writes
  for (const more of [{ op: ' ' }, { actor: '' }, { reason: ' ' }, { ref: '' }, { generation: '' }]) assert.equal(await kind(f.set('pause', 'x', more)), 'conflict')
  f.ports.conditional = false
  assert.equal(await kind(f.clear('resume', 'r', 4)), 'unsupported')
  assert.equal(f.writes, writes)
  assert.deepEqual(f.held(), ['pause4'])
  f.ports.read = async () => { throw new Error('offline') }
  assert.equal(await kind(f.wake()), 'unknown')
})

test('a start, attach or close is only proposed to its owner', async () => {
  for (const [change, action] of [[{ confirmedLaunch: false, attempt: 'none', owner: 'free', prs: [] }, 'start'], [{ attempt: 'waiting', prs: [] }, 'attach'],
    [{ steps: [], prs: [{ ...pr, state: 'merged' }], proof: 'merged' }, 'close']] as const) {
    const f = fixture(change), result = await f.wake()
    assert.equal(result.kind, 'proposed')
    assert.equal('view' in result && result.view?.decision.action, action)
    assert.deepEqual([f.sent.length, f.writes], [0, 0])
  }
})
