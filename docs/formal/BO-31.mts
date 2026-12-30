import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-31.md, integration/reviews/27-39.md, integration/methods.json (V1-31-B),
// components/group-telemetry/src/observe.ts and import.ts.
// Domain of one observation: lists of up to three from eighteen (two projects, two sequence numbers, two revisions, two contents, one without an origin, one mirror copy).
// Domain of the history: one worker with four events, one live sink with room for one, a journal that ends inside a line and is replaced by a new file, a mirror
// with an overlap and a correction, pages of six characters, an import that stops before or after its save or has a page of two, and every order.
// Domain of the coverage: every set of three numbers of two origins that differ in one field, with five confirmed ends and a refused record that can or cannot belong here.
export const contract = {
  owner: 'BO-31',
  scope: 'The observations of one run: what was captured live, what was imported later, and what is known to be missing.',
  assumptions: [
    'The producer gives each event its number before it is offered, starting at 1. A mirror keeps the original source, epoch and number.',
    'Some sources also have a number 0. It is accepted but never demanded, as in BO-32.',
    'A replaced file gets a new file epoch, and the store saves a page together with its position.',
    'The runner (BO-01) keeps the end of the worker and the last event number outside this history.',
  ],
  invariants: [
    'One event of one attempt counts once, whatever copy brings it. Equal numbers of another project, run or attempt are other events.',
    'Changed content under the same revision is a conflict and changes nothing. A correction gets a new position and points to the highest lower revision that was saved. The first record stays.',
    'If the files agree about each revision, the history after all pages does not depend on their order. If not, the first saved content stays and the other one is a conflict.',
    'Losing an import reply does not clear refusals. A missing page says nothing about a file generation.',
    'A saved position never passes a line that was not saved. A line longer than the page stops its file and is reported. A new file starts at its own beginning.',
    'Each missing event stays visible. A history is complete only up to an end that the runner confirmed for this attempt.',
    'A refused record without a full origin keeps it incomplete when it can belong here. Records of another attempt fill no gap, and a number beyond that end is a contradiction.',
    'The sink confirms the number of the last event that it saved, not how many it saved. A dropped event before that number stays missing.',
    'Accepted is not saved. A full or stopped sink never delays the worker and never changes its result.',
  ],
  progress: 'If each file ends its last line, no line is longer than a page and pages can be saved, repeated imports reach the end of each file. A missing event that no copy holds stays missing.',
  exclusions: [
    'Who may import or read a project. The caller checks that permission before each call, and the record has no field for it.',
    'Saved positions of several runs. The caller gives each project, machine and file its own name.',
    'Bytes inside characters, damaged text and the database itself. The tests of the merged importer cover them.',
    'Resource samples of the host and their interval. They use the same record with another kind.',
    'Whether a mirror tells the truth about the origin. Authentication belongs to the caller.',
  ],
  tickets: {
    'V1-31-A': 'observe: identity, duplicate, correction, conflict and unattributed.',
    'V1-31-B': 'step import: a page and its position are saved together, an open last line waits and a new file starts over.',
    'V1-31-C': 'step make and flush: accepted, dropped, disabled and saved are four different answers, and the confirmed position is a number of an event.',
    'V1-31-D': 'step import from the mirror and coverage: a lost event is recovered once and the end of the worker never changes.',
  },
} as const

export type Observation = { project: string, run: string, attempt: string, source?: string, epoch: string, seq: number, revision: number, occurred?: number | null, content: string, copy?: string }
export type Row = Observation & { position: number, corrects: number | null }
const origins = ['project', 'run', 'attempt', 'source', 'epoch'] as const
export type WeakerObserve = `identity without the ${typeof origins[number]}` | 'a copy is a new event' | 'the last content wins' | 'a correction replaces' |
  'guess the origin' | 'an old revision conflicts' | 'no time is time zero' | 'the first revision corrects the later one'

const identity = (o: Observation, weaker?: WeakerObserve) =>
  JSON.stringify([...origins.map(field => weaker === `identity without the ${field}` ? '' : o[field]), o.seq, weaker === 'a copy is a new event' ? o.copy : ''])

