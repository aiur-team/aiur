import assert from 'node:assert/strict'
import test from 'node:test'
import { request, type Project, type Question } from './open.ts'
import { request as answer } from './respond.ts'
import { applyStanding, listChecks, listWaits, type FollowUp, type StandingInstruction, type WaitAuthority, type WaitContext } from './waits.ts'

const target = { project: 'editor', user: 'creator', object: 'layout', revision: 1 }
const question: Question = {
  request_id: target.object, key: 'open:layout', revision: 1, question: 'Keep the compact layout?',
  evidenceHash: 'layout mock', options: ['compact', 'wide'], blocking: true,
  requiredEffect: { step: 'style', reason: 'layout needed' }, responder: { user: target.user, executor: 'delegate' },
}

function fixture() {
  const requests: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const followUps = new Map<string, FollowUp>()
  const scope: WaitContext = {
    project: target.project, user: target.user, requests, nowMs: 50, followUps,
    signer: { kind: 'executor', id: 'delegate', delegated: true },
  }
  const add = (patch: Partial<Question> = {}) => {
    const input = { ...question, ...patch }
    const opened = request.open({ project: scope.project, transact: (_, run) => run(requests, 'worker', 5) }, input)
    assert.equal(typeof opened, 'object')
    if (typeof opened === 'string') throw Error(opened)
    const row = requests.history.get(input.request_id)!.at(-1)!
    const instruction: StandingInstruction = {
      kind: 'standing', id: 'permission', project: scope.project, user: input.responder.user, executor: 'delegate',
      object: input.request_id, revision: input.revision, opening: opened.receipt, step: 'style',
      evidenceHash: input.evidenceHash, optionsHash: row.optionsHash, choice: 'compact', expiresMs: 80,
    }
    const policy: FollowUp = { kind: 'routine', route: 'reachable', remindAtMs: 40, instruction }
    followUps.set(opened.receipt, policy)
    return { policy, instruction, opened }
  }
  const host: WaitAuthority = { transact: (_, run) => run(scope) }
  return { ...add(), host, add, scope, requests, followUps }
}

test('show one person all pending blockers and separate optional feedback, dead routes and protected work', () => {
  const f = fixture()
  f.add({ request_id: 'peer', key: 'peer', responder: { user: 'other' } })
  f.add({ request_id: 'preference', key: 'pref', blocking: false, provisionalOption: 'wide', requiredEffect: undefined })
  const other = f.add({ request_id: 'preview', key: 'review', question: 'Private material' })
  other.policy.route = 'unreachable'
  other.policy.kind = 'review'
  const page = listWaits(f.host)
  assert.deepEqual(page, { complete: true, items: [
    { ...target, source: 'requests', open: true, createdMs: 5, blocking: true, step: 'style',
      fallback: 'stay blocked', route: 'reachable', remindAtMs: 40, reminderDue: false, decision: 'covered' },
    { ...target, object: 'preview', source: 'requests', open: true, createdMs: 5, blocking: true, step: 'style',
      fallback: 'stay blocked', route: 'unreachable', remindAtMs: 40, reminderDue: false, decision: 'review' },
  ] })
  assert.equal(f.requests.notifications.size, 4)
  assert.equal(f.requests.history.get('layout')![0].command, undefined)
})

test('one current standing instruction records one Command and one notification through the original writer', () => {
  const f = fixture()
  const saved = applyStanding(f.host, target)
  if (typeof saved === 'string') assert.fail(saved)
  assert.equal(saved.choice, 'compact')
  assert.equal(saved.responder, 'delegate')
  const next: WaitAuthority = { transact: (_, run) => run(structuredClone(f.scope)) }
  assert.deepEqual(applyStanding(next, target), saved)
  assert.deepEqual(listWaits(next), { complete: true, items: [] })
  assert.equal(f.requests.notifications.size, 2)
  assert.ok(f.requests.notifications.has(saved.receipt))
})

test('reading a saved answer and recovering it by key do not enumerate the project', () => {
  const f = fixture()
  const saved = applyStanding(f.host, target)
  assert.ok(typeof saved === 'object')
  f.requests.receipts.values = () => assert.fail('scanned all receipts')
  f.requests.notifications.values = () => assert.fail('scanned all notifications')
  const view = request.read({ transact: (_, run) => run(f.requests, target.user, 50) }, target.object)
  assert.ok(typeof view === 'object')
  assert.deepEqual(applyStanding(f.host, target), saved)
})

