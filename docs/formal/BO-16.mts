import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-16.md, integration/FRESHNESS.md, integration/reviews/14-26.md (V1-16-A to D),
// components/event-journal/topics.ts, retained.ts and cursor.ts. Watch rules in launch/PROGRESS.md and integration/CLI-SURFACE.md (#10050).
// Domain of the run: topic build.ready of origins A and B, events 7, 8 and 9 (7 also with changed bytes), one live pulse, a journal that keeps two facts
// and numbers up to three, one replacement of that journal, one work view that connects, leaves, reads one or two facts and loses its saved position, every order.
// Domain of one page: every newest number up to four, every oldest kept number, one lost row, every cursor in three journals, three limits.
export const contract = {
  owner: 'BO-16',
  scope: 'Facts of one topic, from the journal to a work view, including the reasons for one shared watch.',
  assumptions: [
    'The journal saves a fact with its number in one step, and a reader sees one moment of it.',
    'Each journal of each project, origin and topic has its own unique generation name. A replacement gets a new one.',
    'The source can give its complete current state after a gap.',
    'The host serializes watch edits and rechecks claims, access and reported coverage at commit.',
    'Access is decided by the caller and checked again before any result, also a gap, is returned.',
  ],
  invariants: [
    'A listener hears a kept fact only after it was saved, and only for its own origin and topic.',
    'While a fact is kept, its event ID has one number. A repeat calls nobody and changed bytes conflict. Another origin is separate.',
    'A view that is told it is current shows every fact that was saved, each one once.',
    'A position of another generation, or one older than the kept facts, is a gap. It never continues quietly.',
    'A view without a position begins at the source too. It cannot know whether an earlier journal was replaced.',
    'A damaged page returns no fact and moves no position. A reader without access learns nothing.',
    'A live pulse has no number and no history. If nobody listened, it stays absent.',
    'An optional edit preserves mandatory reasons. An incomplete report cannot silently retire a reason.',
    'Handoff keeps only confirmed progress in the same authorized stream. Reading never acknowledges or wakes.',
  ],
  progress: 'After reauthorization and a complete binding, a missing watch position needs a source snapshot. For a retained view, reading until the end makes the view current without a wakeup. Each gap costs one fetch: two if the journal was replaced, or lost the next fact, while an earlier gap was still open, and never more.',
  exclusions: [
    'In the direct callback model a repeat after expiry may be saved as new. A guarded project publication has a separate recovery check.',
    'The direct append compares digests only. Guarded publication also compares references. The host must supply the correct first or lookup grant.',
    'A listener that fails, and order between two topics. Neither has a promise.',
    'How the host verifies a watch receipt, stores claims and serializes concurrent updates. BO-50 owns attention.',
    'What an event may start (BO-18), whether the source is right (BO-17), and SQLite itself (its own tests).',
  ],
  tickets: {
    'V1-16-A': 'step publish without keep: the one connected listener of A hears it, its number is null, B and a listener that left hear nothing.',
    'V1-16-B': 'step publish with keep: save first, then call. A repeat returns the first number, changed bytes conflict, a failed save calls nobody.',
    'V1-16-C': 'page: position 6 with oldest 9 is a gap at 9, position 8 with limit 1 gives only 9, and a replaced journal is always a gap.',
    'V1-16-D': 'step read, fetch and resume: a lost saved position replays facts and shows each once. A gap rebuilds from the source.',
  },
} as const

type Fact = { number: number, id: string, digest: 'x' | 'y' }
export type Journal = { generation: string, last: number, facts: readonly Fact[] }
export type Position = { generation: string, number: number }
export type Page = { is: 'denied' | 'corrupt' | 'live only' | 'invalid' } | { is: 'gap', generation: string, oldest: number }
  | { is: 'page', facts: readonly Fact[], through: Position, more: boolean }
export type Weaker = 'call before saving' | 'a failed save goes live' | 'a repeat calls again' | 'a repeat is saved again' | 'bytes are not compared' | 'one ID for all origins' |
  'the topic is enough' |
  'a pulse is numbered' | 'only the number counts' | 'expired facts are skipped' | 'a damaged row is skipped' | 'a gap needs no access' | 'show without comparing IDs' | 'resume at the newest' |
  'no position means a new topic' | 'count the rows only' | 'a fetch needs no access'
const keep = 2, lastNumber = 3

