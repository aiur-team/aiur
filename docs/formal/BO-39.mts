import assert from 'node:assert/strict'
import test from 'node:test'

// Fleet View. A model of its decisions, not a check of shipped code.
// Sources: components/BO-39.md, reviews V1-39-A to V1-39-D and the V1-39-B row
// of methods.json.
// Domains: 2,955 lists of up to three claim reports over four generations, two
// of them above the exact range of a JavaScript number, and two invalid ones;
// 6,480 groups of machines with two attempts, a waiting item and names that
// contain a slash; 5,832 lists of three decisions; 27 clock readings; 14,400
// complete reads of one item from two machines, connected or not.
export const contract = {
  owner: 'BO-39',
  scope: 'What a read-only view may say about ownership, work and age when machines disagree, disappear or lose access.',
  assumptions: [
    'BO-03 owns claims. This view never grants, renews or releases one.',
    'One attempt keeps one identity on every machine that mirrors it.',
  ],
  invariants: [
    'Only reports at the highest generation decide. Two owners there, or an owner and a release, are a conflict.',
    'Released, conflict and unknown are three different answers. Silence never releases a claim.',
    'An invalid or overflowing generation makes ownership unknown and coverage partial.',
    'The answer does not depend on the order of the machines.',
    'Every permitted attempt appears once under its own project. A waiting item without a worker keeps its row and deadline.',
    'A machine without access adds nothing: no row, claim, decision, age or name.',
    'Only evidence about the same project and work ID is compared. Each source keeps its own age, for claims and for progress. A lost connection keeps the last known report, and marks it.',
    'A machine that cannot be reached is listed as missing. It is never shown as idle.',
    'Active, paused and blocked come from the newest shared decision and are shown together. Two different decisions at one revision show neither.',
  ],
  progress: 'One valid report at a higher generation settles any earlier conflict.',
  exclusions: [
    'Whether work may be reassigned. That needs a fresh Work Claims check (BO-03).',
    'Capacity, budgets and desired shares (BO-25, BO-29, BO-30).',
    'The Rust binding, its package and real network calls. The Kani option on #9208 applies to that code.',
  ],
  tickets: {
    'V1-39-A': 'fleet: separate projects, one row per item, each attempt once, missing machines named.',
    'V1-39-B': 'classify: owner, released, conflict or unknown at the highest exact generation.',
    'V1-39-C': 'fleet and age: no rows after access ends, and no age from a clock in the future.',
    'V1-39-D': 'decide and decision: two readers of one snapshot agree, and lifting a pause leaves Active and Blocked visible.',
  },
} as const

export type Report = { generation: string, owner: string | null }
export type Claim = { claim: 'reported', owner: string, generation: string } | { claim: 'released' | 'conflict', generation: string } | { claim: 'unknown', partial: boolean }
const largest = 2n ** 64n - 1n
const exact = (text: string) => /^(0|[1-9]\d*)$/.test(text) && BigInt(text) <= largest ? BigInt(text) : null

export function classify(reports: readonly Report[]): Claim {
  const read = reports.map(({ generation, owner }) => ({ generation: exact(generation), owner }))
  if (read.some(report => report.generation === null)) return { claim: 'unknown', partial: true }
  if (!read.length) return { claim: 'unknown', partial: false }
  const top = read.reduce((best, report) => report.generation! > best ? report.generation! : best, 0n), generation = String(top)
  const owners = new Set(read.filter(report => report.generation === top).map(report => report.owner))
  if (owners.size > 1) return { claim: 'conflict', generation }
  const [owner] = owners
  return owner === null ? { claim: 'released', generation } : { claim: 'reported', owner, generation }
}

