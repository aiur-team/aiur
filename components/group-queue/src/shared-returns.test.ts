import assert from 'node:assert/strict'
import test from 'node:test'
import type { QueueReceipt } from './commit.ts'
import { restoreRank, type RestoreTicket, type RestoreWriter } from './restore.ts'
import type { QueueStore } from './queue.ts'

const queue = 'main', actor = 'coordinator', revision = 'before'
type Head = NonNullable<ReturnType<QueueStore['read']>>
type Tx = Parameters<Parameters<RestoreWriter['transact']>[1]>[0]

function group(count = 3, staggered = false) {
  const original = [...'ABCDEFGHIJKLM'].slice(0, count + 3), keys = original.slice(1, -2)
  const members = keys.map(work => ({
    work, ticket: { scope: 'owner/project', ref: work, generation: '1' },
    restore: { version: 'hold', decision: 'owner', rank: staggered ? 1 : original.indexOf(work) },
  }))
  const rows = new Map<string, RestoreTicket>(members.map(m => [m.work, {
    ...m.ticket, proposal: m.restore, decision: m.restore.decision, ended: { decision: m.restore.decision, rank: m.restore.rank },
    batch: { revision, state: 'pending' },
  }]))
  let serial = 0
  const receipts = new Map<string, QueueReceipt>()
  const head: Head = {
    queue, revision: 'demoted', order: [...original.filter(work => !keys.includes(work)), ...keys],
    holds: [original.at(-1)!], projects: Object.fromEntries(original.map(work => [work, 'game'])),
    weights: { game: 1 }, weeklyBps: {}, accounts: [],
  }
  function save(key: string, receipt: QueueReceipt) {
    assert.equal(receipts.has(key), false)
    receipts.set(key, structuredClone(receipt))
    if (receipt.restored?.outcome === 'applied') {
      const ticket = rows.get(receipt.restored.work)!
      delete ticket.proposal
      ticket.batch = { revision, state: 'applied' }
    }
  }
  const before = { queue, revision, complete: true, order: original.slice(), members: structuredClone(members) }
  const host = {
    allowed: true, lost: false, override: (tx: Tx): Tx => tx,
    return(work: string, reader = actor) {
      const member = members.find(m => m.work === work)!
      return restoreRank({ queue, actor: reader, ...member }, {
        transact(_, run) {
          const result = run(host.override({
            actor: reader, nextRevision: 'change-' + ++serial, allowed: () => host.allowed,
            read: () => head, receipt: key => receipts.get(key), ticket: item => rows.get(item),
            before: name => name === revision ? before : undefined,
            save(key, change, receipt) { Object.assign(head, change); save(key, receipt) }, note: save,
          }))
          if (host.lost) throw Error('response lost')
          return result
        },
      })
    },
    moveLast(work: string) {
      head.order = [...head.order.filter(k => k !== work), work]
      head.revision = 'move-' + ++serial
    },
  }
  return { host, head, original, keys, rows, receipts, before, members }
}

function permutations(keys: string[]): string[][] {
  if (!keys.length) return [[]]
  return keys.flatMap(key => permutations(keys.filter(k => k !== key)).map(tail => [key, ...tail]))
}

test('a later return repairs a previous automatic demotion, while replay only recovers the receipt', () => {
  const { host, head, receipts } = group()
  host.lost = true
  assert.equal(host.return('B'), 'unavailable')
  host.lost = false
  host.moveLast('B')
  const first = [...receipts.values()][0]
  assert.deepEqual(host.return('B', 'replacement'), first)
  assert.equal(head.order.join(''), 'AEFCDB')
  assert.equal(typeof host.return('C'), 'object')
  assert.equal(head.order.join(''), 'ABCEFD')
  assert.equal(typeof host.return('D'), 'object')
  assert.equal(head.order.join(''), 'ABCDEF')
  assert.equal(receipts.size, 3)
})

for (const staggered of [false, true]) test('all six orders, with and without a second automatic move, staggered = ' + staggered, () => {
  for (const order of permutations(['B', 'C', 'D'])) {
    for (const [when, whom] of [[0, 0], [1, 0], [2, 0], [2, 1]]) {
      const { host, head, original, receipts } = group(3, staggered)
      for (const [i, work] of order.entries()) {
        if (when && i === when) host.moveLast(order[whom])
        assert.equal(typeof host.return(work), 'object')
      }
      assert.deepEqual(head.order, original)
      assert.deepEqual(head.holds, ['F'])
      for (const key of order.toReversed()) assert.equal(typeof host.return(key, 'new'), 'object')
      assert.deepEqual(head.order, original)
      assert.equal(receipts.size, 3)
    }
  }
})

