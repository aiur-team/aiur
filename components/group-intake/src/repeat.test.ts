// The real records of Intake and the real acceptance of Tickets supply the outcome and its proof.
// Simulated: the store, the clock, logins, holds, the operator's order, the supported places, and what Tickets and Build Queue save.
import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual as same } from 'node:util'
import { acceptance, checkEarned, type Evidence, type OutcomeStep, type PromiseSet } from '../../group-tickets/src/acceptance.ts'
import { recordOutcomes, readOutcomes, releaseOutcome, type Ledger, type Message, type Piece } from './outcomes.ts'
import { findRepeat, type Judgement, type Proof, type RepeatStore, type Signal } from './repeat.ts'

type Now = Parameters<Parameters<RepeatStore['transact']>[1]>[1]
const project = 'game', desktop = { target: 'prod', cohort: 'desktop' }, phone = { target: 'prod', cohort: 'phone' }
const ask = (quote: string, summary: string, workKey: string, more: object = {}) => ({ part: 'p', quote, kind: 'outcome', summary, check: 'See: ' + summary, steps: [{ workKey, needs: [workKey] }], ...more }) as Piece
const say = (source: string, atMs: number, piece: Piece, more: Partial<Message> = {}): Message => ({ project, source, revision: 1, by: 'kim', atMs, text: piece.quote, pieces: [piece], ...more })
const first = say('chat-1', 5, ask('Tim cannot open the red door.', 'Door opens', 'door-opens'))
const second = say('chat-2', 30, ask('Mia is stuck at the door on a phone.', 'Door opens on a phone', 'door-opens-phone'))
const third = say('chat-3', 31, ask('Same door again, also a phone.', 'Door opens on a phone too', 'door-opens-phone'))

// An agreed check and a receipt are free text. Here they name a person.
const check = 'Tim opens the door'
const promise = (step: OutcomeStep): PromiseSet => ({ scope: step.scope, ref: step.ref, generation: step.generation, version: 'links', complete: true, steps: [{ ...step, status: 'active' }],
  agreements: [{ ...step, end: { kind: 'live', branch: 'main', ...desktop, check }, agreedMs: 1 }] })
const look = (step: OutcomeStep, at: number, observedMs: number, passed = true): Evidence => ({ ...step, observedMs, facts: { kind: 'live', landing: { branch: 'main', landed: true, changes: ['c1'] },
  serving: { target: 'prod', build: 'b' + at, changes: ['c1'], at }, exposure: { ...desktop, enabled: true, at },
  use: { ...desktop, check, passed, independent: true, receipt: 'video of Tim ' + at, build: 'b' + at, at } } })
/** The proof that Tickets saves when the agreed check passed. */
function earn(step: OutcomeStep, at: number, observedMs: number) {
  const { scope, ref, generation } = step, result = acceptance({ scope, ref, generation }, promise(step), [look(step, at, observedMs)]).steps[0]
  assert.ok(result.met && result.earned)
  return result.earned
}

