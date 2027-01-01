import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import test from 'node:test'
import { readFleet, readFleetContacts, type FleetHost, type FleetItem, type FleetPage, type FleetReport, type FleetSource, type FleetTable } from './read.ts'

const one: FleetSource = { project: 'A', gateway: 'one' }, two: FleetSource = { project: 'A', gateway: 'two' }, other: FleetSource = { project: 'B', gateway: 'two' }
const key = ({ project, gateway }: FleetSource) => project + ' ' + gateway
const item = (work: string, more: Partial<FleetItem> = {}): FleetItem => ({ work, activity: { kind: 'running' }, deadlineMs: null, child: null, claim: null, ...more })
const kid = (attempt: string, gateway: string, observedMs: number) => ({ attempt, gateway, role: 'test', observedMs, stopAckMs: null })
const report = (more: Partial<FleetReport> = {}): FleetReport =>
  ({ connected: true, complete: true, observedMs: 9900, items: [], capacity: null, requested: null, applied: null, usage: null, ...more })
const request = { projects: ['A'], staleMs: 500 }, never = new AbortController().signal

// The answers of the merged Rust crate (4cfee4a5) for three inputs, recorded with a throwaway program. The inputs are the reports below.
const recorded = [
  `{"rows":[{"project":"A","work":"42","source":{"gateway":"two","connected":true,"observedMs":9900,"ageMs":100,"fresh":true},"activity":{"kind":"running"},"deadlineMs":null,"sources":[{"gateway":"one","connected":false,"observedMs":2000,"ageMs":8000,"fresh":false},{"gateway":"two","connected":true,"observedMs":9900,"ageMs":100,"fresh":true}],"children":[{"attempt":"c1","gateway":"one","role":"test","observedMs":1900,"stopAckMs":null},{"attempt":"c2","gateway":"two","role":"test","observedMs":9800,"stopAckMs":null}],"conflictingChildren":[],"claims":[{"generation":"5","owner":"bob","sources":[{"gateway":"two","connected":true,"observedMs":1000,"ageMs":9000,"fresh":false}]},{"generation":"6","owner":"ann","sources":[{"gateway":"one","connected":false,"observedMs":1000,"ageMs":9000,"fresh":false}]}]},{"project":"A","work":"43","source":{"gateway":"two","connected":true,"observedMs":9900,"ageMs":100,"fresh":true},"activity":{"kind":"waiting","reason":"build full","next":"retry"},"deadlineMs":15000,"sources":[{"gateway":"two","connected":true,"observedMs":9900,"ageMs":100,"fresh":true}],"children":[],"conflictingChildren":[],"claims":[]}],"empty":[],"missing":[{"project":"A","gateway":"one"}],"partial":true,"capacity":[{"budget":"host-2","reading":{"sessionCeiling":3,"buildFull":true,"observedMs":9900,"ageMs":100}}]}`,
  `{"rows":[{"project":"A","work":"42","source":{"gateway":"two","connected":true,"observedMs":9900,"ageMs":100,"fresh":true},"activity":{"kind":"running"},"deadlineMs":null,"sources":[{"gateway":"two","connected":true,"observedMs":9900,"ageMs":100,"fresh":true}],"children":[{"attempt":"c2","gateway":"two","role":"test","observedMs":9800,"stopAckMs":null}],"conflictingChildren":[],"claims":[{"generation":"5","owner":"bob","sources":[{"gateway":"two","connected":true,"observedMs":1000,"ageMs":9000,"fresh":false}]}]},{"project":"A","work":"43","source":{"gateway":"two","connected":true,"observedMs":9900,"ageMs":100,"fresh":true},"activity":{"kind":"waiting","reason":"build full","next":"retry"},"deadlineMs":15000,"sources":[{"gateway":"two","connected":true,"observedMs":9900,"ageMs":100,"fresh":true}],"children":[],"conflictingChildren":[],"claims":[]}],"empty":[],"missing":[],"partial":false,"capacity":[{"budget":"host-2","reading":{"sessionCeiling":3,"buildFull":true,"observedMs":9900,"ageMs":100}}]}`,
  `{"rows":[{"project":"A","work":"42","source":{"gateway":"two","connected":true,"observedMs":10001,"ageMs":null,"fresh":false},"activity":{"kind":"running"},"deadlineMs":null,"sources":[{"gateway":"one","connected":false,"observedMs":2000,"ageMs":8000,"fresh":false},{"gateway":"two","connected":true,"observedMs":10001,"ageMs":null,"fresh":false}],"children":[{"attempt":"c1","gateway":"one","role":"test","observedMs":1900,"stopAckMs":null}],"conflictingChildren":[],"claims":[{"generation":"6","owner":"ann","sources":[{"gateway":"one","connected":false,"observedMs":1000,"ageMs":9000,"fresh":false}]}]}],"empty":[],"missing":[{"project":"A","gateway":"one"}],"partial":true,"capacity":[]}`,
]
const old = report({ connected: false, observedMs: 2000, items: [item('42', { activity: { kind: 'pending' }, claim: { generation: '6', owner: 'ann', observedMs: 1000 }, child: kid('c1', 'one', 1900) })] })
const live = report({
  items: [item('42', { claim: { generation: '5', owner: 'bob', observedMs: 1000 }, child: kid('c2', 'two', 9800) }), item('43', { activity: { kind: 'waiting', reason: 'build full', next: 'retry' }, deadlineMs: 15000 })],
  capacity: { budget: 'host-2', sessionCeiling: 3, buildFull: true, observedMs: 9900 },
})
const future = report({ observedMs: 10001, items: [item('42')] })

