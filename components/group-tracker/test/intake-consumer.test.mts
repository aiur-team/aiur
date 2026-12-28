import assert from 'node:assert/strict'
import test from 'node:test'
import type { githubTracker } from '../src/github.ts'
import { recoverUpdate, updateTarget, viewPage, savePage, inspectTarget, type Desk, type Change, type Inspection } from '../src/recovery.ts'
import { github, linear, ref, pause, world, inspect } from './intake-consumer.mts'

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
  w.blind = w.lostPage = false
  const done = { kind: 'changed', key: 'k', target: ref, receipt: 'R1' }
  assert.deepEqual(await recoverUpdate(host(), 'k'), done)
  // The receipt is saved now.
  w.blind = true
  assert.deepEqual(await updateTarget(first, seen, pause, 'k'), done)
  assert.deepEqual(await recoverUpdate(first, 'other'), { kind: 'unknown' })
  w.granted.delete('one o/r')
  assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'inaccessible' })
  w.granted.set('one o/r', 2)
  assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'inaccessible' })
  assert.equal(w.sent.length, 1)
})

test('losing write access alone leaves a readable proposal, never a delayed edit', async t => {
  const { w, host } = world(t), seen = await inspect(host())
  w.writable = false
  assert.equal((await updateTarget(host(), seen, pause, 'paused')).kind, 'proposal')
  assert.equal((await recoverUpdate(host(), 'paused')).kind, 'proposal')
  w.writable = true
  assert.equal((await updateTarget(host(), seen, pause, 'paused')).kind, 'proposal')
  assert.equal(w.sent.length, 0)
  assert.equal((await updateTarget(host(), await inspect(host()), pause, 'fresh')).kind, 'changed')
  assert.equal(w.sent.length, 1)
})

test('a viewer switch during receipt commit cannot charge live reads to the new viewer', async t => {
  const { w, host } = world(t), desk = host()
  w.lose = true
  assert.equal((await updateTarget(desk, await inspect(desk), pause, 'k')).kind, 'uncertain')
  const rotate: Desk = {
    ...desk,
    transact(decide) {
      const result = desk.transact(decide)
      if (desk.transact(s => s.operations.get('k')?.state) === 'changed') w.account = 'two'
      return result
    },
  }
  w.calls.length = 0
  assert.deepEqual(await recoverUpdate(rotate, 'k'), { kind: 'other account' })
  assert.equal(w.calls.some(call => call.startsWith('two ')), false)
  w.account = 'one'
  w.blind = true
  assert.equal((await recoverUpdate(host(), 'k')).kind, 'changed')
  assert.equal(w.sent.length, 1)
})

test('keep an exact late receipt across a history outage without disclosing it early', async t => {
  const { w, host } = world(t)
  w.lose = true
  assert.equal((await updateTarget(host(), await inspect(host()), pause, 'k')).kind, 'uncertain')
  w.lostPage = true
  assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'uncertain', key: 'k', target: ref })
  w.lostPage = false
  w.blind = true
  assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'changed', key: 'k', target: ref, receipt: 'R1' })
  w.granted.set('one o/r', 2)
  assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'inaccessible' })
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
  const broken = world(t), desk = broken.host(), adapter = { ...desk.adapter('github', 'one', 'github.com', 'o/r')!, async removeControl(): Promise<never> { throw new Error('crashed') } }
  assert.equal((await updateTarget({ ...desk, adapter: () => adapter }, await inspect(desk), pause, 'k')).kind, 'uncertain')
  w.set(false)
  assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'moved', key: 'k', target: ref })
  // A new pause is a new edit.
  w.set(true)
  w.vanish = false
  assert.equal((await updateTarget(host(), await inspect(host()), pause, 'k2')).kind, 'changed')
  assert.deepEqual(w.sent, ['one aiur:paused 1', 'one aiur:paused 3'])
})