/** One project. The first report is O1. It is released, has ticket T1 and passed its check on a desktop at 20. */
function world(reports: Message[] = [second]) {
  const step = { scope: project, ref: 'T1', generation: '1', outcome: 'O1', version: 1, workKey: 'door-opens' }
  let count = 0
  const w = {
    ledger: { messages: new Map(), outcomes: new Map() } as Ledger, proof: earn(step, 7, 20) as ReturnType<Now['proof']>, step, lose: false,
    /** What Tickets and Build Queue saved by key, and the one key that each report counted for. */
    reopened: new Map<string, Signal | 'checkEarned'>(), raised: new Set<string>(), used: new Map<string, string>(),
    now: { ms: 40, access: 'publish', wording: false, release: true, next: () => String(++count), supported: () => true, priority: () => 'open' } as Omit<Now, 'proof'>,
    record: (message: Message) => recordOutcomes(message, { transact: (_, decide) => decide(w.ledger, { ...w.now, access: 'publish' }) }),
    /** One owner transaction. A key opens and raises once, whoever found it. A report that counted for another proof does nothing. */
    save(key: string, raise: boolean, signal: Signal | 'checkEarned', report?: string) {
      if (report && (w.used.get(report) ?? key) !== key) return
      if (report) w.used.set(report, key)
      if (!w.reopened.has(key)) w.reopened.set(key, structuredClone(signal))
      if (raise) w.raised.add(key)
    },
    /** The person who decides reads the proof of now. */
    compared() { const { ref, generation, at, observedMs } = w.proof as Proof; return { ref, generation, at, observedMs } },
    /** Tickets looks at the proven place again and finds the check failed. */
    regress() {
      const earned = w.proof as ReturnType<typeof earn>, state = checkEarned(earned, promise(w.step), [look(w.step, earned.at + 1, 39, false)])
      assert.ok(state.state === 'regressed')
      w.save(state.key, true, 'checkEarned')
      return state.key
    },
    find(judged: Partial<Judgement & { kind: 'same fault' }> | Judgement = {}, original: object = {}) {
      const store: RepeatStore = { transact(_, decide) {
        const answer = decide(w.ledger, { ...w.now, proof: asked => same(asked, { outcome: 'O1', version: 1, workKey: 'door-opens' }) ? w.proof : null })
        const found = answer as ReturnType<typeof findRepeat>
        if (found.kind === 'repeat') w.save(found.signal.key, found.raise, found.signal, found.signal.report.ref)
        if (w.lose) throw Error('lost reply')
        return answer
      } }
      return findRepeat({ project, original: { project, ref: 'O1', version: 1, workKey: 'door-opens', ...original },
        judged: { kind: 'same fault', report: { project, ref: 'O2', version: 1 }, missed: phone, proof: start, ...judged } as Judgement }, store)
    },
    why() { const found = w.find(); return found.kind === 'held' ? found.why : found.kind },
    effects: () => [w.reopened.size, w.raised.size],
  }
  assert.equal(w.record(first).kind, 'saved')
  const { ledger, now } = w, start = w.compared()
  assert.equal(releaseOutcome({ project, ref: 'O1', version: 1, by: 'ann', summary: 'Door opens', check: 'See: Door opens', steps: [{ workKey: 'door-opens', needs: ['door-opens'] }] }, { transact: (_, decide) => decide(ledger, now) }).kind, 'released')
  Object.assign(ledger.outcomes.get('O1')!.versions[0].steps[0], { ticket: 'T1', how: 'new' })
  for (const report of reports) assert.equal(w.record(report).kind, 'saved')
  return w
}

test('a fix that passed on a desktop and fails on a phone gives one signal with both reports, the old check and the missed place', () => {
  const w = world(), before = structuredClone(w.ledger), found = w.find()
  assert.deepEqual(found, { kind: 'repeat', raise: true, signal: {
    key: JSON.stringify(['regression', JSON.stringify(['game', 'T1', '1', 'O1', 1, 'door-opens']), 7, 20]), project: 'game',
    original: { ref: 'O1', version: 1, workKey: 'door-opens', ticket: 'T1', generation: '1' }, report: { ref: 'O2', version: 1 },
    passed: { at: 7, observedMs: 20, target: 'prod', cohort: 'desktop' }, missed: phone } })
  assert.deepEqual([w.effects(), w.ledger], [[1, 1], before])
  // Both reports stay, in the words of the people. The signal has none of them.
  const all = readOutcomes(project, { transact: (_, decide) => decide(w.ledger, { ...w.now, wording: true }) })
  assert.deepEqual(all.kind === 'outcomes' && all.outcomes.map(({ original }) => original![0].quote), [first.text, second.text])
  // Not even the agreed check and its receipt, which can be private too. Tickets finds them by the key.
  assert.doesNotMatch(JSON.stringify(found), /Tim|Mia|kim|chat|stuck/)
})

