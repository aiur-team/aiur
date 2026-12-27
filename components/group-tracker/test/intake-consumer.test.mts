// The real GitHub and Linear adapters read saved replies. The conditional edit, accounts and hosts are simulated.
// A SQLite file is the shared record. Nothing is sent to GitHub or Linear.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { githubTracker } from '../src/github.ts'
import { linearTracker } from '../src/linear.ts'
import { inspectTarget, recoverUpdate, updateTarget, viewPage, type Adapter, type Change, type Desk, type Inspection, type Records } from './intake-consumer.mts'

const uid = '00000000-0000-4000-8000-000000000001'
const github = { provider: 'github', instance: 'github.com', project: 'o/r', nativeId: '7', fields: ['title'] }
const linear = { provider: 'linear', instance: 'org-1', project: 'P', nativeId: uid, fields: ['title'] }
const ref = JSON.stringify(['github', 'github.com', 'o/r', '7']), pause: Change = { do: 'remove label', label: 'aiur:paused' }

function world(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'intake-consumer-')), file = join(root, 'record.sqlite')
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const open = () => new DatabaseSync(file, { timeout: 5000 }), first = open(), empty: Records = { operations: new Map(), pages: [] }
  first.exec('create table record (state blob not null)')
  first.prepare('insert into record values (?)').run(serialize(empty))
  first.close()
  const w = {
    account: 'one', granted: new Map([['one o/r', 1], ['two o/r', 1], ['one P', 1]]), calls: [] as string[], sent: [] as string[], repository: 'o/r', team: 'P', revision: 1,
    events: [{ id: 1, event: 'labeled', label: { name: 'aiur:paused' } }] as { id: number, event: string, label: { name: string } }[],
    labels: ['aiur:paused', 'aiur:blocked'], lostPage: false, lose: false, vanish: false, receipts: new Map<string, string>(), blind: false,
    onRead: () => {}, onSend: () => {}, onReceipt: () => {},
    /** A person changes the pause. */
    set(on: boolean) {
      w.labels = [...w.labels.filter(name => name !== 'aiur:paused'), ...(on ? ['aiur:paused'] : [])]
      w.events.push({ id: w.events.length + 1, event: on ? 'labeled' : 'unlabeled', label: { name: 'aiur:paused' } })
      w.revision++
    },
  }
  /** A new process on some host: fresh adapters, the same tracker and the same shared records. */
  function host({ installed = ['github', 'linear'], conditional = true } = {}): Desk {
    const adapters: Record<string, (account: string) => Adapter> = {
      github(account) {
        const allowed = () => w.granted.has(account + ' o/r')
        const tracker = githubTracker({
          host: 'github.com', repo: 'o/r',
          async get(path) {
            w.calls.push(account + ' ' + path)
            w.onRead()
            if (!allowed()) return { status: 404, body: { message: 'Not Found' } }
            if (path.includes('/events')) return w.lostPage ? { status: 502, body: null } : { status: 200, body: w.events }
            return { status: 200, etag: 'W/"' + w.revision + '"', body: { number: 7, title: 'Fix it', state: 'open', labels: w.labels.map(name => ({ name })),
              repository_url: 'https://api.github.com/repos/' + w.repository } }
          },
          ...(conditional && { guarded: {
            controls: ['aiur:paused'], authorized: allowed,
            async removeLabel({ path, label, expectedRevision }) {
              assert.ok(path.startsWith('repos/o/r/issues/7/'))
              w.sent.push([account, label, expectedRevision].join(' '))
              w.onSend()
              if (w.vanish) throw new Error('connection lost')
              const last = w.events.findLast(item => item.label.name === label)
              if (!allowed() || last?.event !== 'labeled' || String(last.id) !== expectedRevision) return 'stale'
              w.set(false)
              w.receipts.set(label + ' ' + expectedRevision, 'R' + expectedRevision)
              if (w.lose) throw new Error('connection lost')
              return { receipt: 'R' + expectedRevision, revision: String(w.events.length) }
            },
          } }),
        })
        return { ...tracker, async receipt({ label, expectedRevision }) { w.onReceipt(); if (w.blind) throw new Error('offline'); return w.receipts.get(label + ' ' + expectedRevision) } }
      },
      linear: account => ({ fetchPage: linearTracker({ organizationId: 'org-1', projectId: 'P', states: { Y: 'open' }, async query({ variables }) {
        w.calls.push(account + ' ' + variables.id)
        const page = { nodes: [], pageInfo: { hasNextPage: false } }
        return { data: { organization: { id: 'org-1' }, issue: { id: uid, title: 'Fix it', updatedAt: 't' + w.revision, project: { id: w.team }, state: { id: 'Y', type: 'unstarted' }, labels: page, inverseRelations: page } } }
      } }) }),
    }
    return {
      account: () => w.account, grant: (account, project) => w.granted.get(account + ' ' + project),
      adapter: (provider, account) => installed.includes(provider) ? adapters[provider](account) : undefined,
      transact(change) {
        const db = open()
        try {
          db.exec('begin immediate')
          const saved = deserialize(db.prepare('select state from record').get()!.state as Uint8Array) as Records, result = change(saved)
          db.prepare('update record set state = ?').run(serialize(saved))
          db.exec('commit')
          return result
        } finally { db.close() }
      },
    }
  }
  return { w, host }
}
async function inspect(desk: Desk, request = github) {
  const seen = await inspectTarget(desk, request)
  assert.equal(seen.kind, 'ok')
  return seen as Inspection
}