/** A stand-in for the binding: one row for each item and nothing grouped. The rules of the crate are not repeated here. */
function simple(scope: readonly FleetSource[], pages: readonly FleetPage[], asOfMs: number, staleMs: number): FleetTable {
  const from = ({ source, connected, observedMs }: FleetPage) => {
    const ageMs = observedMs > asOfMs ? null : asOfMs - observedMs
    return { gateway: source.gateway, connected, observedMs, ageMs, fresh: connected && ageMs !== null && ageMs <= staleMs }
  }
  const lost = scope.filter(source => !pages.some(page => page.connected && key(page.source) === key(source)))
  return {
    rows: pages.flatMap(page => page.items.map(({ work, activity, deadlineMs }) =>
      ({ project: page.source.project, work, source: from(page), activity, deadlineMs, sources: [from(page)], children: [], conflictingChildren: [], claims: [] }))),
    empty: [], missing: lost, partial: lost.length > 0, capacity: [],
  }
}

/** A simulated host with saved reports. asked lists what was read. */
function world(saved: Record<string, FleetReport | null>, more: Partial<FleetHost> = {}) {
  const at = { grants: [one, two] as readonly FleetSource[], now: 10000, asked: [] as string[], calls: [] as Parameters<typeof simple>[] }
  const host: FleetHost = {
    permitted: caller => caller === 'ann' ? at.grants : [], now: () => at.now,
    async saved(source) { at.asked.push(key(source)); return saved[key(source)] ?? null },
    binding: { fleet(...input) { at.calls.push(structuredClone(input) as Parameters<typeof simple>); return simple(...input) } }, ...more,
  }
  return { at, host, saved, read: (asked = request, signal = never) => readFleet(asked, 'ann', host, signal) }
}
async function view(answer: ReturnType<typeof readFleet>) {
  const got = await answer
  assert.ok(typeof got === 'object', String(got))
  return got
}
const replay = (n: number) => ({ fleet: () => JSON.parse(recorded[n]) })

test('a stale claim at 6 and live progress with a claim at 5 stay two reports, each with its own source and age', async () => {
  const got = await view(world({ 'A one': old, 'A two': live }, { binding: replay(0) }).read())
  const [row, waiting] = got.rows
  assert.deepEqual([row.source.gateway, row.source.ageMs, row.source.connected], ['two', 100, true])
  assert.deepEqual(row.claims.map(claim => [claim.generation, claim.owner, claim.sources.map(({ gateway, connected, ageMs, fresh }) => [gateway, connected, ageMs, fresh])]),
    [['5', 'bob', [['two', true, 9000, false]]], ['6', 'ann', [['one', false, 9000, false]]]])
  // The gateway is connected and its progress is 100 ms old, but its claim stays 9,000 ms old and stale.
  assert.equal(row.claims[0].sources[0].fresh, false)
  assert.deepEqual([waiting.activity, waiting.deadlineMs, waiting.children], [{ kind: 'waiting', reason: 'build full', next: 'retry' }, 15000, []])
  assert.deepEqual([got.partial, got.missing, got.asOfMs, got.capacity[0].reading?.ageMs], [true, [one], 10000, 100])
  // Nothing in the answer names an owner of the ticket.
  assert.ok(!('owner' in row) && !('claim' in row))
})