test('recheck every grant field, the authenticated signer and the live policy when writing', () => {
  const wrong = [
    { kind: 'preference' }, { id: '' }, { project: 'other' }, { user: 'guest' }, { executor: 'owner' },
    { object: 'other' }, { revision: 2 }, { opening: 'replaced' }, { step: 'release' },
    { evidenceHash: 'old' }, { optionsHash: 'different' }, { choice: 'unknown' },
    { expiresMs: 50 }, { expiresMs: Number.NaN },
  ]
  for (const patch of wrong) {
    const f = fixture()
    Object.assign(f.instruction, patch)
    assert.equal(applyStanding(f.host, target), 'expiresMs' in patch ? 'expired' : 'different scope')
    assert.equal(f.requests.receipts.size, 1)
    assert.equal(f.requests.notifications.size, 1)
  }
  for (const kind of ['hold', 'review', 'spending'] as const) {
    const f = fixture()
    const waits = listWaits(f.host)
    assert.ok(typeof waits === 'object')
    assert.equal(waits.items[0].decision, 'covered')
    const changed: WaitAuthority = { transact(permission, run) {
      assert.equal(permission, 'request:respond')
      f.policy.kind = kind
      return run(f.scope)
    } }
    assert.equal(applyStanding(changed, waits.items[0]), kind)
    assert.equal(f.requests.notifications.size, 1)
  }
  const f = fixture()
  for (const signer of [undefined, { kind: 'user', id: 'creator' }, { kind: 'executor', id: 'guest', delegated: true },
    { kind: 'executor', id: 'delegate', delegated: false }] as const) {
    f.scope.signer = signer
    assert.equal(applyStanding(f.host, target), 'delegation required')
    assert.equal(f.requests.receipts.size, 1)
  }
})

test('a current grant cannot turn an optional question or a visual review into a scalar decision', () => {
  const f = fixture()
  f.add({ request_id: 'pref', key: 'pref', blocking: false, provisionalOption: 'wide', requiredEffect: undefined })
  f.add({ request_id: 'look', key: 'look', options: [], review: { mode: 'single', cards: [
    { id: 'a', label: 'A' }, { id: 'b', label: 'B' },
  ] } })
  assert.equal(applyStanding(f.host, { ...target, object: 'pref' }), 'invalid')
  assert.equal(applyStanding(f.host, { ...target, object: 'look' }), 'review')
  assert.equal(f.requests.notifications.size, 3)
})

function visualWait() {
  const f = fixture(), key = { ...target, object: 'look' }
  f.add({ request_id: key.object, key: 'open:look', options: [], review: {
    mode: 'single', cards: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
  } })
  const row = f.requests.history.get(key.object)![0]
  const read = () => {
    const page = listWaits(f.host)
    assert.ok(typeof page === 'object')
    return page.items.find(r => r.object === key.object)
  }
  return { f, key, row, read }
}

test('a damaged visual answer stays visible for repair without reminding the person twice', () => {
  const { f, key, row, read } = visualWait()
  assert.equal(read()?.reminderDue, true)
  const result = answer.review({
    project: key.project, transact: (_, run) => run(f.requests, { kind: 'user', id: key.user }),
  }, { request_id: key.object, key: 'mine', revision: 1, optionsHash: row.optionsHash,
    review: { likes: [{ id: 'a' }], dislikes: [], primary: 'a', reviewAgain: false, verdict: 'approve' } })
  assert.ok(typeof result === 'object')
  assert.equal(read(), undefined)
  row.reviewCommand!.optionsHash = 'different deck'
  assert.equal(read()?.reminderDue, false)
  assert.equal(applyStanding(f.host, key), 'incomplete')
  row.reviewCommand!.optionsHash = row.optionsHash
  assert.equal(read(), undefined)
  delete row.reviewCommand
  assert.equal(read()?.reminderDue, false)
  assert.equal(applyStanding(f.host, key), 'incomplete')
  assert.equal(f.requests.notifications.size, 3)
})

