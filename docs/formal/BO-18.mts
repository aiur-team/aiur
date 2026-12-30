import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-18.md, integration/HANDOFFS.md, integration/reviews/14-26.md (V1-18-A to C),
// components/group-triggers/plan.ts, windows.ts and audit.ts.
// Domain of the run: one cleanup rule that is on, watching or off, targets T and U, a timer and an event for T and a timer for U (its starts are never lost), two weekly windows,
// two revisions of the work, a hold on T that comes and goes at any moment, a source that cannot be read, starts that are late or lost, an owner who settles a lost start, every order.
// Domain of the plan: every changed or missing part of a signal, and every hour of three weeks. Domain of the evidence: up to three rows in every order.
// Domain of the check: two windows with a deadline, one runner that can stop, lose its right or be late, a good, changed or bad read, a second run at any time, looks at one window or an empty page by the runner and by an independent login, a publisher that repeats, every order.
export const contract = {
  owner: 'BO-18',
  scope: 'Wakeups from timers and events about the same work, from the first signal to one start on each target.',
  assumptions: [
    'The target decides one signal at a time and saves its reservation before it sends a start.',
    'The target checks the rule, every hold, the window and the revision again at the moment of the start.',
    'A refused start is proof that nothing ran. A start that disappeared is no proof. An owner settles it only with proof, and then it can no longer arrive.',
    'The clock of the target gives the current window in UTC.',
    'The host saves the promise of a check and its runs in one journal, and knows which login goes on when the coordinator and the runner stop.',
  ],
  invariants: [
    'Signals of the same project, target, subject, revision and window name one operation. Each signal keeps its own identity.',
    'A target never has two unresolved starts, also not from two windows. Another target is not delayed by it.',
    'Work starts only while the rule is on and nothing holds it, in its own window, for the current revision, and once for each revision that ran.',
    'Many missed windows give at most one start, for the newest window.',
    'A source that cannot be read is a gap. It is never the same as no change.',
    'A hold, a watching rule or a refused start does not use up the work. After a refusal it becomes due in the next window.',
    'A record that the trigger wrote itself is no new work.',
    'A promised check without a complete run by its deadline stays missed or bad, whatever comes later. It is reported once.',
    'A check is clean only with a complete run in time and an independent login that got this window after the deadline. A run answers for its own window only.',
    'A late settlement closes the same operation. It creates no other one, and work that ran stays used up.',
  ],
  progress: 'If the rule is on, the source can be read and the last start on the target is settled, a new revision starts in the next window after the last run.',
  exclusions: [
    'How the owner proves what happened to a start that disappeared. Until then the target stays blocked and only lookups are allowed.',
    'How the target proves its state and how leases end (BO-03), and retries of a failed step (BO-19).',
    'Who starts the runner and the independent look of a check, and who notices that nobody looks.',
    'Calendar rules other than UTC hours, days and weeks. A real timer that wakes a sleeping host needs a live check.',
  ],
  tickets: {
    'V1-18-A': 'plan: a timer on Monday 00:01 and an event in the same week give two occurrences and one operation. Another project gives another operation.',
    'V1-18-B': 'evidence and step signal: missed windows without change start nothing, a change gives one start, a missing source is a gap, a hold keeps the work due. shown and tell: a missed check stays, and is reported once.',
    'V1-18-C': 'step: one event twice, a timer and a restart give one start. Window 2 starts nothing on T while window 1 is unresolved. U can start.',
  },
} as const

const hour = 3_600_000, lengths = { hourly: hour, daily: 24 * hour, weekly: 168 * hour }
export type Period = keyof typeof lengths
// Time zero was a Thursday, and a week begins on Monday.
export function windowStart(period: Period, at: number) {
  const first = period === 'weekly' ? 96 * hour : 0
  return first + Math.floor((at - first) / lengths[period]) * lengths[period]
}