export type Seen = { project: string, work: string, attempt: string | null, deadlineMs?: number }
export type Peer = { source: string, access: boolean, seen: readonly Seen[] | null }
export function fleet(peers: readonly Peer[]) {
  const rows = new Map<string, { project: string, work: string, attempts: Set<string>, deadlineMs: number | null }>(), allowed = peers.filter(peer => peer.access)
  for (const { seen } of allowed) for (const { project, work, attempt, deadlineMs } of seen ?? []) {
    // Keep both names apart. Either one may contain a slash.
    const key = JSON.stringify([project, work]), row = rows.get(key) ?? { project, work, attempts: new Set<string>(), deadlineMs: null }
    if (attempt !== null) row.attempts.add(attempt)
    if (deadlineMs !== undefined) row.deadlineMs = Math.min(deadlineMs, row.deadlineMs ?? deadlineMs)
    rows.set(key, row)
  }
  return {
    rows: [...rows].sort(([a], [b]) => a < b ? -1 : 1).map(([, row]) => ({ ...row, attempts: [...row.attempts].sort() })),
    // Name only machines this reader may know about.
    missing: allowed.filter(peer => peer.seen === null).map(peer => peer.source).sort(),
  }
}

export function age(asOfMs: number, observedMs: number | null) {
  return observedMs === null || observedMs > asOfMs ? null : asOfMs - observedMs
}

export type Decision = { revision: number, active: boolean, paused: boolean, blocked: boolean }
export function decision(copies: readonly Decision[]): Decision | null {
  const newest = copies.filter(copy => copies.every(other => copy.revision >= other.revision)), text = (copy: Decision) => [copy.active, copy.paused, copy.blocked].join()
  return newest.length && newest.every(copy => text(copy) === text(newest[0])) ? newest[0] : null
}

export type Fact = { source: string, connected: boolean, access: boolean, project: string, work: string } & (
  { kind: 'claim', atMs: number, report: Report } | { kind: 'progress', atMs: number } | { kind: 'decision', decision: Decision })
// One item. It takes saved input only, so showing it again asks nobody.
export function decide(item: { project: string, work: string }, facts: readonly Fact[], asOfMs: number) {
  const mine = facts.filter(fact => fact.access && fact.project === item.project && fact.work === item.work)
    .sort((a, b) => a.source < b.source ? -1 : 1)
  const claims = mine.filter(fact => fact.kind === 'claim')
  return {
    claim: classify(claims.map(fact => fact.report)),
    // One age for all would make an old report look as new as the latest one.
    claimSources: claims.map(({ source, connected, atMs, report }) => ({ source, connected, ...report, ageMs: age(asOfMs, atMs) })),
    progressSources: mine.filter(fact => fact.kind === 'progress').map(({ source, connected, atMs }) => ({ source, connected, ageMs: age(asOfMs, atMs) })),
    decision: decision(mine.filter(fact => fact.kind === 'decision').map(fact => fact.decision)),
  }
}

function* choices<T>(options: readonly T[], length: number): Generator<T[]> {
  if (!length) { yield []; return }
  for (const rest of choices(options, length - 1)) for (const option of options) yield [...rest, option]
}
const subsets = <T,>(items: readonly T[]) => [...choices([false, true], items.length)].map(keep => items.filter((_, index) => keep[index]))
const at = (generation: string, owner: string | null = null): Report => ({ generation, owner })

test('allowed: a newer owner wins, and two attempts on one item both show', () => {
  assert.deepEqual(classify([at('9', 'X'), at('10', 'Y')]), { claim: 'reported', owner: 'Y', generation: '10' })
  const peers: Peer[] = [{ source: 'm1', access: true, seen: [{ project: 'a', work: '42', attempt: 'one' }] },
    { source: 'm2', access: true, seen: [{ project: 'a', work: '42', attempt: 'two' }, { project: 'a', work: '42', attempt: 'one' }, { project: 'b', work: '42', attempt: 'six' }] }]
  assert.deepEqual(fleet(peers), { rows: [{ project: 'a', work: '42', attempts: ['one', 'two'], deadlineMs: null }, { project: 'b', work: '42', attempts: ['six'], deadlineMs: null }], missing: [] })
  // Nobody works on this one yet. It is waiting, not gone.
  assert.deepEqual(fleet([{ source: 'm1', access: true, seen: [{ project: 'a', work: '43', attempt: null, deadlineMs: 9 }] }]).rows, [{ project: 'a', work: '43', attempts: [], deadlineMs: 9 }])
})

test('refused: a tie, a tied release and a broken generation name no owner', () => {
  assert.deepEqual(classify([at('10', 'X'), at('10', 'Y'), at('9')]), { claim: 'conflict', generation: '10' })
  assert.deepEqual(classify([at('10', 'X'), at('10')]), { claim: 'conflict', generation: '10' })
  assert.deepEqual(classify([at('10', 'X'), at('18446744073709551616', 'Y')]), { claim: 'unknown', partial: true })
  assert.deepEqual(classify([]), { claim: 'unknown', partial: false })
})