test('a missing answer leaves a visible gap while either record survives', () => {
  for (const kept of ['both', 'receipt', 'notification']) {
    const f = fixture()
    const call = { request_id: 'layout', revision: 1, key: 'human', choice: 'wide' }
    const human = () => answer.respond({ transact: (_, run) => run(f.requests, { kind: 'user', id: target.user }) }, call)
    const saved = human()
    assert.ok(typeof saved === 'object')
    delete f.requests.history.get('layout')![0].command
    if (kept === 'receipt') f.requests.notifications.delete(saved.receipt)
    if (kept === 'notification') {
      for (const [id, receipt] of f.requests.receipts)
        if (receipt.receipt === saved.receipt) f.requests.receipts.delete(id)
    }
    f.add({ request_id: 'caption', key: 'other' })
    const due = () => {
      const list = listWaits(f.host)
      assert.ok(typeof list === 'object')
      return list.items.find(r => r.object === 'layout')!
    }
    const before = structuredClone(f.requests)
    f.policy.kind = 'hold'
    assert.equal(due().reminderDue, false)
    f.policy.kind = 'routine'
    assert.equal(due().decision, 'incomplete')
    assert.equal(applyStanding(f.host, target), 'incomplete')
    assert.equal(request.read({ transact: (_, run) => run(f.requests, target.user, 5) }, 'layout'), 'unavailable')
    assert.equal(human(), 'unavailable')
    call.key = 'other reader'
    assert.equal(human(), 'unavailable')
    assert.deepEqual(f.requests, before)
    assert.ok(typeof applyStanding(f.host, { ...target, object: 'caption' }) === 'object')
    f.add({ key: 'next', revision: 2 })
    assert.ok(typeof applyStanding(f.host, { ...target, revision: 2 }) === 'object')
  }
})

test('a review from the future or with changed choices cannot trigger a reminder', () => {
  const { f, row, read } = visualWait()
  row.createdMs = f.scope.nowMs + 1
  assert.equal(read()?.reminderDue, false)
  row.createdMs = 5
  assert.equal(read()?.reminderDue, true)
  row.optionsHash = 'changed'
  assert.deepEqual([read()?.decision, read()?.reminderDue], ['incomplete', false])
})

test('the first current answer wins and an old case cannot consume the next revision', () => {
  for (const personFirst of [true, false]) {
    const f = fixture()
    const human = () => answer.respond({ transact: (_, run) => run(f.requests, { kind: 'user', id: target.user }) },
      { request_id: target.object, revision: 1, choice: 'wide', key: 'human' })
    const delegated = () => applyStanding(f.host, target)
    const saved = personFirst ? human() : delegated()
    assert.ok(typeof saved === 'object')
    assert.equal(personFirst ? delegated() : human(), 'conflict')
    assert.equal(f.requests.history.get('layout')?.[0].command?.choice, personFirst ? 'wide' : 'compact')
    assert.equal(f.requests.notifications.size, 2)
    assert.deepEqual(listWaits(f.host), { complete: true, items: [] })
    f.add({ revision: 2, key: 'next', evidenceHash: 'new mock' })
    assert.equal(delegated(), 'stale')
    assert.equal(f.requests.notifications.size, 3)
  }
})

test('a missing or broken route stays visible. Time never approves a decision', () => {
  const f = fixture()
  f.policy.instruction = undefined
  const read = () => {
    const page = listWaits(f.host)
    assert.ok(typeof page === 'object')
    return page.items[0]
  }
  f.scope.nowMs = 39
  assert.equal(read().reminderDue, false)
  f.scope.nowMs = 40
  assert.equal(read().reminderDue, true)
  f.scope.nowMs = 500
  assert.equal(applyStanding(f.host, target), 'no instruction')
  f.policy.route = 'unreachable'
  assert.deepEqual([read().route, read().reminderDue], ['unreachable', false])
  f.followUps.clear()
  assert.deepEqual([read().route, read().remindAtMs, read().reminderDue, read().fallback], ['unknown', null, false, 'stay blocked'])
  assert.equal(f.requests.notifications.size, 1)
})

test('uncertainty prevents a response. Revoked readers cannot recover a saved answer', () => {
  const f = fixture()
  f.requests.gaps.push('private gap')
  const page = listWaits(f.host)
  assert.ok(typeof page === 'object' && !page.complete)
  assert.equal(page.items[0].reminderDue, false)
  assert.equal(page.items[0].decision, 'incomplete')
  assert.equal(JSON.stringify(page).includes('private'), false)
  assert.equal(applyStanding(f.host, target), 'incomplete')
  f.requests.gaps = []
  const granted = applyStanding(f.host, target)
  assert.ok(typeof granted === 'object')
  const denied: WaitAuthority = { transact: () => 'forbidden' }
  assert.equal(listWaits(denied), 'forbidden')
  assert.equal(applyStanding(denied, target), 'forbidden')
  assert.equal(applyStanding(f.host, { ...target, project: 'elsewhere' }), 'forbidden')
  f.scope.signer = undefined
  assert.equal(applyStanding(f.host, target), 'delegation required')
  f.scope.user = 'someone else'
  assert.equal(applyStanding(f.host, target), 'forbidden')
  assert.equal(f.requests.notifications.size, 2)
})

