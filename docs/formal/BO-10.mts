import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-10.md, integration/methods.json (V1-10-C),
// integration/reviews/01-13.md (V1-10-A to D), integration/HARNESS.md. Compare against the public verify entry using the same subject.
// Domain of one requirement: three requirements (a commit check, a PR check, a PR screenshot), every history of up to two runs from 25 kinds
// (one right run and 24 that differ in one field or lack it), every such pair with a third run from the first 8 kinds, one receipt hidden or none, order known or not, two list orders.
// Domain of one inspection: heads B and C, one push, a test run with a queued rerun, a screenshot taken for A and once again for B,
// stored bytes that can change or vanish, five reads answered or lost, one saved old failure, and every order.
export const contract = {
  owner: 'BO-10',
  scope: 'Which required proofs a pull request has on its present head, from receipts and stored files that others made.',
  assumptions: [
    'The source of a receipt proves its producer, repository, pull request, commit, rules and checker. Text inside a report proves nothing.',
    'For a description check the host attests the text revision and checker. It rechecks authority and evidence inside a durable transaction.',
    'The source gives the attempt order where it knows it, and says when a receipt list is not whole.',
    'For a proposed merge the host independently binds the job to its checkout and reads the current target and Git object before and after.',
    'A digest names one content. The scope hash covers the changed files and every approved revision from another repository.',
  ],
  invariants: [
    'Satisfied means, for the moment when its page was read: the newest run of this kind, name and producer on this head succeeded, under the approved checker.',
    'A PR proof also has the same repository, PR, scope and rules. A stored file also has bytes that match its digest.',
    'The newest run is chosen first and judged second. A narrower run hides an old success. A pending or cancelled check is unknown. Only a matching failure is red.',
    'A tested PR merge has the proposed commit and tree, with the current target first and submitted head second, whatever base the event named.',
    'A run that does not say its PR, repository, commit or source could belong here. If it is the newest one, the answer is unknown. A run of another known PR changes nothing, and a commit check does not need a PR.',
    'A list with a gap, an unknown order or an unreadable file gives unknown. Changed bytes give invalid evidence.',
    'Old proof is called stale and absent proof is called missing. Each requirement is in exactly one list.',
    'A description edit invalidates only its own check. Two readers and a restart may request one replacement, and none while that revision is already being checked.',
    'A report names one head, and that head was still the head after the last receipt was read.',
  ],
  progress: 'If the head stays, all receipts are readable and the last run of each requirement is right, one inspection of five answers reports every requirement as satisfied.',
  exclusions: [
    'Whether a screenshot looks right and whether the requirements are the right ones (reviewer and BO-14).',
    'Reuse of a result from another head with the same tree. This specification calls it stale.',
    'A push after the last head read, a rerun after its page was read, and a file that changes after it was read. The queue checks again when it submits (BO-11).',
    'New rules or a new scope during an inspection. The caller names both, and must ask again when they change.',
    'CI execution, restart policy, journal durability and the actual protected write (BO-11).',
    'How a real host signs receipts, and how a digest is computed (live check of the host).',
  ],
  tickets: {
    'V1-10-A': 'verify: tests at B satisfy tests, a screenshot at A is stale for B, and another PR, rule revision or producer satisfies nothing. A description-only edit preserves independent checks.',
    'V1-10-B': 'verify with bytes: matching bytes validate, changed bytes give invalidEvidence, and absent storage gives unknown.',
    'V1-10-C': 'verify and the action ask: the newest attempt decides, a gap or a tie is unknown, and an old failure is not the current one. A rerun on stale text cannot hide active work on current text. A tested merge requires the actual checkout of that attempt.',
    'V1-10-D': 'step with inspect: the head is read again after all receipts. A push gives headChanged and no accepted proof.',
  },
} as const

export type Requirement = { kind: 'check' | 'artifact', context: string, producer: string, scope: 'commit' | 'pr', checkRef?: string, descriptionRev?: string | null }
export type Receipt = { repo: string, sha: string, kind: 'check' | 'artifact', context: string, producer: string, attempt: string, order?: number,
  result: 'success' | 'failure' | 'cancelled' | 'queued', pr?: number, scopeHash?: string, policyRev?: string, checkRef?: string, digest?: string, descriptionRev?: string }
export type Subject = { repo: string, pr: number, head: string, scopeHash: string, policyRev: string }
export type Bytes = 'match' | 'changed' | 'unreadable'
type List = 'satisfied' | 'missing' | 'stale' | 'failed' | 'unknown'
export type Report = { head: string } & Record<List, string[]>
export type Weaker = 'repo' | 'head' | 'pr' | 'scopeHash' | 'policyRev' | 'checkRef' | 'kind' | 'context' | 'producer' | 'result' | 'bytes' |
  'any success wins' | 'checker before newest' | 'a gap is nothing' | 'guess the order' | 'drop a run without its PR'
