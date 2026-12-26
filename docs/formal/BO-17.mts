import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-17.md, integration/FRESHNESS.md, integration/reviews/14-26.md (V1-17-A to C),
// components/repository-mirror/observe.ts.
// Domain of the sweep: comment 31 on page one and 32 on page two, for narrow and wide access. 30 is visible only with wide access. 32 can be edited and deleted.
// Two narrow readers with one start each, pages that arrive late, webhooks for 32 that are lost, late or repeated. One wide sweep. Both permissions can end. Every order.
// Domain of one observation: every list of up to three from two versions with two texts and a deletion, all pairs of branch moves over two commits,
// every changed or missing part of the identity, and every answer of a fresh pull request read.
export const contract = {
  owner: 'BO-17',
  scope: 'Repository changes seen by webhook and by paged sweep, turned into one event for each revision and one honest checkpoint.',
  assumptions: [
    'The webhook is authentic, and both sources give the repository number, object number and change time.',
    'The store saves an event and the new object state in one step, and it knows which reader started last.',
    'A page shows its rows as they are when GitHub handles the request. The same page can arrive much later.',
    'A deleted comment number is never used again. Only a branch name can return.',
  ],
  invariants: [
    'One revision of one object gives at most one event, whichever source reports it and however often.',
    'An older observation never replaces a newer one. Nothing brings a deleted comment back.',
    'The checkpoint moves only when every page of one sweep was saved. It then covers all that was true when the sweep began.',
    'A reader that was replaced changes nothing, also when its page arrives late and the newer reader already finished.',
    'Each access has its own permission, rows and age. Narrow evidence never answers a wide question, and a wide permission gives no narrow view.',
    'A view is complete only if the newest sweep of its access finished. If that sweep stops, the old checkpoint stays as a place to continue, and the view says incomplete.',
    'Two texts for one version, two known earlier commits for one move, or versions that have no order, ask for a fresh read. They are never guessed.',
    'An event alone never makes a pull request ready for review or starts a worker. A missing decision is unknown.',
  ],
  progress: 'If pages arrive and nobody takes over, one full sweep saves every visible change, also those whose webhook was lost.',
  exclusions: [
    'Two looks at a branch with the same head and no earlier commit. A move away and back between them cannot be seen. A test shows this limit.',
    'A revision that was replaced before anybody saw it. Only the newer one gets an event.',
    'Signature checks, request budgets and saved copies (BO-02), delivery to subscribers (BO-16) and the meaning of an issue (BO-07).',
    'Rows that move between pages while a sweep runs. The page order here is fixed (live check of the page query).',
  ],
  tickets: {
    'V1-17-A': 'observe and eventId: comment 31 from two sources is one event, an edit is another, a missing object number fails.',
    'V1-17-B': 'step: a failed page two keeps the old checkpoint and says incomplete, a new sweep adds the older comment 32 once, a replaced reader changes nothing.',
    'V1-17-C': 'reviewReady and replay: original, sweep, edit and a late original give two events and the edited text. A missing decision stays unknown.',
  },
} as const

const parts = ['repo', 'scope', 'visibility', 'kind', 'object'] as const
export type Seen = {
  id: Partial<Record<typeof parts[number], string>>
  // A number is a change time. A text has no order.
  version?: number | string, text: string, deleted?: boolean, head?: string, before?: string
}
export type Verdict = 'emit' | 'duplicate' | 'older' | 'refresh' | 'missing identity' | 'other object'

// The source is not a part. A webhook and a sweep must agree.
export const eventId = ({ id, version, deleted }: Seen) => JSON.stringify([...parts.map(part => id[part]), version, deleted === true])

