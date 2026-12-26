import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-32.md, integration/reviews/27-39.md, integration/methods.json (V1-32-B),
// integration/COORDINATION.md, launch/PROGRESS.md (local progress), components/run-snapshots/src/snapshot.ts.
// Domain of the replay: four stored places with nine choices each (two attempts, a correction, a heartbeat, a resume, or nothing), every cut from 0 to 4, four end marks and two clocks.
// Domain of the evidence: two checks of fourteen kinds at two places, exit zero, one or unknown, two cuts, and one merge with every single field wrong.
// Domain of the readers: one saved log of six rows, one checkpoint, a lost connection, a lost host, a changed prefix, a new format, a clock that goes back, a changed permission, and every order.
// Domain of the epochs: four places with six choices each (nothing, two numbers and one correction of the old epoch, two numbers of the new one),
// waits or estimates, five times of the new epoch (one unknown, one equal) and every checkpoint.
export const contract = {
  owner: 'BO-32',
  scope: 'What one attempt was doing at one saved position, how old that knowledge is, and whether its exact output was verified.',
  assumptions: [
    'Run Telemetry (BO-31) gives each saved row one position that never changes. The numbers of a source start at 1 in each epoch. A number 0 is accepted but never demanded.',
    'A checker says which bytes it checked. The runner (BO-01) supplies the exit and the digest of the output.',
    'The caller checks before every read that the reader may see this project, also before a read from a checkpoint. The snapshot reads and never writes.',
    'It also gives the present access generation, which changes with every change of that permission.',
  ],
  invariants: [
    'A later row, a later correction or another attempt never changes the answer for an earlier position.',
    'A gap is a missing number of one source in one epoch, not a missing position.',
    'The history is complete only when the end mark that was saved last names the last number and none before it is missing.',
    'Only the times of their last events can order two epochs or sources. Without two different times the phase and the estimate are unknown, and the answer says so.',
    'Every wait since the last start or resume of that source is shown, not only the last one. The age is unknown while the last event of any source has no time.',
    'The estimate keeps its own age. A heartbeat does not refresh it, a correction can lower it, and 100 percent verifies nothing. A value that is no percentage is unknown.',
    'An exit code never verifies an artifact. True and false need a check of this attempt, digest and scope, saved before the cut. The check names the bytes, so it can be older than the exit.',
    'A later check that does not name its attempt, bytes or scope makes the answer unknown.',
    'The scope of the check and the limit of the age come from this question, never from the checkpoint.',
    'A checkpoint gives the same answer as a full replay, or it is not used. Only the ages can be less certain.',
    'A checkpoint keeps the clock and the access generation of its save. Another generation makes it useless. A clock before its save makes every age unknown.',
    'Without the source an answer is at most as new as its checkpoint, partial and never fresh.',
    'A confirmed start says nothing about activity, exit or result.',
  ],
  progress: 'When the source is reachable, one read gives the current answer for any saved position. While it is not, the last compatible checkpoint or "unavailable" is the answer.',
  exclusions: [
    'Whether a person sees the same words in the terminal and in the dashboard. Both get this one value.',
    'A log that changes while nobody can read it. The dated answer cannot notice that before the source is back.',
    'Agreement between several hosts (BO-39) and the state of the ticket (BO-09).',
    'The strength of the digest over the saved prefix. Here equal digests mean equal rows.',
    'The name of the step in an estimate, and the words of the reasons. The model names only what is missing or unclear.',
    'An event with a broken time. BO-31 refuses it or saves it without a time.',
  ],
  tickets: {
    'V1-32-A': 'snapshot: the cut, corrections, gaps per source, and the estimate with its own age.',
    'V1-32-B': 'qualifyReceipt and qualifyMerge: every named field has to match, and exit and verification stay separate.',
    'V1-32-C': 'resumeProjection: scope, format, access, position and prefix of a checkpoint, and a dated answer without the source.',
    'V1-32-D': 'step read: a replay and a resumed reader agree at every cut, and an empty machine knows only a confirmed start.',
  },
} as const

type Scope = { project: string, run: string, attempt: string }
export type Row = Scope & { position: number, source: string, epoch: string, seq: number, revision: number, observed: number | null } &
  ({ kind: 'start' | 'resume' | 'beat' } | { kind: 'wait', reason: string } | { kind: 'progress', percent: number | null })
export type End = Scope & { position: number, source: string, epoch: string, throughSeq: number }
export type Receipt = Scope & { position: number, exit: number | null, digest: string }
// null: the check does not say it.
export type Check = Omit<Scope, 'attempt'> & { attempt: string | null, position: number, digest: string | null, scope: string | null, result: 'pass' | 'fail' | 'unfinished' }
export type Input = {
  of: Scope, through: number, last: number, asOf: number, maxAge: number, rows: readonly Row[], ends: readonly End[], terminal: Receipt | null, checks: readonly Check[], wants: string, started?: Scope
}
export type View = {
  position: number, phase: 'running' | 'waiting' | 'active' | null, waits: string[], progress: { percent: number | null, age: number | null, freshness: string } | null, started: boolean
  exit: number | null, verified: boolean | null, coverage: 'complete' | 'partial' | 'unavailable', freshness: string, age: number | null, gaps: string[], unclear: string[]
}
export type Weaker = 'corrections reach back' | 'any attempt' | 'gaps in positions' | 'no end mark needed' | 'a beat refreshes the estimate' | 'the first revision stays' | 'arrival order' |
  'future age is zero' | 'exit zero verifies' | 'any digest' | 'any check scope' | 'checks of any attempt' | 'checks after the cut' | 'the first check counts' | 'unfinished is a failure' |
  'a newer checkpoint' | 'any format' | 'any checkpoint scope' | 'ignore the prefix' | 'offline is current' | 'offline stays fresh' | 'a start means active' |
    'one number line for all epochs' | 'the question of the checkpoint' | 'an unnamed check is dropped' | 'the stream that was saved last is newest' | 'an event without a time is ignored' |
  'only the last wait' | 'old waits count' | 'any end mark counts' | 'an impossible percent counts' |
  'names joined by a space' | 'ignore the saved clock' | 'any access generation'