const work = ['project', 'target', 'subject', 'revision'] as const, source = ['rule', 'origin', 'signal'] as const
export type Signal = Partial<Record<typeof work[number] | typeof source[number], string>> & { period: Period, window: number, at: number, listens?: string, topic?: string, enabled?: boolean }
export function plan(s: Signal) {
  if (s.enabled !== true || s.listens !== s.topic) return 'ignored'
  if ([...work, ...source].some(part => !s[part]?.trim())) return 'missing identity'
  if (!Number.isSafeInteger(s.at) || windowStart(s.period, s.window) !== s.window || s.at < s.window) return 'invalid window'
  if (s.at >= s.window + lengths[s.period]) return 'stale'
  // The lock on the target leaves the window out. Two windows meet at the same lock.
  return { operation: JSON.stringify([...work.map(part => s[part]), s.period, s.window]), occurrence: JSON.stringify([s.project, ...source.map(part => s[part])]),
    exclusive: JSON.stringify([s.project, s.target]) }
}

export type Row = { id: string, digest: string, by: string }
// One text for the same evidence, whatever the row order. null is a source that could not be read.
export function evidence(rows: readonly Row[] | null, own: string) {
  if (!rows || rows.some(row => !row.id || !row.digest || !row.by || rows.some(other => other.id === row.id && other.digest !== row.digest))) return { gap: true }
  return JSON.stringify([...new Set(rows.filter(row => row.by !== own).map(row => JSON.stringify([row.id, row.digest])))].sort())
}

type Turn = 1 | 2
type Job = { window: Turn, revision: Turn, at: 'travelling' | 'gone' | 'running' | 'done' | 'refused', settled: boolean }
type Target = 'T' | 'U'
export type State = { window: Turn, revision: Turn, rule: 'on' | 'watching' | 'off', hold: boolean, jobs: Record<Target, readonly Job[]> }
// Who sent a signal is reported, but it never changes the decision.
export type Action =
  | { do: 'signal', by: 'timer' | 'event', target: Target, window: Turn, unreadable?: boolean }
  | { do: 'next window' | 'change' | 'hold' } | { do: 'settle', target: Target, ran: boolean } | { do: 'rule', to: 'on' | 'watching' | 'off' }
  | { do: 'arrive' | 'lose' | 'finish' | 'look', target: Target }
export type Weaker = 'the lock holds for one window' | 'the lock holds every target' | 'silence means free' | 'each signal acts alone' | 'permission is checked once' |
  'a late start is fine' | 'an old revision may start' | 'every missed window acts' | 'an unread source is no change' | 'a hold uses up the work' |
  'a hold is checked once' | 'a settlement is only a note' | 'a refusal uses up the work' | 'own records are new work' | 'watching acts'
export const start: State = { window: 1, revision: 1, rule: 'watching', hold: false, jobs: { T: [], U: [] } }