export function observe(prior: Seen | null, now: Seen): Verdict {
  const branch = now.id.kind === 'branch', deleted = now.deleted === true
  if (parts.some(part => !now.id[part]) || now.version === undefined || Number.isNaN(now.version) || (branch && !deleted && !now.head)) return 'missing identity'
  if (!prior) return 'emit'
  if (parts.some(part => prior.id[part] !== now.id[part])) return 'other object'
  const same = prior.version === now.version, ordered = same || (typeof prior.version === 'number' && typeof now.version === 'number')
  const newer = !same && ordered && now.version! > prior.version!
  if (!branch && prior.deleted) return deleted ? 'duplicate' : ordered && !newer ? 'older' : 'refresh'
  if (!branch && deleted) return ordered && (same || newer) ? 'emit' : 'refresh'
  if (!ordered) return 'refresh'
  if (!same) return newer ? 'emit' : 'older'
  // One source can leave the earlier commit out. Two known ones must be equal. Without a time, only the same move is a repeat.
  const moved = prior.before !== now.before && ((prior.before !== undefined && now.before !== undefined) || typeof now.version !== 'number')
  return prior.text === now.text && prior.head === now.head && (prior.deleted === true) === deleted && !moved ? 'duplicate' : 'refresh'
}

// Comment 32: 0 never seen, 1 first text, 2 edited, 3 deleted. A higher number is later.
type Stage = 0 | 1 | 2 | 3
export type Access = 'narrow' | 'wide'
type Reader = { start: number, page: 1 | 2, began: Stage, held: Stage | null }
export type State = {
  // What is true at GitHub, and what this project may read now. One permission says nothing about the other.
  truth: Stage, grants: Record<Access, boolean>
  // Narrow: two readers. asked is the truth when the newest one started, for the judge only.
  starts: number, asked: Stage, readers: { A: Reader | null, B: Reader | null }
  rows: { first: boolean, second: Stage }, events: readonly string[], done: { start: number, covers: Stage } | null
  // Wide: one reader with its own rows, its own age and one page. Its race would be the same as the narrow one.
  wide: { held: Stage | null, seen: Stage | null }
}
export type Action = { do: 'edit' | 'delete' | 'grant wide' | 'revoke wide' | 'revoke narrow' | 'start wide' | 'arrive wide' } | { do: 'hook', stage: 1 | 2 | 3 }
  | { do: 'view', access: Access } | { do: 'start' | 'fetch' | 'time out' | 'arrive', by: 'A' | 'B' }
export type Answer = { is: string, rows?: readonly string[], covers?: Stage }
export type Weaker = 'a replaced reader still counts' | 'a finished rival does not count' | 'each page moves the checkpoint' | 'unchanged page one ends the sweep' | 'the last arrival wins' |
  'each delivery is an event' | 'a deletion leaves no mark' | 'narrow evidence answers wide' | 'a wide grant covers narrow' | 'a page needs no grant' |
  'a timeout is an empty page' | 'show every row' | 'an older sweep is enough'
export const start: State = { truth: 1, grants: { narrow: true, wide: false }, starts: 0, asked: 0, readers: { A: null, B: null }, rows: { first: false, second: 0 }, events: [], done: null,
  wide: { held: null, seen: null } }
const mostStarts = 2