const within = (a: Check | Scope, b: Scope) => a.project === b.project && a.run === b.run && a.attempt === b.attempt
const aged = (observed: number | null, asOf: number, maxAge: number, weaker?: Weaker) => {
  const age = observed === null ? null : asOf >= observed ? asOf - observed : weaker === 'future age is zero' ? 0 : null
  return { age, freshness: age === null ? 'unknown' : age <= maxAge ? 'fresh' : 'stale' }
}

/** null: nobody knows. The latest check before the cut that can be about these bytes decides. If it does not say so, or two of one position differ, nothing is decided. */
export function qualifyReceipt(input: Pick<Input, 'of' | 'through' | 'checks' | 'terminal' | 'wants'>, weaker?: Weaker): boolean | null {
  const { of, through, checks, terminal, wants } = input
  if (!terminal || !within(terminal, of) || terminal.position > through) return null
  if (weaker === 'exit zero verifies' && terminal.exit === 0) return true
  const named = (check: Check) => weaker === 'an unnamed check is dropped' || (check.attempt !== null && check.digest !== null && check.scope !== null)
  const matching = checks.filter(check => (within(named(check) ? check : { ...check, attempt: check.attempt ?? of.attempt }, of) || weaker === 'checks of any attempt') &&
    (check.digest === terminal.digest || (!named(check) && check.digest === null) || weaker === 'any digest') &&
    (check.scope === wants || (!named(check) && check.scope === null) || weaker === 'any check scope') && (check.position <= through || weaker === 'checks after the cut'))
  const at = weaker === 'the first check counts' ? Math.min(...matching.map(({ position }) => position)) : Math.max(...matching.map(({ position }) => position))
  const results = new Set(matching.filter(({ position }) => position === at).map(check => named(check) ? check.result : 'unfinished'))
  if (results.size !== 1) return null
  return results.has('pass') ? true : results.has('fail') || weaker === 'unfinished is a failure' ? false : null
}

export type Merge = { repository: string, target: string, members: readonly string[], at: number }
/** A merge with the same number elsewhere says nothing about this run. */
export function qualifyMerge(merge: Merge | null, run: { repository: string, target: string, change: string, from: number, until: number }) {
  return merge !== null && merge.repository === run.repository && merge.target === run.target && merge.members.includes(run.change) && merge.at >= run.from && merge.at <= run.until
}

/** One answer for one attempt at one saved position. It reads its input and nothing else. */
export function snapshot(input: Input, weaker?: Weaker): View | 'wrong-scope' | 'bad-position' {
  const { of, through, last, asOf, maxAge, terminal } = input, mine = (row: Scope) => within(row, of) || weaker === 'any attempt'
  if (![of.project, of.run, of.attempt].every(text => text.trim()) || (terminal && !within(terminal, of))) return 'wrong-scope'
  if (!Number.isSafeInteger(through) || through < 0 || through > last) return 'bad-position'
  const seen = input.rows.filter(row => mine(row) && (row.position <= through || (weaker === 'corrections reach back' && row.revision > 1)))
  const stream = (row: { source: string, epoch: string }) => weaker === 'names joined by a space' ? row.source + ' ' + row.epoch :
    JSON.stringify(weaker === 'one number line for all epochs' ? [row.source] : [row.source, row.epoch])
  const current = new Map<string, Row>()
  for (const row of seen) {
    const key = JSON.stringify([stream(row), row.seq]), known = current.get(key)
    if (!known || (weaker === 'the first revision stays' ? row.revision < known.revision : row.revision > known.revision)) current.set(key, row)
  }
  const events = [...current.values()].sort((a, b) => weaker === 'arrival order' ? a.position - b.position : a.seq - b.seq)
  const ends = input.ends.filter(end => mine(end) && end.position <= through), sources = [...new Set([...events, ...ends].map(stream))].sort()
  // A mark that was saved later replaces the earlier one of its stream.
  const marks = weaker === 'any end mark counts' ? ends : ends.filter(end => ends.every(other => stream(other) !== stream(end) || other.position <= end.position))
  const gaps = sources.flatMap(source => {
    const seqs = events.filter(row => stream(row) === source).map(({ seq }) => seq), positions = seen.map(({ position }) => position)
    if (weaker === 'gaps in positions') return Array.from({ length: Math.max(0, ...positions) }, (_, i) => i + 1).filter(at => !positions.includes(at)).map(at => source + ' ' + at)
    const until = Math.max(0, ...seqs, ...marks.filter(end => stream(end) === source).map(({ throughSeq }) => throughSeq))
    return Array.from({ length: until }, (_, i) => i + 1).filter(seq => !seqs.includes(seq)).map(seq => source + ' ' + seq)
  })
  const closed = weaker === 'no end mark needed' || sources.every(source => marks.some(end => stream(end) === source && events.every(row => stream(row) !== source || row.seq <= end.throughSeq)))
  const unclear: string[] = []
  // Two streams share no numbers. Only the times of their last events can say which one is newer.
  const newest = (name: string, wanted: (row: Row) => boolean) => {
    const last = sources.flatMap(source => events.findLast(row => stream(row) === source && wanted(row)) ?? [])
    if (weaker === 'the stream that was saved last is newest') return last.sort((a, b) => a.position - b.position).at(-1)
    const top = last.filter(row => last.every(other => row === other || (row.observed !== null && other.observed !== null && row.observed > other.observed)))
    if (last.length && !top.length) unclear.push(name)
    return top[0]
  }
  const moves = (row: Row) => row.kind === 'start' || row.kind === 'resume' || row.kind === 'wait', step = newest('phase', moves), estimate = newest('progress', row => row.kind === 'progress')
  const own = step ? events.filter(row => stream(row) === stream(step) && moves(row)) : []
  const since = weaker === 'old waits count' ? own : own.slice(weaker === 'only the last wait' ? -1 : own.findLastIndex(row => row.kind !== 'wait') + 1)
  const waits = step?.kind === 'wait' ? [...new Set(since.flatMap(row => row.kind === 'wait' ? [row.reason] : []))] : []
  const times = sources.flatMap(source => events.findLast(row => stream(row) === source) ?? []).map(({ observed }) => observed)
    .filter(time => time !== null || weaker !== 'an event without a time is ignored')
  const latest = times.length && times.every(time => time !== null) ? Math.max(...times) : null
  const percent = estimate?.kind === 'progress' && (weaker === 'an impossible percent counts' || (Number.isSafeInteger(estimate.percent) && estimate.percent! >= 0 && estimate.percent! <= 100))
    ? estimate.percent : null
  const started = (!!input.started && within(input.started, of)) || events.some(row => row.kind === 'start')
  return {
    position: through, phase: step ? step.kind === 'wait' ? 'waiting' : 'running' : (weaker === 'a start means active' && started ? 'active' : null), waits, started,
    progress: estimate ? { percent, ...aged(weaker === 'a beat refreshes the estimate' ? latest : estimate.observed, asOf, maxAge, weaker) } : null,
    exit: terminal && terminal.position <= through ? terminal.exit : null, verified: qualifyReceipt(input, weaker), gaps, unclear,
    coverage: !events.length ? started ? 'partial' : 'unavailable' : closed && !gaps.length ? 'complete' : 'partial', ...aged(latest, asOf, maxAge, weaker),
  }
}

