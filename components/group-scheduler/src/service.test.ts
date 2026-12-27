import assert from 'node:assert/strict'
import test from 'node:test'
import { place, type Host, type Task } from './place.ts'
import { chargeProvisionally, rankWork, type LaterHandoff, type Repair, type Service, type ServiceFacts } from './service.ts'
import { rankHosts } from './targets.ts'

const target = (gateway: string) => ({ gateway, binding: { host: gateway, instance: 'i', boot: '1' }, optionId: 'worker' })
const host = (gateway: string, slots: number): Host => ({ ...target(gateway), budget: gateway, sampleId: 's1', observedMs: 0, validUntilMs: 10, slots, capabilities: [] })
const task = (initiative: string, id = '1', more: Partial<Task> = {}): Task => ({ work: initiative + '/' + id, initiative, urgency: 1, order: 1, eligible: true, requires: [],
  routes: ['X', 'Y'].map(gateway => ({ ...target(gateway), funded: true, fit: 'yes' })), ...more })
const service = (weight: number, slotMs: string | null, occupied: number | null = 0): Service => ({ weight, slotMs, occupied })
const facts = (a: Service, b: Service, waiter?: string): ServiceFacts => ({ initiatives: { a, b }, waiter })

/** The real preview for both orders of the tasks. */
function seen(tasks: Task[], known: ServiceFacts, counts?: Record<string, number>, offers = [host('X', 1)]) {
  const answers = [tasks, tasks.toReversed()].map(list => place({ revision: 'q1', atMs: 5, tasks: list, offers, rankHosts,
    ...(counts && { impact: { revision: 'q1', counts: new Map(Object.entries(counts)) } }), rankWork: (group, impact) => rankWork(group, known, impact) }))
  assert.deepEqual(answers[0], answers[1])
  return answers[0].work ?? answers[0].hold
}
const [a, b] = [task('a'), task('b', '1', { order: 2 })]
const unfunded = (item: Task) => ({ ...item, routes: item.routes.map(route => ({ ...route, funded: false })) })

// Only the queue owner's observations are simulated. The same q1 at 5 ms goes through place.
const queue = (byWork: ReadonlyMap<string, Repair>) => ({
  revision: 'q1', atMs: 5, repairs: { revision: 'q1', observedMs: 4, validUntilMs: 6, byWork },
})
const equal = facts(service(1, '0'), service(1, '0'))
const base = task('a', 'base', { order: 5 })
const current = queue(new Map([[base.work, { kind: 'target', openedMs: 4 }]]))

test('a target repair replaces fresh work only inside the project that earned this turn', () => {
  const known = { ...equal, queue: current }
  assert.equal(seen([a, base], equal), a.work)
  assert.equal(seen([a, base], known), base.work)
  assert.equal(seen([a, base, b], known), base.work)
  assert.equal(seen([a, base, b], { ...known, waiter: a.work }), base.work)
  assert.equal(seen([a, base, b], { ...known, waiter: b.work }), b.work)
  assert.equal(seen([base, b], known), b.work)
  assert.equal(seen([a, base, b], known, { [a.work]: 0, [base.work]: 0, [b.work]: 2 }), b.work)
  assert.equal(seen([a, base, { ...b, urgency: 2 }], known), b.work)
  const other = (left: Service, right: Service) => seen([a, base, b], { ...facts(left, right), queue: current })
  assert.equal(other(service(7, '100'), service(3, '40')), b.work)
  assert.equal(other(service(7, '7', 3), service(3, '3', 1)), b.work)
  assert.equal(other(service(7, '7', null), service(3, '3')), 'incomplete-service')
  assert.equal(other(service(7, null), service(3, '3')), 'incomplete-service')
})

test('missing, expired, mismatched or impossible repair evidence leaves the ordinary choice', () => {
  const original = { ...equal, queue: current }
  for (const change of [{ revision: 'previous' }, { observedMs: 6 }, { validUntilMs: 5 }, { observedMs: -1 },
    { observedMs: NaN }, { validUntilMs: Infinity }, { byWork: new Map<string, Repair>() }]) {
    const stale = { ...current, repairs: { ...current.repairs, ...change } }
    assert.equal(seen([a, base], { ...equal, queue: stale }), a.work)
  }
  for (const openedMs of [-1, 0.5, 5, NaN]) {
    const invalid = queue(new Map([[base.work, { kind: 'target', openedMs }]]))
    assert.equal(seen([a, base], { ...equal, queue: invalid }), a.work)
  }
  assert.equal(seen([a, base], { ...equal, queue: { revision: 'q1', atMs: 5 } }), a.work)
  for (const revision of ['', ' ', '\ud800']) {
    const missing = { ...current, revision, repairs: { ...current.repairs, revision } }
    assert.equal(rankWork([a, base], { ...equal, queue: missing }), a)
  }
  assert.equal(seen([a, base], original), base.work)
})