const fields = ['attempt', 'order', 'repo', 'sha', 'pr', 'kind', 'context', 'producer', 'result', 'scopeHash', 'policyRev', 'checkRef', 'digest', 'descriptionRev'] as const
const nameOf = (r: Requirement) => JSON.stringify([r.kind, r.context, r.producer])

/** Put each requirement in one list. A weaker name that is a field means: do not compare this field. */
export function verify(subject: Subject, required: readonly Requirement[], receipts: readonly Receipt[], complete: boolean,
  bytes: (digest: string) => Bytes, weaker?: Weaker): Report | 'invalidEvidence' {
  const report: Report = { head: subject.head, satisfied: [], missing: [], stale: [], failed: [], unknown: [] }
  const blank = [subject.repo, subject.head, subject.scopeHash, subject.policyRev, ...required.flatMap(r => [r.context, r.producer, r.checkRef ?? 'none'])].some(text => !text.trim())
  // Two requirements with one source would let one run satisfy both.
  if (!required.length || blank || !Number.isSafeInteger(subject.pr) || subject.pr < 1 || new Set(required.map(nameOf)).size !== required.length) return 'invalidEvidence'
  let broken = false
  // The same receipt can arrive twice.
  const single = receipts.filter((e, i) => !receipts.slice(0, i).some(other => fields.every(key => other[key] === e[key])))
  const place = (r: Requirement): List => {
    if (!complete && weaker !== 'a gap is nothing') return 'unknown'
    if (r.descriptionRev !== undefined && (!r.descriptionRev?.trim() || !r.checkRef?.trim())) return 'unknown'
    // Another known identity excludes a run. An absent one does not.
    const known = (key: 'repo' | 'sha' | 'pr' | 'kind' | 'context' | 'producer', e: Receipt) => e[key] !== undefined && String(e[key]).trim() !== ''
    const fits = (key: Parameters<typeof known>[0], wanted: string | number, e: Receipt) => weaker === (key === 'sha' ? 'head' : key) || e[key] === wanted ||
      (!known(key, e) && weaker !== 'drop a run without its PR')
    const names = ['repo', 'sha', 'kind', 'context', 'producer', ...(r.scope === 'pr' ? ['pr'] as const : [])] as const
    const certain = (e: Receipt) => names.every(key => known(key, e) || weaker === (key === 'sha' ? 'head' : key))
    const source = single.filter(e => (['kind', 'context', 'producer'] as const).every(key => fits(key, r[key], e)) && fits('repo', subject.repo, e) &&
      (r.scope === 'commit' || fits('pr', subject.pr, e)))
    let own = source.filter(e => fits('sha', subject.head, e))
    if (!own.length) return source.some(certain) ? 'stale' : source.length ? 'unknown' : 'missing'
    if (weaker === 'any success wins') own = own.filter(e => e.result === 'success').concat(own).slice(0, 1)
    if (weaker === 'checker before newest' && own.some(e => e.checkRef === r.checkRef)) own = own.filter(e => e.checkRef === r.checkRef)
    const orders = new Set(own.map(e => e.order)), attempts = new Set(own.map(e => e.attempt))
    if (own.some(e => !e.attempt || (e.order !== undefined && !Number.isSafeInteger(e.order)))) return 'unknown'
    if (own.length > 1 && weaker !== 'guess the order' && (orders.has(undefined) || orders.size < own.length || attempts.size < own.length)) return 'unknown'
    const newest = own.reduce((a, b) => (b.order ?? 0) >= (a.order ?? 0) ? b : a)
    if (!certain(newest)) return 'unknown'
    if (r.scope === 'pr') {
      const parts = (['scopeHash', 'policyRev'] as const).filter(key => weaker !== key)
      if (parts.some(key => !newest[key]?.trim())) return 'unknown'
      if (parts.some(key => newest[key] !== subject[key])) return 'stale'
    }
    if (r.checkRef !== undefined && newest.checkRef !== r.checkRef && weaker !== 'checkRef') return newest.checkRef === undefined ? 'unknown' : 'stale'
    if (r.descriptionRev !== undefined && r.descriptionRev !== newest.descriptionRev) return newest.descriptionRev?.trim() ? 'stale' : 'unknown'
    if (newest.result !== 'success' && weaker !== 'result') return newest.result === 'failure' ? 'failed' : 'unknown'
    if (r.kind === 'artifact' && weaker !== 'bytes') {
      const read = newest.digest === undefined ? 'unreadable' : bytes(newest.digest)
      if (read === 'changed') broken = true
      if (read !== 'match') return 'unknown'
    }
    return 'satisfied'
  }
  for (const r of required) report[place(r)].push(nameOf(r))
  return broken ? 'invalidEvidence' : report
}

