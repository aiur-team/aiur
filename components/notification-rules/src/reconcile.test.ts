import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { read } from '../../event-journal/cursor.ts'
import { appendFact } from '../../event-journal/retained.ts'
import { inspectPush, type PushReceipt } from '../../push-relay/src/receipt.ts'
import { previewNotice, type Notice, type NoticeFacts } from './preview.ts'
import { reconcileNotice, type NoticeHistory } from './reconcile.ts'

const notice: Notice = { project: 'P', recipient: 'ann', device: 'A', bindingGeneration: 1, request: '8', rev: 4 }
const open: NoticeFacts = { allowed: true, subscribed: true, bindingGeneration: 1, status: 'open', rev: 4 }
const closed: NoticeFacts = { ...open, status: 'closed' }
const skip = (reason: string) => ({ effect: 'skip', reason })

type Answer = ReturnType<typeof reconcileNotice>
function effect<T extends 'alert' | 'retract'>(answer: Answer, wanted: T): Extract<Answer, { effect: T }> {
  assert.ok(typeof answer === 'object' && answer.effect === wanted, JSON.stringify(answer))
  return answer as Extract<Answer, { effect: T }>
}
const alertKey = (of = notice) => effect(reconcileNotice('needed', of, { ...open, rev: of.rev, bindingGeneration: of.bindingGeneration }, []), 'alert').key
const retractKey = (of = notice) => effect(reconcileNotice('closed', of, { ...closed, rev: of.rev, bindingGeneration: of.bindingGeneration }, [alertKey(of)]), 'retract').key

/** A simulated sender with one history for each device. It saves a key when the simulated relay admits it. */
function sender() {
  const sent: string[] = [], histories = new Map<string, string[]>()
  return { sent, deliver(event: 'needed' | 'closed', of: Notice, now: NoticeFacts) {
    const history = histories.get(of.device) ?? []
    const answer = reconcileNotice(event, of, now, history)
    if (typeof answer === 'object' && answer.effect !== 'skip') {
      histories.set(of.device, [...history, answer.key])
      sent.push(of.device + ' ' + answer.effect + ' r' + of.rev)
    }
    return answer
  } }
}

test('one alert, closed twice and opened again: one withdrawal for A, and nothing for B', () => {
  const { sent, deliver } = sender(), b = { ...notice, device: 'B' }
  const { key } = effect(deliver('needed', notice, open), 'alert')
  assert.deepEqual(deliver('needed', notice, open), skip('already-alerted'))
  const withdrawal = effect(deliver('closed', notice, closed), 'retract')
  assert.equal(withdrawal.originalKey, key)
  assert.notEqual(withdrawal.key, key)
  assert.deepEqual(deliver('closed', notice, closed), skip('already-withdrawn'))
  assert.deepEqual(deliver('needed', notice, closed), skip('closed'))
  // An old copy of the opening, read together with an old status, is no second alert either.
  assert.deepEqual(deliver('needed', notice, open), skip('already-alerted'))
  assert.deepEqual(deliver('closed', b, closed), skip('never-alerted'))
  assert.deepEqual(sent, ['A alert r4', 'A retract r4'])
})

test('the closure of revision 4 after revision 5 opened withdraws 4 once and leaves 5', () => {
  const { sent, deliver } = sender(), five = { ...notice, rev: 5 }, later = { ...open, rev: 5 }
  const first = effect(deliver('needed', notice, open), 'alert'), second = effect(deliver('needed', five, later), 'alert')
  // Revision 5 is open, so revision 4 was replaced.
  assert.equal(effect(deliver('closed', notice, later), 'retract').originalKey, first.key)
  assert.deepEqual(deliver('closed', notice, later), skip('already-withdrawn'))
  assert.deepEqual(sent, ['A alert r4', 'A alert r5', 'A retract r4'])
  // The alert for 5 can still be withdrawn, with its own key.
  assert.equal(effect(deliver('closed', five, { ...later, status: 'closed' }), 'retract').originalKey, second.key)
})

test('an incomplete history holds both directions and guesses nothing', () => {
  assert.equal(reconcileNotice('closed', notice, closed, 'incomplete'), 'refresh_required')
  assert.equal(reconcileNotice('needed', notice, open, 'incomplete'), 'refresh_required')
  // A withdrawal without its alert proves that something is missing.
  for (const event of ['needed', 'closed'] as const) assert.equal(reconcileNotice(event, notice, event === 'needed' ? open : closed, [retractKey()]), 'refresh_required')
  for (const odd of [null, undefined, {}, 'complete', [null], [alertKey(), 7], ['']]) assert.equal(reconcileNotice('closed', notice, closed, odd as never), 'refresh_required', JSON.stringify(odd))
  // An empty place in the list is a lost receipt, not an empty history. every() alone would skip it.
  const deleted = [alertKey(), 'other']
  delete deleted[0]
  const inherited = Object.setPrototypeOf(new Array(1), Object.assign([], [alertKey()]))
  for (const list of [new Array(1), deleted, inherited, Object.assign(new Array(3), { 0: 'other' })]) for (const [event, now] of [['needed', open], ['closed', closed]] as const) assert.equal(reconcileNotice(event, notice, now, list), 'refresh_required')
  // Nothing has to be read again for a notice that cannot go out anyway.
  assert.deepEqual(reconcileNotice('needed', notice, closed, 'incomplete'), skip('closed'))
  assert.deepEqual(reconcileNotice('closed', notice, { ...closed, allowed: false }, 'incomplete'), skip('no-access'))
})