test('a damaged opening receipt cannot carry a standing decision to another question', () => {
  const f = fixture()
  const entry = f.requests.history.get(target.object)![0]
  entry.receipt = { ...entry.receipt, request_id: 'elsewhere' }
  assert.equal(applyStanding(f.host, target), 'incomplete')
  assert.equal(f.requests.notifications.size, 1)
})

test('a changed draft cannot switch the decision inside an authority check', () => {
  const f = fixture()
  f.add({ request_id: 'other', key: 'other' })
  const draft = { ...target }
  const result = applyStanding({ transact: (_, run) => {
    draft.object = 'other'
    return run(f.scope)
  } }, draft)
  assert.ok(typeof result === 'object')
  assert.equal(result.request_id, target.object)
  assert.equal(f.requests.history.get('other')![0].command, undefined)
})

/** The layout question waits for `creator`. `lead` checks it at 20. The clock shows 25. */
function silent() {
  const f = fixture()
  Object.assign(f.policy, { checker: 'lead', remindAtMs: 20 })
  f.policy.instruction = undefined
  f.scope.nowMs = 25
  f.scope.signer = undefined
  const entry = f.requests.history.get(target.object)![0]
  const see = (user = 'lead') => listChecks({ transact: (_, run) => run({ ...f.scope, user }) })
  const check = { project: target.project, object: target.object, revision: 1, step: 'style', responder: target.user,
    route: 'reachable', dueAtMs: 20, due: true }
  return { ...f, entry, see, check }
}
const clear = { complete: true, items: [] }
const unsure = { complete: false, items: [] }

test('a silent reader stays visible to the person who checks next, also after a restart and without a route', () => {
  const f = silent(), before = structuredClone([f.requests, f.followUps])
  const saved = structuredClone(f.scope)
  const restarted = (user: string) => listChecks({ transact: (_, run) => run({ ...saved, user }) })
  for (let i = 0; i < 2; i++) assert.deepEqual(restarted('lead'), { complete: true, items: [f.check] })
  // The same moment in the list of waits. It says that the lead has nothing to do.
  assert.deepEqual(listWaits({ transact: (_, run) => run({ ...saved, user: 'lead' }) }), clear)
  assert.deepEqual([f.requests, f.followUps], before)
  for (const [nowMs, due] of [[19, false], [20, true], [500, true]] as const) {
    f.scope.nowMs = nowMs
    assert.deepEqual(f.see(), { complete: true, items: [{ ...f.check, due }] })
  }
  for (const route of ['unreachable', 'unknown', 'elsewhere'] as const) {
    f.policy.route = route as FollowUp['route']
    assert.deepEqual(f.see(), { complete: true, items: [{ ...f.check, route: route === 'elsewhere' ? 'unknown' : route, due: true }] })
  }
})

test('only the present checker sees the case. A complete empty page says nothing about the others', () => {
  const f = silent()
  for (const user of ['backup', target.user, 'worker']) assert.deepEqual(f.see(user), clear)
  f.policy.checker = 'backup'
  assert.deepEqual([f.see(), f.see('backup')], [clear, { complete: true, items: [f.check] }])
  const other = f.add({ request_id: 'colour', key: 'colour', responder: { user: 'other' } })
  Object.assign(other.policy, { checker: 'lead', remindAtMs: 30 })
  assert.deepEqual(f.see(), { complete: true, items: [{ ...f.check, object: 'colour', responder: 'other', dueAtMs: 30, due: false }] })
  // Optional feedback blocks nothing, so nobody has to check it.
  f.add({ request_id: 'preference', key: 'pref', blocking: false, provisionalOption: 'wide', requiredEffect: undefined })
  assert.deepEqual(f.see('backup'), { complete: true, items: [f.check] })
  f.policy.checker = 'lead'
  const both = f.see()
  assert.deepEqual(typeof both === 'object' && both.items.map(({ object }) => object), ['colour', 'layout'])
})

test('without an independent checker no page is complete, and none names the case', () => {
  for (const checker of [undefined, null, '', '  ', 7, target.user, 'delegate']) {
    const f = silent()
    f.policy.checker = checker as string
    for (const user of ['lead', 'backup', target.user, 'delegate']) assert.deepEqual(f.see(user), unsure, String(checker))
  }
  const lost = silent()
  lost.followUps.clear()
  for (const user of ['lead', 'backup']) assert.deepEqual(lost.see(user), unsure)
  // A missing time is a gap for its checker only. The others have nothing to check.
  for (const remindAtMs of [null, undefined, -1, 1.5, NaN, '20']) {
    const f = silent()
    f.policy.remindAtMs = remindAtMs as number
    assert.deepEqual(f.see(), { complete: false, items: [{ ...f.check, dueAtMs: null, due: false }] }, String(remindAtMs))
    assert.deepEqual(f.see('backup'), clear)
  }
})

