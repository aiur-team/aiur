import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-06.md, integration/reviews/01-13.md (V1-06-A to C),
// integration/FRESHNESS.md, components/main-branch-health/src/health.ts and observe.ts.
// Domain of one listing: 21 histories of up to two attempts of the required build, 5 states of the required tests, 7 lookalikes (none, other producer, other
// kind or a longer name, green or red), results that nobody knows such as the word constructor, a green or no earlier commit, orders known or not, one row hidden or none, and every order of the rows. Without a lookalike
// or an earlier commit also: a copied row, a contradicting copy, and another attempt with the same order.
// Domain of a read: commits A (green) and B, one push, one rule change that adds tests, a build, its queued rerun and one test run on B that starts when the rules need it and can only succeed,
// each of six reads answered or lost, two rounds, two reads in a row, a reader that stops, one late green event for A, and every order.
export const contract = {
  owner: 'BO-06',
  scope: 'What one reader may say about the required checks of the newest commit on one branch while commits, rules and check runs move.',
  assumptions: [
    'The repository tells the truth in each single read: the tip, the rules, and the runs of one commit at that moment.',
    'It proves who produced a run, and says when a listing has another page.',
    'For scoped checks the reader binds the workflow, event and ref to the source. An unresolved match makes coverage incomplete.',
    'A commit identity never means two commits, and a rule revision never means two sets of rules.',
  ],
  invariants: [
    'Pass means: every required check, from its required producer, had a newest successful attempt on this commit during this read.',
    'Fail, pending and missing are also facts. If a page or an order is unknown, the verdict is unknown.',
    'One verdict covers one commit and one set of rules. If either moved while pages were read, the mixed result is dropped.',
    'A result for an older commit is history. It never fills a gap of the current commit.',
    'Only a finished read changes the current verdict. A failed or stopped read removes it and keeps the last completed one as history.',
    'A row counts only for a source that is equal in kind, name and producer. A result with an unknown word is unknown, never a pass.',
    'When the policy requires a target push, even a newer merge queue result on the same commit cannot satisfy it.',
    'The order of the rows never changes the answer, and each unsatisfied check is named. Rows that contradict each other prove nothing.',
    'Rules that cannot be read are not an empty list. If the rules require nothing, the pass says so.',
  ],
  progress:
    'If the tip and the rules stop moving and every read is answered, one read tells the truth. It needs five answers, or six if tests are required too. If the rules differ or fail at the end of both rounds, the read ends as policy unknown.',
  exclusions: [
    'A new attempt that starts after its page was read. The verdict is true for the read, not for the next second, so landing asks again (BO-11).',
    'Why a check failed and who repairs it (BO-34), when to read again (BO-17), and the notice after a recovery.',
    'Skipped and neutral runs. They are unknown here and in the merged reducer. A repository that accepts them needs an owner decision.',
    'A branch that moves away and back to the same commit during one read. The verdict still describes that commit.',
    'Page size, retry of one page and the page limit. A lost page stands for each of these.',
  ],
  tickets: {
    'V1-06-A': 'health, the whole rule for one listing: B queued is pending, absent on a complete listing is missing, and no incomplete or unordered listing passes.',
    'V1-06-B': 'step with read: tip and rules are read again after the last page. A move gives tipChanged, unreadable or restless rules give policyUnknown.',
    'V1-06-C': 'step with read and event: the view keeps the last completed tip apart from the current one, and a late event for A changes nothing.',
  },
} as const

export type Row = { sha: string, source: string, attempt: string, order?: number, result: string }
const meaning = { success: 'pass', failure: 'fail', error: 'fail', timed_out: 'fail', action_required: 'fail', startup_failure: 'fail', stale: 'fail', cancelled: 'fail',
  pending: 'pending', queued: 'pending', in_progress: 'pending', waiting: 'pending', requested: 'pending' } as const