test('a second adapter forgets an uncertain send, but a second journal client cannot repeat it', async t => {
  const direct = world(t)
  direct.w.vanish = true
  for (let i = 0; i < 2; i++) {
    const tracker = direct.host().adapter('github', 'one', 'github.com', 'o/r') as ReturnType<typeof githubTracker>
    assert.deepEqual(await tracker.removeControl!({ nativeId: '7', label: pause.label, expectedRevision: '1' }), { kind: 'uncertain' })
  }
  assert.equal(direct.w.sent.length, 2)
  const { w, host } = world(t)
  w.vanish = true
  const seen = await inspect(host())
  for (const key of ['first', 'first', 'second'])
    assert.deepEqual(await updateTarget(host(), seen, pause, key), { kind: 'uncertain', key: 'first', target: ref })
  assert.equal(w.sent.length, 1)
})

test('a replacement grant cannot discover the pending key, read a late receipt or repeat the same change', async t => {
  const { w, host } = world(t)
  w.vanish = true
  const original = await inspect(host())
  await updateTarget(host(), original, pause, 'private')
  w.granted.set('one o/r', 2)
  assert.deepEqual(await recoverUpdate(host(), 'private'), { kind: 'inaccessible' })
  assert.deepEqual(await updateTarget(host(), original, pause, 'private'), { kind: 'inaccessible' })
  assert.deepEqual(await updateTarget(host(), await inspect(host()), pause, 'new'), { kind: 'busy' })
  assert.equal(w.sent.length, 1)
})

test('reopening an issue with the same ETag and pause cannot transfer an edit to its next incarnation', async t => {
  const { w, host } = world(t)
  w.vanish = true
  const original = await inspect(host())
  await updateTarget(host(), original, pause, 'first')
  w.events.push({ id: 2, event: 'reopened', label: { name: '' } })
  assert.equal((await recoverUpdate(host(), 'first')).kind, 'stale')
  assert.equal((await updateTarget(host(), original, pause, 'second')).kind, 'stale')
  assert.deepEqual(await updateTarget(host(), await inspect(host()), pause, 'new'), { kind: 'busy' })
  assert.equal(w.sent.length, 1)
})

test('the journal precedes transmission, and a late success stays with the original incarnation', async t => {
  const { w, host } = world(t), desk = host(), seen = await inspect(desk)
  let recorded: unknown
  w.onSend = () => {
    recorded = host().transact(({ operations }) => operations.get('first')?.edit)
    queueMicrotask(() => w.events.push({ id: 3, event: 'reopened', label: { name: '' } }))
  }
  const result = await updateTarget(desk, seen, pause, 'first')
  assert.deepEqual(recorded, { account: 'one', grant: 1, key: 'first', provider: 'github', instance: 'github.com',
    project: 'o/r', nativeId: '7', generation: 'created', revision: 'W/"1"', label: pause.label, expectedRevision: '1' })
  assert.deepEqual(result, { kind: 'stale', key: 'first', target: ref })
  assert.deepEqual(await recoverUpdate(host(), 'first'), result)
  assert.equal(w.sent.length, 1)
})

test('only a matching receipt can identify the writer of an observed change', async t => {
  const { w, host } = world(t)
  w.lose = true
  await updateTarget(host(), await inspect(host()), pause, 'key')
  const proof = w.receipts.get('key')!
  for (const wrong of [{ grant: 2 }, { generation: '2' }, { key: 'other' }, { label: 'aiur:blocked' }]) {
    w.receipts.set('key', { edit: { ...proof.edit, ...wrong }, receipt: 'wrong' })
    assert.deepEqual(await recoverUpdate(host(), 'key'), { kind: 'moved', key: 'key', target: ref })
  }
  w.receipts.set('key', proof)
  assert.deepEqual(await recoverUpdate(host(), 'key'), { kind: 'changed', key: 'key', target: ref, receipt: 'R1' })
  assert.equal(w.sent.length, 1)
})