test('after the access to the first gateway ends, its rows, claims and name are gone, and no other owner appears', async () => {
  const { at, host, read } = world({ 'A one': old, 'A two': live }, { binding: replay(1) })
  at.grants = [two]
  const got = await view(read())
  assert.deepEqual(at.asked, ['A two'])
  assert.deepEqual(got.rows[0].claims.map(claim => [claim.generation, claim.owner, claim.sources[0].gateway]), [['5', 'bob', 'two']])
  for (const hidden of ['one', 'ann', 'c1']) assert.ok(!JSON.stringify(got).includes('"' + hidden + '"'), hidden)
  // A binding that still answers with the first gateway is not believed.
  host.binding = replay(0)
  assert.equal(await read(), 'unavailable')
  at.grants = []
  assert.equal(await read(), 'denied')
  assert.deepEqual(at.asked, ['A two', 'A two'])
})

test('a time in the future has no age and is not fresh', async () => {
  const got = await view(world({ 'A one': old, 'A two': future }, { binding: replay(2) }).read())
  assert.deepEqual([got.rows[0].source.gateway, got.rows[0].source.ageMs, got.rows[0].source.fresh], ['two', null, false])
  const later = { value: 'r9', observedMs: 10001 }, facts = await view(world({ 'A one': report({ applied: later }) }).read())
  assert.deepEqual(facts.sources[0].applied, { ...later, ageMs: null })
})

test('access that ends while the reports are read removes that gateway before the table is made', async () => {
  const { at, host, read } = world({ 'A one': report({ items: [item('41')] }), 'A two': live }), { saved } = host
  host.saved = async (source, signal) => { const got = await saved(source, signal); at.grants = [two]; return got }
  const got = await view(read())
  assert.deepEqual([got.rows.map(row => row.work), at.calls[0][0], at.calls[0][1].length], [['42', '43'], [two], 1])
  host.saved = async () => { at.grants = []; return live }
  assert.equal(await read(), 'denied')
  assert.equal(at.calls.length, 1)
})

// The stand-in calls a project empty when every source in scope answered with no work, as the crate does.
const counting = { fleet(...input: Parameters<typeof simple>): FleetTable {
  const table = simple(...input), busy = new Set([...table.rows, ...table.missing].map(row => row.project))
  return { ...table, empty: [...new Set(input[0].map(source => source.project))].filter(project => !busy.has(project)) }
} }

test('a gateway that joins during the read is missing in both readers until the next read, never an empty project', async () => {
  const idle = report(), busy = report({ items: [item('42')] }), contact = (gateway: string, state: string) => ({ gateway, state })
  const west = contact('one', 'connected'), east = contact('two', 'connected'), unread = contact('two', 'missing')
  for (const [name, before, after, expected, next] of [
    ['stable', [one], [one], { empty: ['A'], missing: [], partial: false, contacts: [west] }, []],
    ['joined', [one], [one, two], { empty: [], missing: [two], partial: true, contacts: [west, unread] }, ['42']],
    ['replaced', [one], [two], { empty: [], missing: [two], partial: true, contacts: [unread] }, ['42']],
    ['left', [one, two], [one], { empty: ['A'], missing: [], partial: false, contacts: [west] }, []],
    ['revoked', [one], [], 'denied', 'denied'],
  ] as const) {
    const { at, host, read } = world({ 'A one': idle, 'A two': busy }, { binding: counting }), { saved } = host
    host.saved = async (source, signal) => { const got = await saved(source, signal); at.grants = after; return got }
    at.grants = before
    const table = await read(), asked = [...at.asked]
    at.grants = before
    const contacts = await readFleetContacts(request, 'ann', host, never)
    assert.deepEqual(asked, before.map(key), name)
    if (expected === 'denied') {
      assert.deepEqual([table, contacts], ['denied', 'denied'], name)
      continue
    }
    assert.ok(typeof table === 'object' && typeof contacts === 'object', name)
    const seen = (rows: readonly { gateway: string, state: string }[] = []) => rows.map(({ gateway, state }) => ({ gateway, state }))
    assert.deepEqual({ empty: table.empty, missing: table.missing, partial: table.partial, contacts: seen(table.contacts) }, expected, name)
    assert.deepEqual([seen(contacts.contacts), table.rows, table.refused, contacts.refused], [expected.contacts, [], [], []], name)
    // Nothing of the unread gateway shows before it was read. The next read has its work.
    assert.deepEqual((await view(read())).rows.map(row => row.work), next, name)
    assert.deepEqual(seen((await view(read())).contacts), after.map(source => source === one ? west : east), name)
  }
})