const X = { project: 'P', run: 'r', attempt: 'x' }, Y = { ...X, attempt: 'y' }, runner = { ...X, source: 'runner', epoch: 'E1', revision: 1 }
const nothing: Input = { of: X, through: 0, last: 0, asOf: 45, maxAge: 15, rows: [], ends: [], terminal: null, checks: [], wants: 'tests' }
const show = (input: Partial<Input>, weaker?: Weaker) => { const view = snapshot({ ...nothing, ...input }, weaker); assert.ok(typeof view === 'object'); return view }
const begin: Row = { ...runner, position: 1, seq: 1, kind: 'start', observed: 10 }

test('BO-32 allowed: another attempt between two rows is no gap, and an estimate goes down with its own age', () => {
  const rows: Row[] = [begin, { ...begin, ...Y, position: 2 }, { ...runner, position: 3, seq: 2, kind: 'progress', percent: 60, observed: 30 },
    { ...runner, position: 4, seq: 2, revision: 2, kind: 'progress', percent: 40, observed: 31 },
    { ...runner, position: 5, seq: 3, kind: 'beat', observed: 60 }]
  const ends: End[] = [{ ...X, source: 'runner', epoch: 'E1', position: 5, throughSeq: 3 }]
  const { coverage, progress, freshness } = show({ rows, ends, through: 5, last: 5, asOf: 61 })
  assert.deepEqual([coverage, progress, freshness], ['complete', { percent: 40, age: 30, freshness: 'stale' }, 'fresh'])
  assert.equal(show({ rows, ends, through: 3, last: 5 }).progress!.percent, 60)
  assert.equal(show({ rows: [begin, { ...runner, position: 3, seq: 3, kind: 'wait', reason: 'review', observed: 30 }], through: 3, last: 3 }).gaps[0], '["runner","E1"] 2')
  assert.equal(show({ rows: [begin, { ...runner, position: 2, seq: 2, kind: 'progress', percent: 100, observed: 40 }], through: 2, last: 2 }).verified, null)
})

const choices = [null, { seq: 1, kind: 'start' }, { seq: 2, kind: 'wait', reason: 'review' }, { seq: 2, kind: 'progress', percent: 60 }, { seq: 2, revision: 2, kind: 'progress', percent: 40 },
  { seq: 3, kind: 'beat' }, { seq: 3, kind: 'wait', reason: 'slot' }, { ...Y, seq: 1, kind: 'start' }, { seq: 3, kind: 'resume' }]