/** One observation. The current value of an event is its highest revision, whatever arrived last. */
export function observe(rows: readonly Row[], event: Observation, weaker?: WeakerObserve): { rows: readonly Row[], status: 'inserted' | 'superseded' | 'duplicate' | 'conflict' | 'unattributed' } {
  const { seq, revision } = event
  if (weaker !== 'guess the origin' && !origins.every(field => typeof event[field] === 'string' && event[field].trim() !== '')) return { rows, status: 'unattributed' }
  if (![seq, revision].every(number => Number.isSafeInteger(number) && number >= 0)) return { rows, status: 'unattributed' }
  const known = rows.filter(row => identity(row, weaker) === identity(event, weaker)), equal = known.find(row => row.revision === revision)
  // A missing field and null say the same: nobody knows the time.
  const time = (o: Observation) => o.occurred ?? (weaker === 'no time is time zero' ? 0 : null)
  if (equal) {
    if (equal.content === event.content && time(equal) === time(event)) return { rows, status: 'duplicate' }
    return weaker === 'the last content wins' ? { rows: rows.map(row => row === equal ? { ...row, content: event.content } : row), status: 'superseded' } : { rows, status: 'conflict' }
  }
  const latest = known.reduce<Row | undefined>((best, row) => !best || row.revision > best.revision ? row : best, undefined)
  if (weaker === 'an old revision conflicts' && latest && latest.revision > revision) return { rows, status: 'conflict' }
  // A late first revision corrects nothing.
  const lower = known.filter(row => row.revision < revision || weaker === 'the first revision corrects the later one').sort((a, b) => b.revision - a.revision)[0]
  const kept = weaker === 'a correction replaces' ? rows.filter(row => !known.includes(row)) : rows
  return { rows: [...kept, { ...event, position: rows.length + 1, corrects: lower?.position ?? null }], status: latest ? 'superseded' : 'inserted' }
}

const base = { project: 'A', run: 'r', attempt: 'child 1', source: 'runner', epoch: 'E1', revision: 1, content: 'x' }
test('BO-31 allowed: a mirror counts once, and another project, attempt or epoch is another event', () => {
  let rows: readonly Row[] = []
  const see = (event: Observation) => { const next = observe(rows, event); rows = next.rows; return next.status }
  const seven = { ...base, seq: 7 }
  assert.deepEqual([see(seven), see({ ...seven, copy: 'mirror' }), see({ ...seven, project: 'B' }), see({ ...seven, attempt: 'child 2' }), see({ ...seven, epoch: 'E2' }), see({ ...seven, run: 's' })],
    ['inserted', 'duplicate', 'inserted', 'inserted', 'inserted', 'inserted'])
  assert.deepEqual([see({ ...seven, revision: 2, content: 'y' }), rows.at(-1)!.corrects, rows[0].content], ['superseded', 1, 'x'])
})

test('BO-31 refused: changed content, a missing origin and a time that was never measured', () => {
  const { rows } = observe([], { ...base, seq: 7 })
  assert.equal(observe(rows, { ...base, seq: 7, content: 'y' }).status, 'conflict')
  // No time is not second zero.
  assert.deepEqual([observe(rows, { ...base, seq: 7, occurred: 0 }).status, observe(rows, { ...base, seq: 7, occurred: null }).status], ['conflict', 'duplicate'])
  for (const wrong of [{ source: undefined }, { source: ' ' }, { seq: -1 }, { seq: 0.5 }, { revision: 2 ** 53 }]) assert.equal(observe(rows, { ...base, seq: 7, ...wrong }).status, 'unattributed')
})

const kinds: Observation[] = [...['A', 'B'].flatMap(project => [1, 2].flatMap(seq => [1, 2].flatMap(revision => ['x', 'y'].map(content => ({ ...base, project, seq, revision, content }))))),
  { ...base, seq: 1, source: undefined }, { ...base, seq: 1, copy: 'mirror' }]