test('a replay from before the inspected label application proves no later change', async t => {
  const { w, host } = world(t)
  w.set(false)
  w.set(true)
  w.vanish = true
  await updateTarget(host(), await inspect(host()), pause, 'key')
  w.events = w.events.slice(0, 1)
  assert.deepEqual(await recoverUpdate(host(), 'key'), { kind: 'uncertain', key: 'key', target: ref })
  assert.equal(w.sent.length, 1)
})

test('a reused ETag does not let a different label application reuse an operation key', async t => {
  const { w, host } = world(t)
  w.vanish = true
  const original = await inspect(host())
  await updateTarget(host(), original, pause, 'key')
  w.set(false)
  w.set(true)
  w.revision = 1
  assert.deepEqual(await updateTarget(host(), await inspect(host()), pause, 'key'), { kind: 'conflict' })
  assert.deepEqual(await updateTarget(host(), original, pause, 'key'), { kind: 'moved', key: 'key', target: ref })
  assert.equal(w.sent.length, 1)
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
    if (kind === 'other account')
      assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'changed', key: 'k', target: ref, receipt: 'R1' })
    w.granted.set('one o/r', 3)
    assert.deepEqual(await recoverUpdate(host(), 'k'), { kind: 'inaccessible' })
    assert.equal(w.sent.length, 1)
  }
})

