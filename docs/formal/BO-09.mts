import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import test from 'node:test'
import './BO-09/controls.test.mts'
import './BO-09/next-action.test.mts'
import { applyControl, brokenControl, free, type Control, type Holds, type Key, type WeakerControl } from './BO-09/controls.mts'
import { decide, plain, type Pull } from './BO-09/next-action.mts'
export { applyControl } from './BO-09/controls.mts'
export { decide } from './BO-09/next-action.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-09.md, integration/reviews/01-13.md (V1-09-A to D),
// integration/HANDOFFS.md, docs/research/2026-12-17-reuse-options/probes/TicketPause.tla.ts, components/group-tickets/src/decide.ts,
// integration/CREATOR-REQUESTS.md#prove-the-promised-result.
// Domain of the next action: open, closed or unknown, launched or not, 6 attempt states, 4 owners, 3 sets of labels, 14 lists of up to two steps
// from 8 kinds, 12 lists of pull requests where a finding belongs to the first step, the second one, a name that is not listed or an unknown one, and one of 12 other facts changed or none.
// A held ticket is combined only with a gap in the facts.
// Domain of the holds: ticket T with one pull request that can be opened at any time, two pauses, a resume for each, one block and one unblock, each arriving at any time and any number of times,
// a key used for another control or by another person, two dispatchers, one start request, an ended lease, an ended grant, a cancellation
// and a reopening, every order.
// Domain of the controls alone: also a second block with its own unblock, and the first key on ticket U.
// Domain of the end: one pause and one block with their releases, generations 1 and 2, pull requests a and b for the first and c for the second, one saved proof for each, every order.
// Domain of the promises: one closed or open ticket with a live promise and a file, one more link that a partial list hides, a switch that changes up to four times,
// a check by a player or by staff, a withdrawal, one saved event of the last loss that can arrive at any later time, and looks and closures at any time and any number of times.
// Domain of the repair (#10234): one promise that a desktop check proved at 20, every sequence of up to four from 12 receipts: failures on the phone at 30, 35 or 50 on
// revision 8 or 9, or without a revision, and checks on the phone or the desktop that start at 40, 50 or 60 on revision 7, 8 or 9.
// Domain of its effects: every sequence of up to six events (a report, a good check, a hold, its end, a closed repair ticket, a withdrawal).
// Domain of the returned rank (#10337): one ticket, every sequence of up to six events (a hold, another change, the end of all holds, a rank that the queue applied,
// an update after which receipts get a position, the loss of the receipt of the newest hold while it is held or after it was applied), and every order in which the store can reload the receipts.
// Interruption of one open promise (#10238). Two logins, a lost first reply, four stop reports, four kinds of saved work,
// a known or ambiguous claim, a listed or missing step, a freeze or none, and the same, revoked or changed audience at the second login.
export const contract = {
  owner: 'BO-09',
  scope: 'What may happen next to one ticket, which holds stop it, and when it is finished and delivered.',
  assumptions: [
    'Control revisions are unique within each ticket generation. Child delivery evidence identifies a different ticket from its parent.',
    'The tracker decides each control, each start admission and each close in one step, and knows the present generation of the ticket.',
    'The runner checks the grant and the holds again when a start request arrives, and can prove a start or a refusal.',
    'The facts of one decision belong to one revision and one generation of one ticket.',
    'The host binds the attempt, promised step and destination before launch. Message Delivery retains issuance under the original key.',
    'Every change of the exposure gets a new revision, even if it is undone later. The host saves the acceptance and the proof together with the closure.',
  ],
  invariants: [
    'A resume clears only the pause that it names. It never clears a newer pause, a block, or a hold of another kind.',
    'Every hold survives a fresh read with its own cause. Only a valid clock can end a timed wait.',
    'A hold on one step stops only this step: a pause, a wait, an open question, or a need that is missing or unknown. Other steps can start. A wait, question or prerequisite can leave an open PR visible as a repair candidate. Only notify the writer for an eligible step. A hold on the ticket stops all of it.',
    'A repair needs proof that no person paused its step. A finding of a paused step, or a finding whose step is unknown while any step is paused, gets no repair. A step name that is not in the list of steps left counts as unknown, because it can be misspelled. So a finding of a finished step waits while another step is paused. A finding on a listed, unpaused step can be proposed for repair. A review changes no code, so it is still requested.',
    'A control with the same key on the same ticket applies once and returns its first receipt. Another control, person or ticket never gets that receipt.',
    'A worker starts only for an open ticket that was never launched, with no hold and a live grant, also when the request arrives late. A finished worker still counts.',
    'A held ticket is not closed as delivered. A person with the grant may still cancel it.',
    'An uncertain start blocks every other start. An ended lease proves nothing about the worker.',
    'A confirmed interruption leaves the promise open with its saved work and holds. Only a listed step without saved work returns to the queue. An unlisted step gives no notice. A second login cannot repeat the notice, change its destination or read it after losing access.',
    'An existing pull request is continued. No worker starts beside it, also if it was linked after the first look or after the request. A finding on an old head asks for no repair.',
    'Delivered means that each linked pull request of this generation landed, or that a verified check found nothing to change. A cancelled ticket is closed and not delivered, and releases nobody.',
    'An unknown owner, attempt, child or ticket state, or a listing with a gap, stops every effect on the ticket. It never hides a known hold.',
    'A ticket with saved promises is accepted only while each active promise is met, on a complete list. A landing, a check for another audience or an older check meets no live promise.',
    'After the closure, a loss that is newer than the proof opens that promise once, however often it is reported. The ticket stays closed, a repeated closure keeps its answer, and a missing or older fact opens nothing. An event is only a reason to read the present facts, so a late one opens nothing if the switch is on again.',
    'A repaired promise is earned again only by a passing check of each failed place that started after its last known failure, on at least its highest failed revision. The order of the reports plays no part. A failure without a time or revision settles nothing. A failure starts one repair only if it is later than every saved observation and does not contradict a proven revision. A failure between the start and the observation of a proof starts nothing and leaves a saved next check.',
    'A rank from before a hold returns once, in whatever order the receipts reload. If their order cannot be proven, or the receipt of the owed or of the applied hold is lost, the rank stays visibly unclear and nothing moves.',
    'Each occurrence of an owed and broken promise has one repair, which goes on if its ticket closes too early, and at most one raise. The two have a receipt each. A hold delays the raise until it ends, and that end is looked at without a new report. Nothing is raised after a good check or a withdrawal.',
  ],
  progress:
    'If no hold is on, the grant is live and nothing was launched, one look and one request start one worker. After all pull requests land, one proof, one close and one read back confirm it.',
  exclusions: [
    'Intake advice (normal, finish or stop). It needs measured landing history of a target, so its check is a replay of recorded samples.',
    'A start request that vanished without proof. It stays uncertain until a person or the runner settles it.',
    'A new launch after a reopening, and stopping a worker when its ticket closes. This file follows the one launch of generation 1.',
    'Retry after a failed attempt. The default allows none, and this specification has none.',
    'Authentication, persistence and actual notice delivery. The interruption check models issuance and the loss of a reply.',
    'How a host finds out to which step a finding belongs. This file takes a listed name as given.',
    'Who agrees on a promise, and whether the check is a good one. The release, the exposure and the check of an ordinary user are facts of their owners (BO-57).',
    'A renewal of a hold whose receipt got lost. It can still prove its rank, and the search with the real code in restore.test.ts of Build Queue covers it.',
    'Which finding deserves a repair, and transfer of the lease itself (BO-03).',
  ],
  tickets: {
    'V1-09-A': 'decide: phase, every pause and blocker, runnable steps and one next action. Only a verified list and positive evidence for every prerequisite permit the step. A runnable repair comes first.',
    'V1-09-B': 'step with control and recover: a late resume for pause 1 cannot clear pause 2. decide: an open pull request asks for review, not for a new worker. Interruption preserves work and the original notice across logins.',
    'V1-09-C': 'step with prove, close, cancel and reopen: a proof for generation 1 cannot close generation 2. promise: what accepted means for a ticket with promises, and what a later loss may change. receive: which check earns a repaired promise again, and which failure starts a repair. effects: when that repair goes on and may be raised.',
    'V1-09-D': 'step with see, start, accept and recover for two dispatchers, and close with a lost reply and readback. A real second machine still needs a live check.',
  },
} as const