// The facts after a position. null starts at the first fact ever.
export function page(journal: Journal | undefined, after: Position | null, limit: number, access: boolean, weaker?: Weaker): Page {
  if (!access && weaker !== 'a gap needs no access') return { is: 'denied' }
  if (!Number.isSafeInteger(limit) || limit < 1 || (after && (!Number.isSafeInteger(after.number) || after.number < 0))) return { is: 'invalid' }
  if (!journal) return { is: 'live only' }
  const { generation, last, facts } = journal, from = after?.number ?? 0, oldest = Math.min(...facts.map(fact => fact.number))
  if (!facts.length || oldest < 1 || last < Math.max(...facts.map(fact => fact.number))) return { is: 'corrupt' }
  const other = after && after.generation !== generation && weaker !== 'only the number counts'
  if (other || from > last || (from + 1 < oldest && weaker !== 'expired facts are skipped')) return { is: 'gap', generation, oldest }
  if (!access) return { is: 'denied' }
  const through = Math.min(from + limit, last)
  const wanted = facts.filter(fact => fact.number > from && fact.number <= through).sort((a, b) => a.number - b.number)
  // Each position once, without a hole. Two copies of one row and a lost row have the right length too.
  const exact = weaker === 'count the rows only' ? wanted.length === through - from : wanted.length === through - from && wanted.every((fact, i) => fact.number === from + 1 + i)
  if (!exact && weaker !== 'a damaged row is skipped' && weaker !== 'expired facts are skipped') return { is: 'corrupt' }
  return { is: 'page', facts: wanted, through: { generation, number: through }, more: through < last }
}

export type State = {
  a: Journal, b: Journal
  // Everything that origin A ever saved. This is the truth at the source.
  saved: readonly string[]
  view: { here: boolean, shown: readonly string[], at: Position | null, gap: Position | null, fetched: boolean }
}
export type Action =
  | { do: 'publish', origin: 'A' | 'B', id: string, digest: 'x' | 'y', keep: boolean, fault?: 'not saved' | 'stopped before calls' }
  | { do: 'read', limit: number, access: boolean, fault?: 'damaged' | 'position lost' } | { do: 'fetch', access: boolean } | { do: 'connect' | 'leave' | 'resume' | 'replace' }
export type Answer = { is: string, number?: number | null, calls?: number }
const empty = (generation: string): Journal => ({ generation, last: 0, facts: [] })
export const start: State = { a: empty('A1'), b: empty('B1'), saved: [], view: { here: false, shown: [], at: null, gap: null, fetched: false } }