test('a person or a standing instruction ends the check once. A newer revision needs its own facts', () => {
  const f = silent()
  f.policy.instruction = f.instruction
  f.scope.signer = { kind: 'executor', id: 'delegate', delegated: true }
  // An instruction covers the question, but nobody has applied it yet.
  assert.deepEqual(f.see(), { complete: true, items: [f.check] })
  const standing = structuredClone(f.scope)
  assert.ok(typeof applyStanding({ transact: (_, run) => run(standing) }, target) === 'object')
  assert.deepEqual(listChecks({ transact: (_, run) => run({ ...standing, user: 'lead' }) }), clear)
  const human = answer.respond({ transact: (_, run) => run(f.requests, { kind: 'user', id: target.user }) },
    { request_id: target.object, revision: 1, choice: 'wide', key: 'human' })
  assert.ok(typeof human === 'object')
  assert.deepEqual([f.see(), f.see('backup')], [clear, clear])

  const { opened } = f.add({ revision: 2, key: 'next' })
  assert.deepEqual(f.see(), unsure)
  f.followUps.set(opened.receipt, { kind: 'routine', route: 'reachable', remindAtMs: 30, checker: 'lead' })
  assert.deepEqual(f.see(), { complete: true, items: [{ ...f.check, revision: 2, dueAtMs: 30, due: false }] })
})

test('a lost or damaged answer and a doubtful opening keep the check, and every page is incomplete', () => {
  type Silent = ReturnType<typeof silent>
  const respond = (f: Silent) => assert.ok(typeof answer.respond({ transact: (_, run) => run(f.requests, { kind: 'user', id: target.user }) },
    { request_id: target.object, revision: 1, choice: 'wide', key: 'human' }) === 'object')
  const doubts: Record<string, (f: Silent) => void> = {
    'a history gap': f => { f.requests.gaps.push('private gap') },
    'an answer lost before its receipt': f => { respond(f); delete f.entry.command },
    'a choice that was never offered': f => { respond(f); f.entry.command!.choice = 'other' },
    'an answer to options that changed later': f => { respond(f); f.entry.input.options = ['compact', 'wide', 'other'] },
    'a choice and options that were never offered': f => { respond(f); f.entry.command!.choice = 'other'; f.entry.input.options = ['compact', 'other'] },
    'an answer of somebody who was not asked': f => { respond(f); f.entry.command!.responder = 'stranger' },
    'an answer without a receipt': f => { respond(f); f.entry.command!.receipt = '' },
    'an answer lost before its notice': f => {
      respond(f)
      const { receipt } = f.entry.command!
      delete f.entry.command
      for (const [key, row] of f.requests.receipts) if (row.receipt === receipt) f.requests.receipts.delete(key)
    },
    'an answer without an ID': f => { respond(f); f.entry.command!.command_id = ' ' },
    'an opening receipt of another question': f => { f.entry.receipt = { ...f.entry.receipt, request_id: 'elsewhere' } },
    'options that are not the opened ones': f => { f.entry.input.options = ['compact', 'other'] },
    'an opening in the future': f => { f.entry.createdMs = 26 },
    'an opening without a time': f => { f.entry.createdMs = null as unknown as number },
  }
  for (const [name, damage] of Object.entries(doubts)) {
    const f = silent()
    damage(f)
    assert.deepEqual([f.see(), f.see('backup')], [{ complete: false, items: [f.check] }, unsure], name)
  }
  // With every trace lost and no gap noted, the question only looks unanswered. It stays due.
  const f = silent(), before = structuredClone(f.requests)
  respond(f)
  assert.deepEqual(f.see(), clear)
  assert.deepEqual(listChecks({ transact: (_, run) => run({ ...f.scope, user: 'lead', requests: before }) }), { complete: true, items: [f.check] })
})