// The shared record of ticket T.
type Launch = { at: 'none' | 'travelling' | 'lost' | 'refused' | 'running' | 'finished', known: 'none' | 'uncertain' | 'running' | 'finished', starts: number }
type Merged = 'none' | 'open' | 'merged'
export type State = Holds & {
  leaseOver: boolean, saw: { A: boolean, B: boolean }, launch: Launch
  generation: 1 | 2, pulls: { a: Merged, b: Merged, c: Merged }, proof: 0 | 1 | 2
  end: 'open' | 'delivered' | 'cancelled', told: 'open' | 'uncertain' | 'delivered' | 'cancelled', closes: number, released: boolean }
type Who = 'A' | 'B'
export type Action = Control | { do: 'reuse key', key: 'p1', as: 'unblock' | 'other person' } | { do: 'see' | 'start' | 'recover', who: Who } |
  { do: 'accept' | 'lose' | 'finish' | 'lease ends' | 'revoke' } |
  { do: 'open' | 'land', pull: 'a' | 'b' | 'c' } | { do: 'prove', listing: boolean } | { do: 'close', conditional: boolean } |
  { do: 'cancel', generation: 1 | 2 } | { do: 'reopen' | 'read back' | 'release' }
export type WeakerStep = WeakerControl | 'key without the control' | 'key without the person' |
  'trust the first look' | 'start after a pause' | 'a new lease may start' |
  'close on an old proof' | 'trust the saved list' | 'an unreadable list is empty' | 'close without a condition' | 'a cancel releases' | 'close again when unsure' |
  'offer beside a pull request' | 'send beside a pull request' | 'accept beside a pull request' |
  'close without a grant' | 'cancel any generation' | 'close a held ticket' | 'a finished worker is forgotten' | 'start on a closed ticket' | 'start for an old generation'
const nothing: Launch = { at: 'none', known: 'none', starts: 0 }
export const start: State = { ...free, leaseOver: false, saw: { A: false, B: false },
  launch: nothing, generation: 1, pulls: { a: 'none', b: 'none', c: 'none' }, proof: 0, end: 'open', told: 'open', closes: 0, released: false }

/** One control, one move of a dispatcher, the runner or the tracker. undefined: this cannot happen now. */
export function step(s: State, a: Action, weaker?: WeakerStep): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  const held = s.pause.on || s.block.on || !s.granted || (s.end !== 'open' && weaker !== 'start on a closed ticket') ||
    (s.generation !== 1 && weaker !== 'start for an old generation')
  const mine = (s.generation === 1 ? [s.pulls.a, s.pulls.b] : [s.pulls.c]).filter(state => state !== 'none')
  switch (a.do) {
    case 'control': {
      const { answer, change } = applyControl(s, a, weaker as WeakerControl)
      return to(answer, change)
    }
    // The key of a pause, now sent with an unblock or by another person.
    case 'reuse key': return !s.receipts[a.key] ? undefined : weaker === 'key without the control' && a.as === 'unblock' ? to('unblocked')
      : weaker === 'key without the person' && a.as === 'other person' ? to(s.receipts[a.key]) : to('conflict')
    case 'see': {
      if (s.generation !== 1) return
      const next = decide({ ...plain, granted: s.granted, closed: s.end !== 'open',
        attempt: s.launch.known === 'none' ? 'none' : s.launch.known === 'running' ? 'running' : s.launch.known === 'finished' ? 'stopped' : 'unknown',
        launched: s.launch.known === 'running' || s.launch.known === 'finished',
        labels: [...(s.pause.on ? ['aiur:paused'] : []), ...(s.block.on ? ['aiur:blocked'] : [])],
        pulls: weaker === 'offer beside a pull request' ? [] : (['a', 'b'] as const).flatMap((id): Pull[] =>
          s.pulls[id] === 'none' ? [] : [{ id, head: 'h', base: 'b', state: s.pulls[id] === 'open' ? 'review' : 'merged' }]) })
      return to(next.action, { saw: { ...s.saw, [a.who]: next.action === 'start' } })
    }
    case 'start': {
      if (!s.saw[a.who]) return
      const saw = { ...s.saw, [a.who]: false }
      if (held && weaker !== 'trust the first look') return to('held', { saw })
      if (mine.length && weaker !== 'send beside a pull request') return to('pull request exists', { saw })
      if (s.launch.known !== 'none' && !(weaker === 'a new lease may start' && s.leaseOver)) return to(s.launch.known, { saw })
      return to('sent', { saw, launch: { ...s.launch, at: 'travelling', known: 'uncertain' } })
    }
    case 'accept':
      if (s.launch.at !== 'travelling') return
      if (held && weaker !== 'start after a pause' && weaker !== 'trust the first look') return to('done', { launch: { ...s.launch, at: 'refused' } })
      if (mine.length && weaker !== 'accept beside a pull request') return to('done', { launch: { ...s.launch, at: 'refused' } })
      return to('done', { launch: { ...s.launch, at: 'running', starts: s.launch.starts + 1 } })
    case 'finish': return s.launch.at === 'running' ? to('done', { launch: { ...s.launch, at: 'finished' } }) : undefined
    case 'lose': return s.launch.at === 'travelling' ? to('silence', { launch: { ...s.launch, at: 'lost' } }) : undefined
    case 'recover': {
      if (s.launch.known !== 'uncertain' && s.launch.known !== 'running') return
      if (s.launch.at === 'finished') return to('finished', { launch: { ...s.launch, known: weaker === 'a finished worker is forgotten' ? 'none' : 'finished' } })
      if (s.launch.at === 'running') return to('attach', { launch: { ...s.launch, known: 'running' } })
      return s.launch.at === 'refused' ? to('not started', { launch: { ...s.launch, known: 'none' } }) : to('uncertain')
    }
    case 'lease ends': return s.leaseOver || s.launch.known !== 'uncertain' ? undefined : to('done', { leaseOver: true })
    case 'revoke': return s.granted ? to('done', { granted: false }) : undefined
    case 'open': return s.end === 'open' && s.pulls[a.pull] === 'none' && (a.pull === 'c') === (s.generation === 2) ? to('done', { pulls: { ...s.pulls, [a.pull]: 'open' } }) : undefined
    case 'land': return s.pulls[a.pull] === 'open' ? to('done', { pulls: { ...s.pulls, [a.pull]: 'merged' } }) : undefined
    case 'prove': {
      const listed = !a.listing && weaker === 'an unreadable list is empty' ? mine.filter(state => state === 'merged') : mine
      return (a.listing || weaker === 'an unreadable list is empty') && listed.length && listed.every(state => state === 'merged') ? to('proven', { proof: s.generation }) : to('no proof')
    }
    case 'close': {
      if (!s.proof) return
      if (s.end !== 'open' && !(weaker === 'close again when unsure' && s.told === 'uncertain')) return to('already closed')
      if ((!s.granted && weaker !== 'close without a grant') || (!a.conditional && weaker !== 'close without a condition')) return to('unsupported')
      if ((s.pause.on || s.block.on) && weaker !== 'close a held ticket') return to('held')
      if (s.proof !== s.generation && weaker !== 'close on an old proof' && weaker !== 'close without a condition') return to('stale')
      // A pull request can be linked after the proof was saved.
      if (!mine.every(state => state === 'merged') && !['trust the saved list', 'an unreadable list is empty', 'close without a condition'].includes(weaker!)) return to('stale')
      return to('silence', { end: 'delivered', told: 'uncertain', closes: s.closes + 1 })
    }
    case 'cancel': return s.end !== 'open' || !s.granted || (a.generation !== s.generation && weaker !== 'cancel any generation') ? to('stale')
      : to('silence', { end: 'cancelled', told: 'uncertain', closes: s.closes + 1 })
    case 'read back': return s.told === 'uncertain' ? to(s.end, { told: s.end }) : undefined
    case 'release': return s.told === 'delivered' || (weaker === 'a cancel releases' && s.told === 'cancelled') ? to('released', { released: true }) : to('waits')
    case 'reopen': return s.end !== 'open' && s.generation === 1 ? to('done', { generation: 2, end: 'open', told: 'open', closes: 0, released: false }) : undefined
  }
}

