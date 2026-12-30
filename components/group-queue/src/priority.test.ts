import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { commitQueue, type QueueCommit, type QueueReceipt, type QueueWriter } from './commit.ts'
import { previewGroupMove, type QueueStore } from './queue.ts'
import { restoreRank } from './restore.ts'

type Head = NonNullable<ReturnType<QueueStore['read']>>
const main: Head = {
  queue: 'main', revision: 'r4', order: [...'XAYBC'], holds: ['A'], weights: { P: 2, Q: 1 }, weeklyBps: {}, accounts: [],
  projects: { A: 'P', B: 'P', C: 'P', X: 'Q', Y: 'Q' },
}
const reason = 'Urgent release repair'
const urgent: QueueCommit = {
  queue: 'main', expected: 'r4', actor: 'maintainer', key: 'urgent', preview: false, change: 'order',
  order: [...'XBYAC'], holds: main.holds, weights: main.weights, weeklyBps: main.weeklyBps,
  priority: { project: 'P', reason, prior: { A: { generation: 'a1', decision: 'pA' }, B: { generation: 'b1', decision: 'pB' } } },
}
const owners = [...'ABCXY'].map(work => ({
  project: main.projects[work], work, generation: work.toLowerCase() + '1', decision: 'p' + work, setter: 'creator-' + work,
}))
const pair = { revision: 'membership', byWork: { A: 'pair', B: 'pair' }, names: { pair: 'Pair' } }
const fourth = { project: 'P', work: 'D', generation: 'd1', decision: 'pD', setter: 'creator-D' }

// One file, two logins, no provider. The host owns the grants and prior decisions, with no second work order.
function fixture(t: TestContext, initial = main) {
  const root = mkdtempSync(join(tmpdir(), 'priority-')), file = join(root, 'main.db')
  let db = new DatabaseSync(file)
  t.after(() => { db.close(); rmSync(root, { recursive: true, force: true }) })
  db.exec('CREATE TABLE head (doc TEXT, owners TEXT); CREATE TABLE receipts (id TEXT PRIMARY KEY, body TEXT)')
  db.prepare('INSERT INTO head VALUES (?, ?)').run(JSON.stringify(initial), JSON.stringify(owners))
  const head = () => JSON.parse(String(db.prepare('SELECT doc FROM head').get()!.doc)) as Head
  const current = () => JSON.parse(String(db.prepare('SELECT owners FROM head').get()!.owners)) as typeof owners
  const receipts = () => db.prepare('SELECT body FROM receipts ORDER BY rowid').all().map(row => JSON.parse(String(row.body)) as QueueReceipt)
  const host = {
    fault: '', granted: true, lookups: [] as string[][], during: (_step: string) => {},
    head, current, receipts,
    restart() { db.close(); db = new DatabaseSync(file) },
    replace(rows: typeof owners) { db.prepare('UPDATE head SET owners = ?').run(JSON.stringify(rows)) },
    writer(actor = urgent.actor): QueueWriter {
      return { transact(queue, decide) {
        db.exec('BEGIN IMMEDIATE')
        try {
          const answer = decide({
            actor, nextRevision: 'r' + (5 + receipts().length), allowed: key => host.granted && key === queue,
            read: head,
            receipt(id) {
              const row = db.prepare('SELECT body FROM receipts WHERE id = ?').get(id)
              host.during('receipt')
              if (row) return JSON.parse(String(row.body))
            },
            priorities(project, work) {
              host.lookups.push([...work])
              const found = current().filter(row => row.project === project && work.includes(row.work))
              host.during('priorities')
              return found
            },
            save(id, next, receipt) {
              const previous = head()
              db.prepare('UPDATE head SET doc = ?').run(JSON.stringify({ ...previous, ...next }))
              let rows = current()
              // This host also admits manual legacy edits. A changed rank has no reliable prior setter.
              if (!receipt.priority && !receipt.restored) rows = rows.filter(row => {
                const rank = (keys: readonly string[]) => keys.filter(key => previous.projects[key] === row.project).indexOf(row.work)
                return rank(previous.order) === rank(next.order)
              })
              for (const change of receipt.priority?.changes ?? []) {
                const row = rows.find(r => r.work === change.work)!
                assert.equal(row.generation, change.generation)
                row.decision = receipt.revision
                row.setter = receipt.actor
              }
              host.replace(rows)
              if (host.fault === 'crash') throw Error('interrupted before receipt')
              db.prepare('INSERT INTO receipts VALUES (?, ?)').run(id, JSON.stringify(receipt))
            },
          })
          db.exec('COMMIT')
          if (host.fault === 'lost') throw Error('reply lost')
          return answer
        } finally { if (db.isTransaction) db.exec('ROLLBACK') }
      } }
    },
  }
  return host
}

