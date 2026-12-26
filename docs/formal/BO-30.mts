import assert from 'node:assert/strict'
import test from 'node:test'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-30.md, integration/reviews/27-39.md, integration/HOST-CAPACITY.md (ticket checks).
// No merged code exists for this owner yet.
// Domain of the choice: two tasks of two projects with five service values (one missing), four weights, two urgencies, three impacts, one earlier pass, both queue orders.
// Two hosts with three priorities, four slot counts, three handoff facts, freshness, one capability and a pin. Bursts of ten slots on two hosts.
// Domain of the dispatch: tasks T (ranked first) and U, one slot, two callers, two queue revisions, two attempts for T, a pause, a question that opens and closes,
// a withdrawn grant or an ended offer, a lost launch and every order of these. U has one attempt. A lost launch can still arrive late, or it ran and ended unseen.
export const contract = {
  owner: 'BO-30',
  scope: 'Which ready task runs next and on which host, and the last check between that choice and one real start.',
  assumptions: [
    'Tickets (BO-09), Host Capacity (BO-28), Spend Limits (BO-25) and Work Claims (BO-03) supply current facts. The scheduler never derives them from labels.',
    'Service of all projects is measured over the same time window, in whole units.',
    'Admission reads all facts and saves claim, slot and dispatch key in one step. The launcher checks the same facts again when the launch arrives.',
    'A withdrawn grant or an ended offer never returns. A new one has a new name and needs a new plan.',
    'A refusal or an exit comes from the launcher for this exact key. Silence proves nothing.',
  ],
  invariants: [
    'Only a task that is eligible, funded and fits a fresh host with a known free slot is chosen. Unknown is never free.',
    'Within the highest urgency the project with the least service for its weight goes first, compared exactly. Missing service gives no winner.',
    'Among usable hosts the lowest stated priority wins, then more slots, then the fixed order of the identity. The order of the input never matters.',
    'A burst charges each choice for the preview only. Measured service and grants stay unchanged.',
    'A plan for an older queue starts nothing. That, a stop, an open question, a withdrawn grant and an ended offer also stop a launch that is already on its way.',
    'One dispatch key starts at most once. A slot stays taken until a proven end or a proven refusal.',
  ],
  progress: 'With one eligible funded task, a fitting host and unchanged facts, a plan, an admission and an arrival lead to one start. A lost launch keeps its slot until its end is proven.',
  exclusions: [
    'A stop after the worker has started (BO-01) and the measurement of service (BO-28).',
    'Fairness over long times. Only the next choice and one burst are judged. A replay with real durations has to show the waits.',
    'Repair reserves, the budget of CI runners and the order of repairs, blockers and pull requests. They arrive here only as urgency and funding.',
    'Whether a handoff on the same machine saves time.',
  ],
  tickets: {
    'V1-30-A': 'place: excludes with a reason, never writes, and an offline GPU does not stop an independent test.',
    'V1-30-B': 'rankWork and burst: exact products, a stable tie rule and provisional service.',
    'V1-30-C': 'rankHosts: priority, slots, near handoff and identity in bytes, for each order of the input.',
    'V1-30-D': 'step: admission and arrival check the current facts, and a lost reply is recovered by its key.',
  },
} as const

export type Task = {
  project: string, id: string, urgency: number, order: number, eligible?: boolean, funded?: boolean, needs: readonly string[], pin?: { gateway: string, instance: string }
  // How many tickets this step releases, and whether a smaller task already went before it once.
  releases?: number, passed?: boolean
}
export type Offer = { gateway: string, instance: string, fresh: boolean, priority?: number, slots?: number, has: readonly string[], near?: boolean, limit?: string }
export type Facts = {
  tasks: readonly Task[], offers: readonly Offer[], weights: Readonly<Record<string, number>>, service: Readonly<Record<string, bigint | undefined>>
  occupied: Readonly<Record<string, number>>, limits: Readonly<Record<string, number>>
}
export type Weaker = 'round the ratio' | 'missing service is zero' | 'service before urgency' | 'compare raw service' | 'impact before service' | 'partial impact counts' | 'forget the pass' |
  'first in the list wins' | 'unknown slots are free' | 'old offers count' | 'capability is a preference' | 'unset priority first' | 'slots before priority' | 'ignore the handoff' |
  'move a pinned task' | 'unknown eligibility is ready' | 'unknown funding is enough' | 'no provisional charge' | 'inherited names count'

// A name from outside can be 'constructor'. Only a value that was really given counts.
const own = <T,>(values: Readonly<Record<string, T>>, key: string, weaker?: Weaker): T | undefined => Object.hasOwn(values, key) || weaker === 'inherited names count' ? values[key] : undefined
const bytes = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b))
const name = (offer: { gateway: string, instance: string }) => JSON.stringify([offer.gateway, offer.instance])
const first = (...differences: number[]) => differences.find(difference => difference !== 0) ?? 0