// Written from the promises, on holds, workers and pull requests as they really are. It never calls step or decide.
function broken(before: State, a: Action, after: State, answer: string) {
  const hold = brokenControl(before, a, after)
  if (hold) return hold
  if (a.do === 'reuse key' && answer !== 'conflict') return 'false receipt'
  if (after.launch.starts > 1) return 'two workers'
  if (before.pulls.a !== 'none' || before.pulls.b !== 'none') {
    if (after.launch.starts > before.launch.starts) return 'worker beside a pull request'
    if (a.do === 'start' && answer === 'sent') return 'request beside a pull request'
    if (a.do === 'see' && answer === 'start') return 'start offered beside a pull request'
  }
  if (after.launch.starts > before.launch.starts && (before.pause.on || before.block.on || !before.granted)) return 'started while held'
  if (after.launch.starts > before.launch.starts && (before.end !== 'open' || before.generation !== 1)) return 'started for a ticket that ended'
  if (after.closes > 1) return 'closed twice'
  if (after.end !== before.end && after.end !== 'open') {
    if (!before.granted) return 'closed without a grant'
    if (a.do === 'cancel' && a.generation !== before.generation) return 'newer ticket cancelled'
    const linked = before.generation === 1 ? [before.pulls.a, before.pulls.b] : [before.pulls.c]
    if (after.end === 'delivered' && (before.pause.on || before.block.on)) return 'closed while held'
    if (after.end === 'delivered' && (linked.includes('open') || !linked.includes('merged'))) return 'false delivery'
  }
  if (after.released && !before.released && before.end !== 'delivered') return 'released without delivery'
}

const control = (...keys: Key[]): Action[] => keys.map(key => ({ do: 'control', key, ticket: 'T' }))
const groups: Record<'holds' | 'end', Action[]> = {
  holds: [...control('p1', 'p2', 'r1', 'r2', 'b1', 'u1'), { do: 'reuse key', key: 'p1', as: 'unblock' }, { do: 'reuse key', key: 'p1', as: 'other person' },
    ...(['A', 'B'] as const).flatMap(who => (['see', 'start', 'recover'] as const).map(name => ({ do: name, who }))),
    ...(['accept', 'lose', 'finish', 'lease ends', 'revoke', 'reopen'] as const).map(name => ({ do: name })), { do: 'cancel', generation: 1 }, { do: 'open', pull: 'a' }],
  end: [...control('p1', 'r1', 'b1', 'u1'), ...(['a', 'b', 'c'] as const).flatMap(pull => (['open', 'land'] as const).map(name => ({ do: name, pull }))),
    ...[true, false].flatMap((yes): Action[] => [{ do: 'prove', listing: yes }, { do: 'close', conditional: yes }]),
    { do: 'cancel', generation: 1 }, { do: 'cancel', generation: 2 }, ...(['reopen', 'read back', 'release', 'revoke'] as const).map(name => ({ do: name }))],
}
function explore(group: keyof typeof groups, weaker?: WeakerStep, stopAt?: string) {
  const key = ({ receipts, ...rest }: State) => JSON.stringify([rest, Object.entries(receipts).sort().join()])
  const seen = new Set([key(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of groups[group]) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, answers, found, all: queue }
    // Most answers change nothing, and then no key is needed.
    if (fault || (Object.keys(before) as (keyof State)[]).every(part => before[part] === next.state[part])) continue
    const name = key(next.state)
    if (!seen.has(name)) { seen.add(name); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found, all: queue }
}
const everything = { holds: explore('holds'), end: explore('end') }
function run(path: Action[], weaker?: WeakerStep) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, JSON.stringify(action))
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const by = (who: Who, ...names: ('see' | 'start' | 'recover')[]): Action[] => names.map(name => ({ do: name, who }))
const landed: Action[] = [{ do: 'open', pull: 'a' }, { do: 'open', pull: 'b' }, { do: 'land', pull: 'a' }, { do: 'land', pull: 'b' }]
const prove: Action = { do: 'prove', listing: true }, close: Action = { do: 'close', conditional: true }

test('BO-09 allowed: one close after both pull requests land, and then the release', () => {
  assert.deepEqual(run([...landed, prove, close, { do: 'read back' }, { do: 'release' }]).answers.slice(-4), ['proven', 'silence', 'delivered', 'released'])
})