function observations(weaker?: WeakerObserve) {
  let lists: Observation[][] = [[]], count = 0, wrong = 0
  const statuses: Record<string, number> = {}
  for (let size = 0; size <= 3; size++) {
    for (const list of lists) {
      count++
      let rows: readonly Row[] = []
      // The first content that was seen for each real event and revision.
      const truth = new Map<string, string>()
      for (const event of list) {
        const { rows: next, status } = observe(rows, event, weaker), name = event.source && [event.project, event.seq, event.revision].join('/'), seen = name && truth.get(name)
        const corrected = name && [1, 2].some(revision => truth.has([event.project, event.seq, revision].join('/')))
        if (status !== (!name ? 'unattributed' : seen === event.content ? 'duplicate' : seen ? 'conflict' : corrected ? 'superseded' : 'inserted')) wrong++
        if (name && !seen) truth.set(name, event.content)
        rows = next
        if (size === 3) statuses[status] = (statuses[status] ?? 0) + 1
      }
      const kept = rows.map(row => [row.project, row.seq, row.revision].join('/') + row.content)
      if (kept.join() !== [...truth].map(([name, content]) => name + content).join() || rows.some((row, i) => row.position !== i + 1)) wrong++
      // A correction names the first revision only when that one was already here.
      else if (rows.some((row, i) => row.corrects !== (row.revision === 2 ? rows.slice(0, i).find(old => old.project === row.project && old.seq === row.seq)?.position ?? null : null))) wrong++
    }
    if (weaker && wrong) break
    lists = lists.flatMap(list => kinds.map(event => [...list, event]))
  }
  return { count, wrong, statuses }
}

test('BO-31 bounded: every list of up to three observations', () => {
  assert.deepEqual(observations(), { count: 6_175, wrong: 0, statuses: { inserted: 12_899, superseded: 1_710, duplicate: 983, conflict: 932, unattributed: 972 } })
  for (const weaker of ['identity without the project', 'a copy is a new event', 'the last content wins', 'a correction replaces', 'guess the origin', 'an old revision conflicts',
    'the first revision corrects the later one'] as const)
    assert.ok(observations(weaker).wrong > 0, weaker)
  const { rows } = observe([], { ...base, seq: 1 })
  for (const field of origins) {
    const other = { ...base, seq: 1, [field]: 'another' }
    assert.deepEqual([observe(rows, other).status, observe(rows, other, `identity without the ${field}`).status], ['inserted', 'duplicate'])
  }
  assert.equal(observe(rows, { ...base, seq: 1, occurred: 0 }, 'no time is time zero').status, 'duplicate')
  // Revision 2 comes after 1 and 3. It corrects 1, and 3 stays the current value.
  const mixed = [1, 3, 2].reduce<readonly Row[]>((all, revision) => observe(all, { ...base, seq: 1, revision }).rows, [])
  assert.deepEqual(mixed.map(row => row.corrects), [null, 1, 1])
})

// Each line is a number, a revision and an end. The worker itself makes events 1 to 4.
const files = { journal: ['11.31.', '31.41.'], mirror: ['21.32.'] } as const
type File = keyof typeof files
const page = 6, room = 1, events = 4
export type State = {
  // The worker, and what the runner knows about its end.
  made: number, ended: boolean, receipt: 'success' | null
  // The live path. saved is the number of the last event that the sink confirmed.
  waiting: readonly number[], capture: 'on' | 'off', saved: number
  // Per file: the number of replacements, the characters that exist now, and the saved positions of each epoch.
  file: Record<File, { epoch: number, length: number }>, position: Readonly<Record<string, number>>
  rows: readonly Row[]
}
export type Action =
  | { do: 'make' | 'flush' | 'stopCapture' | 'end' } | { do: 'grow' | 'replace', file: File } | { do: 'import', file: File, stops: 'never' | 'before the save' | 'after the save', most?: number }
export type WeakerCoverage = 'an unattributed record is dropped' | 'any origin counts' | 'the end proves everything' | 'highest number means complete'
export type Weaker = 'accepted is saved' | 'a full sink stops the worker' | 'number after acceptance' | 'an open line is finished' | 'skip a long line' | 'the position first' |
  'one position for all epochs' | 'the end proves everything' | 'highest number means complete' | 'telemetry writes the receipt' |
  'the sink counts its events'
export const start: State = { made: 0, ended: false, receipt: null, waiting: [], capture: 'on', saved: 0,
  file: { journal: { epoch: 0, length: 0 }, mirror: { epoch: 0, length: 0 } }, position: {}, rows: [] }