/** The task that has the best right to the next slot. Unknown service of a possible winner gives no winner. */
export function rankWork(tasks: readonly Task[], facts: Pick<Facts, 'weights' | 'service' | 'occupied'>, weaker?: Weaker): Task | 'incomplete-service' | undefined {
  const urgency = Math.max(...tasks.map(task => task.urgency)), group = tasks.filter(task => task.urgency === urgency || weaker === 'service before urgency')
  if (weaker !== 'missing service is zero' && group.some(task => own(facts.service, task.project, weaker) === undefined)) return 'incomplete-service'
  const served = (task: Task) => own(facts.service, task.project) ?? 0n, weight = (task: Task) => weaker === 'compare raw service' ? 1n : BigInt(facts.weights[task.project])
  const comparable = weaker === 'partial impact counts' || group.every(task => task.releases !== undefined)
  const impact = (a: Task, b: Task) => comparable ? (b.releases ?? 0) - (a.releases ?? 0) : 0
  const service = (a: Task, b: Task) => {
    const left = weaker === 'round the ratio' ? served(a) / weight(a) : served(a) * weight(b), right = weaker === 'round the ratio' ? served(b) / weight(b) : served(b) * weight(a)
    return left < right ? -1 : left > right ? 1 : 0
  }
  const pass = (a: Task, b: Task) => weaker === 'forget the pass' ? 0 : Number(b.passed ?? false) - Number(a.passed ?? false)
  return [...group].sort((a, b) => first(weaker === 'impact before service' ? impact(a, b) : 0, service(a, b), pass(a, b), impact(a, b),
    (own(facts.occupied, a.project, weaker) ?? 0) * facts.weights[b.project] - (own(facts.occupied, b.project, weaker) ?? 0) * facts.weights[a.project],
    ...(weaker === 'first in the list wins' ? [] : [a.order - b.order, bytes(a.project, b.project), bytes(a.id, b.id)])))[0]
}

/** Each host with the reason why it cannot take the task, or the best host first. */
export function rankHosts(task: Task, facts: Pick<Facts, 'offers' | 'limits'>, weaker?: Weaker) {
  const reason = (offer: Offer) =>
    task.pin && name(task.pin) !== name(offer) && weaker !== 'move a pinned task' ? 'pinned elsewhere' : !offer.fresh && weaker !== 'old offers count' ? 'stale' :
    task.needs.some(need => !offer.has.includes(need)) && weaker !== 'capability is a preference' ? 'missing capability' :
    offer.slots === undefined && weaker !== 'unknown slots are free' ? 'slots unknown' : offer.slots === 0 ? 'full' :
    offer.limit !== undefined && !((own(facts.limits, offer.limit) ?? 0) >= 1) ? 'shared limit' : undefined
  const usable = facts.offers.filter(offer => !reason(offer)), comparable = weaker !== 'ignore the handoff' && usable.every(offer => offer.near !== undefined)
  const unset = weaker === 'unset priority first' ? -1 : Infinity, priority = (a: Offer, b: Offer) => a.priority === b.priority ? 0 : (a.priority ?? unset) - (b.priority ?? unset)
  const slots = (a: Offer, b: Offer) => (b.slots ?? 0) - (a.slots ?? 0)
  return {
    usable: usable.sort((a, b) => first(...(weaker === 'slots before priority' ? [slots(a, b)] : []), priority(a, b), slots(a, b), comparable ? Number(b.near) - Number(a.near) : 0,
      ...(weaker === 'first in the list wins' ? [] : [bytes(a.gateway, b.gateway), bytes(a.instance, b.instance)]))),
    excluded: facts.offers.flatMap(offer => { const why = reason(offer); return why ? [name(offer) + ' ' + why] : [] }).sort(bytes),
  }
}

