import assert from 'node:assert/strict'
import test from 'node:test'
import { request, type Authority, type Project, type Question } from '../../request/request-service/open.ts'
import { request as answers, type ResponseAuthority } from '../../request/request-service/respond.ts'
import { previewNotice, type Notice, type NoticeFacts } from './preview.ts'

const notice: Notice = { project: 'P', recipient: 'ann', device: 'desktop', bindingGeneration: 2, request: '8', rev: 2 }
const now: NoticeFacts = { allowed: true, subscribed: true, bindingGeneration: 2, status: 'open', rev: 2 }
const preview = (asked: object = {}, facts: object = {}) => previewNotice({ ...notice, ...asked }, { ...now, ...facts })
const skip = (reason: string) => ({ effect: 'skip', reason })
function alert(asked: object = {}, facts: object = {}) {
  const answer = preview(asked, facts)
  assert.ok(typeof answer === 'object' && answer.effect === 'alert', JSON.stringify([asked, facts, answer]))
  return answer.key
}

test('only the subscribed desktop may get the alert, and an answer on another machine stops both', () => {
  const phone = { device: 'phone', bindingGeneration: 1 }, silent = { subscribed: false, bindingGeneration: 1 }
  assert.match(alert(), /^[0-9a-f]{64}$/)
  assert.deepEqual(preview(phone, silent), skip('not-subscribed'))
  // The question was answered before the alert left.
  assert.deepEqual([preview({}, { status: 'closed' }), preview(phone, { ...silent, subscribed: true, status: 'closed' })], [skip('closed'), skip('closed')])
  assert.equal(preview({}, { status: 'unknown' }), 'refresh_required')
})

test('a subscription is no access: after the access ends the device is skipped', () => {
  const before = structuredClone([notice, now])
  assert.ok(alert())
  assert.deepEqual(preview({}, { allowed: false }), skip('no-access'))
  // Without access the answer says nothing about the Request or the device.
  for (const facts of [{ status: 'closed' }, { status: 'unknown' }, { rev: 3 }, { bindingGeneration: null }, { subscribed: false }]) assert.deepEqual(preview({}, { allowed: false, ...facts }), skip('no-access'))
  assert.deepEqual([notice, now], before)
})

test('INT-12: a review for project A reaches only its people, and a shared one is decided for each person', () => {
  const access: Record<string, string[]> = { ann: ['A', 'shared'], bob: ['B', 'shared'] }
  const reached = (project: string) => Object.keys(access).filter(recipient => 'key' in Object(preview({ project, recipient }, { allowed: access[recipient].includes(project) })))
  assert.deepEqual([reached('A'), reached('B'), reached('shared')], [['ann'], ['bob'], ['ann', 'bob']])
  assert.notEqual(alert({ project: 'shared' }), alert({ project: 'shared', recipient: 'bob' }))
})

test('the same Request number in two projects has two keys, and each one stays the same', () => {
  const p = alert(), q = alert({ project: 'Q' })
  assert.notEqual(q, p)
  assert.equal(alert({ project: 'Q' }), q)
  // The order of the fields and other facts of this moment do not count.
  const { rev, project, ...rest } = notice
  assert.deepEqual(previewNotice({ rev, ...rest, project }, now), { effect: 'alert', key: p })
})

test('every field of the notice gives another key, also when a name contains a separator', () => {
  const odd = ['a', 'b', 'a,b', 'a","b', '["a"]', ' a', 'A', '1', 'null', '\ud800', '\ud801'], seen = new Set<string>()
  let count = 0
  for (const project of odd) for (const recipient of odd) for (const device of odd) for (const request of odd) {
    seen.add(alert({ project, recipient, device, request }))
    count++
  }
  for (const [generation, rev] of [[1, 2], [2, 1], [1, 12], [11, 2], [12, 1]]) {
    seen.add(alert({ bindingGeneration: generation, rev }, { bindingGeneration: generation, rev }))
    count++
  }
  assert.equal(seen.size, count)
  // The relay gets the key, so it must not contain a name.
  const key = alert({ project: 'secret-game', recipient: 'ann@example.test' })
  for (const name of ['secret-game', 'ann', 'desktop']) assert.ok(!key.includes(name))
})

test('a phone that was paired again gets no alert of the old pairing, and a new one has another key', () => {
  const first = alert({ bindingGeneration: 1 }, { bindingGeneration: 1 })
  assert.deepEqual(preview({ bindingGeneration: 1 }), skip('other-pairing'))
  assert.deepEqual(preview({}, { bindingGeneration: null }), skip('not-paired'))
  // A first pairing may have the number zero.
  const zero = { bindingGeneration: 0 }
  assert.equal(new Set([first, alert(), alert(zero, zero)]).size, 3)
})

test('facts that are older than the notice are read again, and an older notice is skipped', () => {
  for (const status of ['open', 'closed']) {
    assert.equal(preview({}, { status, rev: 1 }), 'refresh_required')
    assert.deepEqual(preview({}, { status, rev: 3 }), skip('superseded'))
  }
  assert.equal(preview({}, { bindingGeneration: 1 }), 'refresh_required')
  for (const rev of [null, undefined, NaN, 0, 2.5, '2']) assert.equal(preview({}, { rev }), 'refresh_required')
  for (const bindingGeneration of [undefined, NaN, -1, 2.5, '2']) assert.equal(preview({}, { bindingGeneration }), 'refresh_required')
  // A status that this version does not know is not open.
  for (const status of ['paused', '', null, undefined]) assert.equal(preview({}, { status }), 'refresh_required')
})