test('a phone that was paired again never gets the withdrawal of the earlier pairing', () => {
  const again = { ...notice, bindingGeneration: 2 }, now = { ...closed, bindingGeneration: 2 }, history = [alertKey()]
  assert.deepEqual(reconcileNotice('closed', notice, now, history), skip('other-pairing'))
  assert.deepEqual(reconcileNotice('closed', again, now, history), skip('never-alerted'))
  assert.deepEqual(reconcileNotice('closed', notice, { ...closed, bindingGeneration: null }, history), skip('not-paired'))
  // A new alert for the new pairing has another key, and only that one is withdrawn later.
  const { key } = effect(reconcileNotice('needed', again, { ...now, status: 'open' }, history), 'alert')
  assert.ok(!history.includes(key))
  assert.equal(effect(reconcileNotice('closed', again, now, [...history, key]), 'retract').originalKey, key)
})

test('a withdrawal needs access but no subscription, and an unsubscribed device gets no new alert', () => {
  const quiet = { subscribed: false }
  assert.equal(effect(reconcileNotice('closed', notice, { ...closed, ...quiet }, [alertKey()]), 'retract').originalKey, alertKey())
  assert.deepEqual(reconcileNotice('needed', notice, { ...open, ...quiet }, []), skip('not-subscribed'))
  assert.deepEqual(reconcileNotice('closed', notice, { ...closed, allowed: false }, [alertKey()]), skip('no-access'))
})

test('a closure with an older status is read again, and a wrong event or a missing name decides nothing', () => {
  const history = [alertKey()]
  assert.equal(reconcileNotice('closed', notice, open, history), 'refresh_required')
  assert.equal(reconcileNotice('closed', notice, { ...closed, status: 'unknown' }, history), 'refresh_required')
  assert.equal(reconcileNotice('closed', notice, { ...closed, rev: 3 }, history), 'refresh_required')
  for (const event of ['opened', '', null, undefined]) assert.equal(reconcileNotice(event as never, notice, open, []), 'scope_missing')
  assert.equal(reconcileNotice('closed', { ...notice, request: '' }, closed, history), 'scope_missing')
  for (const subscribed of [null, undefined, 'yes']) assert.equal(reconcileNotice('closed', notice, { ...closed, subscribed: subscribed as never }, history), 'scope_missing')
  assert.equal(reconcileNotice('closed', null as never, closed, history), 'scope_missing')
  assert.equal(reconcileNotice('closed', notice, null as never, history), 'scope_missing')
})

test('the keys of other people, projects, devices, Requests and revisions change nothing', () => {
  const before = [notice, closed].map(value => structuredClone(value)), others: Partial<Notice>[] = [{ project: 'Q' }, { recipient: 'bob' }, { device: 'B' }, { bindingGeneration: 2 }, { request: '9' }, { rev: 5 }]
  const foreign = others.flatMap(other => { const of = { ...notice, ...other }; return [alertKey(of), retractKey(of)] })
  assert.equal(new Set([alertKey(), retractKey(), ...foreign]).size, 14)
  assert.deepEqual(reconcileNotice('closed', notice, closed, foreign), skip('never-alerted'))
  assert.equal(effect(reconcileNotice('needed', notice, open, foreign), 'alert').key, alertKey())
  assert.deepEqual([notice, closed], before)
  // A first alert is the same decision as the preview, with the same key.
  assert.deepEqual(reconcileNotice('needed', notice, open, []), previewNotice(notice, open))
})

test('bounded: one alert and one withdrawal at most, for every order of six events with old copies', () => {
  // Two revisions on one phone. Each event can come at any time and again. Every status is read fresh.
  const steps = ['needed 1', 'needed 2', 'closed 1', 'closed 2', 'replace', 'answer'] as const, length = 6
  let runs = 0
  for (let code = 0; code < steps.length ** length; code++) {
    let rev = 1, answered = false
    const { sent, deliver } = sender(), expected: string[] = []
    for (let i = 0, rest = code; i < length; i++, rest = Math.floor(rest / steps.length)) {
      const step = steps[rest % steps.length]
      if (step === 'replace') { if (!answered) rev = 2; continue }
      if (step === 'answer') { answered = true; continue }
      const [event, number] = step.split(' ') as ['needed' | 'closed', string], of = Number(number)
      deliver(event, { ...notice, rev: of }, { ...open, rev, status: answered ? 'closed' : 'open' })
      // Written from the rule: an opening counts only for the current open revision, a closure only for one that is over and had an alert.
      const live = of === rev && !answered, line = (what: string) => 'A ' + what + ' r' + of
      if (event === 'needed' && live && !expected.includes(line('alert'))) expected.push(line('alert'))
      if (event === 'closed' && of <= rev && !live && expected.includes(line('alert')) && !expected.includes(line('retract'))) expected.push(line('retract'))
    }
    assert.deepEqual(sent, expected, String(code))
    runs++
  }
  assert.equal(runs, 46_656)
})