export type Placement = { task: Task, offer: Offer, excluded: string[] } | { hold: 'none-eligible' | 'incomplete-service' | 'invalid', excluded: string[] }
/** The whole choice. It only reads its input. */
export function place(facts: Facts, weaker?: Weaker): Placement {
  const { tasks, offers, weights } = facts, whole = (n?: number) => n === undefined || (Number.isSafeInteger(n) && n >= 0), keys = tasks.map(task => JSON.stringify([task.project,
    task.id])), hosts = offers.map(name)
  if (new Set(keys).size < keys.length || new Set(hosts).size < hosts.length || offers.some(({ slots, priority }) => !whole(slots) || !whole(priority)) ||
    tasks.some(({ urgency, order, releases }) => !whole(urgency) || !whole(order) || !whole(releases)) || ![...Object.values(facts.occupied), ...Object.values(facts.limits)].every(whole) ||
    tasks.some(task => !Object.hasOwn(weights, task.project) || !Number.isSafeInteger(weights[task.project]) || weights[task.project] < 1) ||
    Object.values(facts.service).some(value => value !== undefined && value < 0n)) return { hold: 'invalid', excluded: [] }
  const excluded: string[] = [], ready = tasks.filter((task, i) => {
    const hosts = rankHosts(task, facts, weaker)
    const why = task.eligible === undefined && weaker !== 'unknown eligibility is ready' ? 'eligibility unknown' : task.eligible === false ? 'not eligible' :
      task.funded !== true && !(weaker === 'unknown funding is enough' && task.funded === undefined) ? 'not funded' :
      hosts.usable.length ? undefined : 'no host: ' + hosts.excluded.join(', ')
    if (why) excluded.push(keys[i] + ' ' + why)
    return !why
  })
  excluded.sort(bytes)
  const task = ready.length ? rankWork(ready, facts, weaker) : undefined
  if (!task) return { hold: 'none-eligible', excluded }
  return task === 'incomplete-service' ? { hold: task, excluded } : { task, offer: rankHosts(task, facts, weaker).usable[0], excluded }
}

/** Fill free slots for a preview. Each choice is charged one expected duration, then everything is ranked again. */
export function burst(facts: Facts, quantum: bigint, weaker?: Weaker) {
  const chosen: { task: Task, offer: Offer }[] = []
  for (let now = facts; ;) {
    const next = place(now, weaker)
    if ('hold' in next) return { chosen, hold: next.hold }
    const { task, offer } = next, { project } = task
    chosen.push({ task, offer })
    now = { ...now, tasks: now.tasks.filter(item => item !== task), offers: now.offers.map(item => item === offer ? { ...item, slots: (item.slots ?? 1) - 1 } : item),
      limits: offer.limit === undefined ? now.limits : { ...now.limits, [offer.limit]: now.limits[offer.limit] - 1 }, occupied: { ...now.occupied, [project]: (own(now.occupied, project) ?? 0) + 1 },
      service: { ...now.service, [project]: now.service[project]! + (weaker === 'no provisional charge' ? 0n : quantum) } }
  }
}

const job = (project: string, id: string, more: Partial<Task> = {}): Task => ({ project, id, urgency: 1, order: 1, eligible: true, funded: true, needs: [], ...more })
const host = (gateway: string, more: Partial<Offer> = {}): Offer => ({ gateway, instance: 'i', fresh: true, priority: 1, slots: 1, has: [], ...more })
const facts = (more: Partial<Facts>): Facts => ({ tasks: [], offers: [host('A')], weights: { a: 7, b: 3 }, service: { a: 0n, b: 0n }, occupied: {}, limits: {}, ...more })
const winner = (more: Partial<Facts>) => { const next = place(facts(more)); return 'hold' in next ? next.hold : next.task.project + next.task.id + '@' + next.offer.gateway }

test('BO-30 allowed: an offline GPU keeps its pinned task waiting, and a funded test takes the live host', () => {
  const offers = [host('gpu', { fresh: false, has: ['gpu'] }), host('cpu')], pinned = job('a', '1', { urgency: 9, needs: ['gpu'], pin: { gateway: 'gpu', instance: 'i' } })
  const next = place(facts({ tasks: [pinned, job('b', '1')], offers }))
  assert.ok('task' in next)
  assert.deepEqual([next.task.project, next.offer.gateway, next.excluded], ['b', 'cpu', ['["a","1"] no host: ["cpu","i"] pinned elsewhere, ["gpu","i"] stale']])
  const two = [job('a', '1'), job('b', '1')]
  assert.deepEqual([winner({ tasks: two, service: { a: 60n, b: 40n } }), winner({ tasks: two, service: { a: 100n, b: 40n } })], ['a1@A', 'b1@A'])
  assert.equal(winner({ tasks: [two[0], { ...two[1], funded: false }], service: { a: 100n, b: 40n } }), 'a1@A')
})