test('place keeps an owned PR, a CI wait, a pause and unauthorized or incompatible work out of repair slots', () => {
  const known = { ...equal, queue: current }
  const held = ['writer active', 'pending CI without a repair', 'paused', 'permission denied'].map(reason =>
    ({ ...base, eligible: false, reason }))
  for (const blocked of [...held, { ...base, eligible: null }, unfunded(base), { ...base, requires: ['release'] },
    { ...base, routes: base.routes.map(route => ({ ...route, fit: 'no' as const })) }]) {
    assert.equal(seen([a, blocked], known), a.work)
    assert.equal(seen([blocked], known), 'none-eligible')
  }
  // A label on fresh work cannot substitute for the queue owner's observation.
  const labelled = { ...base, work: 'a/fresh', kind: 'target' }
  assert.equal(seen([a, labelled], known), a.work)
})

function* permutations(tasks: Task[]): Generator<Task[]> {
  yield []
  for (const first of tasks) {
    for (const rest of permutations(tasks.filter(task => task !== first))) yield [first, ...rest]
  }
}

test('every nonempty selection and input order of five tasks prefers target, unblocker, oldest PR, then fresh', () => {
  const blocker = task('a', 'blocker', { order: 4 }), older = task('a', 'old', { order: 3 }), newer = task('a', 'new', { order: 2 })
  const expected = [base, blocker, older, newer, a]
  const repairs = queue(new Map<string, Repair>([
    [newer.work, { kind: 'pr', openedMs: 2 }], [older.work, { kind: 'pr', openedMs: 1 }],
    [blocker.work, { kind: 'unblocker', openedMs: 3 }], [base.work, { kind: 'target', openedMs: 4 }],
  ]))
  const known = { ...equal, queue: repairs }
  let cases = 0
  for (const tasks of permutations(expected)) {
    if (!tasks.length) continue
    const first = expected.find(item => tasks.includes(item))!
    assert.equal(rankWork(tasks, known), first)
    const result = place({ revision: 'q1', atMs: 5, tasks, offers: [host('X', 1)], rankHosts, rankWork: list => rankWork(list, known) })
    assert.equal(result.work, first.work)
    cases++
  }
  assert.equal(cases, 325)
})

test('equally old repairs use comparable impact, then smaller changes, then the ordinary order', () => {
  const compare = (left?: number, right?: number, counts?: Record<string, number>) => {
    const repairs = queue(new Map<string, Repair>([
      [a.work, { kind: 'pr', openedMs: 0, changedLines: left }],
      [base.work, { kind: 'pr', openedMs: 0, changedLines: right }],
    ]))
    return seen([a, base], { ...equal, queue: repairs }, counts)
  }
  assert.equal(compare(2, 10, { [a.work]: 1, [base.work]: 3 }), base.work)
  assert.equal(compare(10, 2, { [a.work]: 3, [base.work]: 1 }), a.work)
  assert.equal(compare(10, 2, { [a.work]: 2, [base.work]: 2 }), base.work)
  assert.equal(compare(10, 2), base.work)
  assert.equal(compare(2, 2), a.work)
  assert.equal(compare(undefined, 2), a.work)
  assert.equal(compare(2, -1), a.work)
  assert.equal(compare(2, 10, { [base.work]: 3 }), a.work)
})

test('weights 7 and 3: service 60 and 40 choose A, 100 and 40 choose B, and A borrows when B has no money', () => {
  assert.equal(seen([a, b], facts(service(7, '60'), service(3, '40'))), 'a/1')
  const behind = facts(service(7, '100'), service(3, '40'))
  assert.equal(seen([a, b], behind), 'b/1')
  assert.equal(seen([a, unfunded(b)], behind), 'a/1')
  assert.equal(seen([unfunded(a), unfunded(b)], behind), 'none-eligible')
  // The same number of jobs, but the occupied time is the other way round.
  assert.deepEqual([seen([a, b], facts(service(1, '9', 2), service(1, '4', 2))), seen([a, b], facts(service(1, '4', 2), service(1, '9', 2)))], ['b/1', 'a/1'])
})