export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  switch (a.do) {
    case 'next window': return s.window === 1 ? to('done', { window: 2 }) : undefined
    case 'change': return s.revision === 1 ? to('done', { revision: 2 }) : undefined
    // Set or released. It belongs to T only.
    case 'hold': return to('done', { hold: !s.hold })
    case 'rule': return a.to === s.rule ? undefined : to('done', { rule: a.to })
  }
  const held = s.hold && a.target === 'T'
  const jobs = s.jobs[a.target], last = jobs.at(-1)
  const save = (answer: string, list: readonly Job[]) => to(answer, { jobs: { ...s.jobs, [a.target]: list } })
  const move = (answer: string, change: Partial<Job>) => save(answer, [...jobs.slice(0, -1), { ...last!, ...change }])
  switch (a.do) {
    case 'signal': {
      if (a.window > s.window) return
      if (s.rule === 'off') return to('ignored')
      if (a.window < s.window && weaker !== 'every missed window acts') return to('stale')
      if (a.unreadable) return to(weaker === 'an unread source is no change' ? 'unchanged' : 'gap')
      const known = weaker === 'each signal acts alone' ? [] : jobs
      if (known.some(job => job.window === a.window && job.revision === s.revision)) return to('already reserved')
      const open = (list: readonly Job[]) => list.some(job => !job.settled && (job.window === a.window || weaker !== 'the lock holds for one window') &&
        (job.at !== 'gone' || weaker !== 'silence means free'))
      if (open(known) || (weaker === 'the lock holds every target' && open(s.jobs.T))) return to('unresolved')
      // Only work that ran is used up. A proven refusal is not.
      const ran = known.filter(job => job.at !== 'refused' || weaker === 'a refusal uses up the work')
      if (weaker !== 'own records are new work' && ran.some(job => job.revision === s.revision)) return to('unchanged')
      if (ran.some(job => job.window === a.window)) return to('next window')
      const job: Job = { window: a.window, revision: s.revision, at: 'travelling', settled: false }
      if (held) return weaker === 'a hold uses up the work' ? save('held', [...jobs, { ...job, at: 'done', settled: true }]) : to('held')
      if (s.rule === 'watching' && weaker !== 'watching acts') return to('would start')
      return save('reserved', [...jobs, job])
    }
    case 'arrive': {
      if (last?.at !== 'travelling') return
      const allowed = (s.rule === 'on' || weaker === 'permission is checked once' || weaker === 'watching acts') &&
        (!held || weaker === 'a hold is checked once') && (last.window === s.window || weaker === 'a late start is fine') && (last.revision === s.revision || weaker === 'an old revision may start')
      return move(allowed ? 'started' : 'refused', { at: allowed ? 'running' : 'refused' })
    }
    case 'lose': return last?.at === 'travelling' ? move('silence', { at: 'gone' }) : undefined
    case 'finish': return last?.at === 'running' ? move('done', { at: 'done' }) : undefined
    // The owner of T proves what became of the lost start. It stays the same operation.
    case 'settle':
      if (last?.at !== 'gone' || last.settled) return
      return move('settled', { at: a.ran && weaker !== 'a settlement is only a note' ? 'done' : 'refused', settled: true })
    case 'look':
      if (!last || last.settled) return
      if (last.at === 'done' || last.at === 'refused') return move('settled', { settled: true })
      return to(last.at === 'running' ? 'running' : 'uncertain')
  }
}

const signals = ([1, 2] as const).flatMap((window): Action[] => [{ do: 'signal', by: 'timer', target: 'T', window }, { do: 'signal', by: 'event', target: 'T', window },
  { do: 'signal', by: 'timer', target: 'U', window }, { do: 'signal', by: 'timer', target: 'T', window, unreadable: true }])
const actions: Action[] = [...signals, { do: 'next window' }, { do: 'change' }, { do: 'hold' }, { do: 'settle', target: 'T', ran: true }, { do: 'settle', target: 'T', ran: false }, ...(['on', 'watching', 'off'] as const).map(to => ({ do: 'rule' as const, to })),
  ...(['T', 'U'] as const).flatMap(target => (['arrive', 'lose', 'finish', 'look'] as const).filter(name => target === 'T' || name !== 'lose').map(name => ({ do: name, target })))]

// Written from the promises, on what was sent and what really ran. It never calls step.
function broken(before: State, a: Action, after: State, answer: string) {
  for (const target of ['T', 'U'] as const) {
    const old = before.jobs[target], now = after.jobs[target], added = now.slice(old.length)
    // A start that is gone may still have run. Nobody proved the opposite.
    if (now.filter(job => ['travelling', 'gone', 'running'].includes(job.at)).length > 1) return 'two starts on one target'
    if (added.some(job => job.at === 'travelling') && before.rule !== 'on') return 'reserved without permission'
    if (added.some(job => job.at === 'travelling') && target === 'T' && before.hold) return 'reserved under a hold'
    if (added.some(job => job.window !== before.window)) return 'old window acted'
    const ran = now.filter(job => job.at === 'running' || job.at === 'done')
    if (new Set(ran.map(job => job.revision)).size < ran.length) return 'same work ran twice'
    const begun = now.find((job, i) => job.at === 'running' && old[i]?.at !== 'running')
    if (begun && before.rule !== 'on') return 'started without permission'
    if (begun && target === 'T' && before.hold) return 'started under a hold'
    if (begun && begun.window !== before.window) return 'started too late'
    if (begun && begun.revision !== before.revision) return 'started old work'
  }
  if (a.do === 'settle') {
    const old = before.jobs[a.target], now = after.jobs[a.target], [was, is] = [old.at(-1)!, now.at(-1)!]
    if (now.length !== old.length || is.window !== was.window || is.revision !== was.revision) return 'settlement made another operation'
    if ((is.at === 'done') !== a.ran) return 'settlement forgot that work ran'
  }
  if (a.do !== 'signal') return
  const mine = before.jobs[a.target]
  if (a.unreadable && !['gap', 'stale', 'ignored'].includes(answer)) return 'gap hidden'
  if (answer === 'unresolved' && !mine.some(job => !job.settled)) return 'other target delayed'
  if (answer === 'held' && after !== before && after.jobs[a.target].length > mine.length) return 'work forgotten'
  if (answer === 'unchanged' && !mine.some(job => job.revision === before.revision && job.at !== 'refused')) return 'work forgotten'
}