export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: Answer } | undefined {
  const to = (answer: Answer, change: Partial<State> = {}, view: Partial<State['view']> = {}) => ({ answer, state: { ...s, ...change, view: { ...s.view, ...view } } })
  const show = (ids: readonly string[]) => [...s.view.shown, ...ids.filter(id => !s.view.shown.includes(id) || weaker === 'show without comparing IDs')].sort()
  switch (a.do) {
    case 'connect': return s.view.here ? undefined : to({ is: 'done' }, {}, { here: true })
    case 'leave': return s.view.here ? to({ is: 'done' }, {}, { here: false }) : undefined
    // Another journal takes over. Its numbers overlap with the old ones.
    case 'replace': {
      if (s.a.generation === 'A2') return
      const facts = ['n1', 'n2'].map((id, i): Fact => ({ number: i + 1, id, digest: 'x' }))
      return to({ is: 'done' }, { a: { generation: 'A2', last: 2, facts }, saved: [...s.saved, 'n1', 'n2'] })
    }
    case 'fetch':
      if (!s.view.gap || s.view.fetched) return
      if (!a.access && weaker !== 'a fetch needs no access') return to({ is: 'denied' })
      return to({ is: 'done' }, {}, { shown: show(s.saved.filter(id => !s.view.shown.includes(id))), fetched: true })
    case 'resume':
      if (!s.view.gap || !s.view.fetched) return
      return to({ is: 'done' }, {}, { at: weaker === 'resume at the newest' ? { generation: s.a.generation, number: s.a.last } : s.view.gap, gap: null, fetched: false })
    case 'read': {
      if (s.view.gap) return
      const journal = a.fault !== 'damaged' ? s.a : { ...s.a, facts: s.a.facts.filter(fact => fact.number !== (s.view.at?.number ?? 0) + 1) }
      const result = page(journal.last ? journal : undefined, s.view.at, a.limit, a.access, weaker)
      if (result.is === 'gap') return to({ is: 'gap', number: result.oldest }, {}, a.access ? { gap: { generation: result.generation, number: result.oldest - 1 } } : {})
      if (result.is !== 'page') return to({ is: result.is })
      // Hold the start of this journal, then fetch what came before it.
      if (!s.view.at && weaker !== 'no position means a new topic')
        return to({ is: 'fetch first' }, {}, { gap: { generation: result.through.generation, number: 0 } })
      const shown = show(result.facts.map(fact => fact.id))
      return to({ is: result.more ? 'more' : 'current' }, {}, { shown, ...(a.fault !== 'position lost' && { at: result.through }) })
    }
    case 'publish': {
      const { id, digest } = a, mine = s.view.here && (a.origin === 'A' || weaker === 'the topic is enough')
      const heard = (is: string, number: number | null, change: Partial<State> = {}) =>
        to({ is, number, calls: mine ? 1 : 0 }, change, mine ? { shown: show([a.origin === 'A' ? id : 'B' + id]) } : {})
      if (!a.keep && weaker !== 'a pulse is numbered') return a.fault ? undefined : heard('live', null)
      const name = a.origin === 'A' ? 'a' : 'b', journal = s[name]
      const old = [...journal.facts, ...(weaker === 'one ID for all origins' ? [...s.a.facts, ...s.b.facts] : [])].find(fact => fact.id === id)
      if (old && weaker !== 'a repeat is saved again') {
        if (old.digest !== digest && weaker !== 'bytes are not compared') return to({ is: 'conflict' })
        return weaker === 'a repeat calls again' ? heard('repeat', old.number) : to({ is: 'repeat', number: old.number, calls: 0 })
      }
      if (journal.last === lastNumber) return
      if (a.fault === 'not saved') return weaker === 'a failed save goes live' || weaker === 'call before saving' ? heard('live', null) : to({ is: 'unavailable' })
      const number = journal.last + 1, facts = [...journal.facts, { number, id, digest }].filter(fact => fact.number > number - keep)
      const change = { [name]: { ...journal, last: number, facts }, ...(name === 'a' && { saved: [...new Set([...s.saved, id])].sort() }) }
      return a.fault === 'stopped before calls' ? to({ is: 'saved', number, calls: 0 }, change) : heard('saved', number, change)
    }
  }
}

const publish = (origin: 'A' | 'B', id: string, digest: 'x' | 'y' = 'x', fault?: 'not saved' | 'stopped before calls'): Action =>
  ({ do: 'publish', origin, id, digest, keep: true, ...(fault && { fault }) })
const pulse: Action = { do: 'publish', origin: 'A', id: 'pulse', digest: 'x', keep: false }
const read = (limit = 2, fault?: 'damaged' | 'position lost'): Action => ({ do: 'read', limit, access: true, ...(fault && { fault }) })
const connect: Action = { do: 'connect' }, leave: Action = { do: 'leave' }, fetch: Action = { do: 'fetch', access: true }, resume: Action = { do: 'resume' }, replace: Action = { do: 'replace' }
const begin = [read(), fetch, resume]
const actions: Action[] = [publish('A', '7'), publish('A', '7', 'y'), publish('A', '8'), publish('A', '9'), publish('B', '7'), pulse,
  publish('A', '7', 'x', 'not saved'), publish('A', '8', 'x', 'stopped before calls'),
  connect, leave, fetch, resume, replace, read(1), read(2), read(2, 'damaged'), read(2, 'position lost'), { do: 'read', limit: 1, access: false }, { do: 'fetch', access: false }]