test('a creator review is checked until its exact answer is saved', () => {
  const { f, row } = visualWait()
  const facts = f.followUps.get(row.receipt.receipt)!
  Object.assign(facts, { checker: 'lead', remindAtMs: 20 })
  f.policy.checker = 'lead'
  const see = () => {
    const page = listChecks({ transact: (_, run) => run({ ...f.scope, user: 'lead' }) })
    assert.ok(typeof page === 'object')
    return [page.complete, page.items.some(({ object, due }) => object === row.input.request_id && due)]
  }
  assert.deepEqual(see(), [true, true])
  const saved = answer.review({ project: target.project, transact: (_, run) => run(f.requests, { kind: 'user', id: target.user }) }, {
    request_id: row.input.request_id, revision: 1, key: 'pick', optionsHash: row.optionsHash,
    review: { likes: [], dislikes: [], reviewAgain: false },
  })
  assert.ok(typeof saved === 'object')
  assert.deepEqual(see(), [true, false])
  const kept = structuredClone(row.reviewCommand!)
  row.reviewCommand!.command_id = ''
  assert.deepEqual(see(), [false, true])
  row.reviewCommand = { ...kept, responder: 'stranger' }
  assert.deepEqual(see(), [false, true])
  row.reviewCommand = kept
  assert.deepEqual(see(), [true, false])

  // A review that now looks like an optional question no longer matches its opening.
  const { review: deck, requiredEffect, ...rest } = row.input
  row.input = { ...rest, options: ['a', 'b'], blocking: false, provisionalOption: 'a' }
  assert.deepEqual(see(), [false, false])
  // A review with a broken deck cannot be read at all.
  row.input = { ...rest, requiredEffect, review: { ...deck!, cards: [] } }
  assert.equal(listChecks({ transact: (_, run) => run({ ...f.scope, user: 'lead' }) }), 'unavailable')
})

test('the checker gets no right to answer, and the page repeats nothing private', () => {
  const f = silent()
  f.policy.instruction = f.instruction
  const before = structuredClone(f.requests), lead = { ...f.scope, user: 'lead', signer: { kind: 'user', id: 'lead' } as const }
  assert.equal(applyStanding({ transact: (_, run) => run(lead) }, { ...target, user: 'lead' }), 'unavailable')
  assert.equal(applyStanding({ transact: (_, run) => run(lead) }, target), 'forbidden')
  assert.equal(answer.respond({ transact: (_, run) => run(f.requests, { kind: 'user', id: 'lead' }) },
    { request_id: target.object, revision: 1, choice: 'wide', key: 'lead' }), 'forbidden')
  assert.deepEqual(f.requests, before)
  assert.doesNotMatch(JSON.stringify(f.see()), /compact|mock|needed|delegate|permission/)
  // The list of waits does not change, and it does not name the checker.
  const waits = listWaits(f.host)
  delete f.policy.checker
  assert.deepEqual(listWaits(f.host), waits)
  assert.doesNotMatch(JSON.stringify(waits), /lead/)
})

test('a receipt or notice of a lost question makes every page incomplete', () => {
  for (const kept of ['receipts', 'notifications', 'both'] as const) for (const lose of ['question', 'newest revision']) {
    const f = silent()
    // Revision 1 was replaced without an answer, and revision 2 was answered. Both are ordinary history.
    f.add({ revision: 2, key: 'second' })
    assert.ok(typeof answer.respond({ transact: (_, run) => run(f.requests, { kind: 'user', id: target.user }) },
      { request_id: target.object, revision: 2, choice: 'wide', key: 'human' }) === 'object')
    Object.assign(f.add({ revision: 3, key: 'third' }).policy, { checker: 'lead', remindAtMs: 20 })
    assert.deepEqual([f.see(), f.see('backup')], [{ complete: true, items: [{ ...f.check, revision: 3 }] }, clear])
    if (lose === 'question') f.requests.history.delete(target.object)
    else f.requests.history.get(target.object)!.pop()
    if (kept === 'receipts') f.requests.notifications.clear()
    if (kept === 'notifications') f.requests.receipts.clear()
    for (const user of ['lead', 'backup']) assert.deepEqual(f.see(user), unsure, kept + ' ' + lose)
  }
})