test('BO-30 refused: unknown facts, double identities, missing service and a used shared limit', () => {
  assert.equal(winner({ tasks: [job('a', '1', { eligible: undefined })] }), 'none-eligible')
  assert.equal(winner({ tasks: [job('a', '1')], offers: [host('A', { slots: undefined })] }), 'none-eligible')
  assert.equal(winner({ tasks: [job('a', '1')], offers: [host('A'), host('A', { slots: 3 })] }), 'invalid')
  assert.equal(winner({ tasks: [job('a', '1'), job('a', '1')] }), 'invalid')
  assert.equal(winner({ tasks: [job('a', '1')], weights: { a: 0 } }), 'invalid')
  assert.equal(winner({ tasks: [job('a', '1'), job('b', '1')], service: { a: 5n } }), 'incomplete-service')
  for (const wrong of [-1, 0.5, NaN]) for (const broken of [{ tasks: [job('a', '1', { urgency: wrong })] }, { tasks: [job('a', '1', { order: wrong })] },
    { tasks: [job('a', '1', { releases: wrong })] }, { offers: [host('A', { slots: wrong })] }, { offers: [host('A', { priority: wrong })] }, { occupied: { a: wrong } }, { limits: { team: wrong } },
    { weights: { a: wrong } }]) assert.equal(winner({ tasks: [job('a', '1')], ...broken }), 'invalid')
  assert.deepEqual([winner({ tasks: [job('a', '1')], weights: { b: 1 } }), winner({ tasks: [job('a', '1')], service: { a: -1n } })], ['invalid', 'invalid'])
  // Every object has a "constructor". It is no measured service, no occupied slot and no limit with room.
  const odd = [job('constructor', '1'), job('b', '1', { order: 2 })], weights = { constructor: 1, b: 1 }
  assert.equal(winner({ tasks: odd, weights, service: { b: 0n } }), 'incomplete-service')
  assert.equal(winner({ tasks: [odd[0]], weights, offers: [host('A', { limit: 'constructor' })], service: { constructor: 0n } }), 'none-eligible')
  const taken = { weights, service: { constructor: 0n, b: 0n }, occupied: { b: 1 } }, turned = [{ ...odd[0], order: 2 }, { ...odd[1], order: 1 }]
  assert.deepEqual([rankWork(turned, taken), rankWork([turned[1], turned[0]], taken, 'inherited names count')], [turned[0], turned[1]])
  assert.notEqual(rankWork(odd, { weights, service: { b: 0n }, occupied: {} }, 'inherited names count'), 'incomplete-service')
  // Two names of one provider budget. It has one place left, so one of three jobs starts.
  const shared = facts({ tasks: [1, 2, 3].map(id => job('a', String(id))), offers: [host('A', { limit: 'team', slots: 2 }), host('B', { limit: 'team', slots: 2 })], limits: { team: 1 } })
  assert.deepEqual([burst(shared, 10n).chosen.length, winner({ ...shared, limits: {} })], [1, 'none-eligible'])
})

const lcm = 42n // of the weights 1, 2, 3 and 7
// A weaker rule stops at its first wrong choice.
function works(weaker?: Weaker) {
  let count = 0, wrong = 0, holds = 0
  const amounts = [0n, 1n, 2n, 3n, undefined], weights = [1, 2, 3, 7], impacts = [undefined, 0, 3], yes = [false, true]
  for (const sa of amounts) for (const sb of amounts) for (const wa of weights) for (const wb of weights) for (const ua of [1, 2]) for (const ub of [1, 2])
    for (const ra of impacts) for (const rb of impacts) for (const pa of yes) for (const aFirst of yes) {
      if (weaker && wrong) return [count, holds, wrong]
      const a = job('a', '1', { urgency: ua, releases: ra, passed: pa, order: aFirst ? 1 : 2 }), b = job('b', '1', { urgency: ub, releases: rb, order: aFirst ? 2 : 1 })
      const know = { weights: { a: wa, b: wb }, service: { a: sa, b: sb }, occupied: {} }, best = rankWork([a, b], know, weaker), turned = rankWork([b, a], know, weaker)
      count++
      if (best !== turned) { wrong++; continue }
      if (best === 'incomplete-service') { holds++; if (!((sa === undefined && ua >= ub) || (sb === undefined && ub >= ua))) wrong++; continue }
      // Written from the promise with a common denominator: nobody who waits has the better right.
      const other = best === a ? b : a, served = { a: sa === undefined ? undefined : sa * lcm / BigInt(wa), b: sb === undefined ? undefined : sb * lcm / BigInt(wb) }
      const right = ({ project, urgency, releases = 0, passed = false, order }: Task) =>
        ({ urgency, served: served[project as 'a' | 'b'], releases: ra === undefined || rb === undefined ? 0 : releases, passed, order })
      const won = right(best as Task), lost = right(other)
      if (lost.urgency > won.urgency) wrong++
      else if (lost.urgency < won.urgency) { if (won.served === undefined) wrong++ }
      else if (won.served === undefined || lost.served === undefined || lost.served < won.served) wrong++
      else if (lost.served === won.served && (lost.passed ? !won.passed : !won.passed && (lost.releases > won.releases || (lost.releases === won.releases && lost.order < won.order)))) wrong++
    }
  return [count, holds, wrong]
}