export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: Answer } | undefined {
  const to = (is: string, change: Partial<State> = {}) => ({ state: { ...s, ...change }, answer: { is } as Answer })
  const grant = (change: Partial<State['grants']>) => to('done', { grants: { ...s.grants, ...change } })
  const save = (from: State, stage: Stage): State => {
    const { second } = from.rows, later = stage > second || (weaker === 'the last arrival wins' && stage !== second)
    const again = weaker === 'each delivery is an event' && stage === second
    if (!later && !again) return from
    const kept = weaker === 'a deletion leaves no mark' && stage === 3 ? 0 : stage
    return { ...from, rows: { ...from.rows, second: kept }, events: [...from.events, '32@' + stage].sort() }
  }
  const text = (stage: Stage) => stage === 1 || stage === 2 ? ['32@' + stage] : []
  switch (a.do) {
    case 'edit': return s.truth === 1 ? to('done', { truth: 2 }) : undefined
    case 'delete': return s.truth === 3 ? undefined : to('done', { truth: 3 })
    case 'grant wide': return s.grants.wide || s.wide.seen !== null ? undefined : grant({ wide: true })
    case 'revoke wide': return s.grants.wide ? grant({ wide: false }) : undefined
    case 'revoke narrow': return s.grants.narrow ? grant({ narrow: false }) : undefined
    case 'start wide': return s.grants.wide && s.wide.held === null && s.wide.seen === null ? to('started', { wide: { held: s.truth, seen: null } }) : undefined
    case 'arrive wide':
      if (s.wide.held === null) return
      return s.grants.wide || weaker === 'a page needs no grant' ? to('swept', { wide: { held: null, seen: s.wide.held } }) : to('denied', { wide: { held: null, seen: null } })
    case 'hook': {
      if (a.stage > s.truth || !s.grants.narrow) return
      const next = save(s, a.stage)
      return { state: next, answer: { is: next === s ? 'known' : 'event' } }
    }
    case 'view': {
      if (!s.grants[a.access] && !(weaker === 'a wide grant covers narrow' && s.grants.wide)) return to('denied')
      const { first, second } = s.rows, { seen } = s.wide, hidden = weaker === 'show every row' && seen ? ['30'] : []
      if (a.access === 'wide' && weaker !== 'narrow evidence answers wide')
        return seen === null ? { state: s, answer: { is: 'incomplete', rows: [] } } : { state: s, answer: { is: 'complete', rows: ['30', '31', ...text(seen)], covers: seen } }
      // The newest sweep must have finished. An older checkpoint stays, but only as a place to continue.
      const covered = s.done !== null && (s.done.start === s.starts || weaker === 'an older sweep is enough')
      return { state: s, answer: { is: covered ? 'complete' : 'incomplete', rows: [...hidden, ...(first ? ['31'] : []), ...text(second)], ...(s.done && { covers: s.done.covers }) } }
    }
  }
  const reader = s.readers[a.by], set = (next: Reader | null) => ({ readers: { ...s.readers, [a.by]: next } })
  // A starts first and B second. The new start replaces the other reader.
  if (a.do === 'start') return s.starts === mostStarts || !s.grants.narrow || a.by !== 'AB'[s.starts] ? undefined
    : to('started', { ...set({ start: s.starts + 1, page: 1, began: s.truth, held: null }), starts: s.starts + 1, asked: s.truth })
  if (!reader) return
  switch (a.do) {
    case 'fetch': return reader.held === null ? to('sent', set({ ...reader, held: s.truth })) : undefined
    case 'time out':
      if (reader.held === null) return
      if (weaker !== 'a timeout is an empty page' || reader.page === 1) return to('unavailable', set({ ...reader, held: null }))
      return to('swept', { ...set(null), done: { start: reader.start, covers: reader.began } })
    case 'arrive': {
      if (reader.held === null) return
      // Compared with every start ever, in the same step as the save. A rival that already finished counts too.
      const rival = weaker === 'a finished rival does not count' ? s.readers[a.by === 'A' ? 'B' : 'A'] !== null : reader.start !== s.starts
      if (rival && weaker !== 'a replaced reader still counts') return to('replaced', set(null))
      if (!s.grants.narrow && weaker !== 'a page needs no grant') return to('denied', set(null))
      const done = { start: reader.start, covers: reader.began }
      if (reader.page === 1) {
        if (weaker === 'unchanged page one ends the sweep' && s.rows.first) return to('swept', { ...set(null), done })
        const events = s.rows.first ? s.events : [...s.events, '31'].sort()
        return to('page saved', { ...set({ ...reader, page: 2, held: null }), rows: { ...s.rows, first: true }, events, ...(weaker === 'each page moves the checkpoint' && { done }) })
      }
      // A row that is absent from its complete page was deleted. One direct read confirms it.
      const next = save(s, reader.held)
      return to('swept', { ...set(null), rows: next.rows, events: next.events, done })
    }
  }
}