const record = (seq: number, revision = 1): Observation => ({ ...base, seq, revision, content: 'e' + seq + '.' + revision })

/** One action of the worker, the sink, a file or the importer. undefined: it is not possible now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  switch (a.do) {
    case 'make': {
      if (s.made === events || s.ended) return
      const full = s.waiting.length === room, seq = weaker === 'number after acceptance' ? 1 + Math.max(s.saved, ...s.waiting) : s.made + 1
      if (full && weaker === 'a full sink stops the worker') return to('blocked')
      const made = s.made + 1
      if (s.capture === 'off') return to('disabled', { made })
      return full ? to('dropped', { made }) : to('accepted', { made, waiting: [...s.waiting, seq], ...(weaker === 'accepted is saved' && { saved: seq }) })
    }
    case 'flush': {
      const [next, ...waiting] = s.waiting
      return next === undefined ? undefined : to('saved', { waiting, saved: weaker === 'the sink counts its events' ? s.saved + 1 : next, rows: observe(s.rows, record(next)).rows })
    }
    case 'stopCapture': return s.capture === 'on' ? to('done', { capture: 'off', waiting: [] }) : undefined
    case 'end': return s.ended ? undefined : to('done', { ended: true, receipt: 'success' })
    case 'grow': {
      const { epoch, length } = s.file[a.file], text = files[a.file][epoch]
      // The journal grows to the middle of its next line, or to the end of it. The mirror comes as a whole. A file only holds events that happened.
      const longer = a.file === 'mirror' ? text.length : length % 3 ? length + 1 : length + 2, line = Math.ceil(longer / 3) * 3 - 3
      return length === text.length || Number(text[line]) > s.made ? undefined : to('done', { file: { ...s.file, [a.file]: { epoch, length: longer } } })
    }
    case 'replace': return s.file[a.file].epoch + 1 < files[a.file].length ? to('done', { file: { ...s.file, [a.file]: { epoch: s.file[a.file].epoch + 1, length: 0 } } }) : undefined
    case 'import': {
      const { epoch, length } = s.file[a.file], name = a.file + (weaker === 'one position for all epochs' ? '' : '/' + epoch), from = s.position[name] ?? 0
      const most = a.most ?? page, text = files[a.file][epoch].slice(0, length).slice(from, from + most), end = weaker === 'an open line is finished' ? text.length : text.lastIndexOf('.') + 1
      if (!end && text.length === most) return to('oversized', weaker === 'skip a long line' ? { position: { ...s.position, [name]: from + most } } : {})
      if (!end) return to('waiting')
      const rows = text.slice(0, end).split('.').filter(Boolean).reduce((all, line) => observe(all, record(Number(line[0]), Number(line[1] ?? 1))).rows, s.rows)
      const position = { ...s.position, [name]: from + end }
      if (a.stops === 'before the save') return to('silence', weaker === 'the position first' ? { position } : {})
      return to(a.stops === 'never' ? 'imported' : 'silence', { rows, position, ...(weaker === 'telemetry writes the receipt' && { receipt: 'success' }) })
    }
  }
}

/** The missing events of one origin. last is the end that the runner confirmed, or null.
 * A refused record that can belong to this origin may be a correction. Without it nobody knows whether more events exist. */
export function coverage(rows: readonly Row[], of: Pick<Observation, typeof origins[number]>, last: number | null, unattributed: readonly Observation[], weaker?: Weaker | WeakerCoverage) {
  const doubts = weaker === 'an unattributed record is dropped' ? 0 : unattributed.filter(record => origins.every(field => !record[field]?.trim() || record[field] === of[field])).length
  const known = new Set(rows.filter(row => weaker === 'any origin counts' || origins.every(field => row[field] === of[field])).map(row => row.seq)), highest = Math.max(0, ...known)
  const missing = weaker === 'the end proves everything' && last !== null ? [] : Array.from({ length: Math.max(highest, last ?? 0) }, (_, i) => i + 1).filter(seq => !known.has(seq))
  if (weaker === 'highest number means complete') return { doubts, missing: missing.filter(seq => seq < highest), complete: missing.every(seq => seq > highest) }
  return { doubts, missing, complete: last !== null && !missing.length && !doubts && [...known].every(seq => seq <= last) }
}
// The files of this model name every origin.
const cover = (s: State, weaker?: Weaker) => { const { missing, complete } = coverage(s.rows, base, s.ended ? s.made : null, [], weaker); return { missing, complete } }