function hosts(weaker?: Weaker) {
  let count = 0, chosen = 0, wrong = 0
  const kinds = [undefined, 1, 2].flatMap(priority => [undefined, 0, 1, 2].flatMap(slots => [true, false].flatMap(fresh =>
    [undefined, true, false].flatMap(near => [[], ['gpu']].map(has => ({ priority, slots, fresh, near, has }))))))
  for (const x of kinds) for (const y of kinds) for (const pin of [undefined, { gateway: 'B', instance: 'i' }]) {
    if (weaker && wrong) return [count, chosen, wrong]
    const a = host('a', x), b = host('B', y), task = job('p', '1', { needs: ['gpu'], pin }), get = (offers: Offer[]) => rankHosts(task, { offers, limits: {} }, weaker).usable[0]
    const best = get([a, b]), can = (offer: Offer) => offer.fresh && offer.has.length > 0 && (offer.slots ?? 0) > 0 && (!pin || offer === b)
    count++
    if (best !== get([b, a])) { wrong++; continue }
    if (!best) { if (can(a) || can(b)) wrong++; continue }
    chosen++
    const other = best === a ? b : a
    if (!can(best)) wrong++
    else if (can(other)) {
      const better = other.priority !== undefined && (best.priority === undefined || other.priority < best.priority), equal = other.priority === best.priority
      const near = a.near !== undefined && b.near !== undefined && other.near && !best.near, nearer = a.near !== undefined && b.near !== undefined && best.near && !other.near
      // B comes before a, because the identity is compared in bytes.
      if (better || (equal && (other.slots! > best.slots! || (other.slots === best.slots && (near || (!nearer && best === a)))))) wrong++
    }
  }
  return [count, chosen, wrong]
}

function bursts(weaker?: Weaker) {
  let count = 0, wrong = 0
  for (const sa of [0, 99, 100, 250]) for (const sb of [0, 99, 100, 250]) for (const wa of [1, 3, 7]) for (const wb of [1, 3, 7]) for (const turned of [false, true]) {
    const offers = [host('A', { slots: 4 }), host('B', { slots: 6 })], tasks = ['a', 'b'].flatMap(project => Array.from({ length: 10 }, (_, id) => job(project, String(id), { order: id })))
    const input = facts({ tasks, offers: turned ? offers.reverse() : offers, weights: { a: wa, b: wb }, service: { a: BigInt(sa), b: BigInt(sb) } }), { chosen } = burst(input, 10n, weaker)
    const a = chosen.filter(({ task }) => task.project === 'a').length, b = chosen.length - a
    count++
    // Nobody got a last slot while the other project was behind before it.
    if (chosen.length !== 10) wrong++
    else if ((a > 0 && b < 10 && (sa + (a - 1) * 10) * wb > (sb + b * 10) * wa) || (b > 0 && a < 10 && (sb + (b - 1) * 10) * wa > (sa + a * 10) * wb)) wrong++
    if (input.service.a !== BigInt(sa) || offers.some(offer => offer.slots !== (offer.gateway === 'A' ? 4 : 6))) wrong++
  }
  return [count, wrong]
}

test('BO-30 bounded: every choice of two tasks, of two hosts and of ten slots', () => {
  assert.deepEqual([works(), hosts(), bursts()], [[57_600, 16_128, 0], [41_472, 7_452, 0], [288, 0]])
  const even = burst(facts({ weights: { a: 1, b: 1 }, service: { a: 99n, b: 100n }, offers: [host('A', { slots: 4 }), host('B', { slots: 6 })],
    tasks: ['a', 'b'].flatMap(project => Array.from({ length: 10 }, (_, id) => job(project, String(id)))) }), 10n)
  assert.equal(even.chosen.filter(({ task }) => task.project === 'a').length, 5)
  // Numbers that a floating point division cannot tell apart, and identities whose byte order differs from their order in JavaScript.
  assert.equal(winner({ tasks: [job('a', '1'), job('b', '1', { order: 2 })], weights: { a: 1, b: 1 }, service: { a: 9_007_199_254_740_993n, b: 9_007_199_254_740_992n } }), 'b1@A')
  assert.equal(winner({ tasks: [job('a', '1')], offers: [host('\u{1f600}'), host('\uff5e')] }), 'a1@\uff5e')
})

test('BO-30 negative control: each weaker ranking gives someone the wrong place', () => {
  const inWork: Weaker[] = ['round the ratio', 'missing service is zero', 'service before urgency', 'compare raw service', 'impact before service', 'partial impact counts', 'forget the pass',
    'first in the list wins']
  const inHosts: Weaker[] = ['unknown slots are free', 'old offers count', 'capability is a preference', 'unset priority first', 'slots before priority', 'ignore the handoff', 'move a pinned task',
    'first in the list wins']
  for (const weaker of inWork) assert.ok(works(weaker)[2] > 0, weaker)
  for (const weaker of inHosts) assert.ok(hosts(weaker)[2] > 0, weaker)
  assert.ok(bursts('no provisional charge')[1] > 0)
  for (const [weaker, more] of [['unknown eligibility is ready', { eligible: undefined }], ['unknown funding is enough', { funded: undefined }]] as const) {
    const unsure = facts({ tasks: [job('a', '1', more)] })
    assert.deepEqual(['task' in place(unsure), 'task' in place(unsure, weaker)], [false, true])
  }
  // 2 of weight 3 is more service than 1 of weight 2. Rounding makes both zero, and the first in the queue wins.
  const near = { weights: { a: 3, b: 2 }, service: { a: 2n, b: 1n }, occupied: {} }, both = [job('a', '1', { order: 1 }), job('b', '1', { order: 2 })]
  assert.deepEqual([rankWork(both, near), rankWork(both, near, 'round the ratio')], [both[1], both[0]])
})