test('BO-09 refused: a hold after the proof, an old proof, a cancelled ticket and an unreadable list', () => {
  // The hold came after the proof and before the close.
  assert.equal(run([...landed, prove, ...control('p1'), close]).answers.at(-1), 'held')
  assert.equal(run([...landed, prove, close, { do: 'reopen' }, close]).answers.at(-1), 'stale')
  assert.deepEqual(run([...landed, { do: 'prove', listing: false }, { do: 'cancel', generation: 1 }, { do: 'read back' }, { do: 'release' }]).answers.slice(-4),
    ['no proof', 'silence', 'cancelled', 'waits'])
})

test('BO-09 recovery: a lost start reply and a lost close reply are each found once', () => {
  const race = run([...by('A', 'see'), ...by('B', 'see'), ...by('A', 'start'), ...by('B', 'start', 'recover'), { do: 'lease ends' }, ...by('B', 'see'), { do: 'accept' }, ...by('B', 'recover', 'see')])
  assert.deepEqual([race.answers.slice(2), race.state.launch.starts], [['sent', 'uncertain', 'uncertain', 'done', 'none', 'done', 'attach', 'none'], 1])
  assert.deepEqual(run([...by('A', 'see'), ...control('p1'), ...by('A', 'start')]).answers.at(-1), 'held')
  assert.equal(run([...by('A', 'see', 'start'), ...control('p1'), { do: 'accept' }]).state.launch.starts, 0)
  // A pull request was linked before the look, after the look, or after the request. No worker starts beside it.
  const linked: Action = { do: 'open', pull: 'a' }
  for (const path of [[linked], [linked, { do: 'land', pull: 'a' }]] as Action[][]) assert.equal(run([...path, ...by('A', 'see')]).answers.at(-1), 'none')
  assert.deepEqual(run([...by('A', 'see'), linked, ...by('A', 'start')]).answers.at(-1), 'pull request exists')
  const beside = run([...by('A', 'see', 'start'), linked, { do: 'accept' }, ...by('A', 'recover', 'see')])
  assert.deepEqual([beside.answers.slice(-2), beside.state.launch.starts], [['not started', 'none'], 0])
  // The worker started and finished before anybody saw it. It still counts.
  const over = run([...by('A', 'see'), ...by('B', 'see'), ...by('A', 'start'), { do: 'accept' }, { do: 'finish' }, ...by('A', 'recover'), ...by('B', 'start', 'see')])
  assert.deepEqual(over.answers.slice(-3), ['finished', 'finished', 'none'])
  const again = run([...landed, prove, close, close, { do: 'read back' }])
  assert.deepEqual([again.answers.slice(-2), again.state.closes], [['already closed', 'delivered'], 1])
})

test('BO-09 bounded: every order of controls, starts and ends', () => {
  const { holds, end } = everything
  assert.deepEqual([...holds.found, ...end.found], [])
  assert.deepEqual([holds.states, holds.steps, end.states, end.steps], [27_828, 380_273, 4_158, 49_509])
  for (const outcome of ['control resumed', 'control stale', 'control unblocked', 'control denied', 'reuse key conflict', 'see start', 'see none', 'start sent', 'start held', 'start pull request exists', 'start uncertain',
    'recover attach', 'recover uncertain', 'recover not started', 'recover finished']) assert.ok(holds.answers.has(outcome), outcome)
  for (const outcome of ['prove proven', 'prove no proof', 'close silence', 'close stale', 'close held', 'close unsupported', 'close already closed', 'cancel silence',
    'read back delivered', 'read back cancelled', 'release released',
    'release waits'])
    assert.ok(end.answers.has(outcome), outcome)
})

test('BO-09 progress: a free ticket starts one worker, and a landed ticket closes once', () => {
  let starts = 0, ends = 0
  for (const from of everything.holds.all) {
    if (from.pause.on || from.block.on || !from.granted || from.end !== 'open' || from.generation !== 1 || from.launch.known !== 'none' || from.pulls.a !== 'none') continue
    starts++
    let state = from
    const answers = [...by('A', 'see', 'start'), { do: 'accept' } as Action, ...by('B', 'recover')].map(action => {
      const next = step(state, action)!
      state = next.state
      return next.answer
    })
    assert.deepEqual([answers, state.launch.starts], [['start', 'sent', 'done', 'attach'], 1])
  }
  for (const from of everything.end.all) {
    const linked = (from.generation === 1 ? [from.pulls.a, from.pulls.b] : [from.pulls.c]).filter(state => state !== 'none')
    if (from.pause.on || from.block.on || !from.granted || from.end !== 'open' || !linked.length || linked.includes('open')) continue
    ends++
    let state = from
    for (const action of [prove, close, { do: 'read back' }] as Action[]) state = step(state, action)!.state
    assert.deepEqual([state.told, state.closes], ['delivered', 1])
  }
  assert.deepEqual([starts, ends], [160, 116])
})

test('BO-09 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Exclude<WeakerStep, WeakerControl>, string> = {
    'key without the control': 'false receipt', 'key without the person': 'false receipt', 'trust the first look': 'started while held',
    'start after a pause': 'started while held', 'offer beside a pull request': 'start offered beside a pull request',
    'send beside a pull request': 'request beside a pull request', 'accept beside a pull request': 'worker beside a pull request', 'a new lease may start': 'two workers', 'a finished worker is forgotten': 'two workers',
    'close on an old proof': 'false delivery', 'trust the saved list': 'false delivery', 'an unreadable list is empty': 'false delivery', 'close without a condition': 'false delivery',
    'a cancel releases': 'released without delivery',
    'close again when unsure': 'closed twice', 'close without a grant': 'closed without a grant', 'cancel any generation': 'newer ticket cancelled', 'close a held ticket': 'closed while held',
    'start on a closed ticket': 'started for a ticket that ended', 'start for an old generation': 'started for a ticket that ended' }
  for (const [weaker, fault] of Object.entries(expected)) {
    const group = /^close|proof|list|cancel/.test(weaker) ? 'end' : 'holds'
    assert.ok(explore(group, weaker as WeakerStep, fault).found.has(fault), weaker)
  }
  // The visible harm: a second person paused the ticket, and the late resume of the first pause started a worker.
  const late = run([...control('p1', 'p2', 'r1'), ...by('A', 'see', 'start'), { do: 'accept' }], 'resume any pause')
  assert.deepEqual([late.state.pause, late.state.launch.starts], [{ revision: 2, on: false }, 1])
})

// The promises of one ticket. The door must be live for players, and the guide is a file. `at` is the revision of the switch.
type Promises = { landed: boolean, on: boolean, at: number, check: { at: number, by: 'player' | 'staff' } | null, guide: boolean, door: 'active' | 'withdrawn', hidden: boolean
  closed: boolean, earned: number | null, event: number | null, open: boolean, opened: number, lost: boolean }
type Move = { do: 'land' | 'switch' | 'write guide' | 'withdraw door' | 'link more' | 'close again' | 'earn again' } | { do: 'check', by: 'player' | 'staff' } |
  { do: 'close', list: 'complete' | 'partial' } | { do: 'look', at: 'now' | 'event' | 'nothing' }
type WeakerPromise = 'accept at the landing' | 'one promise is enough' | 'any audience' | 'an older check' | 'trust a partial list' |
  'open on each report' | 'silence is a loss' | 'trust a late event' | 'an older loss counts' | 'a loss reopens the ticket' | 'later facts change the closure'