// Written from the promises, on what the source saved and what the view shows. It never calls step or page.
function broken(before: State, a: Action, after: State, answer: Answer) {
  const { shown } = after.view, fresh = shown.filter(id => !before.view.shown.includes(id))
  if (new Set(shown).size < shown.length) return 'shown twice'
  if (shown.some(id => id.startsWith('B'))) return 'other origin heard'
  if (answer.is === 'current' && after.saved.some(id => !shown.includes(id))) return 'missing fact hidden'
  if (after.a.facts.some((fact, i) => after.a.facts.findIndex(other => other.id === fact.id) !== i)) return 'two numbers for one event'
  if ((a.do === 'read' || a.do === 'fetch') && !a.access && (answer.is !== 'denied' || answer.number !== undefined || fresh.length)) return 'told without access'
  if (a.do !== 'publish') return
  if (!a.keep) return answer.number !== null || after.a.last > before.a.last ? 'pulse with history' : !before.view.here && fresh.length ? 'missed pulse shown' : undefined
  if (a.origin === 'A' && answer.calls && !after.a.facts.some(fact => fact.id === a.id)) return 'heard before it was saved'
  const kept = (a.origin === 'A' ? before.a : before.b).facts.find(fact => fact.id === a.id)
  if (kept && answer.calls) return 'called again'
  if (kept && kept.digest !== a.digest && answer.is !== 'conflict') return 'changed bytes accepted'
  if (!kept && ['repeat', 'conflict'].includes(answer.is)) return 'other origin blocked'
}

function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer.is)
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
  return { state, answers: answers.map(({ is }) => is), last: answers.at(-1)!, shown: state.view.shown }
}

// BO-16 project publication (#10051). One authorized host pins an immutable intent before first
// use. Once a send is possible it permits only lookups, even across restart or retention loss.
type Intent = 'original' | 'changed digest' | 'changed reference'
type PublishFault = 'append on lookup' | 'trust digest alone' | 'late revocation' | 'echo an expired receipt'
const issue = (step: 'first' | 'lookup', matching: Intent, stored: boolean, current: boolean, fault?: PublishFault) => {
  if (!current && fault !== 'late revocation') return 'denied'
  if (stored) {
    if (matching === 'original' || matching === 'changed reference' && fault === 'trust digest alone') return 'found'
    return 'conflict'
  }
  if (step === 'first' || fault === 'append on lookup') return 'write'
  return fault === 'echo an expired receipt' ? 'found' : 'uncertain'
}

function checkPublisher(fault?: PublishFault) {
  let cases = 0
  for (const first of [false,true]) for (const evicted of [false,true]) {
    let writes = 0
    if (issue('first','original',false,first,fault) === 'write') writes++
    assert.equal(writes,Number(first),'grant at commit')
    for (const payload of ['original','changed digest','changed reference'] as const) {
      for (const grant of [false,true]) {
        const outcome = issue('lookup',payload,!!writes && !evicted,grant,fault)
        assert.notEqual(outcome,'write','no new send')
        if (!grant) assert.equal(outcome,'denied','no access')
        else if (evicted || !first) assert.equal(outcome,'uncertain','no receipt')
        else assert.equal(outcome,payload === 'original' ? 'found' : 'conflict','content and reference')
        cases++
      }
    }
  }
  return cases
}

test('BO-16 bounded: a project key survives a lost reply and never grants a second append', () => {
  assert.equal(checkPublisher(),24)
  assert.throws(()=>checkPublisher('append on lookup'),/no new send/)
  assert.throws(()=>checkPublisher('trust digest alone'),/content and reference/)
  assert.throws(()=>checkPublisher('late revocation'),/grant at commit/)
  assert.throws(()=>checkPublisher('echo an expired receipt'),/no receipt/)
})

test('BO-16 allowed: a pulse has no number, and a kept fact is saved, heard once and read once', () => {
  assert.deepEqual(run([connect, pulse]).last, { is: 'live', number: null, calls: 1 })
  const { state, answers, shown } = run([connect, publish('A', '7'), publish('A', '7'), publish('B', '7'), ...begin, read(), read()])
  assert.deepEqual([answers.slice(1), shown, state.a.last, state.b.last], [['saved', 'repeat', 'saved', 'fetch first', 'done', 'done', 'current', 'current'], ['7'], 1, 1])
})

test('BO-16 refused: another origin, a listener that left, changed bytes, a failed save and a reader without access', () => {
  assert.deepEqual(run([connect, publish('B', '7')]).last, { is: 'saved', number: 1, calls: 0 })
  assert.deepEqual(run([connect, leave, pulse]).last, { is: 'live', number: null, calls: 0 })
  assert.deepEqual(run([connect, publish('A', '7'), publish('A', '7', 'y')]).answers.at(-1), 'conflict')
  const failed = run([connect, publish('A', '7', 'x', 'not saved')])
  assert.deepEqual([failed.last, failed.shown, failed.state.a.last], [{ is: 'unavailable' }, [], 0])
  assert.deepEqual(run([publish('A', '7'), { do: 'read', limit: 1, access: false }]).last, { is: 'denied' })
})