// Only the words of this list have a meaning. An object also inherits words such as constructor.
const meanings = new Map<string, Verdict>(Object.entries(meaning))
export type Verdict = 'pass' | 'pending' | 'missing' | 'unknown' | 'fail'
const worst: readonly Verdict[] = ['pass', 'pending', 'missing', 'unknown', 'fail']
export type WeakerHealth = 'any success wins' | 'last row wins' | 'ignore the producer' | 'ignore the kind' | 'trust the first copy' |
  'an earlier commit fills a gap' | 'a longer name matches' | 'an inherited word is a result' | 'hidden rows are absent' | 'guess the order'

/** The verdict of one listing. A source is kind, name and producer together, such as check/build/ci. A name with a slash is refused here. */
export function health(tip: string, required: readonly string[] | null, rows: readonly Row[], complete: boolean,
  weaker?: WeakerHealth): { verdict: Verdict | 'policyUnknown', reasons: string[] } {
  if (!required ||
    required.some(source => !/^(check|status)\//.test(source) || source.split('/').length !== 3 || source.split('/').some(part => !part.trim()))) return { verdict: 'policyUnknown', reasons: ['rules not readable'] }
  if (!tip.trim()) return { verdict: 'unknown', reasons: ['tip not known'] }
  if (!complete && weaker !== 'hidden rows are absent') return { verdict: 'unknown', reasons: ['listing incomplete'] }
  if (!required.length) return { verdict: 'pass', reasons: ['no check is required'] }
  const but = (part: number, source: string) => source.split('/').filter((_, i) => i !== part).join('/')
  // The whole source is equal. A longer name is another source.
  const same = (a: string, b: string) => a === b || (weaker === 'ignore the kind' && but(0, a) === but(0, b)) ||
    (weaker === 'ignore the producer' && but(2, a) === but(2, b)) || (weaker === 'a longer name matches' && a.startsWith(b + '/'))
  const one = (source: string): Verdict => {
    const attempts = new Map<string, Row>()
    for (const row of rows) {
      if (!same(row.source, source) || (row.sha !== tip && weaker !== 'an earlier commit fills a gap')) continue
      if (!row.attempt.trim() || (row.order !== undefined && !Number.isSafeInteger(row.order))) return 'unknown'
      const key = [row.sha, row.source, row.attempt].join(), copy = attempts.get(key)
      if (copy && weaker !== 'trust the first copy' && (copy.result !== row.result || copy.order !== row.order)) return 'unknown'
      if (!copy) attempts.set(key, row)
    }
    const own = [...attempts.values()]
    if (!own.length) return 'missing'
    if (weaker === 'any success wins' && own.some(row => row.result === 'success')) return 'pass'
    const ordered = own.every(row => row.order !== undefined) && new Set(own.map(row => row.order)).size === own.length
    if (own.length > 1 && !ordered && weaker !== 'guess the order' && weaker !== 'last row wins') return 'unknown'
    const newest = ordered && weaker !== 'last row wins' ? own.reduce((a, b) => b.order! > a.order! ? b : a) : own[own.length - 1]
    if (weaker === 'an inherited word is a result') return (meaning as Record<string, Verdict>)[newest.result] ?? 'unknown'
    return meanings.get(newest.result) ?? 'unknown'
  }
  const found = required.map(source => ({ source, is: one(source) }))
  return { verdict: found.reduce<Verdict>((a, { is }) => worst.indexOf(is) > worst.indexOf(a) ? is : a, 'pass'),
    reasons: found.filter(({ is }) => is !== 'pass').map(({ source, is }) => source + ' ' + is) }
}

// Attempts as letters, oldest first: q queued, s success, f failure, u a word that nobody knows. Empty means that no run exists.
type Runs = string
type Sha = 'A' | 'B'
type Seen = { sha: Sha, verdict: ReturnType<typeof health>['verdict'] }
type Read = { sha: Sha, rules: 1 | 2 | 0, round: number, build: Runs | 'lost' | null, tests: Runs | 'lost' | null, rulesAfter: 1 | 2 | 'lost' | null
  // What really happened since this read began, for the judge only: rules in force at the last page, and each newest result that was true.
  law: 1 | 2, facts: readonly string[] }
export type State = { tip: Sha, rules: 1 | 2, build: Runs, tests: Runs, reads: number, read: Read | null, now: Seen | 'unverified' | null, last: Seen | null }
export type Action = { do: 'push' | 'change rules' | 'restart' } | { do: 'start' | 'finish', check: 'build' | 'tests', result?: 's' | 'f' } |
  { do: 'event', sha: Sha, result: 's' } | { do: 'read', answered: boolean }
export type WeakerRead = 'skip the last tip read' | 'skip the last rule read' | 'a lost page is empty' | 'keep the old pass when a read fails' |
  'an event is a verdict' | 'forget the last result' | 'keep the old pass after a restart'
export const start: State = { tip: 'A', rules: 1, build: '', tests: '', reads: 0, read: null, now: null, last: null }

const needs = (rules: number) => rules === 2 ? ['check/build/ci', 'check/tests/ci'] : ['check/build/ci']
const runsOf = (s: State, sha: Sha, check: 'build' | 'tests') => sha === 'B' ? s[check] : check === 'build' ? 's' : ''
const rowsOf = (sha: Sha, check: string, runs: Runs): Row[] => [...runs].map((letter, order) =>
  ({ sha, source: 'check/' + check + '/ci', attempt: check + order, order, result: letter === 's' ? 'success' : letter === 'f' ? 'failure' : letter === 'u' ? 'constructor' : 'queued' }))
const newestFacts = (s: State, sha: Sha) => (['build', 'tests'] as const).map(check => 'check/' + check + '/ci ' + (runsOf(s, sha, check).at(-1) ?? 'none'))

/** One move of the world, or the next single read of the reader. undefined: this cannot happen now. */
export function step(s: State, a: Action, weaker?: WeakerRead): { state: State, answer: string } | undefined {
  // Keep the judge's record of what became true during this read.
  const to = (change: Partial<State>, answer: string) => {
    const state = { ...s, ...change }
    if (state.read) state.read = { ...state.read, facts: [...new Set([...state.read.facts, ...newestFacts(state, state.read.sha)])].sort() }
    return { state, answer }
  }
  const next = (read: Partial<Read>, answer: string) => to({ read: { ...s.read!, ...read } }, answer)
  const end = (now: State['now'], answer: string) => {
    const old = s.now && s.now !== 'unverified' && ['pass', 'fail'].includes(s.now.verdict) ? s.now : s.last
    return to({ read: null, last: weaker === 'forget the last result' ? s.last : old, now: now === 'unverified' && weaker === 'keep the old pass when a read fails' ? s.now : now }, answer)
  }
  switch (a.do) {
    case 'push': return s.tip === 'A' ? to({ tip: 'B' }, 'done') : undefined
    case 'change rules': return s.rules === 1 ? to({ rules: 2 }, 'done') : undefined
    case 'start': return s.tip === 'B' && !s[a.check].endsWith('q') && (a.check === 'build' ? s.build.length < 2 : s.tests === '' && s.rules === 2) ? to({ [a.check]: s[a.check] + 'q' }, 'done') : undefined
    case 'finish': return s[a.check] === 'q' ? to({ [a.check]: a.result }, 'done') : undefined
    // The reader stops in the middle of a read. What it had read is gone.
    case 'restart': return !s.read ? undefined
      : weaker === 'keep the old pass after a restart' ? to({ read: null }, 'restarted') : end('unverified', 'restarted')
    case 'event': return to(weaker === 'an event is a verdict' ? { now: { sha: s.tip, verdict: 'pass' } } : {}, 'noted')
    case 'read': {
      const read = s.read
      if (!read) {
        if (s.reads === 2) return
        if (!a.answered) return { ...end('unverified', 'unavailable'), state: { ...end('unverified', '').state, reads: s.reads + 1 } }
        return to({ reads: s.reads + 1, read: { sha: s.tip, rules: 0, round: 1, build: null, tests: null, rulesAfter: null, law: s.rules, facts: [] } }, 'tip')
      }
      const page = (check: 'build' | 'tests') => next({ [check]: a.answered ? runsOf(s, read.sha, check) : 'lost', law: s.rules }, a.answered ? 'page' : 'page lost')
      if (!read.rules) return a.answered ? next({ rules: s.rules }, 'rules') : end('unverified', 'policyUnknown')
      if (read.build === null) return page('build')
      if (read.tests === null && read.rules === 2) return page('tests')
      if (read.rulesAfter === null && weaker !== 'skip the last rule read') return next({ rulesAfter: a.answered ? s.rules : 'lost' }, 'rules again')
      if (weaker !== 'skip the last tip read') {
        if (!a.answered) return end('unverified', 'unavailable')
        if (s.tip !== read.sha) return end('unverified', 'tipChanged')
      }
      if (read.rulesAfter !== null && read.rulesAfter !== read.rules)
        return read.round === 2 ? end('unverified', 'policyUnknown') : next({ rules: 0, build: null, tests: null, rulesAfter: null, round: 2 }, 'again')
      const complete = weaker === 'a lost page is empty' || (read.build !== 'lost' && read.tests !== 'lost')
      const rows = (['build', 'tests'] as const).flatMap(check => rowsOf(read.sha, check, read[check] === 'lost' ? '' : read[check] ?? ''))
      const { verdict } = health(read.sha, needs(read.rules), rows, complete)
      return end({ sha: read.sha, verdict }, verdict)
    }
  }
}

// Written from the promises, on what the world really did during the read. It never calls step or health.
function broken(before: State, a: Action, after: State) {
  const old = before.now === 'unverified' ? null : before.now
  if (after.now === before.now) return ['read', 'restart'].includes(a.do) && !after.read && old ? 'old result shown as current' : undefined
  if (a.do !== 'read' && !(a.do === 'restart' && after.now === 'unverified')) return 'shown without a read'
  if (old && (old.verdict === 'pass' || old.verdict === 'fail') && after.last !== old) return 'history lost'
  if (after.last !== before.last && after.last !== old) return 'history invented'
  if (after.now === 'unverified' || after.now === null) return
  const { sha, verdict } = after.now, { facts, law } = before.read!, required = needs(law)
  if (sha !== before.tip) return 'verdict for a moved tip'
  const was = (source: string, end: string) => facts.includes(source + ' ' + end)
  if (verdict === 'pass' && !required.every(source => was(source, 's'))) return 'false pass'
  if (verdict === 'fail' && !required.some(source => was(source, 'f'))) return 'false failure'
  if (verdict === 'missing' && !required.some(source => was(source, 'none'))) return 'false absence'
  if (verdict === 'pending' && !required.some(source => was(source, 'q'))) return 'false pending'
}

const actions: Action[] = [{ do: 'push' }, { do: 'change rules' }, { do: 'restart' }, { do: 'event', sha: 'A', result: 's' }, { do: 'read', answered: true }, { do: 'read', answered: false },
  ...(['build', 'tests'] as const).flatMap((check): Action[] => [{ do: 'start', check }, { do: 'finish', check, result: 's' }]), { do: 'finish', check: 'build', result: 'f' }]
function explore(weaker?: WeakerRead, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(next.answer)
    const fault = broken(before, action, next.state), key = JSON.stringify(next.state)
    if (fault) { found.add(fault); if (fault === stopAt) return { states: seen.size, steps, answers, found, all: queue } }
    else if (!seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found, all: queue }
}
const everything = explore()
function run(path: Action[], weaker?: WeakerRead) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, action.do)
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const ok: Action = { do: 'read', answered: true }, lost: Action = { do: 'read', answered: false }
const push: Action = { do: 'push' }, rules: Action = { do: 'change rules' }
const start_ = (check: 'build' | 'tests'): Action => ({ do: 'start', check }), finish = (check: 'build' | 'tests', result: 's' | 'f'): Action => ({ do: 'finish', check, result })

test('BO-06 allowed: green A, then B is missing, pending and green, with A kept as history', () => {
  const read = [ok, ok, ok, ok, ok]
  const { state } = run([...read, push, start_('build'), ...read])
  assert.deepEqual([state.now, state.last], [{ sha: 'B', verdict: 'pending' }, { sha: 'A', verdict: 'pass' }])
  assert.deepEqual(run([...read, push, start_('build'), finish('build', 's'), ...read]).state.now, { sha: 'B', verdict: 'pass' })
  assert.deepEqual(run([push, ...read]).state.now, { sha: 'B', verdict: 'missing' })
  // A passes and B is queued: the reason names B.
  const row = { sha: 'H', attempt: '1', order: 1, result: 'success' } as const
  assert.deepEqual(health('H', ['check/a/ci', 'check/b/ci'], [{ ...row, source: 'check/a/ci' }, { ...row, source: 'check/b/ci', result: 'queued' }], true),
    { verdict: 'pending', reasons: ['check/b/ci pending'] })
})

test('BO-06 refused: a moved tip, unreadable rules, a lost page, a lookalike and an older attempt', () => {
  assert.deepEqual(run([ok, ok, ok, push, ok, ok]).answers.at(-1), 'tipChanged')
  assert.deepEqual(run([ok, lost]).answers.at(-1), 'policyUnknown')
  assert.deepEqual(run([ok, ok, lost, ok, ok]).state.now, { sha: 'A', verdict: 'unknown' })
  const failed: Row = { sha: 'B', source: 'check/r/ci', attempt: '2', order: 2, result: 'failure' }
  const rows: Row[] = [failed, { ...failed, attempt: '1', order: 1, result: 'success' }, { ...failed, source: 'check/r/other', result: 'success' }]
  for (const list of [rows, rows.toReversed()]) assert.equal(health('B', ['check/r/ci'], list, true).verdict, 'fail')
  assert.equal(health('B', null, rows, true).verdict, 'policyUnknown')
  assert.deepEqual(health('B', [], [], true), { verdict: 'pass', reasons: ['no check is required'] })
  assert.equal(health('B', [], [], false).verdict, 'unknown')
})

test('BO-06 recovery: a timeout on B keeps A as history, new rules are read again, and a late green event clears nothing', () => {
  const read = [ok, ok, ok, ok, ok]
  assert.deepEqual([run([...read, push, lost]).state.now, run([...read, push, lost]).state.last], ['unverified', { sha: 'A', verdict: 'pass' }])
  const failed = run([push, start_('build'), finish('build', 'f'), ...read, { do: 'event', sha: 'A', result: 's' }])
  assert.deepEqual(failed.state.now, { sha: 'B', verdict: 'fail' })
  const changed = run([ok, ok, rules, ok, ok, ok, ok, ok, ok, ok, ok])
  assert.deepEqual([changed.answers[5], changed.state.now], ['again', { sha: 'A', verdict: 'missing' }])
  const stopped = run([...read, push, ok, ok, { do: 'restart' }]).state
  assert.deepEqual([stopped.now, stopped.last], ['unverified', { sha: 'A', verdict: 'pass' }])
  assert.equal(run([ok, ok, ok, lost, ok, ok, ok, lost, ok]).answers.at(-1), 'policyUnknown')
})

function permutations<T>(list: readonly T[]): T[][] {
  return list.length < 2 ? [[...list]] : list.flatMap((item, i) => permutations(list.filter((_, j) => j !== i)).map(rest => [item, ...rest]))
}
function listings(weaker?: WeakerHealth, stopAt?: string) {
  const histories = ['', ...'qsfu', ...[...'qsfu'].flatMap(a => [...'qsfu'].map(b => a + b))]
  const found = new Set<string>(), verdicts: Record<string, number> = {}
  let count = 0
  const twins = [null, ...['check/build/fork', 'status/build/ci', 'check/build/ci/other'].flatMap(source =>
    (['success', 'failure'] as const).map(result => ({ source, result })))]
  const noises = [null, {}, { result: 'success' }, { attempt: 'other', result: 'success' }] as const
  for (const build of histories) for (const tests of ['', ...'qsfu'])
    for (const twin of twins) for (const old of ['', 's']) for (const ordered of [true, false]) for (const noise of noises) {
    if (noise && (twin || old || !build)) continue
    const own = rowsOf('B', 'build', build), copy = noise && { ...own.at(-1)!, ...noise }
    const all = [...own, ...rowsOf('B', 'tests', tests), ...rowsOf('A', 'build', old), ...(copy ? [copy] : []), ...(twin ? [{ sha: 'B', attempt: 't', order: 9, ...twin }] : [])]
      .map(row => ({ ...row, order: ordered ? row.order : undefined }))
    // A second row for the same attempt or order that is not a plain copy.
    const contradiction = copy && (copy.attempt === 'other' || copy.result !== own.at(-1)!.result)
    for (const hidden of [null, ...all.keys()]) for (const rows of permutations(all.filter((_, i) => i !== hidden))) {
      count++
      if (stopAt && found.has(stopAt)) return { count, verdicts, found: [...found] }
      const { verdict, reasons } = health('B', needs(2), rows, hidden === null, weaker)
      verdicts[verdict] = (verdicts[verdict] ?? 0) + 1
      // The truth is the last letter of each history. The listing only shows part of it.
      const ends = [build.at(-1), tests.at(-1)]
      if (verdict === 'pass' && (contradiction || !(ends[0] === 's' && ends[1] === 's'))) found.add('false pass')
      if (verdict === 'fail' && !ends.includes('f')) found.add('false failure')
      if (verdict === 'missing' && !ends.includes(undefined)) found.add('false absence')
      if (verdict === 'pending' && !ends.includes('q')) found.add('false pending')
      const words: Record<string, string> = { q: 'pending', f: 'fail', u: 'unknown', none: 'missing' }
      const open = ['build', 'tests'].flatMap((check, n) => ends[n] === 's' ? [] : ['check/' + check + '/ci ' + words[ends[n] ?? 'none']])
      if (hidden === null && ordered && !contradiction && ((verdict === 'unknown' && !ends.includes('u')) || reasons.join() !== open.join())) found.add('silent')
    }
  }
  return { count, verdicts, found: [...found].sort() }
}

test('BO-06 bounded: every listing, with one row hidden or none, in every row order', () => {
  const { count, verdicts, found } = listings()
  assert.deepEqual(found, [])
  assert.deepEqual([count, verdicts], [275_470, { pass: 4_168, fail: 45_724, pending: 12_288, missing: 2_036, unknown: 211_254 }])
})

test('BO-06 bounded: a target push and a same-commit success from the same app', () => {
  const app = 'check/build/ci', target = app + ':build:push:main'
  const unqualified = { sha: 'B', source: app, attempt: 'other', order: 3, result: 'success' }
  // App alone would clear the target before its first run. An unresolved origin leaves a coverage gap.
  assert.equal(health('B', [app], [unqualified], true).verdict, 'pass')
  assert.equal(health('B', [target], [unqualified], false).verdict, 'unknown')

  const histories = [
    ['', 'missing'], ['q', 'pending'], ['f', 'fail'], ['s', 'pass'],
    ['sq', 'pending'], ['sf', 'fail'], ['fs', 'pass'],
  ] as const
  for (const scope of ['build:merge_group:main', 'build:pull_request:main', 'build:push:other', 'docs:push:main']) {
    const sibling = { ...unqualified, source: app + ':' + scope }
    for (const [history, expected] of histories) {
      const runs = rowsOf('B', 'build', history).map(row => ({ ...row, source: target }))
      for (const rows of permutations([...runs, sibling])) {
        assert.equal(health('B', [target], rows, true).verdict, expected)
        assert.equal(health('B', [target], rows, false).verdict, 'unknown')
        const unordered = rows.map(row => ({ ...row, order: undefined }))
        assert.equal(health('B', [target], unordered, true).verdict, runs.length > 1 ? 'unknown' : expected)
      }
    }
  }
})

test('BO-06 bounded: every reachable state of two reads against a moving branch', () => {
  const { states, steps, answers, found } = everything
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [66_894, 345_567])
  for (const outcome of ['pass', 'fail', 'pending', 'missing', 'unknown', 'tipChanged', 'policyUnknown', 'unavailable', 'again', 'noted']) assert.ok(answers.has(outcome), outcome)
})