const promised: Promises = { landed: false, on: false, at: 0, check: null, guide: false, door: 'active', hidden: false, closed: false, earned: null, event: null, open: false, opened: 0, lost: false }

function promise(s: Promises, a: Move, weaker?: WeakerPromise): { state: Promises, answer: string } | undefined {
  const to = (answer: string, change: Partial<Promises> = {}) => ({ answer, state: { ...s, ...change } })
  const live = s.landed && (weaker === 'accept at the landing' || (s.on && s.check !== null &&
    (s.check.at === s.at || weaker === 'an older check') && (s.check.by === 'player' || weaker === 'any audience')))
  const accepted = (complete: boolean) => {
    const met = [...(s.door === 'active' ? [live] : []), s.guide]
    if (!complete && weaker !== 'trust a partial list') return false
    return !(complete && s.hidden) && (weaker === 'one promise is enough' ? met.includes(true) : !met.includes(false))
  }
  switch (a.do) {
    case 'land': return s.landed ? undefined : to('done', { landed: true })
    case 'switch': return s.at === 4 ? undefined : to('done', { on: !s.on, at: s.at + 1, ...(s.on && { event: s.at + 1, lost: s.lost || s.earned !== null }) })
    // Without the change or the switch, the check fails and leaves no pass.
    case 'check': return s.landed && s.on ? to('passed', { check: { at: s.at, by: a.by } }) : to('failed')
    case 'write guide': return s.guide ? undefined : to('done', { guide: true })
    case 'withdraw door': return s.door === 'active' ? to('done', { door: 'withdrawn' }) : undefined
    case 'link more': return s.hidden || s.closed ? undefined : to('done', { hidden: true })
    case 'close':
      if (s.closed) return
      return accepted(a.list === 'complete') ? to('closed', { closed: true, earned: s.door === 'active' ? s.at : null }) : to('withheld')
    case 'close again': return !s.closed ? undefined : weaker === 'later facts change the closure' && !accepted(true) ? to('uncertain') : to('closed')
    case 'earn again': return s.open && s.door === 'active' ? live ? to('earned', { earned: s.at, open: false, lost: false }) : to('unmet') : undefined
    case 'look': {
      if (s.earned === null) return
      if (s.door === 'withdrawn') return to('ended')
      if (a.at === 'event' && s.event === null) return
      // The event itself is no fact. It asks for the same read as a look at any other time.
      const trusted = a.at === 'event' && (weaker === 'trust a late event' || weaker === 'an older loss counts')
      const at = trusted ? s.event : a.at === 'nothing' ? weaker === 'silence is a loss' ? s.at + 1 : null : s.on ? null : s.at
      if (at === null) return to(a.at !== 'nothing' && live ? 'holds' : 'unknown')
      if (at <= s.earned && weaker !== 'an older loss counts') return to('unknown')
      if (s.open && weaker !== 'open on each report') return to('already open')
      return to('opened', { open: true, opened: s.opened + 1, ...(weaker === 'a loss reopens the ticket' && { closed: false }) })
    }
  }
}

// Written from what the player really has. It never calls promise.
function wrong(before: Promises, a: Move, after: Promises, answer: string) {
  if (after.closed && !before.closed) {
    if (before.hidden) return 'closed over a promise that nobody read'
    if (!before.guide) return 'closed without the file'
    if (before.door === 'active' && !(before.landed && before.on)) return 'closed while switched off'
    if (before.door === 'active' && !(before.check?.by === 'player' && before.check.at === before.at)) return 'closed without a check by a player'
  }
  if (before.closed && !after.closed) return 'earned Done was lost'
  if (a.do === 'close again' && answer !== 'closed') return 'the closure changed its answer'
  if (after.opened > before.opened && before.open) return 'opened twice'
  if (after.opened > before.opened && !before.lost) return 'opened without a loss'
  if (after.opened > before.opened && before.on) return 'opened after the switch was on again'
  if (a.do === 'look' && (after.guide !== before.guide || after.landed !== before.landed)) return 'another promise changed'
}
const moves: Move[] = [...(['land', 'switch', 'write guide', 'withdraw door', 'link more', 'close again', 'earn again'] as const).map(name => ({ do: name })),
  ...(['player', 'staff'] as const).map(by => ({ do: 'check' as const, by })), ...(['complete', 'partial'] as const).map(list => ({ do: 'close' as const, list })),
  ...(['now', 'event', 'nothing'] as const).map(at => ({ do: 'look' as const, at }))]
function explorePromises(weaker?: WeakerPromise) {
  const seen = new Set([JSON.stringify(promised)]), queue = [promised], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const move of moves) {
    const next = promise(before, move, weaker)
    if (!next) continue
    steps++
    answers.add(move.do + ' ' + next.answer)
    const fault = wrong(before, move, next.state, next.answer), name = JSON.stringify(next.state)
    if (fault) found.add(fault)
    else if (!seen.has(name)) { seen.add(name); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found, all: queue }
}

test('BO-09 bounded: every order of landing, switch, check, file, closure and later loss keeps each promise', () => {
  const { states, steps, answers, found, all } = explorePromises()
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [266, 1_713])
  for (const outcome of ['close closed', 'close withheld', 'close again closed', 'look opened', 'look already open', 'look holds', 'look unknown', 'look ended', 'earn again earned', 'earn again unmet'])
    assert.ok(answers.has(outcome), outcome)
  // Off at 2 and on again at 3 with a fresh check. The event of 2 arrives after that.
  const path: Move[] = [{ do: 'land' }, { do: 'write guide' }, { do: 'switch' }, { do: 'check', by: 'player' }, { do: 'close', list: 'complete' }, { do: 'switch' }, { do: 'switch' }, { do: 'check', by: 'player' }, { do: 'look', at: 'event' }]
  const late = (weaker?: WeakerPromise) => path.reduce((last, move) => promise(last.state, move, weaker)!, { state: promised, answer: '' }).answer
  assert.deepEqual([late(), late('trust a late event')], ['holds', 'opened'])
  // A loss that is still there opens the promise at the next look. Nothing else is needed.
  const lost = all.filter(state => state.earned !== null && state.door === 'active' && !state.on && !state.open)
  assert.ok(lost.length > 0)
  for (const state of lost) assert.equal(promise(state, { do: 'look', at: 'now' })!.answer, 'opened')
})

test('BO-09 negative control: each weaker promise is caught', () => {
  const expected: Record<WeakerPromise, string> = { 'accept at the landing': 'closed while switched off', 'one promise is enough': 'closed without the file',
    'any audience': 'closed without a check by a player', 'an older check': 'closed without a check by a player', 'trust a partial list': 'closed over a promise that nobody read',
    'open on each report': 'opened twice', 'silence is a loss': 'opened without a loss', 'trust a late event': 'opened after the switch was on again', 'an older loss counts': 'opened without a loss',
    'a loss reopens the ticket': 'earned Done was lost', 'later facts change the closure': 'the closure changed its answer' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explorePromises(weaker as WeakerPromise).found.has(fault), weaker)
})