test('STAB-21: a gateway without an answer is missing after the signal, and twenty repaints ask no gateway', async () => {
  const end = new AbortController(), { at, host, read } = world({ 'A two': live }), { saved } = host
  host.saved = (source, signal) => source.gateway === 'one' ? new Promise(() => {}) : saved(source, signal)
  const waiting = read(request, end.signal)
  await new Promise(resolve => setImmediate(resolve))
  end.abort()
  const got = await view(waiting)
  assert.deepEqual([got.rows.map(row => row.work), got.missing, got.partial], [['42', '43'], [one], true])
  for (let i = 0; i < 20; i++) JSON.stringify(got)
  assert.deepEqual([at.asked, at.calls.length], [['A two'], 1])
  // A signal that lives longer than this read keeps nothing of it.
  const long = new AbortController().signal
  await world({ 'A two': live }).read(request, long)
  assert.equal(getEventListeners(long, 'abort').length, 0)
  // An ended signal reads nothing. The table is still honest about it.
  assert.deepEqual((await view(read(request, end.signal))).missing, [one, two])
  assert.deepEqual(at.asked, ['A two'])
})

test('one broken or failing report is a gap of that gateway only', async () => {
  const broken: unknown[] = [undefined, {}, 'x', { ...live, connected: 'yes' }, { ...live, observedMs: -1 }, { ...live, items: null }, { ...live, items: new Array(1) }, { ...live, items: [{ ...item('42'), work: ' ' }] },
    { ...live, items: [item('42', { activity: { kind: 'idle' } as never })] }, { ...live, items: [item('42', { claim: { generation: 6 as never, owner: 'ann', observedMs: 1 } })] },
    { ...live, items: [item('42', { child: { ...kid('c1', 'two', 1), stopAckMs: 'no' as never } })] }, { ...live, capacity: { budget: 'h' } }, { ...live, requested: 'r5' }, { ...live, usage: { value: [{ unit: 'h', amount: -1 }], observedMs: 1 } }]
  for (const bad of broken) {
    const got = await view(world({ 'A one': bad as FleetReport, 'A two': live }).read())
    assert.deepEqual([got.missing, got.rows.length], [[one], 2], JSON.stringify(bad))
  }
  const { host, read, saved } = world({ 'A two': live }), { saved: load } = host
  host.saved = async (source, signal) => { if (source.gateway === 'one') throw Error('disk'); return load(source, signal) }
  assert.deepEqual((await view(read())).missing, [one])
  // An invalid generation or a blank holder is evidence for the policy and not a broken report.
  for (const claim of [{ generation: '010', owner: null, observedMs: 1 }, { generation: '5', owner: ' ', observedMs: 1 }]) {
    saved['A two'] = report({ items: [item('42', { claim })] })
    const got = await view(read()), source = { ...got.rows[0].source, observedMs: 1, ageMs: 9999, fresh: false }
    assert.deepEqual(got.missing, [one])
    host.binding = { fleet(...input) { const answer = simple(...input); answer.rows[0].claims = [{ ...claim, sources: [source] }]; return answer } }
    assert.deepEqual((await view(read())).rows[0].claims, [{ generation: claim.generation, owner: claim.owner, sources: [source] }])
  }
})