test('a login that may not read the words gets the signal without touching them', () => {
  const w = world(), touched: string[] = []
  for (const { versions } of w.ledger.outcomes.values()) for (const version of versions) for (const name of ['quote', 'by', 'link'] as const)
    Object.defineProperty(version, name, { enumerable: true, get() { touched.push(name); return 'private' } })
  for (const kept of w.ledger.messages.values()) Object.defineProperty(kept, 'revisions', { get() { touched.push('message') } })
  assert.equal(w.find().kind, 'repeat')
  assert.deepEqual(touched, [])
  // An unreleased original shows no work keys to this login, and says so.
  delete w.ledger.outcomes.get('O1')!.versions[0].released
  assert.deepEqual([w.find(), touched], [{ kind: 'held', why: 'not released' }, []])
})

test('Tickets and Intake find one proof under one key, in either order', () => {
  for (const ticketsFirst of [true, false]) {
    const w = world(), key = ticketsFirst ? w.regress() : undefined, found = w.find()
    assert.ok(found.kind === 'repeat')
    assert.equal(found.signal.key, key ?? w.regress())
    assert.deepEqual([w.effects(), w.reopened.get(found.signal.key)], [[1, 1], ticketsFirst ? 'checkEarned' : found.signal])
  }
})

test('a proof that is saved late cannot use a report again after a lost reply', () => {
  const w = world(), compared = w.compared()
  w.lose = true
  assert.throws(() => w.find(), /lost reply/)
  w.lose = false
  // It was observed at 25, so the report of 30 is later than both proofs.
  w.proof = earn(w.step, 8, 25)
  assert.deepEqual([w.find({ proof: compared }), w.effects()], [{ kind: 'held', why: 'proof changed' }, [1, 1]])
  // Even a new decision about the late proof does not let the same report count twice.
  assert.equal(w.find({ proof: w.compared() }).kind, 'repeat')
  assert.deepEqual([w.effects(), [...w.used.keys()]], [[1, 1], ['O2']])
  for (const change of [{ at: 9 }, { observedMs: 26 }, { generation: '2' }, { ref: 'T2' }]) assert.deepEqual(w.find({ proof: { ...w.compared(), ...change } }), { kind: 'held', why: 'proof changed' })
  for (const proof of [undefined, null]) assert.deepEqual(w.find({ proof } as never), { kind: 'held', why: 'proof changed' })
})

test('a request that changes while the owners answer still decides what was asked', () => {
  const w = world(), expected = world().find(), missed = { ...phone }, report = { project, ref: 'O2', version: 1 }, original = { project, ref: 'O1', version: 1, workKey: 'door-opens' }
  const judged = { kind: 'same fault' as const, report, missed, proof: w.compared() }, request = { project, original, judged }
  const change = <T,>(answer: T) => () => { Object.assign(missed, { cohort: 'watch' }); Object.assign(report, { ref: 'O9' }); Object.assign(original, { ref: 'O8', workKey: 'x' }); Object.assign(judged.proof, { at: 99 }); request.project = 'other'; return answer }
  for (const name of ['proof', 'supported', 'priority'] as const) {
    Object.assign(missed, phone); Object.assign(report, { ref: 'O2' }); Object.assign(original, { ref: 'O1', workKey: 'door-opens' }); Object.assign(judged.proof, w.compared()); request.project = project
    const now = { ...w.now, proof: () => w.proof, supported: () => true, priority: () => 'open' as const, [name]: change({ proof: w.proof, supported: true, priority: 'open' }[name]) }
    assert.deepEqual(findRepeat(request, { transact: (_, decide) => decide(w.ledger, now as Now) }), expected, name)
  }
  // The host can also change it before the lock is free.
  Object.assign(missed, phone); Object.assign(report, { ref: 'O2' }); Object.assign(original, { ref: 'O1', workKey: 'door-opens' }); Object.assign(judged.proof, w.compared()); request.project = project
  assert.deepEqual(findRepeat(request, { transact(_, decide) { change(0)(); return decide(w.ledger, { ...w.now, proof: () => w.proof }) } }), expected)
})