test('BO-06 progress: when nothing moves, five answered reads tell the truth, or six if tests are required', () => {
  let checked = 0
  for (const from of everything.all) {
    if (from.read || from.reads === 2) continue
    checked++
    let state = from, reads = 0
    do { state = step(state, ok)?.state ?? start; reads++ } while (state.read)
    assert.equal(reads, from.rules === 2 ? 6 : 5)
    const ends = from.tip === 'A' ? ['s', undefined] : [from.build.at(-1), from.tests.at(-1)], needed = ends.slice(0, from.rules)
    const verdict = needed.includes('f') ? 'fail' : needed.includes(undefined) ? 'missing' : needed.includes('q') ? 'pending' : 'pass'
    assert.deepEqual(state.now, { sha: from.tip, verdict })
  }
  assert.equal(checked, 207)
})

test('BO-06 refused: a blank or absent part, a wrong number and an unknown result never pass', () => {
  const row: Row = { sha: 'B', source: 'check/r/ci', attempt: '1', order: 1, result: 'success' }, one = (change: Partial<Row>) => health('B', ['check/r/ci'], [{ ...row, ...change }], true).verdict
  assert.deepEqual([one({}), one({ order: undefined })], ['pass', 'pass'])
  for (const change of [{ attempt: '' }, { attempt: ' ' }, { order: NaN }, { order: 1.5 }, { result: 'skipped' }, { result: 'neutral' },
    ...['constructor', 'toString', '__proto__', ''].map(result => ({ result }))]) assert.equal(one(change), 'unknown')
  assert.deepEqual([one({ sha: '' }), one({ source: 'check/r/' }), one({ result: 'cancelled' })], ['missing', 'missing', 'fail'])
  // A fourth part makes another source, for the row and for the rule.
  assert.deepEqual([one({ source: 'check/r/ci/other' }), health('B', ['check/r/ci/other'], [{ ...row, source: 'check/r/ci/other' }], true).verdict], ['missing', 'policyUnknown'])
  assert.equal(health(' ', ['check/r/ci'], [{ ...row, sha: ' ' }], true).verdict, 'unknown')
  for (const source of ['other/r/ci', 'check/r/', '/r/ci', 'check//ci', 'r']) assert.equal(health('B', [source], [{ ...row, source }], true).verdict, 'policyUnknown')
})