type Work = 'T' | 'U'
type Launch = { task: Work, attempt: number, revision: number, at: 'travelling' | 'lost' | 'running' | 'refused' | 'ended', starts: number }
export type State = {
  revision: number, paused: boolean, question: boolean, granted: boolean, ended: boolean
  previews: Record<'c1' | 'c2', { task: Work, attempt: number, revision: number } | null>, launches: readonly Launch[]
}
export type Action =
  | { do: 'plan' | 'recover', by: 'c1' | 'c2' } | { do: 'admit', by: 'c1' | 'c2', readable: boolean } | { do: 'arrive' | 'lose' | 'exit', task: Work, attempt: number }
  | { do: 'reorder' | 'pause' | 'resume' | 'ask' | 'answer' | 'withdraw' | 'offerEnds' }
export type WeakerDispatch = 'ignore the queue' | 'an old launch still starts' | 'ignore the pause' | 'ignore the question' | 'ignore the grant' | 'ignore the end of the offer' |
  'unread facts are clear' |
  'check only before the send' | 'launch again when uncertain' | 'silence means not started' | 'silence frees the slot' | 'ignore the slot' | 'the plan reserves'
export const start: State = { revision: 1, paused: false, question: false, granted: true, ended: false, previews: { c1: null, c2: null }, launches: [] }

/** The facts that a start needs at this moment. The pause and the question belong to T only. */
export function permitted(s: State, task: Work, weaker?: WeakerDispatch) {
  return (task === 'U' || ((!s.paused || weaker === 'ignore the pause') && (!s.question || weaker === 'ignore the question'))) &&
    (s.granted || weaker === 'ignore the grant') && (!s.ended || weaker === 'ignore the end of the offer')
}

/** One action of a caller, of the launcher or of a person. undefined: it is not possible now. */
export function step(s: State, a: Action, weaker?: WeakerDispatch): { state: State, answer: string } | undefined {
  const to = (answer: string, change: Partial<State> = {}) => ({ answer, state: { ...s, ...change } })
  const move = (task: Work, attempt: number, change: Partial<Launch>) => s.launches.map(launch => launch.task === task && launch.attempt === attempt ? { ...launch, ...change } : launch)
  const open = (launch: Launch) => launch.at === 'running' || launch.at === 'travelling' || (launch.at === 'lost' && weaker !== 'silence frees the slot')
  switch (a.do) {
    case 'plan': {
      const waiting = (['T', 'U'] as const).find(task => permitted(s, task) && s.launches.every(launch => launch.task !== task || launch.at === 'refused'))
      const attempt = 1 + s.launches.filter(launch => launch.task === waiting).length
      if (attempt > (waiting === 'U' ? 1 : 2)) return
      const launches: State['launches'] = weaker === 'the plan reserves' && waiting ? [...s.launches, { task: waiting, attempt, revision: s.revision, at: 'lost', starts: 0 }] : s.launches
      return waiting ? to('preview ' + waiting, { previews: { ...s.previews, [a.by]: { task: waiting, attempt, revision: s.revision } }, launches }) : to('none-eligible')
    }
    case 'admit': {
      const preview = s.previews[a.by]
      if (!preview) return
      const { task, attempt } = preview
      // The same key finds its first launch, whoever asks.
      if (s.launches.some(launch => launch.task === task && launch.attempt === attempt)) return to('already sent')
      if (preview.revision !== s.revision && weaker !== 'ignore the queue') return to('plan again')
      if (!a.readable && weaker !== 'unread facts are clear') return to('unknown')
      if (!permitted(s, task, weaker)) return to('stopped')
      if (s.launches.some(open) && weaker !== 'ignore the slot') return to('full')
      return to('sent', { launches: [...s.launches, { task, attempt, revision: preview.revision, at: 'travelling', starts: 0 }] })
    }
    case 'arrive': {
      const launch = s.launches.find(item => item.task === a.task && item.attempt === a.attempt)
      // A launch that nobody heard of can still arrive late. It meets the facts of that moment.
      if (launch?.at !== 'travelling' && launch?.at !== 'lost') return
      const old = launch.revision !== s.revision && weaker !== 'ignore the queue' && weaker !== 'an old launch still starts'
      if ((old || !permitted(s, a.task, weaker)) && weaker !== 'check only before the send') return to('refused', { launches: move(a.task, a.attempt, { at: 'refused' }) })
      return to('started', { launches: move(a.task, a.attempt, { at: 'running', starts: launch.starts + 1 }) })
    }
    case 'lose':
    case 'exit': {
      // An exit report also ends a launch that nobody heard of: it ran and stopped unseen.
      const [from, at, answer] = a.do === 'lose' ? [['travelling'], 'lost', 'silence'] as const : [['running', 'lost'], 'ended', 'done'] as const
      return s.launches.some(item => item.task === a.task && item.attempt === a.attempt && from.some(place => place === item.at)) ? to(answer, { launches: move(a.task, a.attempt,
        { at }) }) : undefined
    }
    case 'recover': {
      const preview = s.previews[a.by], launch = s.launches.find(item => item.task === preview?.task && item.attempt === preview.attempt)
      if (!launch) return
      if (launch.at === 'running' && weaker === 'launch again when uncertain') return to('uncertain', { launches: move(launch.task, launch.attempt, { at: 'travelling' }) })
      return to(launch.at === 'refused' ? 'not started' : launch.at === 'running' || launch.at === 'ended' ? 'started' : weaker === 'silence means not started' ? 'not started' : 'uncertain')
    }
    case 'reorder': return s.revision === 1 ? to('done', { revision: 2 }) : undefined
    case 'pause': return s.paused ? undefined : to('done', { paused: true })
    case 'resume': return s.paused ? to('done', { paused: false }) : undefined
    case 'ask': return s.question ? undefined : to('done', { question: true })
    case 'answer': return s.question ? to('done', { question: false }) : undefined
    // Neither one returns, so the second of them would change nothing more.
    case 'withdraw': return s.granted && !s.ended ? to('done', { granted: false }) : undefined
    case 'offerEnds': return s.ended || !s.granted ? undefined : to('done', { ended: true })
  }
}

