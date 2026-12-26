import assert from 'node:assert/strict'
import test from 'node:test'

// Fleet View. A model of its decisions, not a check of shipped code.
// Sources: components/BO-39.md, reviews V1-39-A to V1-39-D and the V1-39-B row
// of methods.json.
// Domains: 2,955 lists of up to three claim reports over four generations, two
// of them above the exact range of a JavaScript number, and two invalid ones;
// 2,000 pairs of machines with three observations; 1,000 lists of three
// decisions; 27 clock readings.
export const contract = {
  owner: 'BO-39',
  scope: 'What a read-only view may say about ownership, work and age when machines disagree, disappear or lose access.',
  assumptions: [
    'Reports are grouped by project and work ID before they are compared.',
    'BO-03 owns claims. This view never grants, renews or releases one.',
    'One attempt keeps one identity on every machine that mirrors it.',
  ],
  invariants: [
    'Only reports at the highest generation decide. Two owners there, or an owner and a release, are a conflict.',
    'Released, conflict and unknown are three different answers. Silence never releases a claim.',
    'An invalid or overflowing generation makes ownership unknown and coverage partial.',
    'The answer does not depend on the order of the machines.',
    'Every permitted attempt appears once under its own project. A machine without access adds nothing, not even to the count.',
    'A machine that cannot be reached is listed as missing. It is never shown as idle.',
    'All reasons in the newest shared decision are shown together. Two different decisions at one revision show neither.',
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
    'V1-39-D': 'decide and decision: two readers of one snapshot agree, and lifting a pause leaves other reasons visible.',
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

export type Seen = { project: string, work: string, attempt: string }
export type Peer = { source: string, access: boolean, seen: readonly Seen[] | null }
export function fleet(peers: readonly Peer[]) {
  const rows = new Map<string, Set<string>>(), allowed = peers.filter(peer => peer.access)
  for (const { seen } of allowed) for (const { project, work, attempt } of seen ?? []) {
    const key = project + '/' + work
    rows.set(key, (rows.get(key) ?? new Set()).add(attempt))
  }
  return {
    rows: [...rows].sort(([a], [b]) => a < b ? -1 : 1).map(([item, attempts]) => ({ item, attempts: [...attempts].sort() })),
    // Name only machines this reader may know about.
    missing: allowed.filter(peer => peer.seen === null).map(peer => peer.source).sort(),
  }
}

export function age(asOfMs: number, observedMs: number | null) {
  return observedMs === null || observedMs > asOfMs ? null : asOfMs - observedMs
}

export type Decision = { revision: number, paused: boolean, blocked: boolean }
export function decision(copies: readonly Decision[]): Decision | null {
  const newest = copies.filter(copy => copies.every(other => copy.revision >= other.revision))
  return newest.length && newest.every(copy => copy.paused === newest[0].paused && copy.blocked === newest[0].blocked) ? newest[0] : null
}

// The whole read. It takes saved input only, so showing it again asks nobody.
export function decide(input: { peers: readonly Peer[], reports: readonly Report[], decisions: readonly Decision[], asOfMs: number, observedMs: number | null }) {
  return { ...fleet(input.peers), claim: classify(input.reports), decision: decision(input.decisions), ageMs: age(input.asOfMs, input.observedMs) }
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
  assert.deepEqual(fleet(peers), { rows: [{ item: 'a/42', attempts: ['one', 'two'] }, { item: 'b/42', attempts: ['six'] }], missing: [] })
})

test('refused: a tie, a tied release and a broken generation name no owner', () => {
  assert.deepEqual(classify([at('10', 'X'), at('10', 'Y'), at('9')]), { claim: 'conflict', generation: '10' })
  assert.deepEqual(classify([at('10', 'X'), at('10')]), { claim: 'conflict', generation: '10' })
  assert.deepEqual(classify([at('10', 'X'), at('18446744073709551616', 'Y')]), { claim: 'unknown', partial: true })
  assert.deepEqual(classify([]), { claim: 'unknown', partial: false })
})

test('recovery: a lost machine stays named until it reports, and a newer generation settles a conflict', () => {
  const peers = (seen: Peer['seen']): Peer[] => [{ source: 'm1', access: true, seen }, { source: 'm2', access: true, seen: [] }]
  assert.deepEqual(fleet(peers(null)), { rows: [], missing: ['m1'] })
  // Reached and empty is a different answer from not reached.
  assert.deepEqual(fleet(peers([])), { rows: [], missing: [] })
  assert.deepEqual(classify([at('5', 'X'), at('5', 'Y'), at('6')]), { claim: 'released', generation: '6' })
  assert.deepEqual(decision([{ revision: 1, paused: true, blocked: true }, { revision: 2, paused: false, blocked: true }]), { revision: 2, paused: false, blocked: true })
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
  const all = [{ project: 'a', work: '42', attempt: 'one' }, { project: 'a', work: '42', attempt: 'two' }, { project: 'b', work: '42', attempt: 'one' }]
  const options = [...subsets(all), null].flatMap(seen => [false, true].map(access => ({ access, seen })))
  options.push({ access: true, seen: [all[0], all[0]] }, { access: true, seen: all.toReversed() })
  let pairs = 0
  // The same pair is read in both orders, and with an unrelated third machine.
  for (const [first, second] of choices(options, 2)) for (const extra of [0, 1, 2, 3, 4]) {
    const peers: Peer[] = [{ source: 'm1', ...first }, { source: 'm2', ...second }]
    if (extra) peers.push({ source: 'm3', access: extra > 2, seen: extra % 2 ? null : [] })
    const result = rule(peers), shown = result.rows.flatMap(({ item, attempts }) => attempts.map(attempt => item + '/' + attempt))
    for (const { project, work, attempt } of all) {
      const known = peers.some(peer => peer.access && peer.seen?.some(row => row.project === project && row.work === work && row.attempt === attempt))
      assert.equal(shown.filter(name => name === project + '/' + work + '/' + attempt).length, Number(known))
    }
    assert.ok(shown.length <= 3 && new Set(result.rows.map(row => row.item)).size === result.rows.length)
    for (const { source, access, seen } of peers) assert.equal(result.missing.includes(source), access && seen === null)
    assert.deepEqual(rule(peers.toReversed()), result)
    pairs++
  }
  return pairs
}

function checkDecisions(rule: typeof decision) {
  const options = [null, ...[1, 2].flatMap(revision => [...choices([false, true], 2)].map(([paused, blocked]) => ({ revision, paused, blocked }))), { revision: 0, paused: true, blocked: false }]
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

test('exhaustive: 2,955 claim lists, 2,000 machine pairs and 1,000 decision lists', () => {
  assert.equal(checkClaims(classify), 1 + 14 + 14 ** 2 + 14 ** 3)
  assert.equal(checkFleets(fleet), 20 ** 2 * 5)
  assert.equal(checkDecisions(decision), 10 ** 3)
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
  // One row for the same number in two projects.
  caught(() => checkFleets(peers => fleet(peers.map(peer => ({ ...peer, seen: peer.seen && peer.seen.map(row => ({ ...row, project: 'a' })) })))))
  // Adding up the reasons of old and new decisions.
  caught(() => checkDecisions(copies => { const newest = decision(copies); return newest && { ...newest, paused: copies.some(copy => copy.paused) } }))
})