const subject: Subject = { repo: 'r', pr: 17, head: 'B', scopeHash: 'h1', policyRev: 'p1' }
const requirements: Requirement[] = [{ kind: 'check', context: 'tests', producer: 'ci', scope: 'commit' },
  { kind: 'check', context: 'design', producer: 'ci', scope: 'pr', checkRef: 'k1' }, { kind: 'artifact', context: 'screenshot', producer: 'ci', scope: 'pr', checkRef: 'k1' }]
// One right run, and runs that differ from it in one field.
const kinds: Partial<Receipt>[] = [{}, { pr: undefined }, { repo: 'fork' }, { sha: 'A' }, { pr: 18 }, { scopeHash: 'h0' }, { policyRev: 'p0' }, { checkRef: 'k0' }, { checkRef: undefined },
  { kind: 'check' }, { kind: 'artifact' }, { context: 'lint' }, { producer: 'upload' }, { result: 'failure' }, { result: 'cancelled' }, { result: 'queued' }, { digest: 'changed' }, { digest: 'lost' },
  { repo: '' }, { sha: '' }, { context: '' }, { producer: ' ' }, { scopeHash: undefined }, { policyRev: undefined }, { digest: undefined }]
const store = (digest: string): Bytes => digest === 'd1' ? 'match' : digest === 'changed' ? 'changed' : 'unreadable'
const right = (r: Requirement): Omit<Receipt, 'attempt'> => ({ ...subjectFields, kind: r.kind, context: r.context, producer: r.producer, result: 'success', checkRef: 'k1', digest: 'd1' })
const subjectFields = { repo: 'r', sha: 'B', pr: 17, scopeHash: 'h1', policyRev: 'p1' }

// Written from the promises, on the runs that really happened in time order. It never calls verify.
function brokenPlace(r: Requirement, history: readonly Omit<Receipt, 'attempt'>[], result: ReturnType<typeof verify>) {
  // A run is ours, foreign, or it does not say. Only a run that says otherwise is out.
  type Run = typeof history[number]
  const says = (run: Run) => [[run.repo, 'r'], [run.kind, r.kind], [run.context, r.context], [run.producer, r.producer], ...(r.scope === 'pr' ? [[run.pr, 17]] : [])]
  const silent = (value: unknown) => value === undefined || value === '' || value === ' '
  const possible = history.filter(run => says(run).every(([value, ours]) => value === ours || silent(value)))
  const ours = (run?: Run) => run !== undefined && says(run).every(([value, own]) => value === own) && !silent(run.sha)
  const last = possible.filter(run => run.sha === 'B' || silent(run.sha)).at(-1)
  const approved = r.scope === 'commit' || (last?.scopeHash === 'h1' && last.policyRev === 'p1' && last.checkRef === 'k1')
  const proven = ours(last) && last?.result === 'success' && approved && (r.kind === 'check' || last.digest === 'd1')
  if (result === 'invalidEvidence') return r.kind === 'artifact' && ours(last) && last?.digest === 'changed' ? undefined : 'false alarm'
  const lists = (['satisfied', 'missing', 'stale', 'failed', 'unknown'] as const).filter(list => result[list].length)
  if (lists.length !== 1 || result[lists[0]].join() !== nameOf(r)) return 'not in one list'
  if (lists[0] === 'satisfied' && !proven) return 'false proof'
  if (lists[0] === 'missing' && possible.length) return 'false absence'
  if (lists[0] === 'failed' && !(ours(last) && approved && last?.result === 'failure')) return 'false failure'
  if (lists[0] === 'stale' && (last ? approved || !ours(last) : !possible.some(ours))) return 'false age'
}