test('recover one addressed demotion after a lost reply, another edit and a fresh connection', t => {
  const host = fixture(t)
  host.fault = 'lost'
  assert.equal(commitQueue(urgent, host.writer()), 'unavailable')
  const [first] = host.receipts()
  assert.deepEqual(host.head(), { ...main, revision: 'r5', order: urgent.order })
  assert.equal(first.actor, 'maintainer')
  assert.deepEqual(first.priority?.changes, [
    { work: 'A', generation: 'a1', decision: 'pA', setter: 'creator-A', from: 0, to: 1 },
    { work: 'B', generation: 'b1', decision: 'pB', setter: 'creator-B', from: 1, to: 0 },
  ])
  const messageId = first.priority!.demotions[0].messageId
  assert.match(messageId, /^[a-f0-9]{64}$/)
  assert.deepEqual(first.priority, { project: 'P', reason, changes: first.priority!.changes, demotions: [
    { messageId, recipient: 'creator-A', actor: 'maintainer', reason, project: 'P', work: 'A', generation: 'a1', from: 0, to: 1 },
  ] })
  assert.deepEqual(host.lookups, [['A', 'B']])
  host.fault = ''
  const later = { ...urgent, expected: 'r5', actor: 'editor', order: main.order, priority: { project: 'P', reason: 'Repair complete',
    prior: { A: { generation: 'a1', decision: 'r5' }, B: { generation: 'b1', decision: 'r5' } } } }
  const second = commitQueue(later, host.writer('editor'))
  assert.ok(typeof second === 'object')
  assert.equal(second.priority?.demotions[0].recipient, 'maintainer')
  host.restart()
  const now = host.head()
  assert.equal(now.revision, 'r6')
  assert.deepEqual(commitQueue(urgent, host.writer()), first)
  assert.deepEqual(host.receipts(), [first, second])
  assert.deepEqual(host.head(), now)
  assert.equal(host.lookups.length, 2)
})

test('a reviewed group move addresses each displaced setter separately and never changes membership', t => {
  const groups = pair
  const host = fixture(t, { ...main, groups, order: [...'XABCY'] })
  const move = previewGroupMove({ queue: 'main', expected: 'r4', project: 'P', key: 'group',
    id: 'pair', before: null, membership: groups.revision }, { allowed: () => true, read: host.head })
  assert.ok(typeof move === 'object')
  const prior = { ...urgent.priority!.prior, C: { generation: 'c1', decision: 'pC' } }
  const edit: QueueCommit = { ...move, preview: false, actor: 'editor', priority: { project: 'P', reason, prior } }
  assert.equal(commitQueue({ ...edit, move: { ...move.move, membership: 'old' } }, host.writer('editor')), 'conflict')
  assert.equal(commitQueue({ ...edit, groups: undefined }, host.writer('editor')), 'conflict')
  const receipt = commitQueue(edit, host.writer('editor'))
  assert.ok(typeof receipt === 'object' && receipt.priority)
  const { changes, demotions } = receipt.priority
  assert.deepEqual([host.head().groups, host.head().order, host.head().holds], [groups, [...'XCABY'], ['A']])
  assert.deepEqual(changes.map(row => [row.work, row.from, row.to]), [['A', 0, 1], ['B', 1, 2], ['C', 2, 0]])
  assert.deepEqual(demotions.map(({ messageId, ...row }) => row), [
    { work: 'A', from: 0, to: 1, generation: 'a1', project: 'P', actor: 'editor', reason, recipient: 'creator-A' },
    { work: 'B', from: 1, to: 2, generation: 'b1', project: 'P', actor: 'editor', reason, recipient: 'creator-B' },
  ])
  assert.notEqual(demotions[0].messageId, demotions[1].messageId)
  host.restart()
  assert.deepEqual(commitQueue(edit, host.writer('editor')), receipt)
  assert.equal(replay(edit, retag(receipt, groups.revision)), 'unavailable')
  // The slots 0, 2, 3 form a permutation, but there's no room for rank 1 between adjacent C and A.
  const gap = structuredClone(receipt.priority)
  for (const row of [...gap.changes, ...gap.demotions]) {
    if (row.from > 0) row.from++
    if (row.to > 0) row.to++
  }
  assert.equal(replay(edit, { ...receipt, priority: gap }), 'unavailable')
  assert.equal(host.receipts().length, 1)
})