test('OPS-24: requested and applied revisions and usage keep their own dates, and unknown is not zero', async () => {
  const requested = { value: 'r5', observedMs: 9000 }, usage = { value: [{ unit: 'build-minutes', amount: 0 }], observedMs: 8000 }
  const { read } = world({ 'A one': report({ connected: false, requested, applied: { value: 'r4', observedMs: 4000 }, usage }), 'A two': report({ requested }) })
  assert.deepEqual((await view(read())).sources, [
    { ...one, requested: { ...requested, ageMs: 1000 }, applied: { value: 'r4', observedMs: 4000, ageMs: 6000 }, usage: { ...usage, ageMs: 2000 } },
    { ...two, requested: { ...requested, ageMs: 1000 }, applied: null, usage: null },
  ])
  assert.deepEqual((await view(world({}).read())).sources[0], { ...one, requested: null, applied: null, usage: null })
})

test('only what the caller asked for and may see is read, and a hidden project looks like one that does not exist', async () => {
  const { at, read, host } = world({ 'A one': live, 'B two': live })
  at.grants = [one, other, one]
  const got = await view(read({ ...request, projects: ['A', 'secret', 'nowhere', 'A', 'secret'] }))
  assert.deepEqual([got.refused, got.partial, at.asked, at.calls[0][0]], [['secret', 'nowhere'], true, ['A one'], [one]])
  const both = await view(read({ ...request, projects: ['B', 'A'] }))
  assert.deepEqual([both.refused, both.partial, both.sources.length], [[], false, 2])
  assert.deepEqual([await read({ ...request, projects: ['secret'] }), await read({ ...request, projects: ['nowhere'] }), await readFleet(request, 'bob', host, never)], ['denied', 'denied', 'denied'])
  for (const bad of [{ projects: [] }, { projects: ['A', ' '] }, { projects: 'A' }, { projects: ['A', 7] }, { projects: Object.assign(new Array(2), { 0: 'A' }) }, { staleMs: -1 }, { staleMs: NaN }, { staleMs: undefined }]) assert.equal(await read({ ...request, ...bad } as never), 'invalid-scope')
  assert.equal(await readFleet(request, '', host, never), 'invalid-scope')
  // Zero is a real bound and a real time.
  const start = await view(world({ 'A one': report({ observedMs: 0, items: [item('42')] }) }, { now: () => 0 }).read({ ...request, staleMs: 0 }))
  assert.deepEqual([start.rows[0].source.ageMs, start.rows[0].source.fresh], [0, true])
})

test('a grant list that cannot be read, or is broken, permits nothing', async () => {
  for (const permitted of [() => { throw Error('offline') }, () => null, () => [one, { project: 'A' }], () => Object.assign(new Array(2), { 0: one }), () => [{ ...two, gateway: '' }], async () => [one]]) {
    const { at, read } = world({ 'A one': live }, { permitted: permitted as never })
    assert.deepEqual([await read(), at.asked], ['denied', []])
  }
})

test('without the binding, or with an answer that does not fit, there is no table', async () => {
  const none = world({ 'A one': live }, { binding: null })
  assert.deepEqual([await none.read(), none.at.asked], ['unavailable', []])
  // A caller without access does not learn that the binding is missing.
  none.at.grants = []
  assert.equal(await none.read(), 'denied')
  const good = JSON.parse(recorded[0]) as FleetTable, [row] = good.rows, [claim] = row.claims
  const wrong: unknown[] = [null, undefined, 'x', {}, Promise.resolve(good), { ...good, partial: 1 }, { ...good, rows: {} }, { ...good, empty: ['B'] }, { ...good, missing: [other] }, { ...good, missing: null },
    { ...good, capacity: [{ budget: 'h', reading: { sessionCeiling: 3, buildFull: true, observedMs: 9900, ageMs: 0 } }] }, { ...good, capacity: [{ budget: '', reading: null }] },
    ...[{ project: 'B' }, { work: '' }, { deadlineMs: '9' }, { activity: { kind: 'idle' } }, { children: [kid('c9', 'three', 1)] }, { conflictingChildren: [7] },
      // The age of the progress must not stand in for the age of the claim, and connected is no age.
      { claims: [{ ...claim, sources: [{ ...claim.sources[0], ageMs: 100 }] }] }, { claims: [{ ...claim, generation: 6 }] }, { source: { ...row.source, gateway: 'three' } }, { source: { ...row.source, ageMs: 0 } }, { source: { ...row.source, ageMs: null } },
      { sources: [{ ...row.source, fresh: 'yes' }] }].map(change => ({ ...good, rows: [{ ...row, ...change }] }))]
  // Gateway one is lost. An answer that forgets this would show it as idle, and a stale report must not be called fresh.
  wrong.push({ ...good, missing: [] }, { ...good, missing: [two] }, { ...good, partial: false }, { ...good, rows: [{ ...row, source: { ...row.source, fresh: false } }] },
    { ...good, rows: [{ ...row, claims: [{ ...claim, sources: [{ ...claim.sources[0], fresh: true }] }] }] })
  // A list with an empty place has lost something. map() alone would skip it.
  for (const name of ['rows', 'empty', 'missing', 'capacity'] as const) wrong.push({ ...good, [name]: new Array(1) })
  for (const name of ['sources', 'children', 'conflictingChildren', 'claims'] as const) wrong.push({ ...good, rows: [{ ...row, [name]: new Array(1) }] })
  for (const answer of wrong) assert.equal(await world({ 'A one': old, 'A two': live }, { binding: { fleet: () => answer } }).read(), 'unavailable', JSON.stringify(answer))
  assert.equal(await world({}, { binding: { fleet() { throw Error('wrong build') } } }).read(), 'unavailable')
  for (const now of [() => NaN, () => { throw Error('clock') }]) assert.equal(await world({ 'A one': live }, { now }).read(), 'unavailable')
})