type Interruption = {
  stop: 'worker' | 'spending' | 'silence' | 'stale'
  work: 'none' | 'progress' | 'branch' | 'pull'
  claimKnown: boolean, frozen: boolean, listed: boolean
  audience: 'original' | 'revoked' | 'changed'
}
type WeakerRead = 'accept silence' | 'ignore missing step' | 'repeat stale facts' | 'forget progress' | 'ignore spending' | 'one per login' | 'reuse first grant'

// One confirmed launch on an open ticket. The two readers share the durable state, never the first reply.
function interrupted(facts: Interruption, weaker?: WeakerRead) {
  const issued = new Set<string>()
  function read(who: Who) {
    if (who === 'B' && facts.audience !== 'original' && weaker !== 'reuse first grant') return
    const current = facts.claimKnown && (facts.listed || weaker === 'ignore missing step') &&
      facts.stop !== 'stale' && (facts.stop !== 'silence' || weaker === 'accept silence')
    const held = !current || facts.frozen || (facts.stop === 'spending' && weaker !== 'ignore spending')
    // The checkpoint and unpublished branch come from the report. The pull comes from the current ticket.
    const visible = facts.stop !== 'stale' || facts.work === 'pull' || weaker === 'repeat stale facts'
    const saved = visible && facts.work !== 'none' && weaker !== 'forget progress'
    const work = saved ? facts.work : current ? 'queued' : 'unknown'
    const notice = current ? (weaker === 'one per login' ? who : 'attempt') : null
    if (notice) issued.add(notice)
    return { held, work, notice }
  }
  const first = read('A')!, second = read('B')
  return { first, second, count: issued.size }
}

function lost(facts: Interruption, result: ReturnType<typeof interrupted>) {
  const { first, second, count } = result
  if (second && facts.audience !== 'original') return 'wrong audience'
  if (count > 1) return 'duplicate'
  if (facts.audience === 'original' && (second?.work !== first.work || second.held !== first.held || second.notice !== first.notice)) return 'changed on replay'
  if (facts.stop === 'stale' && facts.work !== 'pull') {
    if (first.work !== 'unknown') return 'stale details'
  } else if (facts.work !== 'none' && first.work !== facts.work) return 'discarded work'
  if ((facts.frozen || facts.stop === 'spending') && !first.held) return 'lost hold'
  if (!facts.listed || !facts.claimKnown || ['silence', 'stale'].includes(facts.stop)) {
    if (count || !first.held || first.work === 'queued') return facts.listed ? 'unconfirmed interruption' : 'work key missing'
  } else if (count !== 1 || (facts.work === 'none' && first.work !== 'queued')) return 'hidden interruption'
}

test('BO-09 bounded: a second login after an interrupted promise and a lost notice reply', () => {
  const cases: Interruption[] = []
  for (const stop of ['worker', 'spending', 'silence', 'stale'] as const)
    for (const work of ['none', 'progress', 'branch', 'pull'] as const)
      for (const claimKnown of [true, false]) for (const frozen of [true, false])
        for (const listed of [true, false]) for (const audience of ['original', 'revoked', 'changed'] as const)
          cases.push({ stop, work, claimKnown, frozen, listed, audience })
  assert.equal(cases.length, 384)
  for (const facts of cases) assert.equal(lost(facts, interrupted(facts)), undefined, JSON.stringify(facts))
  const open = cases.find(f => f.stop === 'worker' && f.listed && f.claimKnown && f.work === 'none' && f.frozen && f.audience === 'original')!
  assert.deepEqual(interrupted(open).second, { held: true, work: 'queued', notice: 'attempt' })

  const controls: Record<WeakerRead, string> = { 'accept silence': 'unconfirmed interruption', 'ignore missing step': 'work key missing',
    'repeat stale facts': 'stale details', 'forget progress': 'discarded work',
    'ignore spending': 'lost hold', 'one per login': 'duplicate', 'reuse first grant': 'wrong audience' }
  for (const [weaker, fault] of Object.entries(controls))
    assert.ok(cases.some(facts => lost(facts, interrupted(facts, weaker as WeakerRead)) === fault), weaker)
})

type Report = { failed: number | null, on: number | null }
type Probe = { place: 'phone' | 'desktop', on: number, start: number, end: number, receipt?: string }
type Repaired = { reports: readonly Report[], probes: readonly Probe[], proof: Probe | null, seen: number, settled: boolean, open: boolean, next: boolean, raises: number }
type WeakerRepair = 'compare only times' | 'any place' | 'use the finish time' | 'an equal start counts' | 'the last report replaces the others' |
  'an unknown failure settles' | 'an earlier time is always old' | 'raise each report' | 'new after the start' | 'forget the next check' | 'an accepted check stays beyond doubt'
const isReport = (r: Report | Probe): r is Report => 'failed' in r

// A phone failure of a promise that a desktop check proved at 20. Every receipt is saved. Each answer uses all of them.
function receive(s: Repaired, next: Report | Probe, weaker?: WeakerRepair): Repaired {
  const reports = isReport(next) ? [...s.reports.filter(r => r !== next), next] : s.reports, probes = isReport(next) ? s.probes : [...s.probes.filter(p => p !== next), next]
  const counted = weaker === 'the last report replaces the others' ? reports.slice(-1) : reports
  const after = (p: Probe, failed: number) => weaker === 'use the finish time' ? p.end > failed : weaker === 'an equal start counts' ? p.start >= failed : p.start > failed
  // Two checks with one receipt and different starts prove nothing, also if one of them was accepted before.
  const doubted = (p: Probe) => p.receipt !== undefined && probes.some(q => q.receipt === p.receipt && q.start !== p.start) && !(weaker === 'an accepted check stays beyond doubt' && p === s.proof)
  const enough = (p: Probe) => !doubted(p) && (p.place === 'phone' || weaker === 'any place') && counted.every(({ failed, on }) => failed === null || on === null ? weaker === 'an unknown failure settles' :
    after(p, failed) && (p.on >= on || weaker === 'compare only times' || (weaker === 'an earlier time is always old' && p === s.proof)))
  const found = probes.find(enough), settled = !reports.length || found !== undefined
  const later = !settled && reports.some(({ failed, on }) => failed !== null && on !== null && failed > (weaker === 'new after the start' ? s.proof?.start ?? 20 : s.seen) && on >= (s.proof?.on ?? 0))
  const raise = later && (!s.open || weaker === 'raise each report')
  const open = !settled && (s.open || later), earned = reports.length && found ? found : null
  return { reports, probes, proof: earned ?? s.proof, seen: Math.max(s.seen, earned?.end ?? 0), settled, open, next: !settled && !open && weaker !== 'forget the next check', raises: s.raises + Number(raise) }
}