// Opening and `listChecks` share one definition of a question. This fails if either one leaves out a part of it.
test('a saved question is readable exactly if Request would open it', () => {
  const { requiredEffect, ...base } = question
  const kinds: Question[] = [question, { ...base, blocking: false, provisionalOption: 'wide' },
    { ...question, options: [], review: { mode: 'single', cards: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] } }]
  const review = kinds[2].review!
  const values: Record<string, unknown[]> = {
    key: ['', ' ', 1], question: ['', ' ', 1], evidenceHash: ['', ' ', 1], blocking: [true, false, 1, 'yes'],
    options: [[], ['wide'], ['compact', ''], ['compact', 1], ['wide', 'wide'], 'wide', ['compact', 'wide', 'other']],
    responder: [{}, { user: ' ' }, { user: 1 }, { user: 'a' }, { user: 'a', executor: '' }, { user: 'a', executor: null }, { user: 'a', executor: 'b' }],
    provisionalOption: ['wide', 'compact', 'other', ''],
    requiredEffect: [{}, requiredEffect, { step: 'style' }, { reason: 'why' }, { step: ' ', reason: 'why' }, { step: 'style', reason: '' }],
    review: [review, {}, { ...review, mode: 'any' }, { ...review, cards: [] }, { ...review, cards: [{ id: 'a', label: '' }] },
      { ...review, cards: [review.cards[0], review.cards[0]] }, { ...review, extra: 1 }],
  }
  const seen = { readable: 0, refused: 0 }
  for (const kind of kinds) for (const [one, first] of Object.entries(values)) for (const [two, second] of Object.entries(values))
    for (const a of [undefined, null, ...first]) for (const b of one === two ? [a] : [undefined, null, ...second]) {
      const changed = Object.fromEntries(Object.entries({ ...kind, [one]: a, [two]: b }).filter(([, value]) => value !== undefined)) as Question
      const store = (requests: Project) => ({ project: target.project, transact: <T,>(_: string, run: (p: Project, actor: string, now: number) => T) => run(requests, 'worker', 5) })
      const empty = (): Project => ({ history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] })
      const opened = request.open(store(empty()), changed), saved = empty()
      assert.ok(typeof request.open(store(saved), kind) === 'object')
      saved.history.get(target.object)![0].input = changed
      const page = listChecks({ transact: (_, run) => run({ project: target.project, user: 'lead', nowMs: 25, requests: saved, followUps: new Map() }) })
      assert.equal(page === 'unavailable', opened === 'invalid', JSON.stringify([changed, opened, page]))
      seen[page === 'unavailable' ? 'refused' : 'readable']++
    }
  assert.ok(seen.readable > 100 && seen.refused > 1_000, JSON.stringify(seen))
})

test('Request opens nothing without a name, a key and a whole revision from 1', () => {
  for (const patch of [{ request_id: ' ' }, { key: ' ' }, { revision: 1.5 }, { revision: 0 }]) {
    const requests: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }, before = structuredClone(requests)
    const opened = request.open({ project: target.project, transact: (_, run) => run(requests, 'worker', 5) }, { ...question, ...patch })
    assert.deepEqual([opened, requests], ['invalid', before], JSON.stringify(patch))
  }
})

test('a refused read, an unknown reader and a malformed Request never look like an empty page', () => {
  for (const refusal of ['forbidden', 'unavailable'] as const) assert.equal(listChecks({ transact: () => refusal }), refusal)
  const asked: string[] = []
  listChecks({ transact: permission => { asked.push(permission); return 'forbidden' } })
  assert.deepEqual(asked, ['request:read'])
  for (const patch of [{ user: ' ' }, { project: '' }, { nowMs: NaN }]) {
    const f = silent()
    assert.equal(listChecks({ transact: (_, run) => run({ ...f.scope, user: 'lead', ...patch }) }), 'unavailable')
  }
  const settle = (f: ReturnType<typeof silent>) => assert.ok(typeof answer.respond({ transact: (_, run) => run(f.requests, { kind: 'user', id: target.user }) },
    { request_id: target.object, revision: 1, choice: 'wide', key: 'human' }) === 'object')
  // The same kinds of question stay quiet when they are sound.
  const sound = silent()
  settle(sound)
  sound.add({ request_id: 'pref', key: 'pref', blocking: false, provisionalOption: 'wide', requiredEffect: undefined })
  for (const user of ['lead', 'backup']) assert.deepEqual(sound.see(user), clear)
  const damage: Record<string, (f: ReturnType<typeof silent>) => void> = {
    'no revision': f => { f.requests.history.set('empty', []) },
    'another question in its place': f => { f.entry.input.request_id = 'elsewhere' },
    'another revision in its place': f => { f.entry.input.revision = 2 },
    'not clear if it blocks': f => { f.entry.input.blocking = undefined as unknown as boolean },
    'no step': f => { f.entry.input.requiredEffect = undefined },
    'no responder': f => { f.entry.input.responder = undefined as unknown as Question['responder'] },
    'a required step on a question that blocks nothing': f => { f.entry.input.blocking = false },
    'nothing provisional on a question that blocks nothing': f => { f.entry.input.blocking = false; f.entry.input.requiredEffect = undefined },
    'a provisional choice on a question that blocks': f => { f.entry.input.provisionalOption = 'wide' },
    'an answer without a responder': f => { settle(f); f.entry.input.responder = undefined as unknown as Question['responder'] },
    'an answer without a step': f => { settle(f); f.entry.input.requiredEffect = undefined },
    'an answer to options that are no text': f => { settle(f); f.entry.input.options = ['compact', 'wide', 1n as unknown as string] },
    'an answer to options that repeat': f => { settle(f); f.entry.input.options = ['compact', 'wide', 'wide'] },
    'an answer without the question': f => { settle(f); f.entry.input.question = '' },
    'an answer without the evidence': f => { settle(f); f.entry.input.evidenceHash = ' ' },
    'an answer without a reason': f => { settle(f); f.entry.input.requiredEffect!.reason = '' },
    'an answer without the key of its opening': f => { settle(f); f.entry.input.key = ' ' },
    'an answer without any option': f => { settle(f); f.entry.input.options = [] },
    'an answer with a blank step': f => { settle(f); f.entry.input.requiredEffect!.step = ' ' },
    'an optional question that does not say so': f => {
      Object.assign(f.entry.input, { blocking: undefined, requiredEffect: undefined, provisionalOption: 'wide' })
    },
    'an Executor without a name': f => { settle(f); f.entry.input.responder.executor = '' },
    'a provisional choice that was never offered': f => { Object.assign(f.entry.input, { blocking: false, requiredEffect: undefined, provisionalOption: 'other' }) },
    'an optional question without a responder': f => {
      f.add({ request_id: 'pref', key: 'pref', blocking: false, provisionalOption: 'wide', requiredEffect: undefined })
      f.requests.history.get('pref')![0].input.responder = { user: ' ' }
    },
    'no opening': f => { f.entry.receipt = undefined as unknown as typeof f.entry.receipt },
  }
  for (const [name, act] of Object.entries(damage)) {
    const f = silent()
    act(f)
    for (const user of ['lead', 'backup']) assert.equal(f.see(user), 'unavailable', name)
  }
})