function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { reached: queue, steps, answers, found }
    if (!fault && !seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { reached: queue, steps, answers, found }
}

function run(path: Action[], weaker?: Weaker, from = start) {
  let state = from
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers, last: answers.at(-1) }
}
const on: Action = { do: 'rule', to: 'on' }, off: Action = { do: 'rule', to: 'off' }, hold: Action = { do: 'hold' }, next: Action = { do: 'next window' }, change: Action = { do: 'change' }
const timer = (window: Turn, target: Target = 'T'): Action => ({ do: 'signal', by: 'timer', target, window }), event = (window: Turn): Action => ({ do: 'signal', by: 'event', target: 'T', window })
const arrive: Action = { do: 'arrive', target: 'T' }, finish: Action = { do: 'finish', target: 'T' }, look: Action = { do: 'look', target: 'T' }

test('BO-18 allowed: an event twice, a timer and a coordinator give one start after the rule is on', () => {
  const { answers, state } = run([event(1), on, event(1), event(1), timer(1), arrive, timer(1), finish, look, change, timer(1), next, timer(2), arrive])
  assert.deepEqual(answers, ['would start', 'done', 'reserved', 'already reserved', 'already reserved', 'started', 'already reserved',
    'done', 'settled', 'done', 'next window', 'done', 'reserved', 'started'])
  assert.equal(state.jobs.T.length, 2)
})

test('BO-18 refused: a rule that is off, a late signal, no change, an unread source and an ended permission', () => {
  assert.equal(run([off, event(1)]).last, 'ignored')
  assert.deepEqual(run([on, next, timer(1)]).last, 'stale')
  assert.equal(run([on, timer(1), arrive, finish, look, next, timer(2)]).last, 'unchanged')
  assert.equal(run([on, { do: 'signal', by: 'timer', target: 'T', window: 1, unreadable: true }]).last, 'gap')
  assert.deepEqual(run([on, timer(1), off, arrive]).state.jobs.T[0].at, 'refused')
})