test('one unit of difference is not rounded away', () => {
  const large = [5_000_000_000_000_007n, 3_000_000_000_000_004n] as const
  // A floating point ratio and a floating point product both see a tie.
  assert.equal(Number(large[0]) / 5, Number(large[1]) / 3)
  assert.equal(3 * Number(large[0]), 5 * Number(large[1]))
  assert.equal(seen([a, b], facts(service(5, String(large[0])), service(3, String(large[1])))), 'b/1')
  const top = Number.MAX_SAFE_INTEGER
  assert.equal(seen([a, b], facts(service(1, '9007199254740993'), service(1, '9007199254740992'))), 'b/1')
  // Equal service. Five slots for the larger weight are less.
  assert.equal(seen([a, b], facts(service(top - 1, '0', 5), service(top, '0', 5))), 'b/1')
})

/** Fill all slots. Each choice is charged in copies only, and then everything is ranked again. */
function fill(tasks: Task[], known: ServiceFacts, offers: Host[], durationMs: number) {
  const chosen: string[] = []
  for (;;) {
    const answer = place({ revision: 'q1', atMs: 5, tasks, offers, rankHosts, rankWork: group => rankWork(group, known) })
    if (answer.hold) return { chosen, hold: answer.hold }
    const [initiative] = answer.work.split('/')
    chosen.push(initiative)
    tasks = tasks.filter(({ work }) => work !== answer.work)
    offers = offers.map(offer => answer.debits.includes(offer.budget) ? { ...offer, slots: offer.slots! - 1 } : offer)
    if (durationMs) known = chargeProvisionally(known, initiative, durationMs)!
  }
}
const ten = ['a', 'b'].flatMap(initiative => Array.from({ length: 10 }, (_, i) => task(initiative, String(i), { order: i })))

test('ten free slots on two hosts go five and five for service 99 and 100, in every order', () => {
  const known = facts(service(1, '99'), service(1, '100')), before = structuredClone(known), hosts = [host('X', 4), host('Y', 6)]
  for (const offers of [hosts, hosts.toReversed()]) for (const tasks of [ten, ten.toReversed()]) {
    const { chosen, hold } = fill(tasks, known, offers, 10)
    assert.deepEqual([chosen.length, chosen.filter(initiative => initiative === 'a').length, hold], [10, 5, 'none-eligible'])
  }
  // Without the charge the same small difference gives every slot to A.
  assert.deepEqual(fill(ten, known, hosts, 0).chosen, Array(10).fill('a'))
  assert.deepEqual([known, hosts.map(({ slots }) => slots)], [before, [4, 6]])
})

test('four projects with weights 40, 30, 20 and 10 share twenty slots as 8, 6, 4 and 2', () => {
  const weights = { p: 40, q: 30, r: 20, s: 10 }, names = Object.keys(weights)
  const known = { initiatives: Object.fromEntries(Object.entries(weights).map(([name, weight]) => [name, service(weight, '0')])) }
  const { chosen } = fill(names.flatMap(name => Array.from({ length: 20 }, (_, i) => task(name, String(i), { order: i }))), known, [host('X', 12), host('Y', 8)], 60_000)
  assert.deepEqual(names.map(name => chosen.filter(item => item === name).length), [8, 6, 4, 2])
})

test('missing service gives a hold, and a measured zero does not', () => {
  const good = service(1, '5')
  for (const bad of [service(1, null), service(1, ''), service(1, '-1'), service(1, '1.5'), service(1, '05'), service(1, '1e3'), service(1, ' 5'), service(1, 5 as never), service(0, '5'), service(-1, '5'), service(1.5, '5'), service(NaN, '5')])
    assert.deepEqual([seen([a, b], facts(good, bad)), seen([b], facts(good, bad))], ['incomplete-service', 'incomplete-service'], JSON.stringify(bad))
  assert.equal(seen([a, b], facts(good, service(1, '0'))), 'b/1')
  assert.equal(seen([a, b], { initiatives: { a: good } }), 'incomplete-service')
  assert.equal(seen([a, task('constructor')], { initiatives: { a: good } }), 'incomplete-service')
  // Work that cannot start now, or that is less urgent, needs no measurement.
  assert.equal(seen([a, unfunded(b)], { initiatives: { a: good } }), 'a/1')
  assert.equal(seen([{ ...a, urgency: 2 }, b], { initiatives: { a: good } }), 'a/1')
  assert.equal(rankWork([], facts(good, good)), 'incomplete-service')
})