const keys = [{ task: 'T', attempt: 1 }, { task: 'T', attempt: 2 }, { task: 'U', attempt: 1 }] as const
const actions: Action[] = [
  ...(['c1', 'c2'] as const).flatMap((by): Action[] => [{ do: 'plan', by }, { do: 'recover', by }, { do: 'admit', by, readable: true }, { do: 'admit', by, readable: false }]),
  ...keys.flatMap(key => (['arrive', 'lose', 'exit'] as const).map(name => ({ do: name, ...key }))),
  ...(['reorder', 'pause', 'resume', 'ask', 'answer', 'withdraw', 'offerEnds'] as const).map(name => ({ do: name })),
]

// Written from the promises, on the launches that really exist. It never calls step.
function broken(before: State, a: Action, after: State, answer: string) {
  const running = (s: State) => s.launches.filter(launch => launch.at === 'running'), sent = after.launches.length > before.launches.length ? after.launches.at(-1)! : undefined
  if (after.launches.some(launch => launch.starts > 1)) return 'two starts for one key'
  if (running(after).length > 1) return 'two workers in one slot'
  if (sent && a.do !== 'admit') return 'preview wrote'
  const begun = a.do === 'arrive' && answer === 'started' ? a.task : sent?.task
  if (begun === 'T' && before.paused) return 'start under a pause'
  if (begun === 'T' && before.question) return 'start with an open question'
  if (begun && !before.granted) return 'start without a grant'
  if (begun && before.ended) return 'start after the offer ended'
  const planned = a.do === 'admit' ? before.previews[a.by] : a.do === 'arrive' ? before.launches.find(({ task, attempt }) => task === a.task && attempt === a.attempt) : undefined
  if (begun && planned!.revision < before.revision) return 'start from an old plan'
  if (a.do === 'admit' && sent && !a.readable) return 'start on unread facts'
  if (a.do === 'recover' && answer === 'not started') {
    const { task, attempt } = before.previews[a.by]!
    if (before.launches.some(launch => launch.task === task && launch.attempt === attempt && launch.at !== 'refused')) return 'false refusal'
  }
  // A launch that nobody heard of again can still hold the place.
  if (sent && before.launches.some(launch => ['travelling', 'lost', 'running'].includes(launch.at))) return 'slot given twice'
}

function explore(weaker?: WeakerDispatch, stopAt?: string) {
  const seen = new Set([JSON.stringify(start)]), queue = [start], answers = new Set<string>(), found = new Set<string>()
  let steps = 0
  for (const before of queue) for (const action of actions) {
    const next = step(before, action, weaker)
    if (!next) continue
    steps++
    answers.add(action.do + ' ' + next.answer)
    const fault = broken(before, action, next.state, next.answer), key = JSON.stringify(next.state)
    if (fault) found.add(fault)
    if (fault && fault === stopAt) return { states: seen.size, steps, answers, found }
    if (!fault && !seen.has(key)) { seen.add(key); queue.push(next.state) }
  }
  return { states: seen.size, steps, answers, found }
}