function coverages(weaker?: WeakerCoverage) {
  let count = 0, wrong = 0
  for (const field of origins) for (let bits = 0; bits < 64; bits++) for (const last of [null, 0, 1, 2, 3]) for (const odd of ['none', 'ours', 'foreign']) {
    count++
    const place = (i: number) => (bits >> i) % 2 === 1, rows = [0, 1, 2, 3, 4, 5].filter(place).map((i): Row =>
      ({ ...record(1 + i % 3), ...(i > 2 && { [field]: 'another' }), position: i + 1, corrects: null }))
    // A refused record without the field, and one that also names a foreign value in the next field.
    const next = origins[(origins.indexOf(field) + 1) % origins.length], refused = { ...record(1, 2), [field]: ' ', ...(odd === 'foreign' && { [next]: 'another' }) }
    const { doubts, missing, complete } = coverage(rows, base, last, odd === 'none' ? [] : [refused], weaker), most = [3, 2, 1].find(seq => place(seq - 1)) ?? 0
    // Counted by hand on the three places of the asked origin.
    const gone = [1, 2, 3].filter(seq => !place(seq - 1) && (seq < most || (last !== null && seq <= last)))
    if (doubts !== Number(odd === 'ours') || missing.join() !== gone.join() || complete !== (last === most && !gone.length && odd !== 'ours')) wrong++
  }
  return [count, wrong]
}

test('BO-31 bounded: every set of numbers of two origins with every confirmed end', () => {
  assert.deepEqual(coverages(), [4_800, 0])
  for (const weaker of ['an unattributed record is dropped', 'any origin counts', 'the end proves everything', 'highest number means complete'] as const) assert.ok(coverages(weaker)[1] > 0, weaker)
  // The second attempt lost event 2. The first attempt has one with the same number, and that one proves nothing.
  const rows = [{ ...record(1), attempt: 'child 2' }, record(1), record(2)].reduce<readonly Row[]>((all, event) => observe(all, event).rows, [])
  assert.deepEqual(coverage(rows, { ...base, attempt: 'child 2' }, 2, []), { doubts: 0, missing: [2], complete: false })
  // A number 0 is accepted and not demanded. Without a confirmed end nothing is complete.
  assert.deepEqual([coverage(observe([], record(0)).rows, base, 0, []).complete, coverage([], base, 0, []).complete, coverage([], base, null, []).complete], [true, true, false])
})

const actions: Action[] = [...(['make', 'flush', 'stopCapture', 'end'] as const).map(name => ({ do: name })), ...(['journal', 'mirror'] as const).flatMap(file =>
  [{ do: 'grow' as const, file }, { do: 'replace' as const, file }, ...(['never', 'before the save', 'after the save'] as const).map(stops => ({ do: 'import' as const, file, stops })),
    { do: 'import' as const, file, stops: 'never' as const, most: 2 }])]