test('a replay, another reader, a lost reply and a second report raise nothing twice. A new proof can', () => {
  const w = world([second, third])
  w.lose = true
  assert.throws(() => w.find(), /lost reply/)
  w.lose = false
  // The same message again is no new report, and every reader gets the same signal.
  assert.equal(w.record(second).kind, 'already saved')
  const found = w.find()
  for (const wording of [true, false]) { w.now.wording = wording; assert.deepEqual(w.find(), found) }
  const other = w.find({ report: { project, ref: 'O3', version: 1 } })
  assert.ok(found.kind === 'repeat' && other.kind === 'repeat')
  assert.deepEqual([other.signal.key === found.signal.key, other.signal.report.ref, w.effects()], [true, 'O3', [1, 1]])
  assert.deepEqual([...w.reopened.values()], [found.signal])
  // The repair passes at 50. The old reports are answered by it, and a later one is a new repeat.
  w.proof = earn(w.step, 9, 50)
  w.now.ms = 70
  assert.equal(w.why(), 'proof changed')
  assert.deepEqual(w.find({ proof: w.compared() }), { kind: 'held', why: 'report before proof' })
  w.record({ ...third, source: 'chat-4', atMs: 60 })
  assert.equal(w.find({ report: { project, ref: 'O4', version: 1 }, proof: w.compared() }).kind, 'repeat')
  assert.deepEqual(w.effects(), [2, 2])
})

test('a reminder gets the present status, and a new ask or an unclear match changes nothing', () => {
  const w = world()
  const status = w.find({ kind: 'reminder' })
  assert.ok(status.kind === 'status')
  assert.deepEqual([status.outcome.ref, status.outcome.steps[0].ticket, 'original' in status.outcome], ['O1', 'T1', false])
  w.now.access = 'history'
  assert.equal(w.find({ kind: 'reminder' }).kind, 'status')
  w.now.access = 'publish'
  assert.deepEqual(w.find({ kind: 'new ask' }), { kind: 'new ask' })
  for (const kind of ['unsure', 'similar', undefined]) assert.deepEqual(w.find({ kind } as never), { kind: 'held', why: 'not confirmed' })
  assert.deepEqual(w.effects(), [0, 0])
})

test('a hold or an explicit order keeps the rank, also if it is not known. The outcome is still open again', () => {
  for (const why of ['held', 'ordered', 'unknown'] as const) {
    const w = world()
    w.now.priority = () => why
    const kept = w.find()
    assert.deepEqual([kept.kind === 'repeat' && kept.raise, 'why' in kept && kept.why, w.effects()], [false, why, [1, 0]])
    // Once it is free, the same signal raises it once.
    w.now.priority = asked => { assert.deepEqual(asked, { ref: 'T1', generation: '1' }); return 'open' }
    w.find()
    w.find()
    assert.deepEqual(w.effects(), [1, 1])
  }
  const odd = world()
  odd.now.priority = () => 'free' as never
  const kept = odd.find()
  assert.deepEqual([kept.kind, 'why' in kept && kept.why, odd.effects()], ['repeat', 'unknown', [1, 0]])
  // Another target is another place, also for the same people.
  assert.equal(world().find({ missed: { ...desktop, target: 'staging' } }).kind, 'repeat')
})