function histories(weaker?: Weaker, stopAt?: string) {
  const found = new Set<string>(), counts: Record<string, number> = {}
  let count = 0, lists: number[][] = [[]]
  for (let size = 0; size <= 3; size++) {
    for (const list of lists) for (const r of requirements) for (const ordered of [true, false]) {
      const runs = list.map(kind => ({ ...right(r), ...kinds[kind] }))
      const receipts = runs.map((run, i) => ({ ...run, attempt: 'a' + i, ...(ordered && { order: i }) }))
      for (let hidden = -1; hidden < size; hidden++) for (const reverse of [false, true]) {
        const seen = receipts.filter((_, i) => i !== hidden), result = verify(subject, [r], reverse ? seen.reverse() : seen, hidden < 0, store, weaker)
        count++
        if (!weaker && !reverse && size < 3) assert.deepEqual(verify(subject, [r], [...seen, ...structuredClone(seen)], hidden < 0, store), result)
        const place = result === 'invalidEvidence' ? result : (['satisfied', 'missing', 'stale', 'failed', 'unknown'] as const).find(list => result[list].length)!
        counts[place] = (counts[place] ?? 0) + 1
        const fault = brokenPlace(r, runs, result) ?? (place !== 'satisfied' && ordered && hidden < 0 && list.at(-1) === 0 ? 'proof refused' : undefined)
        if (fault) found.add(fault)
        if (fault && fault === stopAt) return { count, counts, found }
      }
    }
    lists = lists.flatMap(list => kinds.slice(0, size < 2 ? kinds.length : 8).map((_, kind) => [...list, kind]))
  }
  return { count, counts, found }
}

// One inspection from an empty directory, while the pull request and the storage move.
// Letters are attempts, oldest first: q queued, s success, f failure.
export type State = { head: 'B' | 'C', tests: string, shot: 'A' | 'B', bytes: 'd1' | 'changed' | 'lost'
  read: { head: 'B' | 'C', tests?: string | 'lost', shot?: 'A' | 'B' | 'lost', bytes?: State['bytes'], facts: readonly string[] } | null, report: Report | string | null }
export type Action = { do: 'push' | 'start' | 'succeed' | 'fail' | 'capture' | 'alter' | 'delete' } | { do: 'inspect', answered: boolean } | { do: 'ask', attempt: 0 | 1, answered: boolean }
export type WeakerRead = 'keep the first head' | 'no answer means no change' | 'a saved run is current' | 'a receipt is the file'
export const start: State = { head: 'B', tests: '', shot: 'A', bytes: 'd1', read: null, report: null }
const both = [requirements[0], requirements[2]]

/** One move of the world, or the next single read of the inspection. undefined: this cannot happen now. */
export function step(s: State, a: Action, weaker?: WeakerRead): { state: State, answer: string } | undefined {
  const to = (change: Partial<State>, answer = 'done') => {
    const state = { ...s, ...change }
    // For the judge only: what was true at some moment of this inspection.
    const facts = [state.head === 'B' ? 'tests ' + (state.tests.at(-1) ?? 'none') : 'tests none', 'shot ' + state.shot, 'bytes ' + state.bytes]
    if (state.read) state.read = { ...state.read, facts: [...new Set([...state.read.facts, ...facts])].sort() }
    return { state, answer }
  }
  switch (a.do) {
    case 'push': return s.head === 'B' ? to({ head: 'C' }) : undefined
    case 'start': return s.head === 'B' && s.tests.length < 2 && !s.tests.endsWith('q') ? to({ tests: s.tests + 'q' }) : undefined
    case 'succeed': return s.tests === 'q' ? to({ tests: 's' }) : undefined
    case 'fail': return s.tests === 'q' ? to({ tests: 'f' }) : undefined
    case 'capture': return s.head === 'B' && s.shot === 'A' ? to({ shot: 'B', bytes: 'd1' }) : undefined
    case 'alter': return s.bytes === 'd1' ? to({ bytes: 'changed' }) : undefined
    case 'delete': return s.bytes !== 'lost' ? to({ bytes: 'lost' }) : undefined
    case 'ask': {
      // A helper holds an old failed attempt on B. This answer permits nothing by itself.
      if (s.tests[a.attempt] !== 'f') return
      if (weaker === 'a saved run is current') return to({}, 'current failure')
      if (!a.answered) return to({}, 'unknown')
      return to({}, s.head === 'B' && s.tests.length - 1 === a.attempt ? 'current failure' : 'superseded')
    }
    case 'inspect': {
      const read = s.read
      if (!read) return s.report === null ? a.answered ? to({ read: { head: s.head, facts: [] } }, 'head') : to({ report: 'headUnknown' }, 'headUnknown') : undefined
      if (read.tests === undefined) return to({ read: { ...read, tests: a.answered ? read.head === 'B' ? s.tests : '' : 'lost' } }, 'page')
      if (read.shot === undefined) return to({ read: { ...read, shot: a.answered ? s.shot : 'lost' } }, 'page')
      if (read.bytes === undefined) return to({ read: { ...read, bytes: a.answered ? s.bytes : 'lost' } }, 'file')
      if (weaker !== 'keep the first head' && !(weaker === 'no answer means no change' && !a.answered)) {
        if (!a.answered) return to({ read: null, report: 'headUnknown' }, 'headUnknown')
        if (s.head !== read.head) return to({ read: null, report: 'headChanged' }, 'headChanged')
      }
      const receipts: Receipt[] = read.tests === 'lost' ? [] : [...read.tests].map((letter, order) =>
        ({ ...right(both[0]), attempt: 't' + order, order, result: letter === 's' ? 'success' : letter === 'f' ? 'failure' : 'queued' }))
      if (read.shot !== 'lost') receipts.push({ ...right(both[1]), sha: read.shot, attempt: 'shot', digest: 'd1' })
      const result = verify({ ...subject, head: read.head }, both, receipts, read.tests !== 'lost' && read.shot !== 'lost', () => weaker === 'a receipt is the file' ? 'match' : store(read.bytes!))
      return to({ read: null, report: result }, result === 'invalidEvidence' ? result : result.satisfied.length === 2 ? 'proven' : 'gaps')
    }
  }
}