// The journal of this sender is a real SQLite file in memory, written and read by the merged Event Journal. The first fact is the pairing.
function journal(t: TestContext, keep = 100) {
  const db = new DatabaseSync(':memory:'), stream = { project: 'P', origin: 'sender', topic: 'notice.A' }
  t.after(() => db.close())
  const save = (eventId: string) => assert.equal(typeof appendFact({ ...stream, eventId, digest: 'd', ref: eventId }, db, keep), 'object')
  save('paired')
  function history(): NoticeHistory {
    const page = read({ ...stream, after: null, limit: 1000 }, db, () => true)
    return typeof page === 'object' && 'events' in page ? page.events.map(fact => fact.eventId) : 'incomplete'
  }
  return { save, history }
}

test('with the real Event Journal: a restart keeps the decision, and an expired alert is a gap and not "never alerted"', t => {
  const { save, history } = journal(t)
  save(effect(reconcileNotice('needed', notice, open, history()), 'alert').key)
  assert.deepEqual(reconcileNotice('needed', notice, open, history()), skip('already-alerted'))
  save(effect(reconcileNotice('closed', notice, closed, history()), 'retract').key)
  assert.deepEqual([reconcileNotice('closed', notice, closed, history()), reconcileNotice('needed', notice, closed, history())], [skip('already-withdrawn'), skip('closed')])
  // This journal keeps two facts. The alert is dropped before the closure comes.
  const short = journal(t, 2)
  short.save(alertKey())
  short.save('other-1')
  short.save('other-2')
  assert.equal(short.history(), 'incomplete')
  assert.equal(reconcileNotice('closed', notice, closed, short.history()), 'refresh_required')
})

test('INT-28 with the real relay receipt: an unknown admission holds after 24 hours, and a replacement phone gets nothing', () => {
  // The relay and its row are simulated. The sender saved its intent and lost the reply.
  const key = alertKey(), row: PushReceipt = { handle: 'h', key, status: 202, sentAt: 100, delivery: 'queued' }
  const history = (now: number): NoticeHistory => {
    const answer = inspectPush({ handle: 'h', key }, 'sender', { permits: () => true, find: () => row, now: () => now })
    return typeof answer === 'object' && answer.admission === 'accepted' ? [key] : 'incomplete'
  }
  assert.equal(effect(reconcileNotice('closed', notice, closed, history(130)), 'retract').originalKey, key)
  // A day later nobody knows any more whether the relay took it.
  const late = history(100 + 86_400)
  assert.deepEqual([reconcileNotice('needed', notice, open, late), reconcileNotice('closed', notice, closed, late)], ['refresh_required', 'refresh_required'])
  assert.deepEqual(reconcileNotice('closed', notice, { ...closed, bindingGeneration: 2 }, late), skip('other-pairing'))
})

test('one lost reply holds its own Request only, and the next Request still alerts the same phone', () => {
  // The sender saves each key before the send. The relay and its rows are simulated.
  const intents = new Set<string>(), rows = new Map<string, PushReceipt>(), nine = { ...notice, request: '9' }
  let now = 100
  function admitted(of: Notice): NoticeHistory {
    const known: string[] = []
    for (const key of [alertKey(of), retractKey(of)]) {
      if (!intents.has(key)) continue
      const answer = inspectPush({ handle: 'h', key }, 'sender', { permits: () => true, find: (_, wanted) => rows.get(wanted) ?? null, now: () => now })
      if (typeof answer === 'string' || answer.admission !== 'accepted') return 'incomplete'
      known.push(key)
    }
    return known
  }
  function send(key: string, answered = true) {
    intents.add(key)
    if (answered) rows.set(key, { handle: 'h', key, status: 202, sentAt: now, delivery: 'queued' })
  }
  send(effect(reconcileNotice('needed', notice, open, admitted(notice)), 'alert').key, false)
  now += 86_400
  assert.deepEqual([reconcileNotice('needed', notice, open, admitted(notice)), reconcileNotice('closed', notice, closed, admitted(notice))], ['refresh_required', 'refresh_required'])
  const { key } = effect(reconcileNotice('needed', nine, open, admitted(nine)), 'alert')
  send(key)
  assert.equal(effect(reconcileNotice('closed', nine, closed, admitted(nine)), 'retract').originalKey, key)
})