function replays(weaker?: Weaker) {
  let count = 0, wrong = 0
  const seen: Record<string, number> = {}
  for (let code = 0; code < choices.length ** 4; code++) for (const throughSeq of [0, 1, 2, 3]) {
    if (weaker && wrong) return { count, wrong, seen }
    const rows = [1, 2, 3, 4].flatMap(position => {
      const kind = choices[Math.floor(code / choices.length ** (position - 1)) % choices.length]
      return kind ? [{ ...runner, ...kind, position, observed: position * 10 } as Row] : []
    })
    // Two different first revisions of one number cannot both exist. BO-31 refuses the second one.
    if (rows.some(a => rows.some(b => a !== b && within(a, b) && a.seq === b.seq && a.revision === b.revision && a.kind !== b.kind))) continue
    const ends = throughSeq ? [{ ...X, source: 'runner', epoch: 'E1', position: 4, throughSeq }] : []
    for (const through of [0, 1, 2, 3, 4]) for (const asOf of [25, 50]) {
      count++
      const view = show({ rows, ends, through, last: 4, asOf }, weaker), past = rows.filter(row => row.attempt === 'x' && row.position <= through)
      const best = (seq: number) => past.filter(row => row.seq === seq).find((row, _, all) => all.every(other => other.revision <= row.revision))
      const three = [1, 2, 3].map(best), marked = through === 4 && throughSeq > 0, most = Math.max(marked ? throughSeq : 0, ...past.map(({ seq }) => seq))
      const waited = three.map(row => row?.kind === 'wait' ? row.reason : null), estimate = three[1]?.kind === 'progress' ? three[1] : null,
        latest = three.findLast(Boolean)?.observed ?? null
      // A resume ends every wait before it. A start is always number 1 here.
      const waits = three[2]?.kind === 'resume' ? [] : waited.filter(reason => reason !== null)
      if (view.phase !== (waits.length ? 'waiting' : three[0] || three[2]?.kind === 'resume' ? 'running' : null) || view.waits.join() !== waits.join() || view.unclear.length) wrong++
      if (view.started !== !!three[0]) wrong++
      if (view.gaps.join() !== [1, 2, 3].filter(seq => seq <= most && !past.some(row => row.seq === seq)).map(seq => '["runner","E1"] ' + seq).join()) wrong++
      if ((view.coverage === 'complete') !== (marked && most === throughSeq && three.slice(0, throughSeq).every(Boolean))) wrong++
      if ((view.coverage === 'unavailable') !== !past.length) wrong++
      const honest = !estimate ? null : asOf < estimate.observed! ? 'unknown' : asOf - estimate.observed! <= 15 ? 'fresh' : 'stale'
      if ((view.progress?.freshness ?? null) !== honest || (estimate && view.progress!.percent !== (estimate.revision === 2 ? 40 : 60))) wrong++
      if (view.age !== (latest !== null && asOf >= latest ? asOf - latest : null)) wrong++
      seen[view.coverage] = (seen[view.coverage] ?? 0) + 1
    }
  }
  return { count, wrong, seen }
}

const exited: Receipt = { ...X, position: 1, exit: 0, digest: 'X' }, passed: Check = { ...X, position: 2, digest: 'X', scope: 'tests', result: 'pass' }
function evidence(weaker?: Weaker) {
  let count = 0, wrong = 0
  const seen: Record<string, number> = {}
  const kinds: Partial<Check>[] = [{}, { result: 'fail' }, { result: 'unfinished' }, { digest: 'Y' }, { scope: 'lint' }, { attempt: 'y' }, { run: 's' }, { project: 'Q' },
    { digest: 'Y', result: 'fail' }, { attempt: null }, { digest: null, result: 'fail' }, { scope: null, result: 'fail' }, { attempt: null, digest: 'Y' },
    { digest: null, scope: 'lint' }]
  for (const first of kinds) for (const second of kinds) for (const at of [2, 3]) for (const through of [2, 3]) for (const exit of [0, 1, null]) {
    count++
    const checks = [{ ...passed, ...first }, { ...passed, ...second, position: at }], view = show({ terminal: exit === null ? null : { ...exited, exit }, checks, through, last: 3 }, weaker)
    // Read as a person: only a complete match for X counts, and the later one wins.
    const says = [first, second].map(kind => Object.entries(kind).every(([key, value]) => key === 'result' || value === null) && Object.values(kind).includes(null) ? 'unclear' :
      Object.keys(kind).every(key => key === 'result') ? kind.result ?? 'pass' : null), late = at === 3
    const word = late && through === 2 ? says[0] : late ? says[1] ?? says[0] : says[0] === null || says[0] === says[1] ? says[1] : says[1] === null ? says[0] : 'unclear'
    if (view.exit !== exit || view.verified !== (exit === null ? null : word === 'pass' ? true : word === 'fail' ? false : null)) wrong++
    seen[String(view.verified)] = (seen[String(view.verified)] ?? 0) + 1
  }
  return { count, wrong, seen }
}

test('BO-32 refused: exit zero for X with a check for Y, a foreign merge, a wrong scope and a position that does not exist', () => {
  const only = (check: Partial<Check>) => { const { exit, verified } = show({ terminal: exited, checks: [{ ...passed, ...check }], through: 2, last: 2 }); return [exit, verified] }
  // The check of the same bytes was saved before the exit. It still counts, and never for other bytes.
  const early = (digest: string) => show({ terminal: { ...exited, position: 3 }, checks: [{ ...passed, digest }], through: 3, last: 3 }).verified
  assert.deepEqual([early('X'), early('Y'), show({ terminal: { ...exited, position: 3 }, checks: [passed], through: 2, last: 3 }).verified], [true, null, null])
  assert.deepEqual([only({ digest: 'Y' }), only({ result: 'fail' }), only({})], [[0, null], [0, false], [0, true]])
  const run = { repository: 'team/app', target: 'main', change: 'c1', from: 10, until: 20 }, merge: Merge = { repository: 'team/app', target: 'main', members: ['c1', 'c2'], at: 15 }
  assert.deepEqual([qualifyMerge(merge, run), qualifyMerge({ ...merge, at: 10 }, run), qualifyMerge({ ...merge, at: 20 }, run), qualifyMerge(null, run)], [true, true, true, false])
  for (const wrong of [{ repository: 'other/app' }, { target: 'next' }, { members: ['c2'] }, { at: 9 }, { at: 21 }]) assert.equal(qualifyMerge({ ...merge, ...wrong }, run), false)
  assert.equal(snapshot({ ...nothing, terminal: { ...exited, ...Y } }), 'wrong-scope')
  assert.equal(snapshot({ ...nothing, of: { ...X, run: ' ' } }), 'wrong-scope')
  for (const through of [-1, 0.5, 3]) assert.equal(snapshot({ ...nothing, through, last: 2 }), 'bad-position')
})

test('BO-32 bounded: every replay of four places and every pair of two checks', () => {
  assert.deepEqual(replays(), { count: 156_520, wrong: 0, seen: { complete: 2_926, partial: 110_466, unavailable: 43_128 } })
  assert.deepEqual(evidence(), { count: 2_352, wrong: 0, seen: { true: 140, false: 140, null: 2_072 } })
})