test('fields that nobody declared reach neither the binding nor the view, and the time is taken after the reports', async () => {
  const { at, host, read } = world({ 'A one': { ...live, token: 'hidden', items: [{ ...item('42'), token: 'hidden' }] } as never }), { saved } = host
  // A report that is saved during the read is not from the future.
  host.saved = async (source, signal) => { at.now = 9900; return saved(source, signal) }
  host.binding = { fleet(...input) { at.calls.push(structuredClone(input) as Parameters<typeof simple>); return { ...simple(...input), token: 'hidden' } } }
  const got = await view(read())
  assert.ok(!JSON.stringify([got, at.calls]).includes('hidden'))
  assert.deepEqual([got.asOfMs, got.rows[0].source.ageMs, at.calls[0][2]], [9900, 0, 9900])
})

test('empty gateways keep separate contact times, independent of the ticket table', async () => {
  const fresh = report({ observedMs: 9500 }), stale = report({ observedMs: 9499 })
  const { read, saved, at } = world({ 'A one': fresh, 'A two': stale })
  const current = { state: 'connected', observedMs: 9500, ageMs: 500, complete: true, fresh: true }
  const older = { state: 'connected', observedMs: 9499, ageMs: 501, complete: true, fresh: false }
  const first = await view(read())
  assert.deepEqual(first.rows, [])
  assert.deepEqual(first.contacts, [{ ...one, ...current }, { ...two, ...older }])
  saved['A one'] = stale
  saved['A two'] = fresh
  const next = await view(read())
  assert.deepEqual(next.contacts, [{ ...one, ...older }, { ...two, ...current }])
  for (let i = 0; i < 20; i++) JSON.stringify(next.contacts)
  assert.deepEqual(at.asked, ['A one', 'A two', 'A one', 'A two'])
})

test('the contact reader works from saved headers without loading work, credentials or a Rust binding', async () => {
  const sources = [one, two, other], reads: string[] = []
  const reports = new Map([
    ['A one', { connected: true, complete: false, observedMs: 0 }],
    ['A two', { connected: false, complete: true, observedMs: 1 }],
    ['B two', { connected: true, complete: true, observedMs: 2 }],
  ])
  const host = {
    permitted: () => [...sources, one],
    async saved(source: FleetSource) {
      reads.push(key(source))
      return { ...reports.get(key(source))!, get items(): never { throw Error('not a ticket read') }, extra: 'private' }
    },
    now: () => 1,
  }
  const result = await readFleetContacts({ projects: ['A', 'B', 'C'], staleMs: 1 }, 'ann', host, never)
  assert.deepEqual(result, { asOfMs: 1, refused: ['C'], contacts: [
    { ...one, state: 'connected', observedMs: 0, ageMs: 1, fresh: true, complete: false },
    { ...two, state: 'disconnected', observedMs: 1, ageMs: 0, fresh: false, complete: true },
    { ...other, state: 'connected', observedMs: 2, ageMs: null, fresh: false, complete: true },
  ] })
  assert.deepEqual(reads, ['A one', 'A two', 'B two'])
})