test('BO-16 recovery: ten reconnects show one fact once, and a replaced journal is read from the source', () => {
  const reconnect = Array.from({ length: 10 }, () => [connect, read(2, 'position lost'), leave]).flat()
  const lost = run([publish('A', '7'), ...begin, pulse, publish('A', '8', 'x', 'stopped before calls'), ...reconnect])
  assert.deepEqual(lost.shown, ['7', '8'])
  // A fact that is saved between the fetch and the resume is read afterwards.
  const { answers, shown, state } = run([publish('A', '7'), ...begin, read(), replace, read(), fetch, resume, read(1), publish('A', '9'), read(1), read(1)])
  assert.deepEqual([answers.slice(5), shown], [['done', 'gap', 'done', 'done', 'more', 'saved', 'more', 'current'], ['7', '9', 'n1', 'n2']])
  assert.deepEqual(state.view.at, { generation: 'A2', number: 3 })
  // The journal is replaced while the first gap is open. That costs a second fetch.
  assert.deepEqual(run([publish('A', '7'), read(), replace, fetch, resume, read(), fetch, resume, read()]).answers.slice(1), ['fetch first', 'done', 'done', 'done', 'gap', 'done', 'done', 'current'])
  assert.deepEqual(run([publish('A', '7'), read(), { do: 'fetch', access: false }]).last, { is: 'denied' })
  // The stated limit: event 7 expired, so a repeat with changed bytes is a new fact. The view shows the ID once.
  const expired = { ...start, a: { generation: 'A1', last: 2, facts: [{ number: 2, id: '8', digest: 'x' as const }] }, saved: ['7', '8'] }
  const again = run([...begin, publish('A', '7', 'y'), read(), read()], undefined, expired)
  assert.deepEqual([again.answers.slice(3), again.shown], [['saved', 'current', 'current'], ['7', '8']])
})

test('BO-16 bounded: every reachable state of one view and one replaced journal', () => {
  const { reached, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([reached.length, steps], [23_064, 215_360])
  for (const outcome of ['publish live', 'publish saved', 'publish repeat', 'publish conflict', 'publish unavailable', 'read more',
    'read current', 'read gap', 'read corrupt', 'read denied', 'read live only',
    'read fetch first', 'fetch denied'])
    assert.ok(answers.has(outcome), outcome)
  // Progress: with no new facts, a few reads and at most one fetch make every view current.
  const fetches: Record<number, number> = {}
  for (let state of reached) {
    if (!state.a.last) continue
    // The bound for exactly this state: an open gap, and a next position that is unknown, replaced or expired.
    const { gap: open, fetched: done, at } = state.view, next = open ?? at, oldest = Math.min(...state.a.facts.map(fact => fact.number))
    const bound = Number(open !== null && !done) + Number(!next || next.generation !== state.a.generation || next.number + 1 < oldest)
    let used = 0
    for (let i = 0, is = ''; is !== 'current'; i++) {
      assert.ok(i < 9)
      const { gap, fetched } = state.view, next = step(state, gap ? fetched ? resume : fetch : read())!
      if (gap && !fetched) used++
      state = next.state
      is = next.answer.is
    }
    assert.ok(state.saved.every(id => state.view.shown.includes(id)))
    assert.equal(used, bound)
    fetches[used] = (fetches[used] ?? 0) + 1
  }
  assert.deepEqual(fetches, { 0: 4_256, 1: 13_800, 2: 5_000 })
})

test('BO-16 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'call before saving': 'heard before it was saved', 'a failed save goes live': 'heard before it was saved',
    'a repeat calls again': 'called again', 'a repeat is saved again': 'two numbers for one event',
    'bytes are not compared': 'changed bytes accepted', 'one ID for all origins': 'other origin blocked', 'the topic is enough': 'other origin heard',
    'a pulse is numbered': 'pulse with history',
    'only the number counts': 'missing fact hidden', 'expired facts are skipped': 'missing fact hidden',
    'a damaged row is skipped': 'missing fact hidden', 'a gap needs no access': 'told without access',
    'show without comparing IDs': 'shown twice', 'resume at the newest': 'missing fact hidden', 'no position means a new topic': 'missing fact hidden',
    'count the rows only': 'copied row accepted', 'a fetch needs no access': 'told without access',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(weaker === 'count the rows only' || explore(weaker as Weaker, fault).found.has(fault), weaker)
  // Two copies of row 1 and no row 2 have the right length.
  const copied = { generation: 'A1', last: 3, facts: [1, 1, 3].map(number => ({ number, id: 'e' + number, digest: 'x' as const })) }
  assert.deepEqual([page(copied, null, 3, true).is, page(copied, null, 3, true, 'count the rows only').is], ['corrupt', 'page'])
  // The visible harm: the view says it is current, but the first fact of the new journal never appears.
  const quiet = run([publish('A', '7'), ...begin, read(), replace, read()], 'only the number counts')
  assert.deepEqual([quiet.last.is, quiet.shown], ['current', ['7', 'n2']])
})