// at: the clock of the save. access: the generation of the permission at the save.
export type Checkpoint = { of: Scope, format: number, at: number, access: number, position: number, prefix: string, input: Input }
const format = 2
const cut = (input: Input, position: number): Input => ({ ...input, last: position, rows: input.rows.filter(row => row.position <= position), ends: input.ends.filter(row => row.position <= position),
  checks: input.checks.filter(row => row.position <= position), terminal: input.terminal && input.terminal.position <= position ? input.terminal : null })
const prefixOf = (input: Input, position: number) => { const { rows, ends, checks, terminal } = cut(input, position); return JSON.stringify([rows, ends, checks, terminal]) }
/** A checkpoint keeps only what still counts at its position. A replaced revision is gone, so it cannot answer for an earlier cut. */
export function checkpoint(input: Input, position: number, access: number): Checkpoint {
  const past = cut(input, position), rows = past.rows.filter(row => within(row, input.of) && !past.rows.some(other => within(other, row) && other.source === row.source &&
    other.epoch === row.epoch && other.seq === row.seq && other.revision > row.revision))
  return { of: input.of, format, at: input.asOf, access, position, prefix: prefixOf(input, position), input: { ...past, rows } }
}

/** The whole read. source: null means that nobody can read the log now. */
export function resumeProjection({ access, ...ask }: Pick<Input, 'of' | 'through' | 'asOf' | 'maxAge' | 'wants' | 'started'> & { access: number },
  source: Input | null, saved: Checkpoint | null, weaker?: Weaker):
  { from: 'checkpoint' | 'replay' | 'dated' | 'start only', view: View } | 'unavailable' | 'bad-position' | 'wrong-scope' {
  const known = saved !== null && (within(saved.of, ask.of) || weaker === 'any checkpoint scope') && (saved.format === format || weaker === 'any format')
  const back = known && ask.asOf < saved.at && weaker !== 'ignore the saved clock'
  // The clock was later before. Nobody can measure an age with it now.
  const undated = <T extends { age: number | null, freshness: string }>(part: T): T => back ? { ...part, age: null, freshness: 'unknown' } : part
  const read = (input: Input, change: Partial<Input>) => {
    const view = measured(input, change)
    return typeof view === 'string' ? view : { ...undated(view), progress: view.progress && undated(view.progress) }
  }
  const measured = (input: Input, change: Partial<Input>) => snapshot({ ...input, ...ask, ...(weaker === 'the question of the checkpoint' && { wants: input.wants, maxAge: input.maxAge }),
    ...change }, weaker)
  const fits = known && (saved.access === access || weaker === 'any access generation') && (saved.position <= ask.through || weaker === 'a newer checkpoint') &&
    (!source || saved.prefix === prefixOf(source, saved.position) || weaker === 'ignore the prefix')
  if (source) {
    // After a checkpoint only the later rows are read again.
    const old = fits ? saved.input : { rows: [], ends: [], checks: [], terminal: null }, from = fits ? saved.position : 0, tail = <T extends { position: number }>(rows: readonly T[]) =>
      rows.filter(row => row.position > from)
    const view = read(source, { rows: [...old.rows, ...tail(source.rows)], ends: [...old.ends, ...tail(source.ends)], checks: [...old.checks, ...tail(source.checks)],
      terminal: old.terminal ?? source.terminal })
    return typeof view === 'string' ? view : { from: fits ? 'checkpoint' : 'replay', view }
  }
  if (!fits) {
    if (!ask.started || !within(ask.started, ask.of)) return 'unavailable'
    const view = read({ ...nothing, of: ask.of }, { through: 0 })
    return typeof view === 'string' ? view : { from: 'start only', view }
  }
  const view = read({ ...saved.input, of: saved.of }, { of: saved.of, through: saved.position })
  if (typeof view === 'string') return view
  if (weaker === 'offline is current') return { from: 'dated', view: { ...view, position: ask.through } }
  // Nobody can say that this is still so. A known age stays, but it is not fresh.
  const old = <T extends { freshness: string }>(part: T): T => weaker !== 'offline stays fresh' && part.freshness === 'fresh' ? { ...part, freshness: 'stale' } : part
  return { from: 'dated', view: { ...old(view), progress: view.progress && old(view.progress), coverage: 'partial' } }
}

// One log. Row 2 belongs to another attempt, row 4 corrects row 3, and place 6 holds the end mark, the exit and the check.
const log = (length: number, changed: boolean): Input => {
  const row = (position: number, seq: number, more: object) => ({ ...runner, position, seq, observed: position * 10, ...more }) as Row
  const all: Input = { ...nothing, last: 6, terminal: { ...exited, position: 6 }, checks: [{ ...passed, position: 6 }], ends: [{ ...X, source: 'runner', epoch: 'E1', position: 6, throughSeq: 3 }],
    rows: [row(1, 1, { kind: 'start' }), row(2, 1, { ...Y, kind: 'start' }), row(3, 2, { kind: 'progress', percent: changed ? 70 : 60 }),
      row(4, 2, { kind: 'progress', percent: 40, revision: 2 }), row(5, 3, { kind: 'wait', reason: 'review' })] }
  return cut(all, length)
}
const logs = [false, true].map(changed => [0, 1, 2, 3, 4, 5, 6].map(length => log(length, changed)))
export type State = {
  length: number, changed: boolean, link: 'up' | 'down' | 'lost', time: number, access: number
  saved: { position: number, changed: boolean, format: number, of: 'x' | 'y', time: number, access: number } | null
}
export type Action = { do: 'append' | 'save' | 'saveOther' | 'disconnect' | 'reconnect' | 'loseHost' | 'restoreOther' | 'newFormat' | 'later' | 'earlier' | 'newAccess' } |
  { do: 'read', through: number }