function brokenRead(before: State, a: Action, after: State, answer: string) {
  if (a.do === 'ask') return answer === 'current failure' && !(before.head === 'B' && before.tests.endsWith('f') && a.attempt === before.tests.length - 1) ? 'old failure called current' : undefined
  if (after.report === before.report || typeof after.report === 'string' || !after.report) return
  const { head, satisfied, missing } = after.report, { facts } = before.read!
  if (head !== before.head) return 'report for a moved head'
  const { head: _, ...lists } = after.report
  if (Object.values(lists).flat().sort().join() !== both.map(nameOf).sort().join()) return 'not in one list'
  if (satisfied.includes(nameOf(requirements[0])) && !facts.includes('tests s')) return 'false proof'
  if (satisfied.includes(nameOf(requirements[2])) && !(facts.includes('shot ' + head) && facts.includes('bytes d1'))) return 'false proof'
  if (missing.includes(nameOf(requirements[0])) && !facts.includes('tests none')) return 'false absence'
}
const actions: Action[] = [...(['push', 'start', 'succeed', 'fail', 'capture', 'alter', 'delete'] as const).map(name => ({ do: name })),
  ...[true, false].flatMap((answered): Action[] => [{ do: 'inspect', answered }, { do: 'ask', attempt: 0, answered }, { do: 'ask', attempt: 1, answered }])]