test('BO-16 bounded: one page of every small journal is complete, a gap or refused', () => {
  const count: Record<string, number> = {}
  for (let last = 0; last <= 4; last++) for (let oldest = 1; oldest <= Math.max(1, last); oldest++) for (const lostRow of [0, 1, 2, 3, 4]) for (const limit of [0, 1, 2, 5])
    for (const access of [true, false])
    for (const after of [null, ...['A1', 'A2', 'B1'].flatMap(generation => [0, 1, 2, 3, 4, 5].map(number => ({ generation, number })))]) {
      const numbers = [1, 2, 3, 4].filter(number => number >= oldest && number <= last && number !== lostRow)
      const facts = numbers.map(number => ({ number, id: 'e' + number, digest: 'x' as const }))
      const result = page(last ? { generation: 'A1', last, facts: facts.reverse() } : undefined, after, limit, access)
      count[result.is] = (count[result.is] ?? 0) + 1
      if (result.is === 'gap') assert.ok(access && (after?.generation !== 'A1' || after.number > last || after.number + 1 < result.oldest))
      if (result.is !== 'page') continue
      // A page is the next numbers without a hole, from the same journal.
      const from = after?.number ?? 0
      assert.ok(access && limit > 0 && (!after || after.generation === 'A1'))
      assert.deepEqual(result.facts.map(fact => fact.number), [1, 2, 3, 4].filter(number => number > from && number <= from + limit && number <= last))
      assert.equal(result.more, from + limit < last)
    }
  assert.deepEqual(count, { 'live only': 285, corrupt: 292, denied: 4_180, gap: 2_166, invalid: 1_045, page: 392 })
  const kept = { generation: 'A1', last: 10, facts: [9, 10].map(number => ({ number, id: 'e' + number, digest: 'x' as const })) }
  assert.deepEqual(page(kept, { generation: 'A1', number: 6 }, 1, true), { is: 'gap', generation: 'A1', oldest: 9 })
  assert.deepEqual(page(kept, { generation: 'A1', number: 8 }, 1, true), { is: 'page', facts: [kept.facts[0]], through: { generation: 'A1', number: 9 }, more: true })
  for (const number of [-1, 1.5, NaN]) assert.deepEqual(page(kept, { generation: 'A1', number }, 1, true), { is: 'invalid' })
  for (const damaged of [{ ...kept, facts: [] }, { ...kept, last: 9 }, { ...kept, facts: [{ number: 0, id: 'e0', digest: 'x' as const }] }])
    assert.deepEqual(page(damaged, null, 1, true), { is: 'corrupt' })
  const replaced = { generation: 'A2', last: 15, facts: Array.from({ length: 15 }, (_, i) => ({ number: i + 1, id: 'n' + i, digest: 'x' as const })) }
  assert.deepEqual(page(replaced, { generation: 'A1', number: 12 }, 5, true), { is: 'gap', generation: 'A2', oldest: 1 })
})

// One exact stream. The host supplies increasing claim generations and rechecks access at each step.
// A confirm is a proved contiguous receipt or a fresh source snapshot, never just a page read.
type Reason = 'ticket' | 'upstream'
type Grant = { claim: number, stream: string, allowed: boolean }
type Watch = Grant & { revision: number, required: readonly Reason[], extra: boolean, complete: boolean, confirmed: number | null }
type WatchAction = Grant & (
  | { kind: 'bind', required: readonly Reason[], complete: boolean }
  | { kind: 'edit', revision: number, extra: boolean }
  | { kind: 'read' }
  | { kind: 'confirm', through: number }
)
type WatchFault = 'erase other reasons' | 'ignore revision' | 'trust partial' | 'ignore scope' | 'inherit optional' |
  'start at head' | 'ack on read' | 'wake on read' | 'allow old claim' | 'trust old grant'