test('urgency comes before service, also when the ranker is called directly', () => {
  const known = facts(service(1, '900'), service(1, '0')), urgent = { ...a, urgency: 2 }
  assert.equal(seen([urgent, b], known), 'a/1')
  assert.equal(rankWork([b, urgent], known), urgent)
  // INT-07: two slots open. Without money for the urgent work, the next one goes first.
  assert.equal(seen([unfunded(urgent), b], known), 'b/1')
})

test('a tie between initiatives needs their occupancy, and only then', () => {
  const tie = (left: number | null, right: number | null) => facts(service(3, '3', left), service(7, '7', right))
  assert.deepEqual([seen([a, b], tie(1, 2)), seen([a, b], tie(1, 3)), seen([a, b], tie(3, 7)), seen([a, b], tie(0, 0))], ['b/1', 'a/1', 'a/1', 'a/1'])
  for (const missing of [null, NaN, -1, 0.5]) assert.deepEqual([seen([a, b], tie(missing, 0)), seen([a, b], tie(0, missing))], ['incomplete-service', 'incomplete-service'])
  assert.equal(seen([a, b], facts(service(1, '1', null), service(1, '2', null))), 'a/1')
  // Tasks of one initiative share their numbers. A third one that is ahead does not matter either.
  assert.equal(seen([a, task('a', '0')], tie(null, null)), 'a/0')
  const three = (c: string) => ({ initiatives: { ...tie(null, null).initiatives, c: service(1, c) } })
  assert.deepEqual([seen([a, b, task('c')], three('0')), seen([a, b, task('c')], three('2'))], ['c/1', 'incomplete-service'])
})

test('released tickets, the protected waiter, the queue and the key decide between equally served work', () => {
  const even = (waiter?: string) => facts(service(1, '5'), service(1, '5'), waiter)
  assert.equal(seen([a, b], even()), 'a/1')
  assert.equal(seen([a, b], even(), { 'a/1': 0, 'b/1': 3 }), 'b/1')
  // The older task was passed once, so it goes now.
  assert.equal(seen([a, b], even('a/1'), { 'a/1': 0, 'b/1': 3 }), 'a/1')
  // Counts are never compared with a gap, and never against less service or less occupancy.
  assert.equal(seen([a, b], even(), { 'b/1': 3 }), 'a/1')
  assert.equal(rankWork([a, b], even(), new Map([['b/1', 3]])), a)
  assert.equal(rankWork([a, b], even(), new Map([['a/1', -1], ['b/1', 3]])), a)
  assert.equal(seen([a, b], facts(service(1, '4'), service(1, '5'), 'b/1'), { 'a/1': 0, 'b/1': 3 }), 'a/1')
  assert.equal(seen([a, b], facts(service(1, '5', 1), service(1, '5', 2), 'b/1'), { 'a/1': 0, 'b/1': 3 }), 'a/1')
  // A gap counts for all work of this urgency, also for work that is not in the tie.
  const last = task('c'), wide = { initiatives: { ...even().initiatives, c: service(1, '9') } }
  assert.equal(rankWork([a, b, last], wide, new Map([['a/1', 0], ['b/1', 3]])), a)
  assert.equal(rankWork([a, b, last], wide, new Map([['a/1', 0], ['b/1', 3], ['c/1', 0]])), b)
  // The key is compared as bytes.
  assert.equal(seen([task('a', '\u{1f600}'), task('a', '\uff5e')], even()), 'a/\uff5e')
  assert.equal(seen([task('a', '10'), task('a', '2')], even()), 'a/10')
})

