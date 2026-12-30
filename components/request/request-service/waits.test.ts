import assert from 'node:assert/strict'
import test from 'node:test'
import { request, type Project, type Question } from './open.ts'
import { request as answer } from './respond.ts'
import { applyStanding, listWaits, type FollowUp, type StandingInstruction, type WaitAuthority, type WaitContext } from './waits.ts'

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