function watchStep(w: Watch, a: WatchAction, head: number, fault?: WatchFault) {
  const reply = (answer: string | number[], watch = w) =>
    ({ answer, watch, wake: fault === 'wake on read' && Array.isArray(answer) && answer.length > 0 })
  const same = a.stream === w.stream || fault === 'ignore scope'
  if (a.kind === 'bind') {
    if (a.claim < w.claim) return reply('denied')
    const keep = same && (a.allowed && w.allowed || fault === 'trust old grant')
    const sameClaim = keep && a.claim === w.claim
    const prior = sameClaim && !a.complete && fault !== 'trust partial' ? w.required : []
    const required = a.allowed ? [...new Set([...prior, ...a.required])] : []
    const extra = (sameClaim || keep && fault === 'inherit optional') && w.extra
    const confirmed = !keep ? null : fault === 'start at head' ? head : w.confirmed
    const { claim, stream, allowed, complete } = a
    return reply('bound', { claim, stream, allowed, complete, revision: w.revision + 1, required, extra, confirmed })
  }
  if (!w.allowed || !a.allowed || !same || (a.claim !== w.claim && fault !== 'allow old claim')) return reply('denied')
  if (a.kind === 'edit') {
    if (a.revision !== w.revision && fault !== 'ignore revision') return reply('stale')
    const required = fault === 'erase other reasons' && !a.extra ? [] : w.required
    return reply('edited', { ...w, extra: a.extra, required, revision: w.revision + 1 })
  }
  if (!w.complete) return reply('gap')
  if (!w.required.length && !w.extra) return reply('absent')
  if (a.kind === 'confirm') {
    if (a.through < (w.confirmed ?? 0) || a.through > head) return reply('stale')
    return reply('confirmed', { ...w, confirmed: a.through })
  }
  const through = w.confirmed
  if (through === null) return reply('gap')
  const numbers = [1, 2, 3].slice(through, head)
  return reply(numbers, fault === 'ack on read' ? { ...w, confirmed: head } : w)
}

// #10050. Start at 1, then interleave registration and a first read with two appends.
const source = { project: 'P', audience: 'team', ticket: '7', opening: '1', origin: 'repo', topic: 'push', ref: 'main', journal: 'J' }
const assigned = { claim: 1, stream: JSON.stringify(source), allowed: true }
const initial: Watch = { ...assigned, required: ['ticket'], extra: false, complete: true, revision: 1, confirmed: 1 }

function watchProbe(fault?: WatchFault) {
  return (before: Watch, action: WatchAction, head = 3) => {
    const result = watchStep(before, action, head, fault)
    assert.equal(result.wake, false, 'hidden wake')
    return result
  }
}

function checkWatches(fault?: WatchFault) {
  let cases = 0
  const apply = watchProbe(fault)
  const inspect = { ...assigned, kind: 'read' } as const
  const reasons: Reason[][] = [[], ['ticket'], ['upstream'], ['ticket', 'upstream']]
  for (const required of reasons) for (const extra of [false, true]) {
    const before = { ...initial, required, extra }
    const edit = { ...assigned, kind: 'edit', revision: 1, extra: !extra } as const
    const changed = apply(before, edit).watch
    assert.deepEqual(changed.required, required, 'required reason lost')
    assert.equal(changed.extra, !extra)
    assert.equal(changed.confirmed, before.confirmed)
    assert.equal(changed.revision, 2)
    const stale = apply(changed, { ...edit, extra })
    assert.equal(stale.answer, 'stale', 'stale edit')
    assert.deepEqual(stale.watch, changed, 'stale edit')
    assert.deepEqual(apply(before, { ...edit, allowed: false }).watch, before)
    assert.deepEqual(apply(changed, inspect).answer, required.length || !extra ? [2, 3] : 'absent')
    for (const reported of reasons) for (const complete of [false, true]) {
      const refresh = { ...assigned, kind: 'bind', required: reported, complete } as const
      const next = apply(before, refresh).watch
      assert.deepEqual(new Set(next.required), new Set(complete ? reported : [...required, ...reported]), 'partial erasure')
      assert.equal(next.extra, extra)
      if (!complete) assert.equal(apply(next, inspect).answer, 'gap', 'missing coverage hidden')
      const hidden = apply(before, { ...refresh, allowed: false }).watch
      assert.equal(apply(hidden, inspect).answer, 'denied', 'hidden stream exposed')
      cases++
    }
  }
  return cases
}