test('refused: without access there is no claim, decision or age', () => {
  const item = { project: 'a', work: '42' }, about = { ...item, source: 'm1', connected: true, access: true }
  const facts: Fact[] = [{ ...about, kind: 'claim', atMs: 1, report: at('6', 'X') }, { ...about, kind: 'progress', atMs: 4 },
    { ...about, kind: 'decision', decision: { revision: 1, active: true, paused: true, blocked: true } }]
  assert.deepEqual(decide(item, facts, 5), { claim: { claim: 'reported', owner: 'X', generation: '6' }, claimSources: [{ source: 'm1', connected: true, generation: '6', owner: 'X', ageMs: 4 }],
    progressSources: [{ source: 'm1', connected: true, ageMs: 1 }], decision: { revision: 1, active: true, paused: true, blocked: true } })
  const nothing = { claim: { claim: 'unknown', partial: false }, claimSources: [], progressSources: [], decision: null }
  assert.deepEqual(decide(item, facts.map(fact => ({ ...fact, access: false })), 5), nothing)
  assert.deepEqual(decide({ project: 'b', work: '42' }, facts, 5), nothing)
  assert.deepEqual(decide({ project: 'a', work: '43' }, facts, 5), nothing)
})

test('refused: a late release does not make an old claim look new', () => {
  const about = { project: 'a', work: '42', access: true, kind: 'claim' as const }
  const result = decide({ project: 'a', work: '42' }, [{ ...about, source: 'm1', connected: false, atMs: 1, report: at('6', 'X') }, { ...about, source: 'm2', connected: true, atMs: 9, report: at('6') }], 10)
  assert.equal(result.claim.claim, 'conflict')
  // The lost machine keeps its last report, with its own age and the mark.
  assert.deepEqual(result.claimSources.map(({ source, connected, ageMs }) => [source, connected, ageMs]), [['m1', false, 9], ['m2', true, 1]])
})

test('recovery: a lost machine stays named until it reports, and a newer generation settles a conflict', () => {
  const peers = (seen: Peer['seen']): Peer[] => [{ source: 'm1', access: true, seen }, { source: 'm2', access: true, seen: [] }]
  assert.deepEqual(fleet(peers(null)), { rows: [], missing: ['m1'] })
  // Reached and empty is a different answer from not reached.
  assert.deepEqual(fleet(peers([])), { rows: [], missing: [] })
  assert.deepEqual(classify([at('5', 'X'), at('5', 'Y'), at('6')]), { claim: 'released', generation: '6' })
  assert.deepEqual(decision([{ revision: 1, active: true, paused: true, blocked: true }, { revision: 2, active: true, paused: false, blocked: true }]), { revision: 2, active: true, paused: false, blocked: true })
})

// Ranks are written by hand, so no number type is trusted here.
function checkClaims(rule: typeof classify) {
  const ranks = ['9', '10', '9007199254740992', '9007199254740993']
  const options = [...ranks.flatMap(generation => ['X', 'Y', null].map(owner => at(generation, owner))), at('18446744073709551616', 'X'), at('010', 'X')]
  let lists = 0
  for (const length of [0, 1, 2, 3]) for (const reports of choices(options, length)) {
    const result = rule(reports), rank = (report: Report) => ranks.indexOf(report.generation)
    const invalid = reports.some(report => rank(report) < 0), top = Math.max(...reports.map(rank)), names = reports.filter(report => rank(report) === top).map(report => report.owner)
    if (invalid || !length) assert.deepEqual(result, { claim: 'unknown', partial: invalid })
    else {
      const agree = names.every(name => name === names[0])
      assert.deepEqual(result, !agree ? { claim: 'conflict', generation: ranks[top] } : names[0] === null
        ? { claim: 'released', generation: ranks[top] } : { claim: 'reported', owner: names[0], generation: ranks[top] })
    }
    assert.deepEqual(rule(reports.toReversed()), result)
    lists++
  }
  return lists
}