export const start: State = { length: 0, changed: false, link: 'up', time: 20, access: 1, saved: null }

/** One action on the log, the checkpoint or the connection, or one read. undefined: it is not possible now. */
export function step(s: State, a: Action, weaker?: Weaker): { state: State, answer: ReturnType<typeof resumeProjection> | 'done' } | undefined {
  const to = (change: Partial<State>) => ({ state: { ...s, ...change }, answer: 'done' as const })
  switch (a.do) {
    case 'append': return s.length < 6 && s.link !== 'lost' ? to({ length: s.length + 1 }) : undefined
    case 'save': return s.link === 'up' && s.length ? to({ saved: { position: s.length, changed: s.changed, format, of: 'x', time: s.time, access: s.access } }) : undefined
    case 'saveOther': return s.link === 'up' && s.length ? to({ saved: { position: s.length, changed: s.changed, format, of: 'y', time: s.time, access: s.access } }) : undefined
    case 'disconnect': return s.link === 'up' ? to({ link: 'down' }) : undefined
    case 'reconnect': return s.link === 'down' ? to({ link: 'up' }) : undefined
    // The machine and its log are gone. A new and empty machine asks.
    case 'loseHost': return s.link !== 'lost' && s.length ? to({ link: 'lost', saved: null }) : undefined
    // The log comes back from another copy with another row 3.
    case 'restoreOther': return !s.changed && s.length > 2 && s.link !== 'lost' ? to({ changed: true }) : undefined
    case 'newFormat': return s.saved?.format === format ? to({ saved: { ...s.saved, format: 1 } }) : undefined
    case 'later': return s.time < 80 ? to({ time: s.time + 20 }) : undefined
    case 'earlier': return s.time > 20 ? to({ time: 20 }) : undefined
    // The permission ended and came back. What was saved before belongs to the old one.
    case 'newAccess': return s.access === 1 ? to({ access: 2 }) : undefined
    case 'read': {
      const { saved } = s, of = saved?.of === 'y' ? Y : X
      let kept: Checkpoint | null = saved && checkpoint({ ...logs[Number(saved.changed)][saved.position], of, asOf: saved.time }, saved.position, saved.access)
      // Under the old format a place in the record had another meaning. Read as the new one it shows a wrong estimate.
      if (kept && saved?.format === 1) kept = { ...kept, format: 1, input: { ...kept.input, rows: kept.input.rows.map(row => row.kind === 'progress' ? { ...row, percent: 1 } : row) } }
      return { state: s, answer: resumeProjection({ access: s.access, of: X, through: a.through, asOf: s.time, maxAge: 15, wants: 'tests', ...(s.link === 'lost' && { started: X }) },
        s.link === 'up' ? logs[Number(s.changed)][s.length] : null, kept, weaker) }
    }
  }
}

const actions: Action[] = [...(['append', 'save', 'saveOther', 'disconnect', 'reconnect', 'loseHost', 'restoreOther', 'newFormat', 'later', 'earlier',
  'newAccess'] as const).map(name => ({ do: name })),
  ...[1, 3, 4, 5, 6].map(through => ({ do: 'read' as const, through }))]
const percents = [null, null, null, 60, 40, 40, 40]

// Written from the promises, on the real log. A full replay is the second reader. It never calls step.
function broken(s: State, a: Action, answer: ReturnType<typeof resumeProjection> | 'done') {
  if (a.do !== 'read' || typeof answer === 'string') return a.do === 'read' && s.link === 'up' && a.through <= s.length ? 'no answer' : undefined
  // This clock was already later when the checkpoint was saved.
  const { view } = answer, back = s.saved?.of === 'x' && s.saved.format === 2 && s.time < s.saved.time
  if (view.position > a.through) return 'answer from later'
  if (s.link === 'up') {
    const full = snapshot({ ...logs[Number(s.changed)][s.length], through: a.through, asOf: s.time }) as View, noAge = { age: null, freshness: 'unknown' }
    const same = (one: View, two: View) => { try { assert.deepEqual(one, two); return true } catch { return false } }
    if (!back) return same(view, full) ? undefined : 'readers differ'
    return same(view, { ...full, ...noAge, progress: full.progress && { ...full.progress, ...noAge } }) ? undefined : 'age from a clock that went back'
  }
  if (view.coverage === 'complete') return 'false completeness'
  if (view.freshness === 'fresh' || view.progress?.freshness === 'fresh') return 'called current offline'
  if (s.link === 'lost' && (view.phase !== null || view.exit !== null || view.verified !== null || !view.started || view.freshness !== 'unknown')) return 'start shown as activity'
  if (!s.saved) return
  if (s.saved.of === 'y') return 'another attempt'
  if (s.saved.access !== s.access) return 'old permission'
  if (back && (view.age !== null || view.freshness !== 'unknown' || (view.progress && view.progress.freshness !== 'unknown'))) return 'age from a clock that went back'
  if (view.position !== s.saved.position) return 'false position'
  const at = view.position
  if (view.phase !== (at >= 5 ? 'waiting' : 'running') || view.waits.join() !== (at >= 5 ? 'review' : '')) return 'wrong phase'
  if (view.exit !== (at === 6 ? 0 : null) || view.verified !== (at === 6 ? true : null)) return 'wrong evidence'
  // The estimate of row 3 or 4, and its real age.
  const percent = percents[view.position], seen = view.position === 3 ? 30 : 40
  if ((view.progress?.percent ?? null) !== (percent === 60 && s.saved.changed ? 70 : percent)) return 'wrong estimate'
  if (view.progress && view.progress.age !== (s.time >= seen && !back ? s.time - seen : null)) return 'wrong age'
}