function explore(weaker?: WeakerRead) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(next.answer)
    const fault = brokenRead(before, action, next.state, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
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
const inspect: Action = { do: 'inspect', answered: true }, lost: Action = { do: 'inspect', answered: false }, whole = Array<Action>(5).fill(inspect)
const act = (...names: ('push' | 'start' | 'succeed' | 'fail' | 'capture' | 'alter' | 'delete')[]): Action[] => names.map(name => ({ do: name }))
const receipt = (r: Requirement, change: Partial<Receipt> = {}): Receipt => ({ ...right(r), attempt: 'one', order: 1, ...change })

test('BO-10 allowed: tests at B and a new screenshot at B are proof, also from an empty directory', () => {
  const { state, answers } = run([...act('start', 'succeed', 'capture'), ...whole])
  assert.equal(answers.at(-1), 'proven')
  assert.deepEqual(state.report, { head: 'B', satisfied: [nameOf(requirements[0]), nameOf(requirements[2])], missing: [], stale: [], failed: [], unknown: [] })
  // A commit check from another PR on the same commit stays valid. A PR check does not.
  const place = (r: Requirement) => verify(subject, [r], [receipt(r, { pr: 18 })], true, store) as Report
  assert.deepEqual([place(requirements[0]).satisfied.length, place(requirements[1]).missing.length], [1, 1])
})

test('BO-10 refused: a screenshot at A, a lint pass, a queued rerun, a lookalike, a cancelled run and one source for two requirements', () => {
  assert.deepEqual((run([...act('start', 'succeed'), ...whole]).state.report as Report).stale, [nameOf(requirements[2])])
  const [tests, design] = requirements, check = (...list: Receipt[]) => verify(subject, [tests], list, true, store) as Report
  assert.equal(check(receipt(tests, { context: 'lint' })).missing.length, 1)
  assert.equal(check(receipt(tests), receipt(tests, { attempt: 'two', order: 2, result: 'queued' }), receipt(tests, { producer: 'upload', order: 3 })).satisfied.length, 0)
  const cancelled = check(receipt(tests, { attempt: 'two', order: 2, result: 'cancelled' }), receipt(tests))
  assert.deepEqual([cancelled.failed, cancelled.unknown], [[], [nameOf(requirements[0])]])
  assert.equal(verify(subject, [], [], true, store), 'invalidEvidence')
  const old = receipt(design, { result: 'failure', checkRef: 'old' })
  assert.deepEqual((verify(subject, [design], [old], true, store) as Report).stale, [nameOf(requirements[1])])
  // One attempt with two results, and two attempts with one order, prove nothing.
  for (const change of [{ order: 2 }, { attempt: 'two' }]) assert.equal(check(receipt(tests), receipt(tests, change)).unknown.length, 1)
  assert.equal(verify(subject, [tests, { ...tests, scope: 'pr' }], [receipt(tests)], true, store), 'invalidEvidence')
  // A newer run of a narrower checker hides the older approved success.
  assert.deepEqual((verify(subject, [design], [receipt(design), receipt(design, { attempt: 'two', order: 2, checkRef: 'k0' })], true, store) as Report).stale, [nameOf(requirements[1])])
})

test('BO-10 refused: a newer run that does not say its PR hides an older success', () => {
  const [tests, design] = requirements, of = (r: Requirement, change: Partial<Receipt>, weaker?: Weaker) =>
    verify(subject, [r], [receipt(r), receipt(r, { attempt: 'two', order: 2, result: 'queued', ...change })], true, store, weaker) as Report
  assert.deepEqual(of(design, { pr: undefined }).unknown, [nameOf(requirements[1])])
  assert.deepEqual(of(design, { pr: undefined }, 'drop a run without its PR').satisfied, [nameOf(requirements[1])])
  // An older run without a PR hides nothing. A run of PR 18 is known to be foreign. A commit check counts from every PR.
  assert.deepEqual([of(design, { pr: undefined, order: 0 }).satisfied.length, of(design, { pr: 18 }).satisfied.length], [1, 1])
  assert.deepEqual([of(tests, { pr: undefined }).unknown.length, of(tests, { pr: undefined, result: 'success' }).satisfied.length], [1, 1])
  for (const change of [{ repo: '' }, { sha: '' }, { context: '' }, { producer: ' ' }]) assert.equal(of(tests, { ...change, result: 'success' }).unknown.length, 1)
})

test('BO-10 recovery: a lost page is unknown, changed bytes are invalid, a push drops the report and an old failure is superseded', () => {
  const ready = act('start', 'succeed', 'capture')
  assert.equal((run([...ready, inspect, lost, inspect, inspect, inspect]).state.report as Report).unknown.length, 2)
  assert.equal(run([...ready, ...act('alter'), ...whole]).state.report, 'invalidEvidence')
  assert.deepEqual((run([...ready, ...act('delete'), ...whole]).state.report as Report).unknown, [nameOf(requirements[2])])
  assert.deepEqual(run([...ready, inspect, inspect, ...act('push'), inspect, inspect, inspect]).state.report, 'headChanged')
  const ask = (answered: boolean): Action => ({ do: 'ask', attempt: 0, answered })
  assert.deepEqual(run([...act('start', 'fail'), ask(true), ask(false), ...act('start'), ask(true)]).answers.slice(2), ['current failure', 'unknown', 'done', 'superseded'])
})

test('BO-10 bounded: every history of up to three runs, for each requirement', () => {
  const { count, counts, found } = histories()
  assert.deepEqual([...found], [])
  assert.deepEqual([count, counts], [263_112, { satisfied: 16_052, missing: 796, stale: 10_756, failed: 940, unknown: 234_220, invalidEvidence: 348 }])
})

test('BO-10 progress: when nothing moves, five answers give the truth', () => {
  let checked = 0
  for (const from of everything.all) {
    if (from.read || from.report) continue
    checked++
    let state = from
    for (let i = 0; i < 5; i++) { assert.equal(state.report, null); state = step(state, inspect)!.state }
    const { report } = state, last = from.head === 'B' ? from.tests.at(-1) : undefined
    if (from.shot === from.head && from.bytes === 'changed') { assert.equal(report, 'invalidEvidence'); continue }
    const tests = last === 's' ? 'satisfied' : last === 'f' ? 'failed' : last === 'q' ? 'unknown' : 'missing'
    const shot = from.shot !== from.head ? 'stale' : from.bytes === 'd1' ? 'satisfied' : 'unknown'
    assert.ok((report as Report)[tests].includes(nameOf(requirements[0])) && (report as Report)[shot].includes(nameOf(requirements[2])))
  }
  assert.equal(checked, 72)
})

test('BO-10 refused: a blank or absent part, a wrong number and an unknown result', () => {
  const [tests] = requirements, of = (change: Partial<Receipt>) => (verify(subject, [tests], [receipt(tests, change)], true, store) as Report)
  assert.equal(of({ order: undefined }).satisfied.length, 1)
  assert.equal((verify({ ...subject, pr: 1 }, [tests], [receipt(tests)], true, store) as Report).satisfied.length, 1)
  for (const change of [{ attempt: '' }, { order: NaN }, { result: 'skipped' as never }]) assert.equal(of(change).unknown.length, 1)
  for (const change of [{ repo: '' }, { head: ' ' }, { scopeHash: '' }, { policyRev: '' }, { pr: 0 }, { pr: 1.5 }, { pr: NaN }])
    assert.equal(verify({ ...subject, ...change }, [tests], [], true, store), 'invalidEvidence')
  for (const change of [{ context: '' }, { producer: ' ' }, { checkRef: '' }]) assert.equal(verify(subject, [{ ...tests, ...change }], [], true, store), 'invalidEvidence')
})

test('BO-10 bounded: every reachable state of one inspection', () => {
  const { states, steps, answers, found } = everything
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [19_288, 90_849])
  for (const outcome of ['proven', 'gaps', 'invalidEvidence', 'headChanged', 'headUnknown', 'current failure', 'superseded', 'unknown']) assert.ok(answers.has(outcome), outcome)
})