const actions: Action[] = [...(['edit', 'delete', 'grant wide', 'revoke wide', 'revoke narrow', 'start wide', 'arrive wide'] as const).map(name => ({ do: name })),
  ...([1, 2, 3] as const).map(stage => ({ do: 'hook' as const, stage })), { do: 'view', access: 'narrow' }, { do: 'view', access: 'wide' },
  ...(['A', 'B'] as const).flatMap(by => (['start', 'fetch', 'time out', 'arrive'] as const).map(name => ({ do: name, by })))]

// Written from the promises, on what was true at GitHub. It never calls step.
function broken(before: State, a: Action, after: State, answer: Answer) {
  if (new Set(after.events).size < after.events.length) return 'event twice'
  const now = after.rows.second
  if (before.events.includes('32@3') && (now === 1 || now === 2)) return 'deleted comment is back'
  if (now && now < before.rows.second) return 'older text is back'
  if (now && now !== before.rows.second && !after.events.includes('32@' + now)) return 'change without an event'
  if ('by' in a && a.do !== 'start') {
    const mine = before.readers[a.by]!
    if (after.events.length > before.events.length || after.done !== before.done) {
      if (mine.start < before.starts) return 'replaced reader changed the store'
      if (!before.grants.narrow) return 'saved without a grant'
    }
  }
  if (a.do === 'arrive wide' && after.wide.seen !== null && !before.grants.wide) return 'saved without a grant'
  if (after.done && after.done !== before.done) {
    const reader = before.readers['by' in a ? a.by : 'A']!
    if (!after.rows.first || now < reader.began) return 'checkpoint over a gap'
    if (before.done && after.done.covers < before.done.covers) return 'checkpoint went back'
  }
  if (a.do !== 'view') return
  if (!before.grants[a.access] && answer.is !== 'denied') return 'shown without a grant'
  if (answer.is === 'denied') return
  const rows = answer.rows!, comment = rows.find(id => id.startsWith('32')), wide = before.wide.seen
  if (a.access === 'narrow' ? rows.includes('30') : wide === null && rows.length > 0) return 'evidence of another access'
  // Each access has its own age.
  if (answer.covers !== undefined && answer.covers !== (a.access === 'wide' ? wide : before.done?.covers)) return 'evidence of another access'
  const known = a.access === 'wide' ? wide : before.rows.second
  if (comment !== (known === 1 || known === 2 ? '32@' + known : undefined)) return 'wrong comment shown'
  if (answer.is !== 'complete') return
  // Complete means at least everything that was true when the newest sweep of this access began.
  if (!rows.includes('31') || (a.access === 'wide' ? wide === null : before.rows.second < before.asked)) return 'gap called complete'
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
  return { state, answers: answers.map(({ is }) => is), last: answers.at(-1)! }
}
const begin = (by: 'A' | 'B'): Action => ({ do: 'start', by }), fetch = (by: 'A' | 'B'): Action => ({ do: 'fetch', by }), arrive = (by: 'A' | 'B'): Action => ({ do: 'arrive', by })
const sweep = (by: 'A' | 'B'): Action[] => [begin(by), fetch(by), arrive(by), fetch(by), arrive(by)]
const hook = (stage: 1 | 2 | 3): Action => ({ do: 'hook', stage }), view = (access: Access): Action => ({ do: 'view', access })

const comment = (version: number | undefined, text: string, more: Partial<Seen> = {}): Seen =>
  ({ id: { repo: '7', scope: 'team', visibility: 'v1', kind: 'comment', object: '31' }, ...(version !== undefined && { version }), text, ...more })