// Written from what people saw on the phone. It never calls receive.
function unearned(before: Repaired, after: Repaired) {
  const { reports, probes } = after, seen = probes.filter(p => p.place === 'phone'), starts = (name: string) => new Set(seen.filter(p => p.receipt === name).map(p => p.start)).size
  const phone = seen.filter(p => !p.receipt || starts(p.receipt) === 1)
  if (after.settled && reports.length) {
    if (seen.length && !phone.length) return 'finished by a check that another one with its receipt contradicts'
    if (!phone.length) return 'finished without a check of that place'
    if (reports.some(r => r.failed === null || r.on === null)) return 'finished over an unknown failure'
    const times = phone.filter(p => reports.every(r => p.start > r.failed!))
    if (!times.length) return 'finished by a check that started too early'
    if (!times.some(p => reports.every(r => p.on >= r.on!))) return 'finished on a lower revision'
  }
  if (!after.settled && phone.some(p => reports.every(r => r.failed !== null && r.on !== null && p.start > r.failed && p.on >= r.on))) return 'a good check was ignored'
  if (after.raises > before.raises && (before.open || after.settled)) return 'raised again'
  if (after.raises > before.raises && !reports.some(r => r.failed !== null && r.failed > before.seen)) return 'raised again for a failure from before the last observation'
  if (!after.settled && !after.open && !after.next) return 'left without a next check'
}

const failures: Report[] = [{ failed: 30, on: 8 }, { failed: 50, on: 8 }, { failed: 35, on: 8 }, { failed: 30, on: 9 }, { failed: 50, on: null }]
const probe = (on: number, start: number, end = start, place: Probe['place'] = 'phone'): Probe => ({ place, on, start, end })
const checks = [probe(8, 40), probe(8, 40, 60), probe(8, 50, 60), probe(7, 60), { ...probe(8, 60), receipt: 'r2' }, probe(9, 60), probe(8, 60, 60, 'desktop'), { ...probe(8, 40, 70), receipt: 'r2' }]
const unrepaired: Repaired = { reports: [], probes: [], proof: null, seen: 20, settled: true, open: false, next: false, raises: 0 }

function exploreRepairs(weaker?: WeakerRepair) {
  const found = new Set<string>(), raises = new Set<number>()
  let steps = 0
  const go = (before: Repaired, left: number) => {
    if (left) for (const next of [...failures, ...checks]) {
      const after = receive(before, next, weaker), fault = unearned(before, after)
      steps++
      raises.add(after.raises)
      if (fault) found.add(fault)
      else go(after, left - 1)
    }
  }
  go(unrepaired, 4)
  return { steps, found: [...found], raises: [...raises].sort() }
}

test('BO-09 bounded: a repair is earned by one later check of the failed place, in every order of the receipts', () => {
  assert.deepEqual(exploreRepairs(), { steps: 30_940, found: [], raises: [0, 1, 2] })
  const [at30, at50, at35, higher] = failures, [early, long, , lower, good, newer, , copy] = checks
  const end = (...receipts: (Report | Probe)[]) => { const { settled, raises } = receipts.reduce((s, r) => receive(s, r), unrepaired); return [settled, raises] }
  // Two receipts of one time and different revisions, and two of one finish and different starts.
  assert.deepEqual([end(at50, good), end(at50, lower), end(at50, long)], [[true, 1], [false, 1], [false, 1]])
  // The check at 40 ends the first failure only if nobody knew of the one at 50. Both orders leave the promise open.
  assert.deepEqual([end(at30, at50, at35, early), end(at30, at35, early, at50)], [[false, 1], [false, 2]])
  // The check from 40 to 60 can have seen the fault of 50 or not. That failure starts nothing, and a new check settles it.
  assert.deepEqual([end(at30, long, at50), end(at30, long, at50, good)], [[false, 1], [true, 1]])
  // Revision 9 at 30 and revision 8 at 60 contradict each other. The proof is kept and nothing is raised.
  assert.deepEqual([end(higher, at50, good), end(at50, good, higher)], [[false, 1], [false, 1]])
  // The receipt of the good check comes again with a start at 40. Its proof ends in both orders, nothing is raised, and another check settles it.
  assert.deepEqual([end(at50, good, copy), end(at50, copy, good), end(at50, good, copy, newer)], [[false, 1], [false, 1], [true, 1]])
})