test('ten related tickets keep their ranks after each move, retry and resumed delivery', () => {
  const keys = group(10).keys
  for (const start of [keys, keys.toReversed()]) for (let i = 0; i < keys.length; ++i) {
    const { host, head, original, receipts, before } = group(10, i % 2 === 0)
    before.members.reverse()
    const returned = new Set<string>()
    for (const work of start.slice(i).concat(start.slice(0, i))) {
      const previous = [...returned].at(-1)
      if (previous) host.moveLast(previous)
      const prior = head.order.slice()
      host.lost = true
      assert.equal(host.return(work), 'unavailable')
      host.lost = false
      const saved = head.revision
      for (const name of [...returned, work].reverse()) assert.equal(typeof host.return(name, 'next'), 'object')
      assert.equal(head.revision, saved)
      returned.add(work)
      const rest = prior.filter(k => !returned.has(k))
      assert.deepEqual(head.order, original.map(k => returned.has(k) ? k : rest.shift()))
    }
    assert.equal(receipts.size, 10)
    assert.deepEqual(head.order, original)
  }
})

test('a newer decision wins, and other changes keep their relative order', () => {
  const { host, head, rows, receipts } = group()
  assert.equal(typeof host.return('B'), 'object')
  rows.get('B')!.decision = 'new'
  head.order = [...'AFEDCB']
  assert.equal(typeof host.return('C'), 'object')
  assert.deepEqual(head.order, [...'AFCEDB'])
  rows.get('D')!.decision = 'high'
  head.order = [...'DAFCEB']
  const r = host.return('D')
  assert.equal(typeof r === 'object' && r.restored?.outcome, 'superseded')
  assert.deepEqual(head.order, [...'DAFCEB'])
  assert.equal(receipts.size, 3)
})

test('an intact superseded receipt leaves the new priority in place on later returns', () => {
  const { host, head, rows } = group()
  const b = rows.get('B')!
  b.decision = 'later'
  delete b.proposal
  head.order = [...'AEFCDB']
  const receipt = host.return('B')
  assert.equal(typeof receipt === 'object' && receipt.restored?.outcome, 'superseded')
  assert.equal(typeof host.return('C'), 'object')
  assert.equal(typeof host.return('D'), 'object')
  assert.equal(head.order.join(''), 'AECDFB')
  assert.deepEqual(host.return('B'), receipt)
})

test('a changed priority still needs an intact group before saving a final receipt', () => {
  for (const gap of ['unknown', 'unmarked', 'revision', 'member', 'grant', 'partial']) {
    const { host, head, rows, before, receipts } = group()
    const c = rows.get('C')!
    c.decision = 'later'
    delete c.proposal
    if (gap === 'unknown') c.batch = null
    if (gap === 'unmarked') delete c.batch
    if (gap === 'revision') c.batch = { revision: 'other', state: 'pending' }
    if (gap === 'member') before.members[1].restore.version = 'other'
    if (gap === 'grant') host.override = tx => ({ ...tx, before: () => { host.allowed = false; return before } })
    if (gap === 'partial') before.complete = false
    const prior = structuredClone(head)
    assert.equal(host.return('C'), gap === 'grant' ? 'denied' : 'unavailable', gap)
    assert.deepEqual(head, prior)
    assert.equal(receipts.size, 0)
  }
})

test('renewed, removed and reopened tickets stay outside their old return', () => {
  for (const reason of ['renewed', 'removed', 'reopened']) {
    const { host, head, rows } = group()
    assert.equal(typeof host.return('B'), 'object')
    host.moveLast('B')
    const b = rows.get('B')!
    b.batch = { revision, state: 'retired' }
    if (reason === 'renewed') delete b.ended
    if (reason === 'removed') head.order = head.order.filter(k => k !== 'B')
    if (reason === 'reopened') b.generation = '2'
    assert.equal(typeof host.return('C'), 'object')
    assert.equal(typeof host.return('D'), 'object')
    assert.equal(head.order.join(''), reason === 'removed' ? 'AECDF' : 'AECDFB')
  }
})