test('BO-10 negative control: a rule that ignores one field or one doubt accepts false proof', () => {
  const rules: Weaker[] = ['repo', 'head', 'pr', 'scopeHash', 'policyRev', 'checkRef', 'kind', 'context', 'producer', 'result', 'bytes',
    'any success wins', 'checker before newest', 'a gap is nothing', 'guess the order', 'drop a run without its PR']
  for (const weaker of rules) assert.ok(histories(weaker, 'false proof').found.has('false proof'), weaker)
  const reads: Record<WeakerRead, string> = { 'keep the first head': 'report for a moved head', 'no answer means no change': 'report for a moved head',
    'a saved run is current': 'old failure called current', 'a receipt is the file': 'false proof' }
  for (const [weaker, fault] of Object.entries(reads)) assert.ok(explore(weaker as WeakerRead).found.has(fault), weaker)
  // The visible harm: the head moved to C, and the reviewer sees a full proof for B.
  const moved = run([...act('start', 'succeed', 'capture'), ...whole.slice(1), ...act('push'), inspect], 'keep the first head').state
  assert.deepEqual([moved.head, (moved.report as Report).head, (moved.report as Report).satisfied.length], ['C', 'B', 2])
})

test('BO-10 · a missing binding stays unknown alongside an obsolete binding', () => {
  for (const r of requirements.slice(1)) for (const missing of ['', ' ', undefined]) {
    for (const change of [{ policyRev: missing, scopeHash: 'h0' }, { scopeHash: missing, policyRev: 'p0' }]) {
      const result = verify(subject, [r], [receipt(r, change)], true, store)
      assert.notEqual(result, 'invalidEvidence')
      assert.deepEqual((result as Report).unknown, [nameOf(r)])
    }
  }
})

test('BO-10 · context and producer stay distinct even when a name contains a slash', () => {
  const a = { ...requirements[0], context: 'a/b', producer: 'c' }
  const b = { ...requirements[0], context: 'a', producer: 'b/c' }
  const report = verify(subject, [a, b], [receipt(a)], true, store)
  assert.deepEqual(report, { head: 'B', satisfied: [nameOf(a)], missing: [nameOf(b)], failed: [], stale: [], unknown: [] })
})

// LIFE-25. Both readers observed the same stale success. The host serializes their requests
// around one changed fact, then a third reader restarts with the same durable journal.
type DescriptionFault = 'only compare head' | 'resubmit on restart' | 'trust preview' | 'refresh pending' | 'drop active'