// Written from the promises, on what the worker did and on the text of the files. It never calls step.
function broken(before: State, a: Action, after: State, answer: string, weaker?: Weaker) {
  const has = (s: State, seq: number, revision = 1) => s.rows.some(row => row.seq === seq && row.revision === revision)
  if (new Set(after.rows.map(row => row.seq + '/' + row.revision)).size < after.rows.length) return 'counted twice'
  if (before.rows.some((row, i) => after.rows[i]?.position !== row.position || after.rows[i].content !== row.content)) return 'history changed'
  if (a.do === 'make' && after.made === before.made) return 'worker delayed'
  if (a.do !== 'end' && after.receipt !== before.receipt) return 'result changed'
  // A live row must be an event that the sink had, under the number that its producer gave it.
  if (a.do === 'make' && answer === 'accepted' && after.waiting.at(-1) !== after.made) return 'number moved'
  if (a.do === 'flush' ? after.saved !== before.waiting[0] || !has(after, after.saved) : after.saved !== before.saved) return a.do === 'flush' ? 'wrong position' : 'saved too early'
  // Every line before a saved position has to be in the history.
  for (const file of ['journal', 'mirror'] as const) for (let epoch = 0; epoch <= after.file[file].epoch; epoch++) {
    const text = files[file][epoch], position = after.position[file + '/' + epoch] ?? after.position[file] ?? 0
    if (position % 3 || text.slice(0, position).split('.').some(line => line && !has(after, Number(line[0]), Number(line[1])))) return 'line skipped'
  }
  const { missing, complete } = cover(after, weaker), gone = Array.from({ length: after.made }, (_, i) => i + 1).filter(seq => !has(after, seq) && !has(after, seq, 2))
  if (complete && (!after.ended || gone.length)) return 'false completeness'
  if (after.ended && gone.some(seq => !missing.includes(seq))) return 'hidden gap'
}

function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>(), endings = new Set<string>()
  let steps = 0, whole = 0
  for (const before of queue) {
    for (const action of actions) {
      const next = step(before, action, weaker)
      if (!next) continue
      steps++
      answers.add(action.do + ' ' + next.answer)
      const fault = broken(before, action, next.state, next.answer, weaker), key = JSON.stringify(next.state)
      if (fault) found.add(fault)
      if (fault && fault === stopAt) return { states: seen.size, steps, answers, found, whole, endings }
      if (!fault && !seen.has(key)) { seen.add(key); queue.push(next.state) }
    }
    if (cover(before).complete) whole++
    // Everything was read. Then the history is the same, whatever the order was.
    if (before.made === events && before.position['journal/0'] === 6 && before.position['journal/1'] === 6 && before.position['mirror/0'] === 6)
      endings.add(before.rows.map(row => row.seq + '/' + row.revision + row.content).sort().join())
  }
  return { states: seen.size, steps, answers, found, whole, endings }
}

function run(path: Action[], weaker?: Weaker) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, JSON.stringify(action))
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const make: Action = { do: 'make' }, grow = (file: File, times: number): Action[] => Array.from({ length: times }, () => ({ do: 'grow', file }))
const read = (file: File, stops: 'never' | 'before the save' | 'after the save' = 'never'): Action => ({ do: 'import', file, stops })

test('BO-31 allowed: a stalled sink accepts one, drops the next, and the worker ends by itself', () => {
  const { answers, state } = run([make, make, make, { do: 'flush' }, { do: 'stopCapture' }, make, { do: 'end' }])
  assert.deepEqual(answers, ['accepted', 'dropped', 'dropped', 'saved', 'done', 'disabled', 'done'])
  assert.deepEqual([state.saved, state.receipt, cover(state)], [1, 'success', { missing: [2, 3, 4], complete: false }])
  assert.equal(run([make]).state.saved, 0)
  // Event 2 was dropped. After event 3 the sink confirms 3 and not 2, and 2 stays missing.
  const third: Action[] = [make, make, { do: 'flush' }, make, { do: 'flush' }]
  assert.deepEqual([run(third).state.saved, cover(run(third).state).missing, run(third, 'the sink counts its events').state.saved], [3, [2], 2])
})

test('BO-31 recovery: 1 and 3, then 2 from the mirror, and the missing 4 stays visible until its file arrives', () => {
  const lost: Action[] = [make, make, make, make, { do: 'end' }, ...grow('journal', 4), read('journal'), read('journal')]
  assert.deepEqual(cover(run(lost).state), { missing: [2, 4], complete: false })
  const { answers, state } = run([...lost, ...grow('mirror', 1), read('mirror', 'after the save'), read('mirror'), { do: 'replace', file: 'journal' }, ...grow('journal', 3),
    read('journal'), read('journal')])
  assert.deepEqual(answers.slice(-8), ['silence', 'waiting', 'done', 'done', 'done', 'done', 'imported', 'waiting'])
  assert.deepEqual([cover(state).missing, state.receipt], [[4], 'success'])
  const end = run([...lost, ...grow('mirror', 1), read('mirror'), { do: 'replace', file: 'journal' }, ...grow('journal', 4), read('journal', 'before the save'), read('journal')]).state
  assert.deepEqual(cover(end), { missing: [], complete: true })
  assert.deepEqual(end.rows.map(row => [row.seq, row.revision, row.corrects]), [[1, 1, null], [3, 1, null], [2, 1, null], [3, 2, 2], [4, 1, null]])
})

