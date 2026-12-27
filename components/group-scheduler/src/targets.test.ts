import assert from 'node:assert/strict'
import test from 'node:test'
import { place, type Host, type Task } from './place.ts'
import { compareTargets, compareText, rankHosts, type Handoff, type Preference } from './targets.ts'

const local = (gateway: string, instance = 'i') => ({ gateway, binding: { host: 'machine ' + gateway, instance, boot: '1' }, optionId: 'worker' })
const hosted = (gateway: string) => ({ gateway, binding: { service: gateway, tenantRef: 't', projectRef: 'p', connectionRevision: '7' }, optionId: 'worker' })
const host = (target: ReturnType<typeof local> | ReturnType<typeof hosted>, more: Partial<Host> = {}): Host =>
  ({ ...target, budget: JSON.stringify(target), sampleId: 's1', observedMs: 0, validUntilMs: 10, slots: 2, priority: 4, capabilities: ['cpu'], ...more })
const task = (hosts: Host[], more: Partial<Task> = {}): Task => ({ work: 'w', initiative: 'a', urgency: 1, order: 1, eligible: true, requires: ['cpu'],
  routes: hosts.map(({ gateway, binding, optionId }) => ({ gateway, binding, optionId, funded: true, fit: 'yes' })), ...more })
const name = ({ gateway, binding, optionId }: Pick<Host, 'gateway' | 'binding' | 'optionId'>) => [gateway, 'host' in binding ? binding.instance : 'hosted', optionId].join('/')

/** The real preview, once for each order of the offers. The answer must not depend on it. */
function seen(hosts: Host[], more: Partial<Task> = {}, preference?: Partial<Preference>) {
  const answers = orders(hosts).map(offers => place({ revision: 'q1', atMs: 5, tasks: [task(hosts, more)], offers,
    rankWork: ([first]) => first, rankHosts: (work, matching) => rankHosts(work, matching, preference && { atMs: 5, ...preference }) }))
  const shown = answers.map(answer => 'gateway' in answer ? name(answer) : answer.hold)
  assert.equal(new Set(shown).size, 1, shown.join())
  return { answer: shown[0], excluded: answers[0].excluded.map(({ target, reason }) => (target?.gateway ?? 'work') + ' ' + reason) }
}
function orders<T>(items: readonly T[]): T[][] {
  return items.length < 2 ? [[...items]] : items.flatMap((item, i) => orders(items.toSpliced(i, 1)).map(rest => [item, ...rest]))
}

test('B and A with two slots at priority 4 give A in both orders, and a pin to B wins with one slot', () => {
  const a = host(local('A')), b = host(local('B'))
  assert.equal(seen([b, a]).answer, 'A/i/worker')
  const small = { ...b, slots: 1 }
  assert.deepEqual(seen([small, a], { pin: local('B') }), { answer: 'B/i/worker', excluded: ['A pinned elsewhere'] })
  // An old offer of the pinned host is no reason to move the work.
  assert.deepEqual(seen([{ ...small, validUntilMs: 5 }, a], { pin: local('B') }), { answer: 'none-eligible', excluded: ['A pinned elsewhere', 'B stale'] })
})

test('priority comes before slots, and no priority comes last', () => {
  const three = (a: Partial<Host>, b: Partial<Host>, c: Partial<Host> = { priority: 9 }) => seen([host(local('A'), a), host(local('B'), b), host(local('C'), c)]).answer[0]
  assert.equal(three({ priority: 2, slots: 9 }, { priority: 1, slots: 1 }), 'B')
  assert.equal(three({ slots: 1 }, { slots: 3 }), 'B')
  assert.equal(three({ priority: undefined, slots: 9 }, { priority: Number.MAX_SAFE_INTEGER, slots: 1 }, { priority: undefined, slots: 9 }), 'B')
  assert.equal(three({ priority: undefined, slots: 1 }, { priority: undefined, slots: 2 }, { priority: undefined, slots: 1 }), 'B')
  assert.equal(three({ priority: 0 }, { priority: 1 }), 'A')
})

test('instances are compared as bytes, not as numbers or as the letters of one language', () => {
  assert.equal(seen([host(local('G', 'i2')), host(local('G', 'i10'))]).answer, 'G/i10/worker')
  assert.equal(seen([host(local('b')), host(local('B')), host(local('a'))]).answer, 'B/i/worker')
  // In UTF-16 the first one is smaller, in bytes the second one.
  assert.equal(seen([host(local('\u{1f600}')), host(local('\uff5e'))]).answer, '\uff5e/i/worker')
  assert.equal(seen([{ ...host(local('G')), optionId: 'z' }, host(local('G'))]).answer, 'G/i/worker')
  assert.equal(seen([host(local('G')), host(hosted('G'))]).answer, 'G/hosted/worker')
  const words = ['', 'a', 'ab', 'b', 'é', 'e\u0301', 'i10', 'i2', '\uff5e', '\u{1f600}', '\u{1f600}a', '\u{1f601}']
  for (const a of words) for (const b of words) assert.equal(Math.sign(compareText(a, b)), Buffer.compare(Buffer.from(a), Buffer.from(b)), a + ' ' + b)
})