test('one consumer reads both trackers, and one installed adapter is enough', async t => {
  const { w, host } = world(t)
  for (const [request, other] of [[github, linear], [linear, github]]) {
    const desk = host({ installed: [request.provider] }), { ticket, account } = await inspect(desk, request)
    assert.deepEqual([account, ticket.ref, ticket.lifecycle, ticket.values], ['one', JSON.stringify([request.provider, request.instance, request.project, request.nativeId]), 'Open', { title: 'Fix it' }])
    const before = w.calls.length
    assert.deepEqual(await inspectTarget(desk, other), { kind: 'not installed' })
    assert.equal(w.calls.length, before)
  }
  // The item moved, but its old address still answers.
  w.repository = w.team = 'o/moved'
  for (const request of [github, linear]) assert.deepEqual(await inspectTarget(host(), request), { kind: 'inaccessible' })
})

test('a guarded removal takes the inspected pause and leaves the block', async t => {
  const { w, host } = world(t), desk = host()
  w.events.push({ id: 2, event: 'labeled', label: { name: 'aiur:blocked' } })
  const seen = await inspect(desk), done = { kind: 'changed', key: 'k', target: ref, receipt: 'R1' }
  assert.deepEqual(await updateTarget(desk, seen, pause, 'k'), done)
  assert.deepEqual([w.labels, w.sent], [['aiur:blocked'], ['one aiur:paused 1']])
  // The same request again finds the result. Other content under this key is refused.
  assert.deepEqual(await updateTarget(host(), seen, pause, 'k'), done)
  assert.deepEqual(await updateTarget(desk, seen, { do: 'remove label', label: 'aiur:blocked' }, 'k'), { kind: 'conflict' })
  assert.equal(w.sent.length, 1)
  await assert.rejects(updateTarget(desk, seen, pause, ' '), TypeError)
})

test('another account, target or revision after the inspection sends no edit', async t => {
  const changes: [string, (w: ReturnType<typeof world>['w'], seen: Inspection) => void][] = [
    ['other account', w => { w.account = 'two' }],
    ['other account', w => { w.onRead = () => { w.account = 'two' } }],
    ['inaccessible', w => { w.repository = 'o/moved' }],
    ['inaccessible', w => { w.granted.delete('one o/r') }],
    ['stale', (_, seen) => { seen.ticket = { ...seen.ticket, ref: ref.replace('7', '8') } }],
    // A person paused the work again. The old request must not remove the new pause.
    ['stale', w => { w.set(false); w.set(true) }],
    ['stale', w => { w.revision++ }],
  ]
  for (const [kind, change] of changes) {
    const { w, host } = world(t), desk = host(), seen = await inspect(desk)
    change(w, seen)
    const before = w.calls.length, swapped = w.account === 'two'
    assert.equal((await updateTarget(desk, seen, pause, 'k')).kind, kind)
    if (swapped) assert.equal(w.calls.length, before)
    assert.deepEqual([w.sent, w.labels.includes('aiur:paused')], [[], true], kind)
    // Nothing was sent, so nothing is saved either.
    w.onRead = () => {}
    assert.deepEqual(await recoverUpdate(desk, 'k'), { kind: 'unknown' })
  }
})