test('a change between the check of the read and the next step sends and shows nothing', async t => {
  const changes: [string, (w: ReturnType<typeof world>['w']) => void][] = [['other account', w => { w.account = 'two' }], ['inaccessible', w => { w.granted.delete('one o/r') }], ['inaccessible', w => { w.granted.set('one o/r', 2) }]]
  for (const [kind, change] of [...changes, ['same', () => {}] as const]) {
    const { w, host } = world(t), desk = host(), seen = await inspect(desk)
    // The last check of the read asks for the grant. The change comes after that answer, and before the caller goes on.
    const late: Desk = { ...desk, grant(...args) {
      const grant = desk.grant(...args)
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
      await updateTarget(desk, await inspect(desk), pause, 'k')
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

test('revoking a grant after the intent commits but before transmission leaves no phantom send', async t => {
  const { w, host } = world(t), desk = host(), seen = await inspect(desk)
  const rotate: Desk = {
    ...desk,
    transact(decide) {
      const result = desk.transact(decide)
      if (result === 'send') w.granted.set('one o/r', 2)
      return result
    },
  }
  assert.deepEqual(await updateTarget(rotate, seen, pause, 'old'), { kind: 'inaccessible' })
  assert.equal(w.sent.length, 0)
  const other = host()
  assert.equal((await updateTarget(other, await inspect(other), pause, 'new')).kind, 'changed')
  assert.equal(w.sent.length, 1)
  assert.deepEqual(await recoverUpdate(other, 'old'), { kind: 'inaccessible' })
})

test('losing history on the fresh read is missing evidence, not an observed change', async t => {
  const { w, host } = world(t), desk = host(), seen = await inspect(desk)
  w.lostPage = true
  assert.deepEqual(await updateTarget(desk, seen, pause, 'missing'), { kind: 'unknown' })
  assert.deepEqual(await recoverUpdate(desk, 'missing'), { kind: 'unknown' })
  assert.equal(w.sent.length, 0)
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
  w.events.push({ id: 2, event: 'labeled', label: { name: 'aiur:blocked' } })
  const seen = await inspect(host())
  assert.equal((await updateTarget(host(), seen, { do: 'remove label', label: 'aiur:blocked' }, 'b')).kind, 'proposal')
  assert.deepEqual(w.sent, [])
})

test('viewers read saved pages at their original time after a restart, without one tracker call', async t => {
  const { w, host } = world(t), desk = host(), { ticket } = await inspect(desk), other = (await inspect(desk, linear)).ticket
  const one = { account: 'one', provider: 'github', instance: 'github.com', project: 'o/r' }
  const two = { ...one, account: 'two' }, org = { account: 'one', provider: 'linear', instance: 'org-1', project: 'P' }
  const page = (viewer: typeof one, snapshot: string, number: number, observedAtMs: number, more = false) => {
    w.account = viewer.account
    const rows = [viewer.provider === 'linear' ? other : ticket]
    assert.equal(savePage(desk, { ...viewer, grant: 1, snapshot, number, observedAtMs, rows, more }), 'saved')
  }
  page(one, 's1', 1, 100, true)
  page(one, 's2', 1, 200, true)
  page(one, 's1', 2, 101)
  page(one, 's2', 2, 210, true)
  page(org, 's9', 1, 300)
  page(two, 's5', 1, 400, true)
  page(two, 's5', 2, 401)
  w.calls.length = 0
  w.revision++
  const show = (viewer: typeof one, cursor?: string) => {
    w.account = viewer.account
    return viewPage(host(), viewer, cursor)
  }
  const open = (viewer: typeof one, cursor?: string) => {
    const page = show(viewer, cursor)
    assert.equal(page.kind, 'ok')
    return page
  }
  let cursor: string | undefined, theirs: string | undefined
  // Each round is a new process, as after a restart or a new connection.
  for (let i = 0; i < 3; i++) {
    const first = open(one), second = open(one, first.next), foreign = open(two)
    assert.deepEqual([first.observedAtMs, second.observedAtMs, foreign.observedAtMs, open(two, foreign.next).observedAtMs], [200, 210, 400, 401])
    assert.deepEqual([first.rows, open(two, foreign.next).next], [[ticket], undefined])
    // Page 3 was never saved.
    assert.deepEqual(show(one, second.next), { kind: 'unavailable' })
    cursor = first.next
    theirs = foreign.next
  }
  assert.deepEqual(open(org).rows, [other])
  const denied = { kind: 'denied' }
  // A cursor belongs to one account and one project. A changed one opens nothing.
  for (const wrong of [theirs, cursor + 'x', 'x', 'null', '7', '{}']) assert.deepEqual(show(one, wrong), denied)
  assert.deepEqual(show(org, cursor), denied)
  assert.deepEqual(show({ ...one, instance: 'different' }, cursor), denied)
  w.granted.delete('one o/r')
  assert.deepEqual([show(one, cursor), show(one)], [denied, denied])
  assert.equal(show(two, theirs).kind, 'ok')
  // A new grant can see neither the old first page nor a continuation.
  w.granted.set('one o/r', 2)
  assert.deepEqual([show(one), show(one, cursor)], [{ kind: 'unavailable' }, denied])
  assert.equal(savePage(desk, { ...one, grant: 2, snapshot: 's2', number: 1, observedAtMs: 500, rows: [], more: false }), 'saved')
  assert.deepEqual(show(one), { kind: 'ok', rows: [], observedAtMs: 500, next: undefined })
  w.granted.set('two P', 1)
  assert.deepEqual(show({ ...org, account: 'two' }), { kind: 'unavailable' })
  assert.deepEqual(w.calls, [])
  // A decision reads the tracker again, although a saved page exists.
  w.account = 'two'
  const live = await inspect(host())
  assert.deepEqual([live.ticket.revision, ticket.revision, w.calls.length], ['W/"2"', 'W/"1"', 2])
})

test('saved pages reject foreign rows, stale grants and replacement content', async t => {
  const { w, host } = world(t), desk = host(), { ticket } = await inspect(desk)
  const viewer = { account: 'one', provider: 'github', instance: 'github.com', project: 'o/r' }
  const page = { ...viewer, grant: 1, snapshot: 's', number: 1, observedAtMs: 100, rows: [ticket], more: true }
  w.calls.length = 0
  assert.equal(savePage(desk, { ...page, instance: 'another' }), 'denied')
  assert.equal(savePage(desk, { ...page, grant: 0 }), 'denied')
  assert.equal(savePage(desk, page), 'saved')
  assert.equal(savePage(host(), { ...page, rows: [] }), 'conflict')
  page.rows.length = 0
  const saved = viewPage(host(), viewer)
  assert.equal(saved.kind, 'ok')
  assert.deepEqual(saved.rows, [ticket])
  assert.deepEqual(w.calls, [])
})