test('replay preserves members on plain reorders and both blocks on named moves', t => {
  for (const [initial, before, result, moved] of [
    ['XCDABY', undefined, 'XABCDY', 'CDAB'],
    ['XABCDY', null, 'XCDABY', 'ABCD'], ['XCDABY', 'C', 'XABCDY', 'CDAB'],
    ['XABCDY', 'D', 'XCABDY', 'ABC'], ['XCDABY', 'D', 'XCABDY', 'DAB'],
  ] as const) {
    const host = fixture(t, { ...main, order: [...initial], groups: pair, projects: { ...main.projects, D: 'P' } })
    host.replace([...owners, fourth])
    const preview = before === undefined ? { ...urgent, order: [...result], groups: pair } :
      previewGroupMove({ queue: 'main', expected: 'r4', project: 'P', key: 'group',
        id: 'pair', before, membership: pair.revision }, { allowed: () => true, read: host.head })
    assert.ok(typeof preview === 'object')
    const prior = Object.fromEntries([...moved].map(work => [work, { generation: work.toLowerCase() + '1', decision: 'p' + work }]))
    const edit: QueueCommit = { ...preview, preview: false, actor: urgent.actor, priority: { project: 'P', reason, prior } }
    const receipt = commitQueue(edit, host.writer())
    assert.ok(typeof receipt === 'object' && receipt.priority)
    assert.equal(host.head().order.join(''), result)
    assert.deepEqual(replay(edit, receipt), receipt)
    if (moved.length === 4) {
      // Reverse just the two promotions, preserving the demotions and the set of occupied slots.
      const changes = receipt.priority.changes
      changes[2].from = 3
      changes[3].from = 2
      changes.sort((a, b) => a.from - b.from)
      assert.equal(replay(edit, receipt), 'unavailable')
    }
  }
})

test('a stale review or partial owner evidence cannot set the priority of a different generation', t => {
  const host = fixture(t)
  for (const detail of [{ generation: 'reopened' }, { decision: 'newer' }]) {
    host.replace(owners.map(row => row.work === 'A' ? { ...row, ...detail } : row))
    assert.equal(commitQueue(urgent, host.writer()), 'conflict')
  }
  for (const rows of [
    owners.slice(1), [...owners, owners[0]], [owners[0], owners[0]],
    ...[{ setter: ' ' }, { decision: '' }, { generation: '' }, { project: 'Q' }].map(detail => [{ ...owners[0], ...detail }, ...owners.slice(1)]),
  ]) {
    host.replace(rows)
    assert.equal(commitQueue(urgent, host.writer()), 'unavailable')
  }
  host.replace(owners)
  const legacy = host.writer()
  assert.equal(commitQueue(urgent, { transact: (queue, run) => legacy.transact(queue, tx => run({ ...tx, priorities: undefined })) }), 'unavailable')
  assert.deepEqual([host.head(), host.receipts(), host.current()], [main, [], owners])
})

test('the digest binds the review, and an authorized replay stays historical even after reopening', t => {
  const host = fixture(t), priority = urgent.priority!
  const first = commitQueue(urgent, host.writer())
  assert.ok(typeof first === 'object' && first.priority)
  const [saved] = host.receipts()
  const current = host.current()
  current[0] = { ...current[0], generation: 'a2', decision: 'reopened', setter: 'new creator' }
  host.replace(current)
  for (const changed of [
    undefined, { ...priority, reason: 'Other reason' }, { ...priority, project: 'Q' },
    { ...priority, prior: { ...priority.prior, A: { generation: 'a2', decision: 'reopened' } } },
  ]) assert.equal(commitQueue({ ...urgent, priority: changed }, host.writer()), 'conflict')
  assert.deepEqual(commitQueue(urgent, host.writer()), saved)
  const notice = first.priority.demotions[0]
  assert.deepEqual([notice.recipient, notice.generation], ['creator-A', 'a1'])
  assert.notEqual(notice.generation, host.current()[0].generation)
  assert.deepEqual([host.current(), host.receipts(), host.lookups.length], [current, [saved], 1])
})