test('the exclusions can be shown in the same order', () => {
  const full = [host(local('G', 'i2'), { slots: 0 }), host(local('\u{1f600}'), { slots: 0 }), host(local('G', 'i10'), { slots: 0 }), host(local('\uff5e'), { slots: 0 })]
  const names = orders(full).map(offers => {
    const { excluded } = place({ revision: 'q1', atMs: 5, tasks: [task(full)], offers, rankWork: ([first]) => first, rankHosts: () => assert.fail('nothing fits') })
    return excluded.map(({ target }) => target!).toSorted(compareTargets).map(name).join()
  })
  assert.deepEqual([...new Set(names)], ['G/i10/worker,G/i2/worker,\uff5e/i/worker,\u{1f600}/i/worker'])
})

test('#9174: a busy local host and an unfunded hosted route leave the same eligible peer, however long the wait is', () => {
  const busy = host(local('A'), { slots: 0, priority: 1 }), peer = host(local('B'), { slots: 1 }), paid = host(hosted('C'), { slots: 9, priority: 0 }), hosts = [busy, peer, paid]
  const routes = task(hosts).routes.map(route => route.gateway === 'C' ? { ...route, funded: false } : route)
  const saving = (target: Host, savedMs: number): Handoff => ({ ...target, work: 'w', savedMs, observedMs: 0, validUntilMs: 10 })
  // The wait is offered as the best possible saving and as an approval. Neither lifts an exclusion.
  for (const preference of [undefined, { gateways: ['A', 'C'], handoffs: [saving(busy, 9e15), saving(paid, 9e15), saving(peer, 0)] }])
    assert.deepEqual(seen(hosts, { routes }, preference), { answer: 'B/i/worker', excluded: ['A full', 'C not funded'] })
  // A job that a host has accepted is not eligible any more, so no other host gets it.
  assert.equal(seen(hosts, { routes, eligible: false, reason: 'accepted by A' }).answer, 'none-eligible')
})

test('a build pinned to a busy host waits, and an independent review can use that host', () => {
  const a = host(local('A'), { slots: 8 }), b = host(local('B'), { slots: 1 }), hosts = [a, b]
  const routes = (fits: string) => task(hosts).routes.map(route => ({ ...route, fit: route.gateway === fits ? 'yes' as const : 'no' as const }))
  assert.equal(seen(hosts, { routes: routes('B') }).answer, 'B/i/worker')
  assert.equal(seen(hosts, { routes: routes('B'), pin: local('A') }).answer, 'none-eligible')
  assert.equal(seen(hosts).answer, 'A/i/worker')
  // Two instances show the same last session. The choice takes it once, and then both are full.
  const twins = ['i1', 'i2'].map(instance => host(local('G', instance), { budget: 'machine G', slots: 1 }))
  assert.equal(seen(twins).answer, 'G/i1/worker')
  assert.equal(seen(twins.map(twin => ({ ...twin, slots: 0 }))).answer, 'none-eligible')
})

test('an approved gateway is preferred for a sketch, and a render still needs the GPU', () => {
  const studio = host(local('studio'), { slots: 1, capabilities: ['cpu', 'gpu'] }), desk = host(local('desk'), { slots: 5 }), prefer = { gateways: ['studio'] }
  assert.deepEqual([seen([studio, desk]).answer, seen([studio, desk], {}, prefer).answer], ['desk/i/worker', 'studio/i/worker'])
  // A stated priority is stronger. A full studio is no reason to wait for a sketch.
  assert.equal(seen([studio, { ...desk, priority: 1 }], {}, prefer).answer, 'desk/i/worker')
  const full = { ...studio, slots: 0 }
  assert.deepEqual([seen([full, desk], {}, prefer).answer, seen([full, desk], { requires: ['gpu'] }, prefer).answer], ['desk/i/worker', 'none-eligible'])
})