test('BO-31 refused: an open last line, and an end that nobody confirmed', () => {
  const small = { ...read('journal'), most: 2 } as Action
  assert.deepEqual(run([make, ...grow('journal', 1), read('journal'), ...grow('journal', 1), small, read('journal')]).answers.slice(2), ['waiting', 'done', 'oversized', 'imported'])
  const { state } = run([make, { do: 'flush' }])
  assert.deepEqual([cover(state), cover({ ...state, ended: true })], [{ missing: [], complete: false }, { missing: [], complete: true }])
})

test('BO-31 restart: a lost page reply cannot clear doubts about an otherwise complete stream', () => {
  // A committed import can only add refusals for that generation. A crash before commit adds nothing.
  const saved = observe([], record(1, 1)).rows
  const uncertain = { ...record(1, 1), source: undefined }
  let cases = 0, forgot = 0, mixed = 0, invented = 0
  for (let mask = 0; mask < 8; mask++) for (let split = 0; split <= 3; split++) {
    const lines = [0, 1, 2].map(i => (mask >> i) & 1)
    const files = [lines.slice(0, split), lines.slice(split)]
    for (const selected of [0, 1]) for (const stops of ['before commit', 'after commit']) {
      const page = files[selected], journal = new Map<number, number[]>()
      for (const [epoch, entries] of files.entries()) {
        if (!entries.length || (selected === epoch && stops === 'before commit')) continue
        journal.set(epoch, entries.flatMap((bad, i) => bad ? [i] : []))
      }
      const refused = journal.get(selected)
      const status = (positions?: number[]) => positions === undefined ? 'unknown'
        : coverage(saved, base, 1, positions.map(() => uncertain)).complete ? 'complete' : 'unresolved'
      const expected = !page.length || stops === 'before commit' ? 'unknown'
        : page.includes(1) ? 'unresolved' : 'complete'
      assert.equal(status(refused), expected)
      if (refused && status([]) !== expected) forgot++
      if (status(journal.get(1 - selected)) !== expected) mixed++
      if (status(refused ?? []) !== expected) invented++
      cases++
    }
  }
  assert.equal(cases, 128)
  assert.ok(forgot && mixed && invented)
})

test('BO-31 bounded: every reachable state of one worker, one sink, three files and interrupted imports', () => {
  const { states, steps, answers, found, whole, endings } = explore()
  assert.deepEqual([...found], [])
  // whole counts the states with a complete history. All files read in any order leave one and the same history.
  assert.deepEqual([states, steps, whole, endings.size], [12_768, 134_499, 2_728, 1])
  for (const outcome of ['make accepted', 'make dropped', 'make disabled', 'flush saved', 'import imported', 'import waiting', 'import oversized', 'import silence'])
    assert.ok(answers.has(outcome), outcome)
})

test('BO-31 negative control: each weaker rule breaks its promise', () => {
  const expected: Record<Weaker, string> = {
    'accepted is saved': 'saved too early', 'a full sink stops the worker': 'worker delayed', 'number after acceptance': 'number moved', 'an open line is finished': 'line skipped',
    'skip a long line': 'line skipped', 'the position first': 'line skipped', 'one position for all epochs': 'line skipped', 'the end proves everything': 'false completeness',
    'highest number means complete': 'false completeness', 'telemetry writes the receipt': 'result changed', 'the sink counts its events': 'wrong position',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as Weaker, fault).found.has(fault), weaker)
  // The new file starts with an old number. A shared position reads past it and never comes back.
  const turned: Action[] = [make, make, make, make, ...grow('journal', 4), read('journal'), { do: 'replace', file: 'journal' }, ...grow('journal', 4), read('journal')]
  assert.deepEqual([run(turned).answers.at(-1), run(turned, 'one position for all epochs').answers.at(-1)], ['imported', 'waiting'])
})