test('stale, foreign, contradictory or incomplete evidence is held with its reason', () => {
  type World = ReturnType<typeof world>
  const correct = (source: string, of: string, version = 1) => (w: World) => { assert.equal(w.record(say(source, 32, ask('Now blue.', 'Blue', 'blue', { of: { ref: of, version } }))).kind, 'saved') }
  const proof = (change: object) => (w: World) => { w.proof = { ...w.proof as object, ...change } as never }
  const end = (change: object) => (w: World) => { const { end } = w.proof as ReturnType<typeof earn>; w.proof = { ...w.proof as object, end: { ...end, ...change } } as never }
  const cases: [string, (w: World) => unknown][] = [
    ['original changed', correct('chat-9', 'O1')],
    ['report changed', correct('chat-9', 'O2')],
    ['original changed', w => w.record({ ...say('chat-9', 32, { part: 'p', quote: 'Forget the door.', kind: 'withdrawal', of: { ref: 'O1', version: 1 } }) })],
    ['report changed', w => w.record({ ...say('chat-9', 32, { part: 'p', quote: 'Forget the phone.', kind: 'withdrawal', of: { ref: 'O2', version: 1 } }) })],
    ['not released', w => { delete w.ledger.outcomes.get('O1')!.versions[0].released }],
    ['not settled', w => { w.ledger.outcomes.get('O1')!.versions[0].steps[0].why = 'tickets disagree' }],
    ...['O1', 'O2'].map((of): [string, (w: World) => unknown] => ['in conflict', w => { w.record({ ...third, pieces: [ask(third.text, 'Door stays shut', 'door-shut', { steps: [{ workKey: 'door-shut', needs: ['shut'], conflicts: [{ of, workKey: of === 'O1' ? 'door-opens' : 'door-opens-phone' }] }] })] }) }]),
    ['in conflict', w => { w.ledger.outcomes.get('O2')!.versions[0].steps[0].conflicts = [{ ref: 'O1', workKey: 'door-opens' }] }],
    ['no proof', w => { w.proof = null }], ['proof unknown', w => { w.proof = 'unknown' }], ['proof unknown', w => { w.proof = undefined as never }],
    ...[{ scope: 'other' }, { ref: 'T2' }, { outcome: 'O2' }, { version: 2 }, { workKey: 'blue' }, { generation: ' ' }, { receipt: '' }, { at: -1 }, { at: 1.5 }, { observedMs: NaN }, { observedMs: -1 }, { observedMs: 41 }, { end: undefined }]
      .map((change): [string, (w: World) => unknown] => ['proof does not match', proof(change)]),
    ...[{ kind: 'landing' }, { check: ' ' }, { target: '' }, { cohort: undefined }, { branch: ' ' }, { branch: undefined }].map((change): [string, (w: World) => unknown] => ['proof does not match', end(change)]),
    ['report before proof', w => { w.ledger.outcomes.get('O2')!.versions[0].atMs = 20 }],
    ['report before proof', w => { w.ledger.outcomes.get('O2')!.versions[0].atMs = 41 }],
    ['place not supported', w => { w.now.supported = () => false }], ['support unknown', w => { w.now.supported = () => null }], ['support unknown', w => { w.now.supported = () => 'yes' as never }],
  ]
  for (const [why, change] of cases) {
    const w = world()
    change(w)
    assert.deepEqual([w.why(), w.effects()], [why, [0, 0]], why + change)
  }
  // An old report with a later edit can still be about the fault that was fixed.
  const edited = world([{ ...second, atMs: 19 }]), text = second.text + ' Really.'
  assert.equal(edited.record({ ...second, revision: 2, text, pieces: [ask(text, 'Door opens on a phone', 'door-opens-phone')] }).kind, 'saved')
  assert.deepEqual(edited.find({ report: { project, ref: 'O2', version: 2 } }), { kind: 'held', why: 'report before proof' })
  const w = world()
  // Both projects have an O1 and an O2. A number from elsewhere never points at a record here.
  for (const answer of [w.find({ report: { project: 'other', ref: 'O2', version: 1 } }), w.find({}, { project: 'other' }), w.find({ kind: 'reminder' }, { project: 'other' })])
    assert.deepEqual(answer, { kind: 'held', why: 'other project' })
  assert.deepEqual(w.find({ report: { project, ref: 'O1', version: 1 } }), { kind: 'held', why: 'same report' })
  assert.deepEqual(w.find({ missed: { ...desktop } }), { kind: 'held', why: 'same place' })
  for (const missed of [{ ...phone, target: ' ' }, { target: 'prod' }, null]) assert.deepEqual(w.find({ missed } as never), { kind: 'held', why: 'support unknown' })
  assert.deepEqual([w.find({}, { workKey: 'blue' }), w.find({}, { ref: 'O7' }), w.find({ report: { project, ref: 'O7', version: 1 } })].map(answer => answer.kind === 'held' && answer.why), ['original changed', 'original changed', 'report changed'])
  assert.deepEqual(w.effects(), [0, 0])
})