function run(path: Action[], weaker?: WeakerDispatch) {
  let state = start
  const answers = path.map(action => {
    const next = step(state, action, weaker)
    assert.ok(next, JSON.stringify(action))
    state = next.state
    return next.answer
  })
  return { state, answers }
}
const plan = (by: 'c1' | 'c2'): Action => ({ do: 'plan', by }), admit = (by: 'c1' | 'c2', readable = true): Action => ({ do: 'admit', by, readable }), t1 = { task: 'T', attempt: 1 } as const

test('BO-30 recovery: two equal previews give one start, and the lost reply is found by its key', () => {
  const { answers, state } = run([plan('c1'), plan('c2'), admit('c2'), admit('c1'), { do: 'recover', by: 'c1' }, { do: 'arrive', ...t1 }, { do: 'recover', by: 'c2' }, admit('c2')])
  assert.deepEqual(answers.slice(2), ['sent', 'already sent', 'uncertain', 'started', 'started', 'already sent'])
  assert.equal(state.launches.length, 1)
  assert.deepEqual(run([plan('c1'), admit('c1'), { do: 'lose', ...t1 }, { do: 'recover', by: 'c1' }, plan('c2'), admit('c2')]).answers.slice(3), ['uncertain', 'preview U', 'full'])
  assert.deepEqual(run([plan('c1'), admit('c1'), { do: 'lose', ...t1 }, { do: 'pause' }, { do: 'arrive', ...t1 }]).answers.at(-1), 'refused')
  // Only a proven end gives the place to other work.
  assert.deepEqual(run([plan('c1'), admit('c1'), { do: 'lose', ...t1 }, plan('c2'), { do: 'exit', ...t1 }, admit('c2')]).answers.slice(3), ['preview U', 'done', 'sent'])
})

test('BO-30 refused: a pause that is cleared leaves the open question, and other work goes on', () => {
  const { answers } = run([plan('c1'), { do: 'pause' }, { do: 'ask' }, admit('c1'), { do: 'resume' }, admit('c1'), admit('c1', false), plan('c2'), admit('c2'),
    { do: 'arrive', task: 'U', attempt: 1 }])
  assert.deepEqual([answers[3], ...answers.slice(5)], ['stopped', 'stopped', 'unknown', 'preview U', 'sent', 'started'])
  assert.deepEqual(run([plan('c1'), { do: 'reorder' }, admit('c1')]).answers.at(-1), 'plan again')
  for (const change of ['reorder', 'withdraw', 'offerEnds', 'pause', 'ask'] as const) {
    assert.equal(run([plan('c1'), { do: change }, admit('c1')]).answers.at(-1), change === 'reorder' ? 'plan again' : 'stopped')
    assert.equal(run([plan('c1'), admit('c1'), { do: change }, { do: 'arrive', ...t1 }]).answers.at(-1), 'refused')
  }
})

test('BO-30 bounded: every reachable state of two callers, two tasks and one slot', () => {
  const { states, steps, answers, found } = explore()
  assert.deepEqual([...found], [])
  assert.deepEqual([states, steps], [48_884, 511_296])
  for (const outcome of ['plan preview T', 'plan preview U', 'plan none-eligible', 'admit sent', 'admit already sent', 'admit plan again', 'admit unknown', 'admit stopped', 'admit full',
    'arrive started', 'arrive refused', 'answer done', 'recover started', 'recover not started', 'recover uncertain', 'exit done']) assert.ok(answers.has(outcome), outcome)
})

test('BO-30 negative control: each weaker dispatch breaks its promise', () => {
  const expected: Record<WeakerDispatch, string> = {
    'ignore the queue': 'start from an old plan', 'an old launch still starts': 'start from an old plan', 'ignore the pause': 'start under a pause',
      'ignore the question': 'start with an open question', 'ignore the grant': 'start without a grant',
    'ignore the end of the offer': 'start after the offer ended', 'unread facts are clear': 'start on unread facts', 'check only before the send': 'start under a pause',
    'launch again when uncertain': 'two starts for one key', 'silence means not started': 'false refusal', 'silence frees the slot': 'slot given twice', 'ignore the slot': 'slot given twice',
    'the plan reserves': 'preview wrote',
  }
  for (const [weaker, fault] of Object.entries(expected)) assert.ok(explore(weaker as WeakerDispatch, fault).found.has(fault), weaker)
  // The launch was sent before the pause. Only the second check stops the worker.
  assert.equal(run([plan('c1'), admit('c1'), { do: 'pause' }, { do: 'arrive', ...t1 }], 'check only before the send').state.launches[0].at, 'running')
})