// The saved state and the events after a list of observations. A question stays open until a fresh read.
export function replay(list: readonly Seen[]) {
  let latest: Seen | null = null, open = false
  const events: string[] = []
  for (const now of list) {
    const verdict = observe(latest, now)
    if (verdict === 'refresh') open = true
    if (verdict !== 'emit') continue
    events.push(eventId(now))
    latest = now
  }
  return { latest, open, events }
}

test('BO-17 allowed: two sources give one event, an edit gives another, and a sweep finds a lost change', () => {
  const original = comment(1, 'a'), edited = comment(2, 'b'), { events, latest } = replay([original, original, edited, original])
  assert.deepEqual([events, latest], [[eventId(original), eventId(edited)], edited])
  const { answers, state } = run([hook(1), ...sweep('A'), { do: 'edit' }, ...sweep('B'), hook(2), view('narrow')])
  assert.deepEqual([answers.at(-2), state.events, state.done], ['known', ['31', '32@1', '32@2'], { start: 2, covers: 2 }])
})

test('BO-17 refused: a missing object, another repository, a late original, two texts and narrow access', () => {
  assert.equal(observe(null, { ...comment(1, 'a'), id: { ...comment(1, 'a').id, object: undefined } }), 'missing identity')
  for (const version of [undefined, NaN]) assert.equal(observe(comment(1, 'a'), comment(version, 'a')), 'missing identity')
  assert.equal(observe(comment(1, 'a'), { ...comment(1, 'a'), id: { ...comment(1, 'a').id, repo: '8' } }), 'other object')
  assert.deepEqual([observe(comment(2, 'b'), comment(1, 'a')), observe(comment(1, 'a'), comment(1, 'b'))], ['older', 'refresh'])
  // A number and a text have no order. A deletion stays, and an older deletion or a later text asks for a fresh read.
  const removed = comment(2, '', { deleted: true })
  assert.equal(observe(comment(1, 'a'), { ...comment(1, 'a'), version: 'v2' }), 'refresh')
  assert.deepEqual([comment(1, 'a'), comment(2, 'b'), comment(3, 'c'), removed].map(now => observe(removed, now)), ['older', 'older', 'refresh', 'duplicate'])
  assert.equal(observe(comment(3, 'c'), removed), 'refresh')
  // The narrow sweep is complete. It says nothing about the wide question.
  assert.deepEqual(run([...sweep('A'), { do: 'grant wide' }, view('wide')]).last, { is: 'incomplete', rows: [] })
  // A wide sweep gives no view to somebody who lost the narrow permission.
  assert.deepEqual(run([{ do: 'grant wide' }, { do: 'start wide' }, { do: 'arrive wide' }, { do: 'revoke narrow' }, view('narrow')]).last, { is: 'denied' })
  assert.deepEqual(run([begin('A'), fetch('A'), { do: 'revoke narrow' }, arrive('A')]).last, { is: 'denied' })
})

test('BO-17 recovery: a failed second page, a replaced reader and new access', () => {
  const failed = run([begin('A'), fetch('A'), arrive('A'), fetch('A'), { do: 'time out', by: 'A' }, view('narrow')])
  assert.deepEqual([failed.last.is, failed.state.done], ['incomplete', null])
  assert.deepEqual(run([...sweep('B'), view('narrow')], undefined, failed.state).last, { is: 'complete', rows: ['31', '32@1'], covers: 1 })
  // A finished. The comment changed and its webhook was lost. The sweep of B stops at page two: the old text is shown, but not as complete.
  const gap = run([...sweep('A'), { do: 'edit' }, begin('B'), fetch('B'), arrive('B'), fetch('B'), { do: 'time out', by: 'B' }, view('narrow')])
  assert.deepEqual([gap.last, gap.state.done], [{ is: 'incomplete', rows: ['31', '32@1'], covers: 1 }, { start: 1, covers: 1 }])
  // A waits with page two. B takes over, the comment is deleted, then the page of A arrives.
  const late = run([begin('A'), fetch('A'), arrive('A'), fetch('A'), ...sweep('B'), { do: 'delete' }, hook(3), arrive('A'), hook(1)])
  assert.deepEqual([late.answers.slice(-2), late.state.rows.second], [['replaced', 'known'], 3])
  // Both permissions have their own age: wide saw the edit, narrow did not.
  const both = run([...sweep('A'), { do: 'edit' }, { do: 'grant wide' }, { do: 'start wide' }, { do: 'arrive wide' }, view('wide')])
  assert.deepEqual(both.last, { is: 'complete', rows: ['30', '31', '32@2'], covers: 2 })
  assert.deepEqual(run([view('narrow')], undefined, both.state).last, { is: 'complete', rows: ['31', '32@1'], covers: 1 })
})