test('lost permission hides the receipt and prevents the next write, even during owner lookup', t => {
  const host = fixture(t)
  assert.equal(commitQueue(urgent, host.writer('other')), 'denied')
  host.during = step => { if (step === 'priorities') host.granted = false }
  assert.equal(commitQueue(urgent, host.writer()), 'denied')
  assert.deepEqual([host.head(), host.current(), host.receipts()], [main, owners, []])
  host.granted = true
  host.during = () => {}
  const first = commitQueue(urgent, host.writer())
  assert.equal(typeof first, 'object')
  host.during = step => { if (step === 'receipt') host.granted = false }
  assert.equal(commitQueue(urgent, host.writer()), 'denied')
  assert.equal(commitQueue(urgent, host.writer()), 'denied')
  assert.equal(commitQueue(urgent, host.writer('other')), 'denied')
  assert.deepEqual(host.receipts(), [first])
})

test('a failed save rolls back the head, both setters and their only receipt together', t => {
  const host = fixture(t)
  host.fault = 'crash'
  assert.equal(commitQueue(urgent, host.writer()), 'unavailable')
  host.restart()
  assert.deepEqual([host.head(), host.current(), host.receipts()], [main, owners, []])
  host.fault = ''
  const first = commitQueue(urgent, host.writer())
  assert.ok(typeof first === 'object')
  assert.deepEqual(host.receipts(), [first])
  assert.deepEqual(host.current(), owners.map(row => ['A', 'B'].includes(row.work) ?
    { ...row, setter: 'maintainer', decision: 'r5' } : row))
})

test('reject cross-project moves, missing or injected references and changes outside a reorder', t => {
  const host = fixture(t), { prior } = urgent.priority!
  for (const change of [
    { order: [...'BXAYC'] }, { order: [...'YBXAC'] }, { order: [...'XBYA'] },
    { change: 'hold', order: main.order, holds: ['A', 'B'] },
    ...[null, { reason: ' ' }, { project: 'Q' }, { recipient: 'other' }, { prior: { A: prior.A } },
      { prior: { ...prior, C: prior.B } }, { prior: { ...prior, B: { ...prior.B, setter: 'other' } } },
    ].map(change => ({ priority: change && { ...urgent.priority, ...change } })),
  ]) assert.equal(commitQueue({ ...urgent, ...change } as QueueCommit, host.writer()), 'invalid')
  assert.deepEqual([host.head(), host.receipts(), host.lookups], [main, [], []])
})

test('an uninstrumented reorder retains the original digest and creates no priority history', t => {
  const host = fixture(t), { priority, ...legacy } = urgent
  assert.deepEqual(commitQueue(legacy, host.writer()), {
    queue: 'main', revision: 'r5', key: 'urgent', actor: 'maintainer',
    digest: '94d412bfc39679622a8afb9267e634fc8a49d962fde845bed69bb691da7d9e92',
  })
  assert.equal(commitQueue(urgent, host.writer()), 'conflict')
  assert.deepEqual(host.lookups, [])
})

test('a mixed host withholds obsolete setters after an uninstrumented manual reorder', t => {
  const host = fixture(t), { priority, ...legacy } = urgent
  const first = { ...legacy, actor: 'L' }
  host.fault = 'crash'
  assert.equal(commitQueue(first, host.writer('L')), 'unavailable')
  assert.deepEqual([host.head(), host.current(), host.receipts()], [main, owners, []])
  host.fault = 'lost'
  assert.equal(commitQueue(first, host.writer('L')), 'unavailable')
  host.restart()
  host.fault = ''
  const receipt = commitQueue(first, host.writer('L'))
  assert.ok(typeof receipt === 'object' && !receipt.priority)
  const undo = { ...urgent, actor: 'M', expected: 'r5', order: main.order }
  assert.equal(commitQueue(undo, host.writer('M')), 'unavailable')
  assert.deepEqual(host.current(), owners.slice(2))
  assert.deepEqual([host.head().order, host.receipts()], [urgent.order, [receipt]])
})