test('BO-18 recovery: a lost reply blocks only its own target, and refused or held work becomes due again', () => {
  // The cleanup of window 1 runs, but nobody heard it. Window 2 fires on another host.
  const { answers } = run([on, timer(1), arrive, next, change, timer(2), timer(2, 'U'), look, finish, look, timer(2)])
  assert.deepEqual(answers.slice(5), ['unresolved', 'reserved', 'running', 'done', 'settled', 'reserved'])
  assert.deepEqual(run([on, timer(1), off, arrive, look, on, next, timer(2)]).last, 'reserved')
  assert.deepEqual(run([on, hold, event(1), hold, event(1)]).answers.slice(1), ['done', 'held', 'done', 'reserved'])
  // The hold came after the signal and before the start. Nothing runs, and the work is due in the next window.
  assert.deepEqual(run([on, event(1), hold, arrive, look, hold, next, timer(2), arrive]).answers.slice(2), ['done', 'refused', 'settled', 'done', 'done', 'reserved', 'started'])
  // Nobody can say what happened to this start, so T waits for its owner and U does not.
  const lost: Action[] = [on, timer(1), { do: 'lose', target: 'T' }, look, next, timer(2), timer(2, 'U')]
  assert.deepEqual(run(lost).answers.slice(3), ['uncertain', 'done', 'unresolved', 'reserved'])
  // The late settlement names the same operation. If it ran, only a new revision starts. If not, the work is due again.
  const ran = run([...lost, { do: 'settle', target: 'T', ran: true }, timer(2), change, timer(2)])
  assert.deepEqual([ran.answers.slice(7), ran.state.jobs.T[0]], [['settled', 'unchanged', 'done', 'reserved'], { window: 1, revision: 1, at: 'done', settled: true }])
  assert.deepEqual(run([...lost, { do: 'settle', target: 'T', ran: false }, timer(2)]).answers.slice(7), ['settled', 'reserved'])
  // After either settlement the lost start is closed: it cannot arrive, and a second receipt changes nothing.
  for (const proven of [true, false]) {
    const { state } = run([...lost, { do: 'settle', target: 'T', ran: proven }])
    for (const late of [arrive, { do: 'settle', target: 'T', ran: true }, { do: 'settle', target: 'T', ran: false }] as Action[]) assert.equal(step(state, late), undefined)
    assert.deepEqual([state.jobs.T.length, state.jobs.T[0].at], [1, proven ? 'done' : 'refused'])
  }
})

test('BO-18 bounded: every reachable state of two targets, two windows and two revisions', () => {
  const { reached, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([reached.length, steps], [34_518, 456_006])
  for (const outcome of ['reserved', 'already reserved', 'unresolved', 'unchanged', 'next window', 'held', 'would start', 'gap', 'stale', 'ignored'])
    assert.ok(answers.has('signal ' + outcome), outcome)
  for (const outcome of ['arrive started', 'arrive refused', 'look settled', 'look running', 'look uncertain', 'settle settled']) assert.ok(answers.has(outcome), outcome)
  // Progress: settled work and a revision that never ran lead to a start in this window, unless this window already had one.
  let begun = 0
  for (const state of reached) {
    const { T } = state.jobs
    if (state.rule !== 'on' || state.hold || T.some(job => !job.settled || job.window === state.window || (job.revision === state.revision && job.at === 'done'))) continue
    assert.deepEqual(run([timer(state.window), arrive], undefined, state).answers, ['reserved', 'started'])
    begun++
  }
  assert.equal(begun, 381)
})

test('BO-18 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'the lock holds for one window': 'two starts on one target', 'the lock holds every target': 'other target delayed', 'silence means free': 'two starts on one target',
    'each signal acts alone': 'two starts on one target', 'permission is checked once': 'started without permission', 'a late start is fine': 'started too late',
    'an old revision may start': 'started old work', 'every missed window acts': 'old window acted', 'an unread source is no change': 'gap hidden', 'a hold uses up the work': 'work forgotten',
    'a hold is checked once': 'started under a hold', 'a settlement is only a note': 'settlement forgot that work ran',
    'a refusal uses up the work': 'work forgotten', 'own records are new work': 'same work ran twice', 'watching acts': 'reserved without permission',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.has(fault), weaker)
  // The visible harm: two cleanups of T run at the same time.
  const { state } = run([on, timer(1), arrive, next, change, timer(2), arrive], 'the lock holds for one window')
  assert.deepEqual(state.jobs.T.map(({ at }) => at), ['running', 'running'])
})

const monday = Date.UTC(2026, 11, 14)
const base: Signal = { project: 'p', target: 'T', subject: 's', revision: 'r1', rule: 'A', origin: 'timer', signal: '1', period: 'weekly', window: monday, at: monday + 60_000, enabled: true }