test('BO-17 bounded: every reachable state of two readers and one changing comment', () => {
  const { reached, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([reached.length, steps], [91_454, 712_557])
  for (const outcome of ['hook event', 'hook known', 'arrive page saved', 'arrive swept', 'arrive replaced', 'arrive denied', 'arrive wide swept', 'arrive wide denied', 'time out unavailable',
    'view complete', 'view incomplete', 'view denied']) assert.ok(answers.has(outcome), outcome)
  // Progress: one more undisturbed sweep saves everything that is true now.
  let swept = 0
  for (const state of reached) {
    if (state.starts === mostStarts || !state.grants.narrow) continue
    const { state: { rows, done }, last } = run([...sweep(state.starts ? 'B' : 'A'), view('narrow')], undefined, state)
    assert.deepEqual([rows, done, last.is], [{ first: true, second: state.truth }, { start: state.starts + 1, covers: state.truth }, 'complete'])
    swept++
  }
  assert.equal(swept, 2_922)
})

test('BO-17 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'a replaced reader still counts': 'replaced reader changed the store', 'a finished rival does not count': 'replaced reader changed the store', 'each page moves the checkpoint': 'checkpoint over a gap', 'unchanged page one ends the sweep': 'checkpoint over a gap',
    'the last arrival wins': 'deleted comment is back', 'each delivery is an event': 'event twice', 'a deletion leaves no mark': 'deleted comment is back',
    'narrow evidence answers wide': 'evidence of another access', 'a wide grant covers narrow': 'shown without a grant', 'a page needs no grant': 'saved without a grant',
    'a timeout is an empty page': 'checkpoint over a gap', 'show every row': 'evidence of another access', 'an older sweep is enough': 'gap called complete',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.has(fault), weaker)
  // The visible harm: a deleted comment is shown again when an old page arrives.
  const old = run([begin('A'), fetch('A'), arrive('A'), fetch('A'), { do: 'delete' }, hook(3), arrive('A'), view('narrow')], 'the last arrival wins')
  assert.deepEqual(old.last, { is: 'complete', rows: ['31', '32@1'], covers: 1 })
})

test('BO-17 bounded: every list of up to three observations ends in the same state in every order', () => {
  const all = [comment(1, 'a'), comment(1, 'b'), comment(2, 'a'), comment(2, 'b'), comment(2, 'b', { deleted: true })]
  let lists: Seen[][] = [[]], count = 0, clear = 0
  for (let size = 0; size < 3; size++) {
    lists = lists.flatMap(list => all.map(next => [...list, next]))
    for (const list of lists) {
      const { latest, open, events } = replay(list)
      count++
      assert.equal(new Set(events).size, events.length)
      if (list.some(seen => seen.deleted)) assert.ok(latest!.deleted || open)
      // One text for each version means that nothing has to be asked.
      const conflict = list.some(a => list.some(b => a.version === b.version && !a.deleted && !b.deleted && a.text !== b.text))
      if (conflict) continue
      clear++
      const newest = [...list].sort((a, b) => Number(b.version) - Number(a.version) || Number(b.deleted ?? false) - Number(a.deleted ?? false))[0]
      assert.deepEqual([latest, open], [newest, false])
    }
  }
  assert.deepEqual([count, clear], [155, 103])
})