test('automatic restoration uses the full queue index and creates no addressed demotion', () => {
  const ticket = { scope: 'P', ref: 'B', generation: 'b1' }
  const restore = { rank: 1, decision: 'pB', version: 'hold' }
  const request = { queue: 'main', work: 'B', actor: 'automatic', ticket, restore }
  let saved: QueueReceipt | undefined
  const result = restoreRank(request, { transact(_, apply) {
    return apply({
      actor: request.actor, nextRevision: 'r5', allowed: () => true, read: () => main, receipt: () => saved,
      ticket: () => ({ ...ticket, decision: 'pB', ended: { rank: 1, decision: 'pB' }, proposal: restore }),
      priorities() { throw Error('unexpected lookup') },
      note() { throw Error('a move is required') },
      save(_, next, receipt) { assert.deepEqual(next.order, [...'XBAYC']); saved = receipt },
    })
  } })
  assert.ok(typeof result === 'object' && result.restored?.outcome === 'applied')
  assert.deepEqual(saved, result)
  assert.equal(result.priority, undefined)
})

// A retry has only the reviewed input and the original receipt. Today's queue cannot explain old ranks.
function replay(edit: QueueCommit, saved: QueueReceipt) {
  let calls = 0
  const unexpected = (): never => { calls++; throw Error('unexpected access') }
  const result = commitQueue(edit, { transact: (_, run) => run({
    actor: edit.actor, nextRevision: 'later', allowed: () => true, receipt: () => saved,
    read: unexpected, priorities: unexpected, save: unexpected,
  }) })
  assert.equal(calls, 0, 'historical replay must not consult current state or write')
  return result
}

// Keep message IDs consistent to isolate revision checks.
function retag(original: QueueReceipt, revision: string) {
  const saved = structuredClone(original)
  saved.revision = revision
  for (const notice of saved.priority!.demotions) {
    const id = ['queue-demotion', saved.queue, revision, notice.project, notice.work, notice.generation]
    notice.messageId = createHash('sha256').update(JSON.stringify(id)).digest('hex')
  }
  return saved
}

test('an impossible promotion does not survive replay just because the demotion is intact', t => {
  const host = fixture(t)
  const result = commitQueue(urgent, host.writer())
  assert.ok(typeof result === 'object' && result.priority)
  const bad = structuredClone(result)
  bad.priority!.changes[1].from = 99
  assert.equal(replay(urgent, bad), 'unavailable')
  for (const revision of [urgent.expected, 'pA', 'pB']) assert.equal(replay(urgent, retag(result, revision)), 'unavailable')
  assert.deepEqual(replay(urgent, result), result)
})

test('replay cannot count half of a foreign group in the project ranks', t => {
  const groups = { ...pair, byWork: { X: 'pair', Y: 'pair' } }
  const host = fixture(t, { ...main, order: [...'AXYB'], groups })
  const edit = { ...urgent, order: [...'BXYA'], groups }
  const saved = commitQueue(edit, host.writer())
  assert.ok(typeof saved === 'object' && saved.priority)
  const { changes, demotions } = saved.priority
  assert.deepEqual(changes.map(c => [c.work, c.from, c.to]), [['A', 0, 1], ['B', 1, 0]])
  changes[0].to = demotions[0].to = changes[1].from = 2
  assert.equal(replay(edit, saved), 'unavailable')
})

test('replay cannot shift a whole permutation over a retained project key', t => {
  const host = fixture(t, { ...main, order: [...'WAB'], projects: { W: 'P', A: 'P', B: 'P' }, weights: { P: 2 } })
  const edit = { ...urgent, order: [...'WBA'], weights: { P: 2 } }
  const saved = commitQueue(edit, host.writer())
  assert.ok(typeof saved === 'object' && saved.priority)
  const { changes, demotions } = saved.priority
  assert.deepEqual(changes.map(c => [c.work, c.from, c.to]), [['A', 1, 2], ['B', 2, 1]])
  for (const row of [...changes, ...demotions]) {
    row.from--
    row.to--
  }
  assert.equal(replay(edit, saved), 'unavailable')
})

test('a replaced setter and matching recipient cannot redirect the original notice', t => {
  const host = fixture(t)
  const saved = commitQueue(urgent, host.writer())
  assert.ok(typeof saved === 'object' && saved.priority)
  saved.priority.changes[0].setter = 'other'
  saved.priority.demotions[0].recipient = 'other'
  assert.equal(replay(urgent, saved), 'unavailable')
})