test('BO-18 bounded: only the work and its window name the operation, and each signal keeps its own name', () => {
  const planned = (change: Partial<Signal> = {}) => {
    const result = plan({ ...base, ...change })
    assert.ok(typeof result !== 'string', String(result))
    return result
  }
  const first = planned(), webhook = planned({ rule: 'B', origin: 'webhook', signal: '9', listens: 'ready', topic: 'ready', at: monday + 50 * hour })
  assert.equal(webhook.operation, first.operation)
  assert.notEqual(webhook.occurrence, first.occurrence)
  for (const part of work) assert.notEqual(planned({ [part]: 'other' }).operation, first.operation, part)
  for (const part of source) assert.deepEqual([planned({ [part]: 'other' }).operation === first.operation, planned({ [part]: 'other' }).occurrence === first.occurrence], [true, false], part)
  for (const part of [...work, ...source]) for (const value of [undefined, '', ' ']) assert.equal(plan({ ...base, [part]: value }), 'missing identity')
  for (const change of [{ at: NaN }, { window: NaN }, { window: monday + 1 }, { at: monday - 1 }]) assert.equal(plan({ ...base, ...change }), 'invalid window')
  // A later window is another operation, but the lock on the target is the same.
  const later = planned({ window: monday + lengths.weekly, at: monday + lengths.weekly })
  assert.deepEqual([later.operation === first.operation, later.exclusive === first.exclusive], [false, true])
  assert.notEqual(planned({ period: 'daily' }).operation, first.operation)
  for (const change of [{ enabled: false }, { enabled: undefined }, { listens: 'ready' }, { topic: 'ready' }]) assert.equal(plan({ ...base, ...change }), 'ignored')
  const results: Record<string, number> = {}
  for (let h = -168; h < 336; h++) for (const period of ['hourly', 'daily', 'weekly'] as const) {
    const at = monday + h * hour, begin = windowStart(period, at), day = new Date(begin)
    assert.ok(begin <= at && at < begin + lengths[period])
    assert.ok(period === 'hourly' || (day.getUTCHours() === 0 && (period === 'daily' || day.getUTCDay() === 1)))
    const result = plan({ ...base, period, at }), name = typeof result === 'string' ? result : 'planned'
    results[name] = (results[name] ?? 0) + 1
    assert.equal(name === 'planned', h >= 0 && h < lengths[period] / hour)
  }
  assert.deepEqual(results, { 'invalid window': 504, planned: 193, stale: 815 })
})

test('BO-18 bounded: evidence ignores row order and own records, and never hides a gap', () => {
  const rows: Row[] = ['a', 'b'].flatMap(id => ['1', '2'].flatMap(digest => ['user', 'trigger'].map(by => ({ id, digest, by }))))
  let lists: Row[][] = [[]], gaps = 0
  const distinct = new Set<string>()
  for (let size = 0; size <= 3; size++) {
    for (const list of lists) {
      const result = evidence(list, 'trigger')
      assert.deepEqual(evidence([...list].reverse(), 'trigger'), result)
      // One item with two contents means that the source changed during the read.
      const torn = ['a', 'b'].some(id => new Set(list.filter(row => row.id === id).map(row => row.digest)).size > 1)
      assert.equal(typeof result !== 'string', torn)
      if (typeof result !== 'string') { gaps++; continue }
      distinct.add(result)
      assert.equal(evidence([...list, { id: 'audit', digest: 'x', by: 'trigger' }], 'trigger'), result)
      assert.notEqual(evidence([...list, { id: 'c', digest: 'x', by: 'user' }], 'trigger'), result)
    }
    lists = lists.flatMap(list => rows.map(row => [...list, row]))
  }
  for (const part of ['id', 'digest', 'by']) assert.deepEqual(evidence([{ ...rows[0], [part]: '' }], 'trigger'), { gap: true }, part)
  assert.deepEqual([gaps, distinct.size, evidence(null, 'trigger')], [304, 9, { gap: true }])
})