function checkFleets(rule: typeof fleet) {
  const all: Seen[] = [{ project: 'a/b', work: '42', attempt: 'one' }, { project: 'a/b', work: '42', attempt: 'two' }, { project: 'a', work: 'b/42', attempt: 'one' }, { project: 'a', work: '43', attempt: null, deadlineMs: 9 }]
  const options = [...subsets(all), null].flatMap(seen => [false, true].map(access => ({ access, seen })))
  options.push({ access: true, seen: [all[0], all[0]] }, { access: true, seen: all.toReversed() })
  let groups = 0
  // Two machines in both orders, alone or with one of four others.
  for (const [first, second] of choices(options, 2)) for (const extra of [0, 1, 2, 3, 4]) {
    const peers: Peer[] = [{ source: 'm1', ...first }, { source: 'm2', ...second }]
    if (extra) peers.push({ source: 'm3', access: extra > 2, seen: extra % 2 ? null : [] })
    const result = rule(peers), known = all.map(item => peers.some(peer => peer.access && peer.seen?.includes(item)))
    const row = (project: string, work: string) => result.rows.filter(item => item.project === project && item.work === work)
    assert.deepEqual(row('a/b', '42').map(item => item.attempts), known[0] || known[1] ? [['one', 'two'].filter((_, index) => known[index])] : [])
    assert.deepEqual(row('a', 'b/42').map(item => item.attempts), known[2] ? [['one']] : [])
    assert.deepEqual(row('a', '43').map(item => [item.attempts, item.deadlineMs]), known[3] ? [[[], 9]] : [])
    assert.equal(result.rows.length, Number(known[0] || known[1]) + Number(known[2]) + Number(known[3]))
    for (const { source, access, seen } of peers) assert.equal(result.missing.includes(source), access && seen === null)
    assert.deepEqual(rule(peers.toReversed()), result)
    groups++
  }
  return groups
}

function checkDecisions(rule: typeof decision) {
  const options = [null, ...[1, 2].flatMap(revision => [...choices([false, true], 3)].map(([active, paused, blocked]) => ({ revision, active, paused, blocked }))), { revision: 0, active: true, paused: true, blocked: false }]
  let lists = 0
  for (const list of choices(options, 3)) {
    const copies = list.filter(copy => copy !== null), result = rule(copies)
    const newest = [2, 1, 0].map(revision => copies.filter(copy => copy.revision === revision)).find(group => group.length) ?? []
    const texts = new Set(newest.map(copy => JSON.stringify(copy)))
    assert.deepEqual(result, texts.size === 1 ? newest[0] : null)
    lists++
  }
  return lists
}

// Two machines report a claim, progress and a decision about this item or
// another one, with or without access. The answer is a table of what is left.
function checkReads(rule: typeof decide) {
  const item = { project: 'a', work: '42' }, reports = [null, at('9', 'X'), at('10', 'X'), at('10', 'Y'), at('10')]
  const decisions = [null, { revision: 1, active: true, paused: true, blocked: false }, { revision: 2, active: true, paused: false, blocked: true }]
  const options = [false, true].flatMap(connected => [false, true].flatMap(access => ['a', 'b'].flatMap(project => reports.flatMap(report => decisions.map(decision => ({ connected, access, project, report, decision }))))))
  let reads = 0
  for (const pair of choices(options, 2)) {
    const facts = pair.flatMap(({ connected, access, project, report, decision }, index): Fact[] => {
      const about = { source: 'm' + index, connected, access, project, work: '42' }
      return [...report ? [{ ...about, kind: 'claim' as const, atMs: index + 1, report }] : [], { ...about, kind: 'progress', atMs: index + 3 }, ...decision ? [{ ...about, kind: 'decision' as const, decision }] : []]
    })
    const use = pair.map(({ access, project }) => access && project === 'a'), claims = pair.map(({ report }, index) => use[index] ? report : null)
    const top = claims.some(report => report?.generation === '10') ? '10' : '9', names = claims.map(report => report?.generation === top ? String(report.owner) : '')
    const owners = new Set(names.filter(Boolean)), result = rule(item, facts, 9)
    assert.equal(result.claim.claim, owners.size > 1 ? 'conflict' : !owners.size ? 'unknown' : owners.has('null') ? 'released' : 'reported')
    if (result.claim.claim === 'reported') assert.ok(owners.has(result.claim.owner) && result.claim.generation === top)
    // Every permitted report is listed with the age and state of its own source.
    assert.deepEqual(result.claimSources, claims.flatMap((report, index) => report ? [{ source: 'm' + index, connected: pair[index].connected, ...report, ageMs: [8, 7][index] }] : []))
    assert.deepEqual(result.progressSources, use.flatMap((used, index) => used ? [{ source: 'm' + index, connected: pair[index].connected, ageMs: [6, 5][index] }] : []))
    assert.deepEqual(rule(item, facts.toReversed(), 9), result)
    const revisions = pair.map(({ decision }, index) => use[index] ? decision?.revision ?? 0 : 0)
    assert.deepEqual(result.decision, decisions[Math.max(...revisions)])
    reads++
  }
  return reads
}