test('replay requires the original priority check bound to the exact request digest', t => {
  const saved = commitQueue(urgent, fixture(t).writer())
  const other = commitQueue({ ...urgent, holds: [] }, fixture(t, { ...main, holds: [] }).writer())
  assert.ok(typeof saved === 'object' && typeof other === 'object')
  assert.deepEqual(saved.priority, other.priority)
  assert.notEqual(saved.digest, other.digest)
  assert.equal(replay(urgent, { ...other, digest: saved.digest }), 'unavailable')
  const { priorityDigest, ...partial } = saved
  assert.match(priorityDigest!, /^[a-f0-9]{64}$/)
  assert.equal(replay(urgent, partial), 'unavailable')
  assert.equal(replay(urgent, { ...saved, priorityDigest: 'damaged' }), 'unavailable')
  assert.deepEqual(replay(urgent, { priorityDigest, ...partial }), saved)
})

test('a replay requires one permutation of the changed ranks in reviewed work order', t => {
  const host = fixture(t, { ...main, order: [...'ABCD'], projects: { ...main.projects, D: 'P' } })
  host.replace([...owners, fourth])
  const prior = { ...urgent.priority!.prior, C: { generation: 'c1', decision: 'pC' }, D: { generation: 'd1', decision: 'pD' } }
  const edit = { ...urgent, order: [...'CDAB'], priority: { project: 'P', reason, prior } }
  const saved = commitQueue(edit, host.writer())
  assert.ok(typeof saved === 'object' && saved.priority)
  assert.deepEqual(replay(edit, saved), saved)
  for (const fault of ['duplicate source', 'duplicate target', 'reversed promotions', 'shifted permutation']) {
    const bad: QueueReceipt = structuredClone(saved)
    const { changes, demotions } = bad.priority!
    if (fault === 'duplicate source') changes[2].from = 3
    if (fault === 'duplicate target') changes[2].to = 1
    if (fault === 'reversed promotions') [changes[2].to, changes[3].to] = [1, 0]
    if (fault === 'shifted permutation') for (const row of [...changes, ...demotions]) {
      row.from++
      row.to++
    }
    assert.equal(replay(edit, bad), 'unavailable', fault)
  }
})

test('the returned receipt cannot change the protected record, and a partial replay cannot invent history', () => {
  let saved: QueueReceipt | undefined
  const writer: QueueWriter = { transact(_, run) {
    return run({
      actor: urgent.actor, nextRevision: 'r5', allowed: () => true, read: () => main,
      priorities: () => owners.slice(0, 2).reverse(), receipt: () => saved,
      save(_, _next, receipt) { assert.equal(saved, undefined); saved = receipt },
    })
  } }
  for (let call = 0; call < 2; call++) {
    const result = commitQueue(urgent, writer)
    assert.ok(typeof result === 'object' && result.priority)
    result.priority.demotions[0].recipient = 'other'
    result.priority.changes.length = 0
    assert.equal(saved?.priority?.demotions[0].recipient, 'creator-A')
    assert.equal(saved?.priority?.changes.length, 2)
  }
  assert.ok(saved)
  const [notice] = saved.priority!.demotions
  notice.recipient = 'another'
  assert.equal(commitQueue(urgent, writer), 'unavailable')
  delete saved.priority
  assert.equal(commitQueue(urgent, writer), 'unavailable')
})

test('only actual rank losses are addressed for all orders of three keys around a fixed foreign slot', t => {
  const cases = [
    ['ABC', '', []], ['ACB', 'BC', ['B12']], ['BAC', 'AB', ['A01']],
    ['BCA', 'ABC', ['A02']], ['CAB', 'ABC', ['A01', 'B12']], ['CBA', 'AC', ['A02']],
  ] as const
  for (const [local, moved, expected] of cases) for (let slot = 0; slot < 4; slot++) {
    const host = fixture(t, { ...main, order: [...'AXBC'] })
    const order = [...local].toSpliced(slot, 0, 'X')
    const prior = Object.fromEntries([...moved].map(work => [work, { generation: work.toLowerCase() + '1', decision: 'p' + work }]))
    const result = commitQueue({ ...urgent, order, priority: { project: 'P', reason, prior } }, host.writer())
    if (slot !== 1 || !moved) {
      assert.equal(result, 'invalid')
      assert.deepEqual(host.receipts(), [])
      continue
    }
    assert.ok(typeof result === 'object' && result.priority)
    assert.deepEqual(result.priority.demotions.map(row => row.work + row.from + row.to), expected)
    assert.equal(result.priority.changes.map(row => row.work).join(''), moved)
    assert.deepEqual(host.head().order, order)
    assert.deepEqual(replay({ ...urgent, order, priority: { project: 'P', reason, prior } }, result), result)
  }
})