// A promised check. `inTime` and `allowed` are what was true at the save, and `closed` what was over at the look. The rule under test never reads them.
type Read = 'same' | 'changed' | 'bad'
type Kept = { read: Read, inTime: boolean, allowed: boolean }
/** The days that a login got after their deadline, and the days that the rule counts for it. */
type Look = { got: readonly Turn[], claimed: readonly Turn[] }
type Checked = { day: Turn, over: boolean, right: boolean, open: 0 | Turn, kept: readonly [readonly Kept[], readonly Kept[]], looks: { runner: Look, other: Look }, told: readonly Turn[], mixed: boolean }
type CheckAction = { do: 'start' | 'stop' | 'deadline' | 'next day' | 'right' | 'tell' | 'second run' } | { do: 'save', read: Read } | { do: 'look', by: 'runner' | 'other', page: 0 | Turn }
type WeakerCheck = 'a later run answers' | 'a bad read is clean' | 'a late run counts' | 'the right is checked once' | 'the runner watches itself' | 'an early look counts' | 'any page vouches for all' | 'any receipt answers' | 'each look tells again' | 'only the newest window'
const unseen: Look = { got: [], claimed: [] }
const promised: Checked = { day: 1, over: false, right: true, open: 0, kept: [[], []], looks: { runner: unseen, other: unseen }, told: [], mixed: false }
const closedDays = ({ day, over }: Checked) => ([1, 2] as const).filter(d => d < day || (d === day && over))

function shown(s: Checked, day: Turn, weaker?: WeakerCheck) {
  const own = s.kept[day - 1], good = own.findLast(({ read }) => read !== 'bad' || weaker === 'a bad read is clean')
  if (!good && weaker === 'a later run answers' && s.kept.slice(day).some(runs => runs.some(({ read }) => read !== 'bad'))) return 'clean'
  if (!good) return own.length ? 'bad' : 'missed'
  if (good.read === 'changed') return 'changed'
  return s.looks.other.claimed.includes(day) || (weaker === 'the runner watches itself' && s.looks.runner.claimed.includes(day)) ? 'clean' : 'unmonitored'
}

function act(s: Checked, a: CheckAction, weaker?: WeakerCheck): Checked | undefined {
  switch (a.do) {
    case 'start': return s.open || !s.right || s.over || s.kept[s.day - 1].some(({ read }) => read !== 'bad') ? undefined : { ...s, open: s.day }
    // The process is gone. Nobody hears about it.
    case 'stop': return s.open ? { ...s, open: 0 } : undefined
    case 'deadline': return s.over ? undefined : { ...s, over: true }
    case 'next day': return s.day === 1 && s.over ? { ...s, day: 2, over: false } : undefined
    case 'right': return { ...s, right: !s.right }
    case 'save': {
      if (!s.open || s.kept[s.open - 1].length > 1) return
      const inDay = (day: Turn) => s.kept[day - 1].some(({ read }) => read !== 'bad')
      // The answer has the receipt of today, although this run is for another day.
      if (weaker === 'any receipt answers' && s.right && s.open !== s.day && inDay(s.day)) return { ...s, open: 0, mixed: true }
      if (inDay(s.open)) return { ...s, open: 0 }
      const inTime = s.open === s.day && !s.over, kept: [readonly Kept[], readonly Kept[]] = [...s.kept]
      if ((!inTime && weaker !== 'a late run counts') || (!s.right && weaker !== 'the right is checked once')) return { ...s, open: 0 }
      kept[s.open - 1] = [...kept[s.open - 1], { read: a.read, inTime, allowed: s.right }]
      return { ...s, open: 0, kept }
    }
    // Another login runs the check of today in one step.
    case 'second run': return !s.right || s.over || s.kept[s.day - 1].length > 1 || s.kept[s.day - 1].some(({ read }) => read !== 'bad') ? undefined
      : { ...s, kept: s.kept.map((runs, i) => i === s.day - 1 ? [...runs, { read: 'same', inTime: true, allowed: true }] : runs) as [readonly Kept[], readonly Kept[]] }
    case 'look': {
      const closed = closedDays(s), page = closed.filter(day => day === a.page), add = (old: readonly Turn[], more: readonly Turn[]) => ([1, 2] as const).filter(day => old.includes(day) || more.includes(day))
      const claimed = weaker === 'any page vouches for all' ? closed : weaker === 'an early look counts' ? ([1, 2] as const).filter(day => day === a.page) : page, own = s.looks[a.by]
      return { ...s, looks: { ...s.looks, [a.by]: { got: add(own.got, page), claimed: add(own.claimed, claimed) } } }
    }
    case 'tell': {
      const over = closedDays(s), news = (weaker === 'only the newest window' ? over.slice(-1) : over).filter(day => ['missed', 'bad', 'changed'].includes(shown(s, day, weaker)))
      return { ...s, told: [...s.told, ...news.filter(day => weaker === 'each look tells again' || !s.told.includes(day))] }
    }
  }
}