function explore(weaker?: Weaker, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(typeof next.answer === 'string' ? action.do + ' ' + next.answer : next.answer.from + ' ' + next.answer.view.coverage)
    const fault = broken(before, action, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, answers, found }
    if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found }
}

test('BO-32 recovery: a checkpoint at 5 answers from its own place, and an empty machine knows only the start', () => {
  const full = logs[0][6], at5 = checkpoint(full, 5, 1), ask = { access: 1, of: X, through: 6, asOf: 80, maxAge: 15, wants: 'tests' }
  const dated = resumeProjection(ask, null, at5), again = resumeProjection(ask, full, at5)
  assert.ok(typeof dated === 'object' && typeof again === 'object')
  assert.deepEqual([dated.from, dated.view.position, dated.view.phase, dated.view.coverage, dated.view.freshness, dated.view.exit], ['dated', 5, 'waiting', 'partial', 'stale', null])
  assert.deepEqual([again.from, again.view.coverage, again.view.exit, again.view.verified], ['checkpoint', 'complete', 0, true])
  assert.equal(resumeProjection({ ...ask, through: 4 }, null, at5), 'unavailable')
  const other = resumeProjection(ask, logs[1][6], at5)
  assert.equal(typeof other === 'object' && other.from, 'replay')
  const empty = resumeProjection({ ...ask, started: X }, null, null)
  assert.ok(typeof empty === 'object')
  assert.deepEqual(empty.view, { position: 0, phase: null, waits: [], started: true, progress: null, exit: null, verified: null, gaps: [], unclear: [], coverage: 'partial', age: null,
    freshness: 'unknown' })
  assert.equal(resumeProjection({ ...ask, started: Y }, null, null), 'unavailable')
  // The row is from 10 and was saved at 40. At 20 the clock is wrong, and 10 is no age.
  const early = (weaker?: Weaker, access = 1) => {
    const answer = resumeProjection({ ...ask, access, through: 1, asOf: 20 }, null, checkpoint({ ...log(1, false), asOf: 40 }, 1, 1), weaker)
    return typeof answer === 'object' ? [answer.view.age, answer.view.freshness] : answer
  }
  assert.deepEqual([early(), early('ignore the saved clock'), early(undefined, 2)], [[null, 'unknown'], [10, 'stale'], 'unavailable'])
  // The saved check was for tests. A question about lint gets no yes from it, and its own limit of age.
  const lint = (weaker?: Weaker) => { const answer = resumeProjection({ ...ask, wants: 'lint' }, null, checkpoint(full, 6, 1), weaker); return typeof answer === 'object' && answer.view.verified }
  assert.deepEqual([lint(), lint('the question of the checkpoint')], [null, true])
})

// Two epochs of one source. Every checkpoint has to give the answer of the full replay.
function epochs(weaker?: Weaker) {
  const each = [null, ['E1', 1, 1], ['E1', 2, 1], ['E1', 1, 2], ['E2', 1, 1], ['E2', 2, 1]] as const
  let count = 0, wrong = 0, unknown = 0
  for (let code = 0; code < 6 ** 4; code++) for (const time of [null, 5, 10, 20, 50]) for (const kind of ['wait', 'progress'] as const) {
    if (weaker && wrong) return [count, unknown, wrong]
    const list = [0, 1, 2, 3].map(i => each[Math.floor(code / 6 ** i) % 6]), saved = list.filter(row => row !== null)
    if (new Set(saved).size < saved.length) continue
    // The percentage of a row is its place in the list above.
    const rows = list.flatMap((row, i): Row[] => row ? [{ ...runner, epoch: row[0], seq: row[1], revision: row[2], position: i + 1, observed: row[0] === 'E1' ? 10 : time,
      ...(kind === 'wait' ? { kind, reason: row.join('/') } : { kind, percent: each.indexOf(row) }) }] : [])
    const input: Input = { ...nothing, through: 4, last: 4, rows, ends: [{ ...X, source: 'runner', epoch: 'E1', position: 4, throughSeq: 2 }] }, view = show(input, weaker)
    // The newest revision of each number of one epoch, in order.
    const best = (name: string) => [1, 2].flatMap(seq => saved.filter(row => row[0] === name && row[1] === seq).sort((a, b) => b[2] - a[2]).slice(0, 1)), old = best('E1'), late = best('E2')
    const both = old.length > 0 && late.length > 0, chosen = !both ? [...old, ...late] : time === null || time === 10 ? [] : time > 10 ? late : old
    const latest = late.length ? time === null ? null : Math.max(time, old.length ? 10 : 0) : old.length ? 10 : null, has = (rows: typeof old, seq: number) => rows.some(row => row[1] === seq)
    const gaps = [!has(old, 1) && '["runner","E1"] 1', !has(old, 2) && '["runner","E1"] 2', has(late, 2) && !has(late, 1) && '["runner","E2"] 1'].filter(Boolean)
    count++
    if (kind === 'wait' ? view.waits.join() !== chosen.map(row => row.join('/')).join() || view.progress : view.waits.length || (view.progress?.percent ?? null) !== (chosen.length ?
      each.indexOf(chosen.at(-1)!) : null)) wrong++
    if (view.unclear.join() !== (both && !chosen.length ? kind === 'wait' ? 'phase' : 'progress' : '') || view.age !== (latest === null || latest > 45 ? null : 45 - latest)) wrong++
    if (view.gaps.join() !== gaps.join() || (view.coverage === 'complete') !== (!gaps.length && !late.length)) wrong++
    if (view.unclear.length) unknown++
    for (const position of [1, 2, 3, 4]) {
      const again = resumeProjection({ ...input, access: 1 }, input, checkpoint(input, position, 1), weaker)
      if (typeof again !== 'object' || again.from !== 'checkpoint' || JSON.stringify(again.view) !== JSON.stringify(view)) wrong++
    }
  }
  return [count, unknown, wrong]
}