test('a proven saving decides only a complete and current tie', () => {
  const hosts = [host(hosted('A')), host(local('B')), host(local('C'))], [a, b, c] = hosts
  const saving = (target: Host, savedMs: number, more: Partial<Handoff> = {}): Handoff => ({ ...target, work: 'w', savedMs, observedMs: 1, validUntilMs: 10, ...more })
  const all = [saving(a, 0), saving(b, 300_000), saving(c, 100)], first = (handoffs: Handoff[]) => seen(hosts, {}, { handoffs }).answer[0]
  assert.equal(first(all), 'B')
  // Equal savings leave the identity.
  assert.equal(first([saving(a, 0), saving(b, 7), saving(c, 7)]), 'B')
  assert.equal(first([saving(a, 0), saving(b, 0), saving(c, 0)]), 'A')
  // One missing, old, future, broken, double or foreign measurement leaves the identity for all.
  for (const other of [[], [saving(c, 100, { validUntilMs: 5 })], [saving(c, 100, { observedMs: 6 })], [saving(c, NaN)], [saving(c, -1)], [saving(c, 1.5)], [saving(c, 100), saving(c, 100)],
    [saving(c, 100, { work: 'x' })], [saving(c, 100, { optionId: 'x' })], [saving(c, 100, { gateway: 'x' })], [saving(c, 100, { observedMs: NaN })], [saving(c, 100, { validUntilMs: NaN })],
    ...[{ host: 'x' }, { instance: 'x' }, { boot: '2' }].map(more => [saving(c, 100, { binding: { ...local('C').binding, ...more } })])]) assert.equal(first([...all.slice(0, 2), ...other]), 'A', JSON.stringify(other))
  for (const more of [{ service: 'x' }, { tenantRef: 'x' }, { projectRef: 'x' }, { connectionRevision: '8' }])
    assert.equal(first([saving(a, 0, { binding: { ...hosted('A').binding, ...more } }), ...all.slice(1)]), 'A')
  assert.equal(first([saving(a, 0, { observedMs: 5 }), ...all.slice(1).map(item => ({ ...item, validUntilMs: 6 }))]), 'B')
  // More slots are stronger than a saving, and the smaller host needs no measurement.
  assert.equal(seen([{ ...a, slots: 1 }, b, { ...c, slots: 3 }], {}, { handoffs: all }).answer[0], 'C')
  assert.equal(seen([{ ...a, slots: 1 }, b, c], {}, { handoffs: [saving(b, 1), saving(c, 2)] }).answer[0], 'C')
})

test('two hosted and two local destinations at 40, 30, 20 and 10 keep their order', () => {
  const four = [host(hosted('P'), { priority: 40 }), host(hosted('Q'), { priority: 30 }), host(local('A'), { priority: 20 }), host(local('B'), { priority: 10 })]
  const chosen: string[] = []
  for (let left = four; left.length;) {
    const { answer } = seen(left)
    chosen.push(answer[0])
    left = left.filter(({ gateway }) => gateway !== answer[0])
  }
  assert.deepEqual(chosen, ['B', 'A', 'Q', 'P'])
})

test('the ranker changes nothing, and unknown slots of a step are no headroom', () => {
  const hosts = Object.freeze([host(local('A'), { slots: null }), host(local('B'), { slots: 0 })])
  assert.deepEqual([rankHosts({ work: 'w' }, hosts), rankHosts({ work: 'w' }, hosts.toReversed())], [hosts[1], hosts[1]])
  assert.equal(rankHosts({ work: 'w' }, []), undefined)
})

test('bounded: the winner of any three hosts is the one that no other host beats', () => {
  const kinds = [undefined, 0, 1].flatMap(priority => [1, 2].flatMap(slots => [0, 5, null].map(savedMs => ({ priority, slots, savedMs }))))
  let count = 0
  for (const x of kinds) for (const y of kinds) for (const z of kinds) for (const gateways of [[], ['B']]) {
    const rows = [x, y, z].map(({ priority, slots, savedMs }, i) => ({ savedMs, host: host(local('ABC'[i]), { priority, slots }) }))
    const handoffs = rows.flatMap(({ savedMs, host }) => savedMs === null ? [] : [{ ...host, work: 'w', savedMs, observedMs: 0, validUntilMs: 10 }])
    const hosts = rows.map(row => row.host), best = rankHosts({ work: 'w' }, hosts, { atMs: 5, gateways, handoffs })
    assert.equal(rankHosts({ work: 'w' }, hosts.toReversed(), { atMs: 5, gateways, handoffs }), best)
    // Remove the losers rule by rule. The source sorts instead.
    let left = rows
    const keep = (value: (row: typeof rows[number]) => number) => { const most = Math.max(...left.map(value)); left = left.filter(row => value(row) === most) }
    keep(row => row.host.priority === undefined ? -9 : -row.host.priority)
    keep(row => gateways.includes(row.host.gateway) ? 1 : 0)
    keep(row => row.host.slots!)
    if (left.every(row => row.savedMs !== null)) keep(row => row.savedMs!)
    assert.equal(best, left[0].host)
    count++
  }
  assert.equal(count, 11_664)
})