test('a batch does not erase, infer or manufacture missing history', () => {
  const failures: ((test: ReturnType<typeof group>) => void)[] = [
    ({ rows }) => { rows.delete('B') },
    ({ before }) => { before.complete = false },
    ({ head }) => { head.order = head.order.filter(work => work !== 'D') },
    ({ rows }) => { rows.get('B')!.generation = 'another' },
    ({ rows }) => { rows.get('B')!.batch = { revision, state: 'pending' } },
    ({ rows }) => { rows.get('D')!.proposal!.version = 'another' },
    ({ rows }) => { rows.get('C')!.batch = null },
    ({ rows }) => { delete rows.get('C')!.batch },
    ({ rows }) => { delete rows.get('B')!.ended },
    ({ receipts }) => { receipts.clear() },
    ({ receipts }) => { [...receipts.values()][0].digest = 'other' },
    ({ receipts }) => { [...receipts.values()][0].restored!.work = 'other' },
    ({ head }) => { head.order = head.order.filter(work => work !== 'B') },
    ({ before }) => { before.members = before.members.filter(m => m.work !== 'C') },
    ({ before }) => { before.members.push(before.members[0]) },
    ({ before }) => { before.members[0].restore.rank++ },
    ({ before }) => { before.members[0].restore.decision = 'other' },
    ({ before }) => { before.members[2].restore.decision = 'other' },
    ({ before, rows }) => { before.members[0].ticket.scope = 'other'; rows.get('B')!.decision = 'new' },
    ({ receipts, rows }) => { receipts.clear(); rows.get('B')!.decision = 'new' },
    ({ rows }) => { Object.assign(rows.get('B')!, { decision: 'new', batch: { revision, state: 'pending' } }) },
    ({ before }) => { before.members[0].ticket = before.members[2].ticket },
    ({ before }) => { before.queue = 'elsewhere' },
    ({ before }) => { before.revision = 'wrong' },
    ({ before }) => { before.order[5] = 'B' },
    ({ before }) => { before.order = before.order.filter(key => key !== 'D') },
    ({ host }) => { host.override = tx => ({ ...tx, before: () => undefined }) },
    ({ host }) => { host.override = tx => ({ ...tx, before: undefined }) },
  ]
  for (const damage of failures) {
    const fixture = group()
    const { host, head, receipts } = fixture
    assert.equal(typeof host.return('B'), 'object')
    host.moveLast('B')
    damage(fixture)
    const initial = structuredClone({ head, receipts })
    assert.equal(host.return('C'), 'unavailable', String(damage))
    assert.deepEqual({ head, receipts }, initial)
  }
})

test('losing the edit grant during any shared read prevents both save and note', () => {
  for (const step of ['before', 'ticket', 'receipt']) {
    const { host, head, receipts } = group()
    assert.equal(typeof host.return('B'), 'object')
    const first = [...receipts.values()][0]
    host.override = tx => ({
      ...tx,
      before(name) { if (step === 'before') host.allowed = false; return tx.before!(name) },
      ticket(work, version) { if (step === 'ticket' && work === 'B') host.allowed = false; return tx.ticket(work, version) },
      receipt(key) { const r = tx.receipt(key); if (step === 'receipt' && r) host.allowed = false; return r },
    })
    const saved = structuredClone(head)
    assert.equal(host.return('C'), 'denied')
    assert.deepEqual(head, saved)
    assert.deepEqual([...receipts.values()], [first])
    assert.equal(host.return('B'), 'denied')
  }
})

test('one release can return while another stays held, without changing other weights or order', () => {
  const { host, head, rows, receipts } = group()
  const held = rows.get('C')!
  delete held.proposal
  delete held.ended
  head.order = [...'FEABCD']
  assert.equal(typeof host.return('B'), 'object')
  assert.equal(host.return('C'), 'stale')
  assert.equal(typeof host.return('D'), 'object')
  assert.equal(head.order.join(''), 'FBEDAC')
  assert.deepEqual(head.weights, { game: 1 })
  assert.deepEqual(head.holds, ['F'])
  assert.equal(receipts.size, 2)
})

test('a missing proposal cannot turn unknown closure into a permanent refusal', () => {
  for (const why of ['unknown', 'absent', 'no end', 'retired', 'applied', 'still held', 'missing revision']) {
    const { host, rows, head, receipts } = group()
    const c = rows.get('C')!
    delete c.proposal
    if (why === 'unknown' || why === 'no end') c.batch = null
    if (why === 'absent') delete c.batch
    if (why === 'no end' || why === 'still held') delete c.ended
    if (why === 'retired' || why === 'applied') c.batch = { revision, state: why }
    if (why === 'missing revision') c.batch = { revision: '', state: 'pending' }
    const initial = structuredClone(head)
    assert.equal(host.return('C'), why === 'retired' || why === 'still held' ? 'stale' : 'unavailable', why)
    assert.deepEqual(head, initial)
    assert.equal(receipts.size, 0)
  }
})

test('a new projection distinguishes single holds from a lost batch', () => {
  const { rows, host, head } = group()
  head.order = [...'ABCDEF']
  rows.get('B')!.batch = 'single'
  const r = host.return('B')
  assert.equal(typeof r === 'object' && r.restored?.outcome, 'applied')
  assert.equal(head.revision, 'demoted')
})

test('a retained applied mark without its receipt is a gap even for the original reader', () => {
  const { host, head, receipts } = group()
  assert.equal(typeof host.return('B'), 'object')
  const old = structuredClone(head)
  receipts.clear()
  assert.equal(host.return('B'), 'unavailable')
  assert.equal(receipts.size, 0)
  assert.deepEqual(head, old)
})