test('access counts at the decision, also for a signal that was already given', () => {
  const w = world(), found = w.find()
  for (const [access, kind] of [['history', 'denied'], ['denied', 'denied'], ['unknown', 'unavailable']] as const) {
    w.now.access = access
    assert.deepEqual(w.find(), { kind })
    if (access !== 'history') assert.deepEqual([w.find({ kind: 'reminder' }), w.find({ kind: 'new ask' })], [{ kind }, { kind }])
  }
  w.now.access = 'publish'
  assert.deepEqual([w.find(), w.effects()], [found, [1, 1]])
})

// Every combination of the facts, against a table that was written from the promise and not from the code.
const domain = { judged: ['same fault', 'reminder', 'new ask', 'unsure'], access: ['publish', 'history', 'denied'], projects: ['one', 'two'], version: ['current', 'old'],
  proof: ['earned', 'none', 'unknown'], compared: ['this proof', 'an older one'], said: ['after', 'before'], place: ['supported', 'unsupported', 'unknown', 'proven'], rank: ['open', 'held', 'ordered', 'unknown'] } as const
type Case = { [name in keyof typeof domain]: typeof domain[name][number] }
type Wrong = 'words are enough' | 'a reminder is a failure' | 'an old report counts' | 'a hold can be passed'
function every(): Case[] {
  return Object.entries(domain).reduce<object[]>((rows, [name, values]) => rows.flatMap(row => values.map(value => ({ ...row, [name]: value }))), [{}]) as Case[]
}
function expected({ judged, access, projects, version, proof, compared, said, place, rank }: Case) {
  if (access === 'denied') return 'nothing'
  if (projects === 'one' && judged === 'reminder') return 'status'
  const repeat = judged === 'same fault' && access === 'publish' && projects === 'one' && version === 'current' && proof === 'earned' && compared === 'this proof' && said === 'after' && place === 'supported'
  return !repeat ? 'nothing' : rank === 'open' ? 'reopen and raise' : 'reopen'
}
function compare(wrong?: Wrong) {
  const seen: Record<string, number> = {}
  for (const row of every()) {
    const w = world(), judged = wrong === 'words are enough' && row.judged === 'unsure' || wrong === 'a reminder is a failure' && row.judged === 'reminder' ? 'same fault' : row.judged
    w.now.access = row.access
    if (row.proof !== 'earned') w.proof = row.proof === 'none' ? null : 'unknown'
    if (row.said === 'before' && wrong !== 'an old report counts') w.ledger.outcomes.get('O2')!.versions[0].atMs = 19
    w.now.supported = () => row.place === 'unknown' ? null : row.place !== 'unsupported'
    w.now.priority = () => wrong === 'a hold can be passed' ? 'open' : row.rank
    const found = w.find({ kind: judged, missed: row.place === 'proven' ? desktop : phone, ...(row.compared !== 'this proof' && { proof: { ref: 'T1', generation: '1', at: 6, observedMs: 10 } }) } as never, { project: row.projects === 'one' ? project : 'other', version: row.version === 'current' ? 1 : 2 })
    const actual = found.kind === 'status' ? 'status' : ['nothing', 'reopen', 'reopen and raise'][w.reopened.size + w.raised.size]
    assert.equal(actual, expected(row), JSON.stringify(row))
    seen[actual] = (seen[actual] ?? 0) + 1
  }
  return seen
}

test('all 9,216 combinations agree with the written promise, and four wrong hosts do not', () => {
  // By hand: 1 full match for each rank. A reminder: 2 accesses × 1 project × 2 versions × 3 × 2 × 2 × 4 × 4.
  assert.deepEqual(compare(), { 'reopen and raise': 1, reopen: 3, status: 768, nothing: 8444 })
  for (const [wrong, row] of Object.entries({ 'words are enough': /"unsure"/, 'a reminder is a failure': /"reminder"/, 'an old report counts': /"before"/, 'a hold can be passed': /"held"/ }))
    assert.throws(() => compare(wrong as Wrong), row, wrong)
})