function checkRebinding(fault?: WatchFault) {
  const apply = watchProbe(fault)
  const watch = { ...initial, extra: true }
  const read = { ...assigned, kind: 'read' } as const
  const bind = { ...assigned, kind: 'bind', required: ['upstream'], complete: true } as const
  for (const atBind of [1, 2, 3]) for (const atRead of [1, 2, 3]) {
    if (atRead < atBind) continue
    const attached = apply(watch, bind, atBind).watch
    const pending = apply(attached, read, atRead)
    assert.deepEqual(pending.answer, [2, 3].filter(n => n <= atRead), 'registration skipped an append')
    assert.deepEqual(pending.watch, attached, 'read acknowledged')
    assert.deepEqual(apply(pending.watch, read).answer, [2, 3], 'registration skipped an append')
  }
  const receipt = { ...assigned, kind: 'confirm', through: 2 } as const
  const confirmed = apply(apply(watch, bind).watch, receipt).watch
  assert.equal(apply(confirmed, { ...receipt, through: 1 }).answer, 'stale')
  assert.equal(apply(confirmed, { ...receipt, through: 4 }).answer, 'stale')
  const other = { ...bind, claim: 2 }
  const partial = apply(confirmed, { ...other, complete: false, required: [] }).watch
  assert.deepEqual(partial.required, [], 'new claim requires a scope check')
  assert.equal(apply(partial, { ...read, claim: 2 }).answer, 'gap')
  const next = apply(partial, other).watch
  assert.equal(next.extra, false, 'personal preference transferred')
  assert.deepEqual(next.required, ['upstream'])
  assert.deepEqual(apply(next, { ...read, claim: 2 }).answer, [3], 'pending fact lost on transfer')
  assert.equal(apply(next, read).answer, 'denied', 'retired claim still reads')
  for (const late of [bind, { ...receipt, through: 3 }, { ...assigned, kind: 'edit', revision: next.revision, extra: true }] as const)
    assert.deepEqual(apply(next, late).watch, next, 'superseded claim changed the watch')

  const revoked = apply(confirmed, { ...other, allowed: false }).watch
  assert.equal(apply(revoked, { ...read, claim: 2 }).answer, 'denied')
  const restored = apply(revoked, other).watch
  assert.equal(apply(restored, { ...read, claim: 2 }).answer, 'gap', 'revoked cursor reused')

  for (const field of Object.keys(source)) {
    const stream = JSON.stringify({ ...source, [field]: 'different' })
    const replaced = apply(confirmed, { ...other, stream }).watch
    const inspect = { ...read, claim: 2, stream }
    assert.equal(apply(replaced, inspect).answer, 'gap', 'foreign position reused')
    const stale = apply(replaced, { ...receipt, claim: 2 })
    assert.deepEqual(stale.watch, replaced)
    const repaired = apply(replaced, { ...inspect, kind: 'confirm', through: 1 }).watch
    assert.deepEqual(apply(repaired, inspect).answer, [2, 3])
  }
}

test('BO-16 watches preserve required reasons and expose incomplete coverage', () => assert.equal(checkWatches(), 64))
test('BO-16 registration and handoff replay only after the last confirmed position', () => checkRebinding())

test('BO-16 watch negative controls expose lost reasons, skipped facts and forbidden effects', () => {
  const violations: Record<WatchFault, string> = {
    'erase other reasons': 'required reason lost', 'ignore revision': 'stale edit', 'trust partial': 'partial erasure',
    'ignore scope': 'foreign position reused', 'inherit optional': 'personal preference transferred',
    'start at head': 'registration skipped an append', 'ack on read': 'read acknowledged',
    'wake on read': 'hidden wake', 'allow old claim': 'retired claim still reads',
    'trust old grant': 'revoked cursor reused',
  }
  for (const fault of Object.keys(violations) as WatchFault[])
    assert.throws(() => { checkWatches(fault); checkRebinding(fault) }, new RegExp(violations[fault]), fault)
})