test('revocation hides the source and a timeout leaves a missing contact', async () => {
  const end = new AbortController()
  const { at, host } = world({ 'A one': old, 'A two': live })
  at.grants = [one, two, other]
  host.saved = async source => {
    at.asked.push(key(source))
    if (source.gateway === 'two') return new Promise(() => {})
    return old
  }
  const pending = readFleetContacts(request, 'ann', host, end.signal)
  at.grants = [two, other]
  end.abort()
  const missing = { ...two, state: 'missing', observedMs: null, ageMs: null, fresh: false, complete: null }
  assert.deepEqual(await pending, { asOfMs: 10000, refused: [], contacts: [missing] })
  assert.deepEqual(at.asked, ['A one', 'A two'])
  assert.equal(getEventListeners(end.signal, 'abort').length, 0)
  assert.equal(at.calls.length, 0)
  host.saved = async () => { at.grants = []; return live }
  assert.equal(await readFleetContacts(request, 'ann', host, never), 'denied')
  assert.equal(await readFleetContacts({ ...request, staleMs: -1 }, 'ann', host, never), 'invalid-scope')
})

test('bad contact evidence affects one source and a new saved report restores it', async () => {
  const { host, saved, at } = world({ 'A two': live })
  for (const bad of [null, report({ observedMs: -1 }), { ...old, connected: 'true' }, { ...old, complete: 1 }]) {
    saved['A one'] = bad as FleetReport | null
    const result = await readFleetContacts(request, 'ann', host, never)
    assert.ok(typeof result === 'object')
    assert.deepEqual(result.contacts.map(c => c.state), ['missing', 'connected'])
  }
  saved['A one'] = report({ observedMs: 10000 })
  const recovered = await readFleetContacts({ ...request, staleMs: 0 }, 'ann', host, never)
  assert.ok(typeof recovered === 'object')
  assert.deepEqual(recovered.contacts.map(c => c.fresh), [true, false])
  assert.equal(at.calls.length, 0)
})

test('the contact reader never asks for hidden peers and never guesses the time', async () => {
  const { host, at } = world({ 'A one': live })
  at.grants = [one]
  assert.equal(await readFleetContacts(request, 'bob', host, never), 'denied')
  assert.equal(await readFleetContacts({ ...request, projects: ['B'] }, 'ann', host, never), 'denied')
  const stopped = await readFleetContacts(request, 'ann', host, AbortSignal.abort())
  assert.ok(typeof stopped === 'object')
  assert.equal(stopped.contacts[0].state, 'missing')
  assert.deepEqual(at.asked, [])
  at.now = NaN
  assert.equal(await readFleetContacts(request, 'ann', host, never), 'unavailable')
  assert.deepEqual(at.asked, ['A one'])
})