test('a pause that is set again, or a grant that ends, while the edit travels keeps the label', async t => {
  for (const change of ['pause', 'grant']) {
    const { w, host } = world(t), desk = host(), seen = await inspect(desk)
    w.onSend = () => { if (change === 'pause') { w.set(false); w.set(true) } else w.granted.delete('one o/r') }
    assert.deepEqual(await updateTarget(desk, seen, pause, 'k'), change === 'pause' ? { kind: 'stale', key: 'k', target: ref } : { kind: 'inaccessible' })
    assert.ok(w.labels.includes('aiur:paused'))
    // A refused edit is over. A new decision may remove the pause that is there now.
    w.onSend = () => {}
    w.granted.set('one o/r', 2)
    assert.equal((await updateTarget(desk, await inspect(desk), pause, 'k2')).kind, 'changed')
  }
})

test('a missing label or an incomplete history sends no edit', async t => {
  const { w, host } = world(t), desk = host()
  w.lostPage = true
  assert.deepEqual(await updateTarget(desk, await inspect(desk), pause, 'k'), { kind: 'unknown' })
  w.lostPage = false
  w.set(false)
  assert.equal((await updateTarget(desk, await inspect(desk), pause, 'k')).kind, 'stale')
  assert.deepEqual(await recoverUpdate(desk, 'k'), { kind: 'unknown' })
  w.events = []
  assert.equal((await updateTarget(desk, await inspect(desk), pause, 'k')).kind, 'stale')
  assert.deepEqual(w.sent, [])
})

test('after a lost reply, a second host finds the target and the result by key, and nothing is sent again', async t => {
  const { w, host } = world(t), first = host(), seen = await inspect(first), uncertain = { kind: 'uncertain', key: 'k', target: ref }
  w.lose = true
  assert.deepEqual(await updateTarget(first, seen, pause, 'k'), uncertain)
  // B knows only the key. Without the receipt and the whole history, it cannot say more.
  w.blind = w.lostPage = true
  assert.deepEqual(await recoverUpdate(host(), 'k'), uncertain)
  assert.deepEqual(await updateTarget(host(), seen, pause, 'k'), uncertain)
  // The account is checked again before the target is named.
  w.account = 'two'
  const before = w.calls.length
  assert.deepEqual([await recoverUpdate(host(), 'k'), w.calls.length], [{ kind: 'other account' }, before])
  w.account = 'one'
  w.granted.delete('one o/r')
  assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'inaccessible' })
  w.granted.set('one o/r', 2)
  w.blind = false
  const done = { kind: 'changed', key: 'k', target: ref, receipt: 'R1' }
  assert.deepEqual(await recoverUpdate(host(), 'k'), done)
  // The receipt is saved now.
  w.blind = true
  assert.deepEqual(await updateTarget(first, seen, pause, 'k'), done)
  assert.deepEqual(await recoverUpdate(first, 'other'), { kind: 'unknown' })
  assert.equal(w.sent.length, 1)
})

test('without a receipt, only a moved label settles a lost edit', async t => {
  const { w, host } = world(t), seen = await inspect(host())
  w.vanish = true
  assert.equal((await updateTarget(host(), seen, pause, 'k')).kind, 'uncertain')
  // The label is still there. The edit can still arrive, so another key gives no second edit either.
  assert.deepEqual(await updateTarget(host(), await inspect(host()), pause, 'k2'), { kind: 'uncertain', key: 'k', target: ref })
  assert.equal((await recoverUpdate(host(), 'k')).kind, 'uncertain')
  assert.equal(w.sent.length, 1)
  // An adapter that throws has not said no.
  const broken = world(t), desk = broken.host(), adapter = { ...desk.adapter('github', 'one')!, async removeControl(): Promise<never> { throw new Error('crashed') } }
  assert.equal((await updateTarget({ ...desk, adapter: () => adapter }, await inspect(desk), pause, 'k')).kind, 'uncertain')
  w.set(false)
  assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'moved', key: 'k', target: ref })
  // A new pause is a new edit.
  w.set(true)
  w.vanish = false
  assert.equal((await updateTarget(host(), await inspect(host()), pause, 'k2')).kind, 'changed')
  assert.deepEqual(w.sent, ['one aiur:paused 1', 'one aiur:paused 3'])
})

test('only the copied input counts, and any text is a key', async t => {
  const { w, host } = world(t), desk = host(), request = structuredClone(github), seen = await inspect(desk, request), change = { ...pause }
  request.nativeId = '9'
  w.onRead = () => { seen.request.nativeId = '8'; seen.account = 'two'; change.label = 'aiur:blocked' }
  const done = { kind: 'changed', key: '__proto__', target: ref, receipt: 'R1' }
  assert.deepEqual(await updateTarget(desk, seen, change, '__proto__'), done)
  assert.deepEqual([w.sent, w.labels], [['one aiur:paused 1'], ['aiur:blocked']])
  assert.deepEqual(await recoverUpdate(host(), '__proto__'), done)
  assert.deepEqual(await recoverUpdate(host(), 'constructor'), { kind: 'unknown' })
})