// The gateway study: A has no room for T04 for four more minutes, W has one slot, and T04 and T09 are equal in everything but the key.
const MINUTE = 60_000, atMs = 2 * MINUTE
function study(more: { t04?: Partial<Task>, t09?: Partial<Task>, facts?: Partial<ServiceFacts>, counts?: Record<string, number>, later?: LaterHandoff[], alone?: boolean, roomAtA?: number } = {}) {
  const offers = [host('A', more.roomAtA ?? 0), host('W', 1)].map(offer => ({ ...offer, validUntilMs: 100 * MINUTE }))
  const on = (...names: string[]) => names.map(name => ({ ...target(name), funded: true, fit: 'yes' as const }))
  const tasks = [task('p', 'T04', { routes: on('A', 'W'), ...more.t04 }), ...more.alone ? [] : [task('p', 'T09', { routes: on('W'), ...more.t09 })]]
  const known: ServiceFacts = { initiatives: { p: service(1, '5'), q: service(1, '5') }, later: { atMs, handoffs: more.later ?? [] }, ...more.facts }
  const handoffs = (more.later ?? []).map(({ freeByMs, ...handoff }) => handoff)
  const answers = [tasks, tasks.toReversed()].flatMap(list => [offers, offers.toReversed()].map(hosts => place({ revision: 'q1', atMs, tasks: list, offers: hosts,
    ...(more.counts && { impact: { revision: 'q1', counts: new Map(Object.entries(more.counts)) } }),
    rankWork: (group, impact) => rankWork(group, known, impact), rankHosts: (work, matching) => rankHosts(work, matching, { atMs, handoffs }) })))
  const shown = answers.map(answer => 'gateway' in answer ? answer.work + '@' + answer.gateway : answer.hold)
  assert.equal(new Set(shown).size, 1, shown.join())
  return shown[0]
}
const saves = (minutes: number, more: Partial<LaterHandoff> = {}): LaterHandoff =>
  ({ ...target('A'), work: 'p/T04', savedMs: minutes * MINUTE, observedMs: atMs, validUntilMs: atMs + 1, freeByMs: 6 * MINUTE, ...more })

test('W takes T04 without a proven saving, and T09 when five saved minutes cost four minutes of waiting', () => {
  assert.equal(study(), 'p/T04@W')
  assert.equal(study({ later: [saves(5)] }), 'p/T09@W')
  // Not longer than the wait is no gain. One millisecond more is.
  assert.deepEqual([study({ later: [saves(4)] }), study({ later: [saves(4, { savedMs: 4 * MINUTE + 1 })] })], ['p/T04@W', 'p/T09@W'])
  // No slot stays empty: alone, or when both gain by waiting, W still gets work.
  assert.equal(study({ later: [saves(5)], alone: true }), 'p/T04@W')
  assert.equal(study({ later: [saves(5), saves(9, { work: 'p/T09' })] }), 'p/T04@W')
  assert.equal(study({ later: [saves(5)], t09: { eligible: false, reason: 'accepted by B' } }), 'p/T04@W')
  // A has room again, so T04 goes there now.
  assert.equal(study({ later: [saves(5)], roomAtA: 2 }), 'p/T04@A')
})

test('a missing, old, double or impossible proof leaves the stable order', () => {
  const bad: LaterHandoff[][] = [[], [saves(5), saves(5)], [saves(5), saves(1, target('B'))], [saves(5, { work: 'p/T10' })], [saves(5, { validUntilMs: atMs })], [saves(5, { observedMs: atMs + 1 })],
    [saves(5, { freeByMs: atMs })], [saves(5, { freeByMs: atMs - 1 })], [saves(5, { freeByMs: NaN })], [saves(5, { freeByMs: Infinity })], [saves(5, { savedMs: NaN })], [saves(5, { savedMs: Infinity })],
    [saves(-5)], [saves(5, { observedMs: NaN })], [saves(5, { validUntilMs: NaN })],
    // W itself has room, so nobody has to wait for it.
    [saves(5, target('W'))]]
  for (const later of bad) assert.equal(study({ later }), 'p/T04@W', JSON.stringify(later))
  assert.equal(study({ later: [saves(5)], facts: { later: undefined } }), 'p/T04@W')
  assert.equal(study({ facts: { later: { atMs: NaN, handoffs: [saves(5)] } } }), 'p/T04@W')
  // Another start of the machine W is another destination, and this one is full.
  assert.equal(study({ later: [saves(5, { ...target('W'), binding: { host: 'W', instance: 'i', boot: '2' } })] }), 'p/T09@W')
})

test('work that is pinned elsewhere does not wait for a destination that it can never use', () => {
  const { gateway, binding } = target('W'), later = [saves(5)]
  for (const pin of [target('W'), { gateway, binding }]) assert.equal(study({ later, t04: { pin } }), 'p/T04@W')
  // The check is about the pin of this work. `place()` alone decides that work with a pin to the full A cannot start on W.
  assert.equal(study({ later, t04: { pin: target('A') } }), 'p/T09@W')
  // Directly, because `place()` never offers work whose pin is full.
  const known: ServiceFacts = { initiatives: { p: service(1, '5') }, later: { atMs, handoffs: later } }, t09 = task('p', 'T09')
  const ask = (pin: Task['pin']) => { const t04 = task('p', 'T04', { routes: [], pin }); return rankWork([t04, t09], known) === t04 ? 'T04' : 'T09' }
  const a = target('A')
  assert.deepEqual([undefined, a, { ...a, optionId: undefined }, { gateway: a.gateway, binding: a.binding }].map(ask), ['T09', 'T09', 'T09', 'T09'])
  assert.deepEqual([{ ...a, optionId: 'other' }, { ...a, gateway: 'B' }, { ...a, binding: { ...a.binding, boot: '2' } }].map(ask), ['T04', 'T04', 'T04'])
})