function checkDescription(fault?: DescriptionFault) {
  const unit = requirements[0], rule = { ...requirements[1], context: 'description', descriptionRev: 'two' }
  const old = receipt(rule, { descriptionRev: 'one' })
  const current = receipt(rule, { attempt: 'two', order: 2, descriptionRev: 'two' })
  const waiting = { ...current, result: 'queued' } as const
  const read = (revision: string, records: Receipt[]) => {
    const check = fault === 'only compare head' ? { ...rule, descriptionRev: undefined } : { ...rule, descriptionRev: revision }
    const report = verify(subject, [unit, check], [receipt(unit), ...records], true, store) as Report
    assert.ok(report.satisfied.includes(nameOf(unit)), 'independent check lost')
    return (['satisfied', 'unknown', 'stale', 'missing', 'failed'] as const).find(result => report[result].includes(nameOf(rule)))
  }
  const rerun = { ...old, attempt: 'three', order: 3 }
  const scenarios: [Receipt[], List, alreadyActive?: boolean][] = [
    [[], 'missing'], [[old, old], 'stale'], [[waiting, old], 'unknown'], [[current, old, current], 'satisfied'],
    [[{ ...current, result: 'failure' }], 'failed'], [[{ ...current, descriptionRev: undefined }], 'unknown'],
    [[rerun, waiting], 'stale', true], [[waiting, { ...rerun, result: 'failure' }], 'stale', true],
    [[rerun, { ...waiting, pr: 18 }], 'stale'], [[rerun, { ...waiting, checkRef: 'other' }], 'stale'],
    [[rerun, { ...waiting, result: 'cancelled' }], 'stale'],
  ]
  let cases = 0
  for (const [records, expected, alreadyActive] of scenarios) {
    const live = read('two', records)
    assert.equal(live, expected, 'wrong description verdict')
    // All active states map to queued. Only a run whose success would count can suppress a request.
    const pending = fault !== 'drop active' && records.some(row =>
      row.result === 'queued' && read('two', [{ ...row, result: 'success' }]) === 'satisfied')
    for (const changeAt of [0, 1, 2, 3]) for (const granted of [true, false]) {
      const journal: string[] = []
      for (const turn of [0, 1, 2]) {
        const preview = turn < changeAt || fault === 'trust preview'
        const needs = preview || live === 'missing' || live === 'stale' && !pending ||
          fault === 'refresh pending' && live === 'unknown'
        if (granted && needs && (!journal.length || fault === 'resubmit on restart' && turn === 2)) journal.push('two')
      }
      const once = granted && (changeAt > 0 || expected === 'stale' && !alreadyActive || expected === 'missing')
      assert.deepEqual(journal, once ? ['two'] : [], 'wrong refresh count')
      cases++
    }
  }
  assert.equal(read('three', [current]), 'stale', 'second edit reused a verdict')
  return cases
}

test('BO-10 · a description edit preserves unit tests and admits one refresh across restart', () => {
  assert.equal(checkDescription(), 88)
})

test('BO-10 · a commit alone, duplicate request, stale preview or pending retry violates the rule', () => {
  assert.throws(() => checkDescription('only compare head'), /wrong description verdict/)
  for (const weaker of ['resubmit on restart', 'trust preview', 'refresh pending', 'drop active'] as const)
    assert.throws(() => checkDescription(weaker), /wrong refresh count/)
})

// #10167. Start with a passing PR job on head B, proposed merge M over target N with tree T.
// Two assignment bases, two event bases, five checkout observations and four possible final readings.
function testedMerges(weaker?: 'event' | 'assignment' | 'skip final read' | 'same tree') {
  const accepted: string[] = []
  const objects = [
    ['proposal', 'M', 'T', 'N', 'B'], ['old parent', 'M', 'T', 'A', 'B'], ['reversed', 'M', 'T', 'B', 'N'],
    ['wrong tree', 'M', 'U', 'N', 'B'], ['other commit', 'X', 'T', 'N', 'B'],
  ]
  for (const assigned of ['A', 'N']) for (const event of ['A', 'N']) for (const [label, commit, tree, first, second] of objects) {
    for (const change of ['stable', 'target', 'head', 'attempt']) {
      const end = weaker === 'skip final read' ? 'stable' : change
      const base = weaker === 'event' ? event : weaker === 'assignment' ? assigned : first
      if (base !== (end === 'target' ? 'C' : 'N') || second !== (end === 'head' ? 'D' : 'B')) continue
      if (tree !== 'T' || commit !== 'M' && weaker !== 'same tree' || end === 'attempt') continue
      accepted.push([assigned, event, label, change].join('/'))
    }
  }
  return accepted
}

test('BO-10 · only the tested proposal with stable parents and attempt survives all 80 histories', () => {
  assert.deepEqual(testedMerges(), ['A/A/proposal/stable', 'A/N/proposal/stable', 'N/A/proposal/stable', 'N/N/proposal/stable'])
  assert.ok(testedMerges('event').includes('A/N/old parent/stable'))
  assert.ok(testedMerges('assignment').includes('N/A/old parent/stable'))
  assert.ok(testedMerges('skip final read').includes('A/A/proposal/attempt'))
  assert.ok(testedMerges('same tree').includes('A/A/other commit/stable'))
})