test('BO-09 negative control: each weaker repair is caught', () => {
  const expected: Record<WeakerRepair, string> = { 'compare only times': 'finished on a lower revision', 'any place': 'finished without a check of that place',
    'use the finish time': 'finished by a check that started too early', 'an equal start counts': 'finished by a check that started too early',
    'the last report replaces the others': 'finished by a check that started too early', 'an unknown failure settles': 'finished over an unknown failure',
    'an earlier time is always old': 'finished on a lower revision', 'raise each report': 'raised again',
    'new after the start': 'raised again for a failure from before the last observation', 'forget the next check': 'left without a next check',
    'an accepted check stays beyond doubt': 'finished by a check that another one with its receipt contradicts' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(exploreRepairs(weaker as WeakerRepair).found.includes(fault), weaker)
})

type Event = 'report' | 'good check' | 'hold' | 'hold ends' | 'ticket closes' | 'withdrawn'
type Effects = { broken: boolean, held: boolean, owed: boolean, reserved: boolean, raised: boolean, working: boolean, repairs: number, raises: number }
type WeakerEffect = 'raise only with the start' | 'look only at a report' | 'raise without a receipt' | 'raise during a hold' | 'raise after a good check' | 'raise after a withdrawal' |
  'leave a closed ticket' | 'repair a closed ticket again' | 'keep the receipts for a new occurrence'

// One look of the host after each event, with the state of now.
function effects(s: Effects, event: Event, weaker?: WeakerEffect): Effects {
  const good = event === 'good check', broken = event === 'report' || (s.broken && !good), held = event === 'hold' || (s.held && event !== 'hold ends'), owed = s.owed && event !== 'withdrawn'
  const fresh = good && weaker !== 'keep the receipts for a new occurrence', closed = event === 'ticket closes'
  const now = { ...s, broken, held, owed, reserved: s.reserved && !fresh, raised: s.raised && !fresh, working: s.working && !closed }
  if (weaker === 'look only at a report' && event !== 'report' && !good) return now
  const open = broken && owed, start = open && (!now.reserved || (weaker === 'repair a closed ticket again' && closed))
  const allowed = (open || (weaker === 'raise after a good check' && event === 'hold ends' && owed && s.raises < s.repairs) || (weaker === 'raise after a withdrawal' && broken)) && (!held || weaker === 'raise during a hold')
  const raise = allowed && (!now.raised || weaker === 'raise without a receipt') && (weaker !== 'raise only with the start' || start)
  return { ...now, reserved: now.reserved || start, raised: now.raised || raise, working: open && (start || now.working || weaker !== 'leave a closed ticket'), repairs: s.repairs + Number(start), raises: s.raises + Number(raise) }
}

// Reads the whole list of events. Each good check ends an occurrence, and a withdrawal ends them all.
function owedEffects(events: readonly Event[]) {
  const end = events.indexOf('withdrawn'), counted = end < 0 ? events : events.slice(0, end)
  const heldAt = (i: number) => counted.slice(0, i + 1).lastIndexOf('hold') > counted.slice(0, i + 1).lastIndexOf('hold ends')
  const starts = counted.flatMap((e, i) => e === 'report' && counted.slice(0, i).lastIndexOf('report') <= counted.slice(0, i).lastIndexOf('good check') ? [i] : [])
  const until = (i: number) => { const next = counted.indexOf('good check', i); return next < 0 ? counted.length : next }
  return { repairs: starts.length, raises: starts.filter(i => counted.slice(i, until(i)).some((_, j) => !heldAt(i + j))).length, working: end < 0 && starts.some(i => until(i) === counted.length) }
}

function exploreEffects(weaker?: WeakerEffect) {
  const events: Event[] = ['report', 'good check', 'hold', 'hold ends', 'ticket closes', 'withdrawn']
  let steps = 0, wrong: readonly Event[] | undefined
  const go = (before: Effects, seen: readonly Event[]) => {
    if (seen.length < 6 && !wrong) for (const event of events) {
      const after = effects(before, event, weaker), all = [...seen, event], { repairs, raises, working } = after
      steps++
      if (!isDeepStrictEqual({ repairs, raises, working }, owedEffects(all))) wrong ??= all
      go(after, all)
    }
  }
  go({ broken: false, held: false, owed: true, reserved: false, raised: false, working: false, repairs: 0, raises: 0 }, [])
  return { steps, wrong }
}

test('BO-09 bounded: a repair and its raise have a receipt each, also if a hold ends or a ticket closes in between', () => {
  assert.deepEqual(exploreEffects(), { steps: 55_986, wrong: undefined })
  assert.deepEqual(owedEffects(['hold', 'report', 'ticket closes', 'hold ends']), { repairs: 1, raises: 1, working: true })
  assert.deepEqual(owedEffects(['hold', 'report', 'good check', 'hold ends']), { repairs: 1, raises: 0, working: false })
})

test('BO-09 negative control: each weaker effect is caught', () => {
  const weaker: WeakerEffect[] = ['raise only with the start', 'look only at a report', 'raise without a receipt', 'raise during a hold', 'raise after a good check', 'raise after a withdrawal',
    'leave a closed ticket', 'repair a closed ticket again', 'keep the receipts for a new occurrence']
  for (const rule of weaker) assert.ok(exploreEffects(rule).wrong, rule)
})

type Hold = { n: number, position?: number, after?: number, ended: boolean, lost?: true }
type Returns = { holds: Hold[], applied: number, numbered: boolean, revision: number, made: number }
type WeakerReturn = 'use the reload order' | 'guess the newest' | 'settle only the applied one' | 'a missing position is the newest' |
  'forget a lost receipt' | 'a lost applied receipt is fine'

// The rule sees positions, links and the mark of the queue. `n` is only the name of a version here.
function returned({ holds, applied }: Returns, weaker?: WeakerReturn): number | 'unclear' | undefined {
  if (holds.some(hold => !hold.ended)) return
  const linked = (a: Hold, b: Hold): boolean => holds.some(hold => hold.n === b.after && (hold === a || linked(a, hold)))
  const older = (a: Hold, b: Hold) => weaker === 'use the reload order' ? holds.indexOf(a) < holds.indexOf(b)
    : weaker === 'a missing position is the newest' && (a.position ?? b.position) !== undefined ? (a.position ?? Infinity) < (b.position ?? Infinity)
    : linked(a, b) || (b.position !== undefined && (a.position === undefined || a.position < b.position))
  const last = holds.find(hold => hold.n === applied)
  const open = holds.filter(hold => hold !== last && !(last && weaker !== 'settle only the applied one' && older(hold, last)))
  if ((applied && !last && weaker !== 'a lost applied receipt is fine') || open.some(hold => hold.lost)) return 'unclear'
  if (!open.length) return
  const newest = open.find(hold => open.every(other => other === hold || older(other, hold)))
  if (newest && (!last || older(last, newest) || weaker === 'settle only the applied one')) return newest.n
  return weaker === 'guess the newest' ? open.at(-1)!.n : 'unclear'
}

const reloads = <T,>(rows: T[]): T[][] => rows.length < 2 ? [rows] : rows.flatMap((row, i) => reloads(rows.toSpliced(i, 1)).map(rest => [row, ...rest]))

function exploreReturns(weaker?: WeakerReturn) {
  const events = ['hold', 'change', 'end', 'apply', 'update', 'lose'] as const
  let looks = 0, unclear = 0, wrong: string | undefined
  // `owed` follows the events alone: the newest hold since the last applied one.
  const go = (s: Returns, owed: number | undefined, lossy: boolean, seen: string[]) => {
    if (seen.length < 6 && !wrong) for (const event of events) {
      const t = { ...s, holds: s.holds.map(hold => ({ ...hold })) }, n = t.made + 1, held = t.holds.some(hold => !hold.ended)
      const newest = t.holds.find(hold => hold.n === t.made)
      let due = owed, gap = lossy
      if (event === 'hold') {
        t.holds.push({ n, ended: false, ...(t.revision && { after: t.revision }), ...(t.numbered && { position: n }) })
        t.revision = t.made = due = n
      } else if (event === 'change') t.revision = 0
      else if (event === 'end' && held) { t.revision = 0; for (const hold of t.holds) hold.ended = true; if (weaker === 'forget a lost receipt') t.holds = t.holds.filter(hold => !hold.lost) }
      else if (event === 'apply' && !held && owed !== undefined && returned(s, weaker) === owed) { t.applied = owed; due = undefined }
      else if (event === 'update' && !t.numbered) t.numbered = true
      else if (event === 'lose' && newest && !newest.lost && (!newest.ended || t.applied === newest.n)) {
        gap = true
        if (newest.ended) t.holds = t.holds.filter(hold => hold !== newest)
        else newest.lost = true
      } else continue
      const want = t.holds.some(hold => !hold.ended) ? undefined : gap ? 'unclear' : due, all = [...seen, event]
      for (const holds of reloads(t.holds)) {
        const found = returned({ ...t, holds }, weaker)
        looks++
        if (found === 'unclear') unclear++
        // Only a history with two receipts from before the update may be unclear.
        if (found !== want && (found !== 'unclear' || holds.filter(hold => hold.position === undefined).length < 2)) wrong ??= all.join()
      }
      go(t, due, gap, all)
    }
  }
  go({ holds: [], applied: 0, numbered: false, revision: 0, made: 0 }, undefined, false, [])
  return { looks, unclear, wrong }
}

test('BO-09 bounded: the rank from before a hold returns once, in every order in which the receipts reload', () => {
  assert.deepEqual(exploreReturns(), { looks: 15_361, unclear: 1_382, wrong: undefined })
})

test('BO-09 negative control: each weaker return is caught', () => {
  const weaker: WeakerReturn[] = ['use the reload order', 'guess the newest', 'settle only the applied one', 'a missing position is the newest',
    'forget a lost receipt', 'a lost applied receipt is fine']
  for (const rule of weaker) assert.ok(exploreReturns(rule).wrong, rule)
})