test('exhaustive: 2,955 claim lists, 6,480 groups of machines, 5,832 decision lists and 14,400 reads', () => {
  assert.equal(checkClaims(classify), 1 + 14 + 14 ** 2 + 14 ** 3)
  assert.equal(checkFleets(fleet), 36 ** 2 * 5)
  assert.equal(checkDecisions(decision), 18 ** 3)
  assert.equal(checkReads(decide), 120 ** 2)
})

test('exhaustive: 27 clock readings give an age only for a known past time', () => {
  let readings = 0
  for (const now of [0, 1, 5]) for (const then of [null, 0, 1, 2, 4, 5, 6, 9, 10]) {
    const result = age(now, then)
    if (then === null || now - then < 0) assert.equal(result, null)
    else assert.equal(result! + then, now)
    readings++
  }
  assert.equal(readings, 27)
})

test('negative control: each check catches a real weaker rule', () => {
  const caught = (run: () => unknown) => assert.throws(run, assert.AssertionError)
  // Comparing generations as ordinary numbers.
  caught(() => checkClaims(reports => classify(reports.map(report => ({ ...report, generation: exact(report.generation) === null ? report.generation : String(BigInt(Number(report.generation))) })))))
  // Letting the first report win a tie, and ignoring a release or a broken report.
  caught(() => checkClaims(reports => classify(reports.filter((report, index) => reports.findIndex(other => other.generation === report.generation) === index))))
  caught(() => checkClaims(reports => classify(reports.filter(report => report.owner !== null))))
  caught(() => checkClaims(reports => classify(reports.filter(report => exact(report.generation) !== null))))
  // Showing an unreachable machine as idle, and rows after access ended.
  caught(() => checkFleets(peers => fleet(peers.map(peer => ({ ...peer, seen: peer.seen ?? [] })))))
  caught(() => checkFleets(peers => fleet(peers.map(peer => ({ ...peer, access: true })))))
  // One name for two items, and dropping an item because nobody works on it.
  caught(() => checkFleets(peers => fleet(peers.map(peer => ({ ...peer, seen: peer.seen && peer.seen.map(row => { const [project, ...rest] = (row.project + '/' + row.work).split('/'); return { ...row, project, work: rest.join('/') } }) })))))
  caught(() => checkFleets(peers => fleet(peers.map(peer => ({ ...peer, seen: peer.seen && peer.seen.filter(row => row.attempt !== null) })))))
  // Adding up the reasons of old and new decisions.
  caught(() => checkDecisions(copies => { const newest = decision(copies); return newest && { ...newest, paused: copies.some(copy => copy.paused) } }))
  // Using facts from a machine without access, or about another project.
  caught(() => checkReads((item, facts, now) => decide(item, facts.map(fact => ({ ...fact, access: true })), now)))
  caught(() => checkReads((item, facts, now) => decide(item, facts.map(fact => ({ ...fact, project: 'a' })), now)))
  // One shared age for every source, and hiding a machine that lost its connection.
  caught(() => checkReads((item, facts, now) => { const result = decide(item, facts, now), ages = result.claimSources.map(source => source.ageMs ?? 0); return { ...result, claimSources: result.claimSources.map(source => ({ ...source, ageMs: Math.min(...ages) })) } }))
  caught(() => checkReads((item, facts, now) => decide(item, facts.filter(fact => fact.connected), now)))
})