test('BO-32 refused: a guess about the newest source, an old wait, a replaced end mark and an impossible percentage', () => {
  const row = (position: number, seq: number, more: object) => ({ ...runner, position, seq, observed: position, ...more }) as Row, at9 = { through: 9, last: 9 }
  // E1 waits. E2 was saved later, but nobody knows when it started.
  const rows = [row(1, 1, { kind: 'wait', reason: 'review' }), row(2, 1, { epoch: 'E2', kind: 'start', observed: null })]
  const told = (weaker?: Weaker) => { const { phase, unclear, freshness } = show({ rows, ...at9 }, weaker); return [phase, unclear.join(), freshness] }
  assert.deepEqual([told(), told('the stream that was saved last is newest')[0], told('an event without a time is ignored')[2]], [[null, 'phase', 'unknown'], 'running', 'stale'])
  const story = [row(1, 1, { kind: 'wait', reason: 'old' }), row(2, 2, { kind: 'resume' }), row(3, 3, { kind: 'wait', reason: 'review' }), row(4, 4, { kind: 'beat' }),
    row(5, 5, { kind: 'wait', reason: 'budget' }), row(6, 6, { kind: 'wait', reason: 'review' })]
  const waits = (weaker?: Weaker) => show({ rows: story, ...at9 }, weaker).waits
  assert.deepEqual([waits(), waits('only the last wait'), waits('old waits count')], [['review', 'budget'], ['review'], ['old', 'review', 'budget']])
  // The mark that was saved last says 5. Event 6 is a contradiction. With 6 as the last mark all is well.
  const mark = (position: number, throughSeq: number): End => ({ ...X, source: 'runner', epoch: 'E1', position, throughSeq })
  const closed = (ends: End[], weaker?: Weaker) => show({ rows: story, ends, ...at9 }, weaker).coverage
  assert.deepEqual([closed([mark(8, 6), mark(9, 5)]), closed([mark(9, 5), mark(8, 6)], 'any end mark counts'), closed([mark(9, 6), mark(8, 9)])], ['partial', 'complete', 'complete'])
  assert.equal(show({ rows: [row(1, 0, { kind: 'start' }), row(2, 1, { kind: 'beat' })], ends: [mark(3, 1)], ...at9 }).coverage, 'complete')
  for (const percent of [0, 100]) assert.equal(show({ rows: [row(1, 1, { kind: 'progress', percent })], ...at9 }).progress!.percent, percent)
  for (const percent of [-1, 101, 1.5]) {
    const view = (weaker?: Weaker) => show({ rows: [row(1, 1, { kind: 'progress', percent: 30 }), row(2, 2, { kind: 'progress', percent })], ...at9 }, weaker).progress!.percent
    assert.deepEqual([view(), view('an impossible percent counts')], [null, percent])
  }
  // Two streams whose names look alike when a space joins them. Event 2 of one does not complete the other.
  const alike = [row(1, 1, { source: 'a b', epoch: 'c', kind: 'start' }), row(2, 2, { source: 'a', epoch: 'b c', kind: 'beat' })]
  assert.deepEqual([show({ rows: alike, ...at9 }).gaps, show({ rows: alike, ...at9 }, 'names joined by a space').gaps], [['["a","b c"] 1'], []])
  // The runner reported an end without a code. The check still names the bytes.
  const { exit, verified } = show({ terminal: { ...exited, exit: null }, checks: [passed], ...at9 })
  assert.deepEqual([exit, verified], [null, true])
})

test('BO-32 bounded: two epochs with equal numbers stay apart, also after every checkpoint', () => {
  assert.deepEqual(epochs(), [5_010, 1_632, 0])
  for (const weaker of ['one number line for all epochs', 'the stream that was saved last is newest', 'an event without a time is ignored',
    'only the last wait'] as const) assert.ok(epochs(weaker)[2] > 0, weaker)
})

test('BO-32 bounded: every reachable state of one log, one checkpoint and one connection', () => {
  const { states, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [19_072, 216_512])
  for (const outcome of ['checkpoint partial', 'checkpoint complete', 'replay partial', 'replay complete', 'dated partial', 'start only partial', 'read unavailable',
    'read bad-position']) assert.ok(answers.has(outcome), outcome)
})

test('BO-32 negative control: each weaker rule breaks its promise', () => {
  for (const weaker of ['corrections reach back', 'any attempt', 'gaps in positions', 'no end mark needed', 'a beat refreshes the estimate', 'the first revision stays', 'arrival order',
    'future age is zero'] as const)
    assert.ok(replays(weaker).wrong > 0, weaker)
  for (const weaker of ['exit zero verifies', 'any digest', 'any check scope', 'checks of any attempt', 'checks after the cut', 'the first check counts',
    'unfinished is a failure', 'an unnamed check is dropped'] as const) assert.ok(evidence(weaker).wrong > 0, weaker)
  const readers: Partial<Record<Weaker, string>> = { 'a newer checkpoint': 'readers differ', 'any format': 'readers differ', 'any checkpoint scope': 'another attempt',
    'ignore the prefix': 'readers differ',
    'offline is current': 'false completeness', 'offline stays fresh': 'called current offline', 'a start means active': 'start shown as activity',
    'ignore the saved clock': 'age from a clock that went back', 'any access generation': 'old permission' }
  for (const [weaker, fault] of Object.entries(readers)) assert.ok(explore(weaker as Weaker, fault).found.has(fault), weaker)
  // The process ended well, but the only check that passed looked at other bytes.
  const green = { terminal: exited, checks: [{ ...passed, digest: 'Y' }], through: 2, last: 2 }
  assert.deepEqual([show(green).verified, show(green, 'exit zero verifies').verified], [null, true])
})