test('an answer that arrives after a change of account or grant is saved but not shown', async t => {
  const changes: [string, (w: ReturnType<typeof world>['w']) => void][] = [
    ['other account', w => { w.account = 'two' }], ['inaccessible', w => { w.granted.delete('one o/r') }], ['inaccessible', w => { w.granted.set('one o/r', 2) }]]
  for (const [kind, change] of changes) for (const during of ['read', 'send', 'receipt', 'known'] as const) {
    const { w, host } = world(t), desk = host(), seen = await inspect(desk), once = () => { w.onRead = w.onReceipt = () => {}; change(w) }
    if (during === 'read') { w.onRead = once; assert.deepEqual(await inspectTarget(desk, github), { kind }); continue }
    if (during === 'send') w.onSend = () => { w.onSend = () => {}; void Promise.resolve().then(() => change(w)) }
    w.lose = during === 'receipt'
    const sent = await updateTarget(desk, seen, pause, 'k')
    if (during === 'send') assert.deepEqual(sent, { kind })
    if (during === 'receipt') w.onReceipt = once
    // The answer is known already. The change comes with the last reply of the live read.
    if (during === 'known') w.onRead = () => { if (w.calls.at(-1)!.includes('/events')) once() }
    if (during !== 'send') assert.deepEqual(await recoverUpdate(desk, 'k'), { kind })
    w.account = 'one'
    w.granted.set('one o/r', 3)
    assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'changed', key: 'k', target: ref, receipt: 'R1' })
    assert.equal(w.sent.length, 1)
  }
})

test('a change between the check of the read and the next step sends and shows nothing', async t => {
  const changes: [string, (w: ReturnType<typeof world>['w']) => void][] = [['other account', w => { w.account = 'two' }], ['inaccessible', w => { w.granted.delete('one o/r') }], ['inaccessible', w => { w.granted.set('one o/r', 2) }]]
  for (const [kind, change] of [...changes, ['same', () => {}] as const]) {
    const { w, host } = world(t), desk = host(), seen = await inspect(desk)
    // The last check of the read asks for the grant. The change comes after that answer, and before the caller goes on.
    const late: Desk = { ...desk, grant(account, project) {
      const grant = desk.grant(account, project)
      if (w.calls.at(-1)?.includes('/events')) { w.calls.length = 0; queueMicrotask(() => change(w)) }
      return grant
    } }
    w.calls.length = 0
    const first = await updateTarget(late, seen, pause, 'k')
    assert.equal(first.kind, kind === 'same' ? 'changed' : kind)
    if (kind !== 'same') {
      desk.transact(({ operations }) => assert.equal(operations.size, 0))
      assert.deepEqual(w.sent, [])
      w.account = 'one'
      w.granted.set('one o/r', 3)
      await updateTarget(desk, seen, pause, 'k')
    }
    w.calls.length = 0
    assert.equal((await recoverUpdate(late, 'k')).kind, kind === 'same' ? 'changed' : kind)
    assert.equal(w.sent.length, 1)
  }
})

test('another account learns nothing about an open edit, and sends no second one', async t => {
  const { w, host } = world(t)
  w.vanish = true
  await updateTarget(host(), await inspect(host()), pause, 'secret')
  w.account = 'two'
  assert.deepEqual(await updateTarget(host(), await inspect(host()), pause, 'k'), { kind: 'busy' })
  assert.deepEqual(await updateTarget(host(), await inspect(host()), pause, 'secret'), { kind: 'conflict' })
  assert.equal(w.sent.length, 1)
})

test('two hosts at once send one edit', async t => {
  for (const keys of [['k', 'k'], ['k', 'k2']]) {
    const { w, host } = world(t), seen = await inspect(host())
    const kinds = (await Promise.all(keys.map(key => updateTarget(host(), seen, pause, key)))).map(({ kind }) => kind)
    assert.ok(kinds.includes('changed'))
    assert.equal(w.sent.length, 1)
  }
  // Two different requests under one key: the first one stays.
  const { host } = world(t), seen = await inspect(host())
  const kinds = await Promise.all(['A', 'B'].map(title => updateTarget(host(), seen, { do: 'create', title }, 'k')))
  assert.deepEqual(kinds.map(({ kind }) => kind).sort(), ['conflict', 'proposal'])
})