test('a saving never comes before urgency, service, occupancy, the waiter, released tickets or the queue', () => {
  const later = [saves(5)], q = { initiative: 'q' }
  const ahead: Parameters<typeof study>[0][] = [{ t04: { urgency: 2 } }, { t04: { order: 0 } }, { facts: { waiter: 'p/T04' } }, { counts: { 'p/T04': 1, 'p/T09': 0 } },
    { t09: q, facts: { initiatives: { p: service(1, '4'), q: service(1, '5') } } }, { t09: q, facts: { initiatives: { p: service(1, '5', 1), q: service(1, '5', 2) } } },
    { t09: { routes: [{ ...target('W'), funded: false, fit: 'yes' }] } }]
  for (const more of ahead) assert.equal(study({ ...more, later, ...(more?.facts && { facts: { ...more.facts, later: { atMs, handoffs: later } } }) }), 'p/T04@W', JSON.stringify(more))
  // Equal in all of these, the saving decides also between two initiatives.
  assert.equal(study({ later, t09: q }), 'p/T09@W')
  // Missing service is still a hold.
  assert.equal(study({ later, facts: { initiatives: {} } }), 'incomplete-service')
})

test('a charge is exact, stays in the copy and cannot invent a measurement', () => {
  const known = facts(service(2, '9007199254740993', 1), service(1, '5', null)), before = structuredClone(known)
  assert.deepEqual(chargeProvisionally(known, 'a', 10), { waiter: undefined, initiatives: { a: service(2, '9007199254741003', 2), b: known.initiatives.b } })
  assert.equal(chargeProvisionally(known, 'b', 10)!.initiatives.b.occupied, null)
  assert.deepEqual(known, before)
  for (const durationMs of [0, -1, 1.5, NaN]) assert.equal(chargeProvisionally(known, 'a', durationMs), null)
  assert.deepEqual([chargeProvisionally(known, 'c', 10), chargeProvisionally(facts(service(1, null), service(1, '5')), 'a', 10)], [null, null])
  // Once B is needed for a tie, its unknown occupancy still stops the preview.
  const later = facts(service(1, '0'), service(1, '10', null))
  assert.deepEqual(fill([task('a', '1'), task('a', '2'), task('b', '1')], later, [host('X', 3)], 10), { chosen: ['a'], hold: 'incomplete-service' })
})

test('bounded: three initiatives agree with a comparison over one common denominator', () => {
  // 42 is a multiple of every weight, so a share becomes one whole number. The source multiplies crosswise.
  const kinds = [1, 3, 7].flatMap(weight => ['0', '1', '3', '7'].flatMap(slotMs => [0, 1, null].map(occupied => service(weight, slotMs, occupied))))
  const names = ['a', 'b', 'c'], tasks = names.map((name, i) => task(name, '1', { order: 3 - i }))
  let count = 0, holds = 0
  for (const x of kinds) for (const y of kinds) for (const z of kinds) {
    const rows = [x, y, z].map(({ weight, slotMs, occupied }, i) => ({ task: tasks[i], served: Number(slotMs) * 42 / weight, held: occupied === null ? null : occupied * 42 / weight }))
    const fewest = Math.min(...rows.map(row => row.served))
    let left = rows.filter(row => row.served === fewest), expected: Task | string = 'incomplete-service'
    if (left.length === 1) expected = left[0].task
    else if (left.every(row => row.held !== null)) {
      const least = Math.min(...left.map(row => row.held!))
      left = left.filter(row => row.held === least)
      // The later name has the better place in the queue.
      expected = left.at(-1)!.task
    } else holds++
    const known = { initiatives: { a: x, b: y, c: z } }
    for (const list of [tasks, tasks.toReversed(), [tasks[1], tasks[2], tasks[0]]]) assert.equal(rankWork(list, known), expected, JSON.stringify(known))
    count++
  }
  assert.ok(count === 46_656 && holds > 5_000, count + ' ' + holds)
})