test('coverage names the project that is partial, and never calls an unexplained gap complete', async () => {
  const third: FleetSource = { project: 'C', gateway: 'three' }, all = [one, other, third], ask = { ...request, projects: ['A', 'B', 'C', 'hidden'] }
  const ahead = report({ items: [item('7', { claim: { generation: '5', owner: 'bob', observedMs: 10001 } })] }), idle = report()
  const host = (budget: string, buildFull: boolean) => report({ capacity: { budget, sessionCeiling: 3, buildFull, observedMs: 9900 } })
  // Simulated: these replies follow the crate only for a claim after the snapshot, an incomplete report and a budget with two values at one time.
  const fleet = (...input: Parameters<typeof simple>): FleetTable => {
    const answer = simple(...input), pages = input[1], budgets = Map.groupBy(pages.flatMap(page => page.capacity ?? []), ({ budget }) => budget)
    const capacity = [...budgets].map(([budget, [{ budget: _, ...first }, ...more]]) =>
      ({ budget, reading: more.every(({ buildFull }) => buildFull === first.buildFull) ? { ...first, ageMs: 100 } : null }))
    const gap = pages.some(page => !page.complete || page.items.some(row => row.claim && row.claim.observedMs > input[2]))
    return { ...answer, capacity, partial: answer.partial || gap || capacity.some(({ reading }) => !reading) }
  }
  const complete = 'complete', partial = 'partial', unknown = 'unknown'
  for (const [name, A, B, C, expected] of [
    ['all current', report({ items: [item('42', { child: kid('c1', 'one', 9800) })] }), idle, idle, [complete, complete, complete]],
    ['only A has no gateway', null, idle, idle, [partial, complete, complete]],
    ['A has no gateway and B has a claim after the snapshot', null, ahead, idle, [partial, partial, complete]],
    ['A has no gateway and B is incomplete', null, { ...idle, complete: false }, idle, [partial, partial, complete]],
    ['A is back', idle, ahead, idle, [complete, partial, complete]],
    ['B and C disagree about one budget', host('mine', true), host('shared', true), host('shared', false), [complete, unknown, unknown]],
    ['the same while A has no gateway', null, host('shared', true), host('shared', false), [partial, unknown, unknown]],
    ['B and C agree', null, host('shared', true), host('shared', true), [partial, complete, complete]],
  ] as const) {
    const saved = { 'A one': A, 'B two': B, 'C three': C }, calls: Parameters<typeof simple>[] = []
    const { at, read } = world(saved, { binding: { fleet(...input) { calls.push(structuredClone(input) as Parameters<typeof simple>); return fleet(...input) } } })
    at.grants = all
    const got = await view(read(ask)), [whole, ...each] = [...calls]
    // The refused project makes the view partial, but it has no entry and explains nothing about the others.
    assert.deepEqual([got.coverage, got.refused, got.partial], [all.map(({ project }, i) => ({ project, state: expected[i] })), ['hidden'], true], name)
    for (let i = 0; i < 20; i++) JSON.stringify(got)
    // One saved read of each source. Only a partial table asks the binding again, once for each project, with the same pages and times.
    assert.deepEqual(at.asked, all.map(key), name)
    const again = all.map(source => [[source], whole[1].filter(page => key(page.source) === key(source)), whole[2], whole[3]])
    assert.deepEqual([calls.length, each], expected.every(state => state === complete) ? [1, []] : [4, again], name)
  }
})

test('a gap that no project explains, or a project that the binding cannot answer alone, is unknown', async () => {
  const { at, host, read } = world({ 'A one': live, 'B two': report() }), ask = { ...request, projects: ['A', 'B'] }
  at.grants = [one, other]
  const states = async () => (await view(read(ask))).coverage?.map(({ project, state }) => project + ' ' + state)
  const together = (...input: Parameters<typeof simple>): FleetTable => ({ ...simple(...input), partial: input[0].length > 1 })
  host.binding = { fleet: together }
  assert.deepEqual(await states(), ['A unknown', 'B unknown'])
  const { coverage: _, ...rest } = await view(read(ask))
  // A failed or unfit extra answer keeps the table. It explains no gap, so the other project is not complete either, unless one is partial itself.
  for (const broken of [() => { throw Error('binding') }, () => null, () => ({ rows: [] })]) {
    for (const own of [false, true]) {
      host.binding = { fleet: (...input) => input[0].length > 1 ? together(...input) : input[0][0].project === 'B' ? broken() : { ...simple(...input), partial: own } }
      assert.deepEqual(await view(read(ask)), { ...rest, coverage: [{ project: 'A', state: own ? 'partial' : 'unknown' }, { project: 'B', state: 'unknown' }] })
    }
  }
  // One visible project needs no second call.
  at.grants = [one]
  for (const partial of [true, false]) {
    let calls = 0
    host.binding = { fleet(...input) { calls++; return { ...simple(...input), partial } } }
    assert.deepEqual([await states(), calls], [['A ' + (partial ? 'partial' : 'complete')], 1])
  }
})

test('each project is judged by all of its gateways, at the one time of the read', async () => {
  for (const [lost, kept] of [['A one', 'A two'], ['A two', 'A one']]) {
    const { at, host, read } = world({ [kept]: report(), 'B two': report() }), { permitted } = host, asked = { grants: 0, clock: 0 }
    at.grants = [one, two, other]
    host.permitted = caller => { asked.grants++; return permitted(caller) }
    host.now = () => { asked.clock++; return 10000 }
    const got = await view(read({ ...request, projects: ['A', 'B'] }))
    assert.deepEqual(got.coverage, [{ project: 'A', state: 'partial' }, { project: 'B', state: 'complete' }], lost)
    // The grants before and after the reports, and one clock reading. The extra answers ask for neither.
    assert.deepEqual([asked, at.calls.length], [{ grants: 2, clock: 1 }, 3], lost)
  }
})