test('BO-06 negative control: each weaker rule breaks its promise', () => {
  const reducer: Record<WeakerHealth, string> = { 'any success wins': 'false pass', 'last row wins': 'false pass', 'ignore the producer': 'false pass', 'ignore the kind': 'false pass',
    'trust the first copy': 'false pass',
    'a longer name matches': 'false pass', 'an inherited word is a result': 'false pass', 'an earlier commit fills a gap': 'false pass', 'hidden rows are absent': 'false absence', 'guess the order': 'false pass' }
  for (const [weaker, fault] of Object.entries(reducer)) assert.ok(listings(weaker as WeakerHealth, fault).found.includes(fault), weaker)
  const reader: Record<WeakerRead, string> = { 'skip the last tip read': 'verdict for a moved tip', 'skip the last rule read': 'false pass', 'a lost page is empty': 'false absence',
    'keep the old pass when a read fails': 'old result shown as current', 'an event is a verdict': 'shown without a read',
    'forget the last result': 'history lost', 'keep the old pass after a restart': 'old result shown as current' }
  for (const [weaker, fault] of Object.entries(reader)) assert.ok(explore(weaker as WeakerRead, fault).found.has(fault), weaker)
  // The visible harm: tests became required while the build page was read, and main still shows green.
  assert.deepEqual(run([ok, ok, rules, ok, ok], 'skip the last rule read').state.now, { sha: 'A', verdict: 'pass' })
})