test('BO-17 bounded: branch moves without a time are never put in order', () => {
  const move = (head: string, before: string | undefined): Seen =>
    ({ id: { ...comment(1, '').id, kind: 'branch', object: 'refs/heads/x' }, version: head, text: head, head, ...(before && { before }) })
  const moves = ['c1', 'c2'].flatMap(head => ['c1', 'c2', undefined].map(before => move(head, before))), verdicts: Record<string, number> = {}
  for (const prior of moves) for (const now of moves) {
    const verdict = observe(prior, now)
    verdicts[verdict] = (verdicts[verdict] ?? 0) + 1
    assert.equal(verdict, prior.head === now.head && prior.before === now.before ? 'duplicate' : 'refresh')
  }
  assert.deepEqual(verdicts, { duplicate: 6, refresh: 30 })
  // With a time, one source can leave the earlier commit out.
  for (const [one, two] of [['c2', undefined], [undefined, 'c2'], ['c2', 'c2']]) assert.equal(observe({ ...move('c3', one), version: 5 }, { ...move('c3', two), version: 5 }), 'duplicate')
  // Two known earlier commits that differ are a disagreement, although time and result are the same.
  assert.equal(observe({ ...move('c3', 'c1'), version: 5 }, { ...move('c3', 'c2'), version: 5 }), 'refresh')
  // The stated limit: c1, away and back to c1, seen by two sweeps only.
  assert.equal(observe(move('c1', undefined), move('c1', undefined)), 'duplicate')
  assert.equal(observe(null, { ...move('c1', 'c2'), head: undefined }), 'missing identity')
  for (const part of parts) {
    const other = { ...comment(1, 'a'), id: { ...comment(1, 'a').id, [part]: 'other' } }
    assert.notEqual(eventId(other), eventId(comment(1, 'a')), part)
    assert.equal(observe(comment(1, 'a'), { ...other, id: { ...other.id, [part]: undefined } }), 'missing identity')
  }
})

export type PullRead = { head: string, open?: boolean, draft?: boolean, decision?: string | null }
// The event only asks the question. The answer comes from a fresh read of the same head.
export function reviewReady(eventHead: string, fresh: PullRead | 'denied' | undefined) {
  if (!fresh || fresh === 'denied') return 'unknown'
  if (fresh.head !== eventHead) return 'moved'
  if (fresh.open === false || fresh.draft === true) return 'no'
  const decision = fresh.decision?.toUpperCase()
  if (fresh.open === undefined || fresh.draft === undefined || !['APPROVED', 'CHANGES_REQUESTED', 'REVIEW_REQUIRED'].includes(decision ?? '')) return 'unknown'
  return decision === 'REVIEW_REQUIRED' ? 'ready' : 'no'
}

test('BO-17 bounded: only a fresh, complete read of the same head makes a pull request ready for review', () => {
  const results: Record<string, number> = {}
  for (const fresh of [undefined, 'denied' as const, ...['c1', 'c2'].flatMap(head => [true, false, undefined].flatMap(open => [true, false, undefined].flatMap(draft =>
    ['review_required', 'REVIEW_REQUIRED', 'APPROVED', 'other', null, undefined].map(decision => ({ head, open, draft, decision })))))]) {
    const result = reviewReady('c1', fresh)
    results[result] = (results[result] ?? 0) + 1
    if (result === 'ready') assert.deepEqual({ ...fresh as PullRead, decision: (fresh as PullRead).decision!.toUpperCase() }, { head: 'c1', open: true, draft: false, decision: 'REVIEW_REQUIRED' })
  }
  assert.deepEqual(results, { unknown: 23, moved: 54, no: 31, ready: 2 })
})