type Weak = 'ignore hold' | 'expired is current' | 'any delegate' | 'all revisions' | 'gaps are safe' | 'overwrite a person'

function compare(weak?: Weak) {
  let checked = 0, answered = 0
  const flags = [true, false]
  for (const policy of ['routine', 'review', 'hold', 'spending'] as const)
    for (const grant of ['current', 'expired', 'absent'])
      for (const [delegated, current, complete, reachable, humanFirst] of combinations(flags)) {
        const f = fixture()
        if (!delegated && weak !== 'any delegate') f.scope.signer = undefined
        if (!current && weak !== 'all revisions') f.instruction.revision = 2
        if (grant === 'absent') f.policy.instruction = undefined
        if (grant === 'expired' && weak !== 'expired is current') f.instruction.expiresMs = f.scope.nowMs
        f.policy.kind = weak === 'ignore hold' && policy === 'hold' ? 'routine' : policy
        f.policy.route = reachable ? 'reachable' : 'unreachable'
        if (humanFirst) answer.respond({ transact: (_, run) => run(f.requests, { kind: 'user', id: target.user }) },
          { request_id: 'layout', revision: 1, choice: 'wide', key: 'first' })
        if (humanFirst && weak === 'overwrite a person') {
          // A host that loses every trace and reports no gap is indistinguishable from an unanswered question.
          const row = f.requests.history.get('layout')![0]
          const receipt = row.command!.receipt
          delete row.command
          f.requests.notifications.delete(receipt)
          for (const [k, v] of f.requests.receipts) if (v.receipt === receipt) f.requests.receipts.delete(k)
        }
        if (!complete && weak !== 'gaps are safe') f.requests.gaps.push('missing')
        const before = f.requests.notifications.size
        const expected = delegated && current && complete && policy === 'routine' && grant === 'current' && !humanFirst
        const attempt = () => applyStanding(f.host, target)
        const result = attempt()
        assert.equal(typeof result === 'object', expected, weak ?? JSON.stringify({ policy, grant, delegated, current, complete, reachable, humanFirst }))
        assert.deepEqual(attempt(), result)
        const added = f.requests.notifications.size - before
        assert.equal(added, Number(expected))
        answered += added
        checked++
      }
  return { checked, answered }
}

function* combinations(flags: boolean[]) {
  for (const a of flags) for (const b of flags) for (const c of flags)
    for (const d of flags) for (const e of flags) yield [a, b, c, d, e]
}

test('compare the writer twice in 384 cases. A route does not grant or revoke standing permission', () => {
  assert.deepEqual(compare(), { checked: 384, answered: 2 })
  for (const weak of ['ignore hold', 'expired is current', 'any delegate', 'all revisions', 'gaps are safe', 'overwrite a person'] as const) {
    assert.throws(() => compare(weak), new RegExp(weak))
  }
})