test('a tracker without a safe edit, and every creation, leaves one proposal for both hosts', async t => {
  const { w, host } = world(t), create: Change = { do: 'create', title: 'Separate cause' }
  const cases = [[linear, pause, host()], [linear, create, host()], [github, create, host()], [github, pause, host({ conditional: false })]] as const
  for (const [i, [request, change, desk]] of cases.entries()) {
    const seen = await inspect(desk, request), key = 'p' + i, proposal = { kind: 'proposal', key, target: seen.ticket.ref }
    assert.deepEqual(await updateTarget(desk, seen, change, key), proposal)
    assert.deepEqual(await updateTarget(host(), seen, change, key), proposal)
    assert.deepEqual(await updateTarget(host(), seen, { do: 'create', title: 'Changed' }, key), { kind: 'conflict' })
    desk.transact(({ operations }) => assert.deepEqual([operations.get(key)?.change, operations.get(key)?.revision], [change, seen.ticket.revision]))
  }
  // Without support, the history does not matter.
  w.lostPage = true
  assert.equal((await updateTarget(host({ conditional: false }), await inspect(host()), pause, 'h')).kind, 'proposal')
  w.lostPage = false
  assert.deepEqual(w.sent, [])
  // The control is not in the list that this adapter may change.
  const seen = await inspect(host())
  w.events.push({ id: 2, event: 'labeled', label: { name: 'aiur:blocked' } })
  assert.equal((await updateTarget(host(), seen, { do: 'remove label', label: 'aiur:blocked' }, 'b')).kind, 'proposal')
  assert.deepEqual(w.sent, [])
})

test('viewers read saved pages at their original time after a restart, without one tracker call', async t => {
  const { w, host } = world(t), desk = host(), { ticket } = await inspect(desk), other = (await inspect(desk, linear)).ticket
  const page = (account: string, project: string, snapshot: string, number: number, observedAtMs: number, more = false) => ({ account, project, snapshot, number, observedAtMs, rows: [project === 'P' ? other : ticket], more })
  desk.transact(({ pages }) => { pages.push(page('one', 'o/r', 's1', 1, 100, true), page('one', 'o/r', 's2', 1, 200, true), page('one', 'o/r', 's1', 2, 101), page('one', 'o/r', 's2', 2, 210, true), page('one', 'P', 's9', 1, 300), page('two', 'o/r', 's5', 1, 400, true), page('two', 'o/r', 's5', 2, 401)) })
  w.calls.length = 0
  w.revision++
  const one = { account: 'one', project: 'o/r' }, two = { ...one, account: 'two' }
  const show = (viewer: typeof one, cursor?: string) => viewPage(host(), viewer, cursor) as Extract<ReturnType<typeof viewPage>, { kind: 'ok' }>
  let cursor: string | undefined, theirs: string | undefined
  // Each round is a new process, as after a restart or a new connection.
  for (let i = 0; i < 3; i++) {
    const first = show(one), second = show(one, first.next), foreign = show(two)
    assert.deepEqual([first.observedAtMs, second.observedAtMs, foreign.observedAtMs, show(two, foreign.next).observedAtMs], [200, 210, 400, 401])
    assert.deepEqual([first.rows, show(two, foreign.next).next], [[ticket], undefined])
    // Page 3 was never saved.
    assert.deepEqual(show(one, second.next), { kind: 'unavailable' })
    cursor = first.next
    theirs = foreign.next
  }
  assert.deepEqual(show({ account: 'one', project: 'P' }).rows, [other])
  const denied = { kind: 'denied' }
  // A cursor belongs to one account and one project. A changed one opens nothing.
  for (const wrong of [theirs, cursor!.replace('o/r', 'P'), 'x', 'null', '7', '{}']) assert.deepEqual(show(one, wrong), denied)
  w.granted.delete('one o/r')
  assert.deepEqual([show(one, cursor), show(one)], [denied, denied])
  assert.equal(show(two, theirs).kind, 'ok')
  // A new grant opens the first page again, but no old cursor.
  w.granted.set('one o/r', 2)
  assert.deepEqual([show(one).observedAtMs, show(one, cursor), show(one, show(one).next).observedAtMs], [200, denied, 210])
  w.granted.set('two P', 1)
  assert.deepEqual(show({ account: 'two', project: 'P' }), { kind: 'unavailable' })
  assert.deepEqual(w.calls, [])
  // A decision reads the tracker again, although a saved page exists.
  w.account = 'two'
  const live = await inspect(host())
  assert.deepEqual([live.ticket.revision, ticket.revision, w.calls.length], ['W/"2"', 'W/"1"', 2])
})