test('a missing name, number or permission is no permission', () => {
  for (const name of ['project', 'recipient', 'device', 'request']) for (const bad of ['', ' ', null, undefined, 8]) assert.equal(preview({ [name]: bad }), 'scope_missing')
  for (const bad of [0, -1, 1.5, NaN, '2', null, undefined, Number.MAX_SAFE_INTEGER + 1]) assert.equal(preview({ rev: bad }), 'scope_missing')
  for (const bad of [-1, 1.5, NaN, '2', null, undefined]) assert.equal(preview({ bindingGeneration: bad }), 'scope_missing')
  // An emptied setting must not become a yes.
  for (const name of ['allowed', 'subscribed']) for (const bad of ['true', 1, null, undefined, []]) assert.equal(preview({}, { [name]: bad }), 'scope_missing')
  for (const nothing of [null, undefined]) {
    assert.equal(previewNotice(nothing as never, now), 'scope_missing')
    assert.equal(previewNotice(notice, nothing as never), 'scope_missing')
  }
})

test('bounded: an alert needs every fact at once, and each other answer names a fact that is really wrong', () => {
  let alerts = 0, checked = 0
  for (const allowed of [true, false]) for (const subscribed of [true, false]) for (const paired of [null, 1, 2, 3]) for (const status of ['open', 'closed', 'unknown'] as const)
    for (const current of [null, 1, 2, 3]) for (const rev of [1, 2, 3]) for (const generation of [1, 2, 3]) {
      const answer = previewNotice({ ...notice, rev, bindingGeneration: generation }, { allowed, subscribed, bindingGeneration: paired, status, rev: current })
      // Written from the ticket, one line for each reason, without an order.
      const wrong = {
        'no-access': !allowed, 'not-subscribed': !subscribed, 'not-paired': paired === null, 'other-pairing': paired !== null && paired > generation,
        superseded: current !== null && current > rev, closed: status === 'closed' && current === rev,
        refresh_required: status === 'unknown' || current === null || current < rev || (paired !== null && paired < generation),
      }
      const found = Object.entries(wrong).filter(([, is]) => is).map(([why]) => why), why = JSON.stringify({ allowed, subscribed, paired, status, current, rev, generation, answer })
      checked++
      if (typeof answer === 'object' && answer.effect === 'alert') {
        alerts++
        assert.deepEqual(found, [], why)
      } else assert.ok(found.includes(typeof answer === 'string' ? answer : answer.reason), why)
      // Without access nothing else is said. With it, an unknown status is never told as closed or replaced.
      if (!allowed) assert.deepEqual(answer, skip('no-access'), why)
      else if (paired === generation && wrong.refresh_required) assert.equal(answer, 'refresh_required', why)
    }
  assert.deepEqual([checked, alerts], [1728, 9])
})

test('with the real Request service: an answer or a new revision before the send stops every device', () => {
  const project: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  let readable = true
  const authority: Authority = { transact: (permission, decide) => permission === 'request:read' && !readable ? 'unavailable' : decide(project, 'agent', 100) }
  const responder: ResponseAuthority = { transact: (_, decide) => decide(project, { kind: 'user', id: 'ann' }) }
  const ask = (revision: number): Question => ({ request_id: 'r8', key: 'open-' + revision, revision, question: 'Which jump height?', options: ['low', 'high'], evidenceHash: 'e' + revision, responder: { user: 'ann' }, blocking: false, provisionalOption: 'low' })
  // A simulated sender. Its two devices and the grant are fixtures. Nothing is sent.
  const devices = { desktop: true, phone: false }
  function round(rev: number) {
    const read = request.read(authority, 'r8'), known = typeof read === 'object'
    const facts = { allowed: true, bindingGeneration: 1, status: !known ? 'unknown' : read.command ? 'closed' : 'open', rev: known ? read.revision : null } as const
    return Object.entries(devices).map(([device, subscribed]) => {
      const answer = previewNotice({ project: 'P', recipient: 'ann', device, bindingGeneration: 1, request: 'r8', rev }, { ...facts, subscribed })
      return typeof answer === 'string' ? answer : answer.effect === 'alert' ? 'alert' : answer.reason
    })
  }
  assert.equal(typeof request.open(authority, ask(1)), 'object')
  assert.deepEqual(round(1), ['alert', 'not-subscribed'])
  readable = false
  assert.deepEqual(round(1), ['refresh_required', 'refresh_required'])
  readable = true
  assert.equal(typeof request.open(authority, ask(2)), 'object')
  assert.deepEqual([round(1)[0], round(2)[0]], ['superseded', 'alert'])
  // Ann answers on her laptop while the alert still waits.
  assert.equal(typeof answers.respond(responder, { request_id: 'r8', revision: 2, choice: 'high', key: 'laptop' }), 'object')
  devices.phone = true
  assert.deepEqual(round(2), ['closed', 'closed'])
})