/** Written from the promises, on what really happened. */
function wrongCheck(a: CheckAction, after: Checked, weaker?: WeakerCheck) {
  if (after.kept.flat().some(({ inTime }) => !inTime)) return 'late run saved'
  if (after.kept.flat().some(({ allowed }) => !allowed)) return 'saved without a right'
  if (after.mixed) return 'receipt of another day'
  if (new Set(after.told).size < after.told.length) return 'told twice'
  for (const day of closedDays(after)) {
    const answer = shown(after, day, weaker), lost = after.kept[day - 1].every(({ read }) => read === 'bad')
    if (lost && !['missed', 'bad'].includes(answer)) return 'lost check looks fine'
    if (answer === 'clean' && !after.looks.other.got.includes(day)) return 'clean without an independent look'
    if (lost && a.do === 'tell' && !after.told.includes(day)) return 'lost check not told'
  }
}

const checkActions: CheckAction[] = [...(['start', 'stop', 'deadline', 'next day', 'right', 'tell', 'second run'] as const).map(name => ({ do: name })), ...(['same', 'changed', 'bad'] as const).map(read => ({ do: 'save' as const, read })),
  ...([0, 1, 2] as const).flatMap(page => (['runner', 'other'] as const).map(by => ({ do: 'look' as const, by, page })))]
function exploreChecks(weaker?: WeakerCheck, stopAt?: string) {
  const seen = new Set([JSON.stringify(promised)]), queue = [promised], found = new Set<string>(), answers = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of checkActions) {
    const next = act(before, action, weaker)
    if (!next) continue
    steps++
    const fault = wrongCheck(action, next, weaker), key = JSON.stringify(next)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) break
    for (const day of closedDays(next)) answers.add(shown(next, day, weaker))
    if (!fault && !seen.has(key)) { seen.add(key); queue.push(next) }
  }
  return { found, steps, states: seen.size, answers }
}

test('BO-18 recovery: a missed check stays missed after a later good run and is told once', () => {
  const path: CheckAction[] = [{ do: 'start' }, { do: 'stop' }, { do: 'deadline' }, { do: 'tell' }, { do: 'next day' }, { do: 'start' }, { do: 'save', read: 'same' }, { do: 'deadline' }, { do: 'tell' }, { do: 'tell' }]
  const state = path.reduce<Checked>((s, a) => act(s, a)!, promised)
  assert.deepEqual([shown(state, 1), shown(state, 2), state.told], ['missed', 'unmonitored', [1]])
  assert.deepEqual([shown(act(state, { do: 'look', by: 'runner', page: 2 })!, 2), ...([0, 1, 2] as const).map(page => shown(act(state, { do: 'look', by: 'other', page })!, 2))], ['unmonitored', 'unmonitored', 'unmonitored', 'clean'])
})

test('BO-18 bounded: every order of two promised checks, their looks and reports', () => {
  const { found, steps, states, answers } = exploreChecks()
  assert.deepEqual([[...found], [...answers].sort()], [[], ['bad', 'changed', 'clean', 'missed', 'unmonitored']])
  assert.deepEqual([states, steps], [8_536, 81_363])
})

test('BO-18 negative control: each weaker check breaks its promise', () => {
  const expected: Record<WeakerCheck, string> = { 'a later run answers': 'lost check looks fine', 'a bad read is clean': 'lost check looks fine', 'a late run counts': 'late run saved', 'the right is checked once': 'saved without a right',
    'the runner watches itself': 'clean without an independent look', 'an early look counts': 'clean without an independent look', 'any page vouches for all': 'clean without an independent look', 'any receipt answers': 'receipt of another day', 'each look tells again': 'told twice', 'only the newest window': 'lost check not told' }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(exploreChecks(weaker as WeakerCheck, fault).found.has(fault), weaker)
})
