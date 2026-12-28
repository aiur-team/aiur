import assert from 'node:assert/strict'
import test from 'node:test'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Binding, Enrolled, Observation } from '../../group-gateway/src/client.ts'
import { inspect, type Plan } from '../../verify/src/evidence.ts'
import { checkTable } from '../../verify/src/table.ts'
import { listDestinations, selectDestination, type DestinationHost, type ListedDestination } from './destinations.ts'

// The registry, transport and clock are simulated. The real Machine Gateway decides every answer.
const work = { project: 'demo', need: { operation: 'worker.start', major: 1 } }
const pin = (host: string): Enrolled => ({ kind: 'local', host, instance: '1' })

type Machine = { host: string, boot?: string, free?: number | null, instance?: string, ageMs?: number, down?: 'silent' | 'broken', change?: Partial<Observation> }
function office(machines: Record<string, Machine>) {
  const registry = new Map<string, Enrolled>(Object.entries(machines).map(([id, { host }]) => [id, pin(host)]))
  const refused = new Set<string>(), asked: string[] = []
  let onRead: (id: string) => void | Promise<void> = () => {}, now = 100
  const binding = (id: string): Binding => ({ kind: 'local', host: machines[id].host, instance: machines[id].instance ?? '1', boot: machines[id].boot ?? 'b1' })
  const host: DestinationHost = {
    registered: () => [...registry.keys()],
    directory: id => registry.get(id),
    permits: id => !refused.has(id),
    now: () => now,
    deadlineMs: 40,
    client: {
      async identify(id) {
        asked.push(id)
        if (machines[id].down === 'silent') return new Promise<never>(() => {})
        if (machines[id].down === 'broken') throw Error('secret address')
        return binding(id)
      },
      async read(id, { project }) {
        await onRead(id)
        const { free = 1, ageMs = 5, change } = machines[id]
        return { status: 'read', project, binding: binding(id), revision: '1', draining: false, sampleId: 's', observedMs: 100 - ageMs, validUntilMs: 110 - ageMs,
          limits: [{ budget: 'seats', revision: '1', ceiling: 2, free }],
          options: [{ optionId: 'codex', session: 'seats', operations: [{ id: 'worker.start', major: 1, evidence: 'enforced', needs: [{ budget: 'seats', amount: 1 }] }] }],
          ...change }
      },
    },
  }
  return { host, machines, registry, refused, asked, list: (named?: string[]) => listDestinations(work, host, named),
    duringRead(change: typeof onRead) { onRead = change }, clock(at: number) { now = at } }
}
const states = (rows: readonly ListedDestination[]) => rows.map(({ gateway, state }) => [gateway, state])

test('without a platform tool the registry alone finds the second machine, and the owner can select it', async () => {
  const { host, list, asked } = office({ desk: { host: 'box-a', free: 0 }, nook: { host: 'box-b' } })
  const rows = await list()
  assert.deepEqual(states(rows), [['desk', 'unfit'], ['nook', 'ready']])
  assert.deepEqual(rows[1], { gateway: 'nook', ...work, state: 'ready', binding: { kind: 'local', host: 'box-b', instance: '1', boot: 'b1' }, revision: '1', ageMs: 5, options: ['codex'] })
  const { validUntilMs, ...chosen } = await selectDestination(work, rows[1], 'codex', host) as Extract<Awaited<ReturnType<typeof selectDestination>>, { state: 'ready' }>
  assert.equal(validUntilMs, 105)
  assert.deepEqual(chosen, { state: 'ready', gateway: 'nook', project: 'demo', binding: rows[1].binding, revision: '1', optionId: 'codex' })
  assert.deepEqual(asked, ['desk', 'nook', 'nook'])
})

test('only the operator can bring up a machine outside the registry or the grant, and it gets no call', async () => {
  const { list, asked, host, refused } = office({ nook: { host: 'box-b' }, vault: { host: 'box-v' } })
  refused.add('vault')
  assert.deepEqual(states(await list()), [['nook', 'ready']])
  const rows = await list(['nook', 'laptop.team.ts.net', 'vault'])
  assert.deepEqual(states(rows), [['nook', 'ready'], ['vault', 'denied'], ['laptop.team.ts.net', 'unknown-target']])
  assert.deepEqual(asked, ['nook', 'nook'])
  for (const [gateway, state] of [['laptop.team.ts.net', 'unknown-target'], ['vault', 'denied']]) {
    assert.deepEqual(await selectDestination(work, { ...rows[0], gateway }, 'codex', host), { state })
  }
  assert.deepEqual(asked, ['nook', 'nook'])
  // A scope that cannot be checked is no scope.
  host.permits = id => { if (id === 'vault') throw Error('grants offline'); return true }
  assert.deepEqual(states(await list()), [['nook', 'ready']])
  assert.deepEqual(asked, ['nook', 'nook', 'nook'])
})

test('one machine under two IDs, or one ID listed twice, is ambiguous and gets no work', async () => {
  const { list, host, registry, refused, asked, duringRead } = office({ nook: { host: 'box-b' }, desk: { host: 'box-a' } })
  const [row] = await list()
  const enroll = () => { registry.set('alias', { ...pin('box-b') }) }
  enroll()
  // The other entry can be outside the reader's scope. Its name stays private.
  refused.add('alias')
  asked.length = 0
  assert.deepEqual(states(await list()), [['nook', 'ambiguous'], ['desk', 'ready']])
  assert.deepEqual(await selectDestination(work, row, 'codex', host), { state: 'ambiguous' })
  assert.deepEqual(asked, ['desk'])
  registry.delete('alias')
  duringRead(enroll)
  assert.deepEqual(await selectDestination(work, row, 'codex', host), { state: 'ambiguous' })
  duringRead(() => {})
  registry.delete('alias')
  host.registered = () => ['nook', 'desk', 'nook']
  assert.deepEqual(states(await list()), [['nook', 'ambiguous'], ['desk', 'ready']])
  // A new instance on the same host is another enrollment. Cloud connections compare by their whole pin.
  host.registered = () => [...registry.keys()]
  registry.set('second', { kind: 'local', host: 'box-b', instance: '2' })
  assert.equal((await selectDestination(work, row, 'codex', host)).state, 'ready')
  const cloud = { kind: 'hosted', service: 'P', tenantRef: 'X', projectRef: 'Y', connectionRevision: '4' } as const
  registry.clear()
  registry.set('c1', cloud).set('c2', { ...cloud }).set('c3', { ...cloud, tenantRef: 'Z' })
  host.client.identify = async () => { throw Error('offline') }
  assert.deepEqual(states(await list()), [['c1', 'ambiguous'], ['c2', 'ambiguous'], ['c3', 'unreachable']])
})

test('one silent or broken machine does not hide or delay the others beyond its deadline', async () => {
  const { list, host } = office({ gone: { host: 'box-c', down: 'silent' }, lost: { host: 'box-d', down: 'broken' }, nook: { host: 'box-b' } })
  const { directory, registered } = host
  host.directory = id => { if (id === 'torn') throw Error('damaged entry'); return directory(id) }
  host.registered = () => [...registered(), 'torn']
  const rows = await list()
  assert.deepEqual(states(rows), [['gone', 'unreachable'], ['lost', 'unreachable'], ['nook', 'ready'], ['torn', 'unknown']])
  assert.doesNotMatch(JSON.stringify(rows), /secret|damaged/)
  host.registered = () => { throw Error('registry offline') }
  await assert.rejects(list(), { message: 'registry unavailable' })
  assert.deepEqual(await selectDestination(work, rows[2], 'codex', host), { state: 'unknown' })
  host.registered = () => [...registered(), 'torn']
  assert.deepEqual(await selectDestination(work, { ...rows[2], gateway: 'torn' }, 'codex', host), { state: 'unknown' })
})

// Each row is worked out by hand from the rule that only a fresh, exact and fitting reading may pass.
const refusals: [string, Partial<Machine>, string][] = [
  ['stale reading', { ageMs: 10 }, 'stale'],
  ['reading from the future', { ageMs: -1 }, 'stale'],
  ['replaced machine', { instance: '2' }, 'wrong-target'],
  ['other host behind the same name', { host: 'box-z' }, 'wrong-target'],
  ['full', { free: 0 }, 'unfit'],
  ['free seats unknown', { free: null }, 'unknown'],
  ['draining', { change: { draining: true } }, 'draining'],
  ['operation not offered', { change: { options: [] } }, 'unfit'],
  ['answer for another project', { change: { project: 'other' } }, 'unknown'],
  ['silent', { down: 'silent' }, 'unreachable'],
  ['restarted since the list', { boot: 'b2' }, 'changed'],
  ['new policy since the list', { change: { revision: '2' } }, 'changed'],
]
for (const [name, change, expected] of refusals) {
  test('refuses a selected machine: ' + name, async () => {
    const { list, machines, host } = office({ nook: { host: 'box-b' } })
    const [row] = await list()
    assert.equal(row.state, 'ready')
    Object.assign(machines.nook, change)
    assert.deepEqual(await selectDestination(work, row, 'codex', host), { state: expected })
    if (expected === 'changed') return
    const [now] = await list()
    assert.deepEqual([now.state, now.options], [expected, []])
  })
}

test('a machine that was not ready in the list, or another option, needs a new choice', async () => {
  const { list, machines, host } = office({ nook: { host: 'box-b', free: 0 } })
  const [full] = await list()
  assert.equal(full.state, 'unfit')
  machines.nook.free = 1
  assert.deepEqual(await selectDestination(work, full, 'codex', host), { state: 'changed' })
  const [row] = await list()
  assert.deepEqual(await selectDestination(work, row, 'claude', host), { state: 'changed' })
})

test('a choice counts only for the work and the options that the list showed', async () => {
  const { list, host, asked, machines } = office({ nook: { host: 'box-b' } })
  const [row] = await list()
  asked.length = 0
  for (const other of [{ ...work, project: 'other' }, { ...work, need: { ...work.need, operation: 'worker.stop' } }, { ...work, need: { ...work.need, major: 2 } }]) {
    assert.deepEqual(await selectDestination(other, row, 'codex', host), { state: 'changed' })
  }
  // The machine offers more since then. The owner has not seen that option.
  const [codex] = (await host.client.read('nook', { project: 'demo', localOnly: true }, new AbortController().signal) as Observation).options
  machines.nook.change = { options: [codex, { ...codex, optionId: 'claude' }] }
  assert.deepEqual(await selectDestination(work, row, 'claude', host), { state: 'changed' })
  assert.deepEqual(asked, [])
  assert.equal((await selectDestination(work, row, 'codex', host)).state, 'ready')
  machines.nook.change = { options: [{ ...codex, optionId: 'claude' }] }
  assert.deepEqual(await selectDestination(work, row, 'codex', host), { state: 'unfit' })
})

/** The first machine has answered. The second one is still busy while the change happens, and then it answers. */
async function whileWaiting(change: (o: ReturnType<typeof office>) => void, first: Partial<Machine> = {}, named?: string[]) {
  const o = office({ quick: { host: 'box-a', ...first }, slow: { host: 'box-b' } })
  let reached = () => {}, release = () => {}
  const waiting = new Promise<void>(resolve => { reached = resolve }), gate = new Promise<void>(resolve => { release = resolve })
  o.duringRead(id => { if (id === 'slow') { reached(); return gate } })
  const list = o.list(named)
  await waiting
  // Let every finished answer settle, so the first row is complete before the change.
  await new Promise(resolve => setImmediate(resolve))
  change(o)
  release()
  return list
}
const bare = (state: string) => ({ gateway: 'quick', ...work, state, binding: null, revision: null, ageMs: null, options: [] })

test('a finished row is checked again when the slowest machine has answered', async () => {
  const kept = await whileWaiting(() => {})
  assert.deepEqual(states(kept), [['quick', 'ready'], ['slow', 'ready']])
  assert.deepEqual([kept[0].options, kept[0].ageMs, kept[0].revision], [['codex'], 5, '1'])
  const lost: [string, (o: ReturnType<typeof office>) => void, string][] = [
    ['grant', o => { o.refused.add('quick') }, 'denied'],
    ['enrollment', o => { o.registry.delete('quick') }, 'unknown-target'],
    ['pin without a registry entry', o => { const { directory } = o.host; o.host.directory = id => id === 'quick' ? undefined : directory(id) }, 'unknown-target'],
    ['scope that cannot be checked', o => { o.host.permits = id => { if (id === 'quick') throw Error('grants offline'); return true } }, 'denied'],
  ]
  // A row without an answer is a row as well: its name is private too.
  for (const first of [{}, { down: 'broken' }, { ageMs: 10 }] as const) for (const [name, change, state] of lost) {
    const label = name + JSON.stringify(first)
    assert.deepEqual(states(await whileWaiting(change, first)), [['slow', 'ready']], label)
    // An operator who typed the ID gets the refusal and nothing else.
    assert.deepEqual((await whileWaiting(change, first, ['quick']))[0], bare(state), label)
  }
  const damaged = (o: ReturnType<typeof office>) => { const { directory } = o.host; o.host.directory = id => { if (id === 'quick') throw Error('damaged'); return directory(id) } }
  for (const [change, state] of [
    [(o: ReturnType<typeof office>) => { o.registry.set('quick', pin('box-new')) }, 'wrong-target'],
    [(o: ReturnType<typeof office>) => { o.registry.set('alias', pin('box-a')) }, 'ambiguous'],
    [damaged, 'unknown'],
  ] as const) assert.deepEqual((await whileWaiting(change))[0], bare(state))
})

test('a reading that expires while another machine answers is stale and offers nothing', async () => {
  for (const [at, state, options] of [[104, 'ready', ['codex']], [105, 'stale', []], [94, 'stale', []]] as const) {
    const [row] = await whileWaiting(o => { o.clock(at) })
    assert.deepEqual([row.state, row.options], [state, options], String(at))
    if (at > 100) assert.equal(row.ageMs, at - 95)
  }
  // Expired once stays expired, also when the clock is set back.
  const [old] = await whileWaiting(o => { o.clock(95) }, { ageMs: 10 })
  assert.deepEqual([old.state, old.options], ['stale', []])
})

test('a registry that fails at any moment gives no list and no name', async () => {
  const failing = (o: ReturnType<typeof office>) => { o.host.registered = () => { throw Error('cannot open quick at box-a') } }
  for (const named of [undefined, ['quick']]) await assert.rejects(whileWaiting(failing, {}, named), { message: 'registry unavailable' })
  // It fails for one reading only. The later check decides about the row.
  const o = office({ nook: { host: 'box-b' } })
  const { registered } = o.host
  let calls = 0
  o.host.registered = () => { if (++calls === 2) throw Error('busy'); return registered() }
  assert.deepEqual(states(await o.list()), [['nook', 'unknown']])
  calls = 0
  o.refused.add('nook')
  assert.deepEqual(await o.list(), [])
})

test('the last look at the registry can still end a selection', async () => {
  const swap = (o: ReturnType<typeof office>) => { o.registry.set('nook', pin('box-new')) }
  const end = (o: ReturnType<typeof office>) => { o.registry.delete('nook') }
  // Each owner is asked once more after the machine has answered. The change happens inside that question.
  for (const owner of ['registered', 'permits'] as const) for (const [change, expected] of [
    [swap, 'wrong-target'], [end, 'unknown-target'], [(o: ReturnType<typeof office>) => { o.clock(105) }, 'stale'], [() => {}, 'ready'],
  ] as const) {
    const o = office({ nook: { host: 'box-b' } })
    const [row] = await o.list()
    let answered = false
    const { client, registered, permits } = o.host, { read } = client
    client.read = async (...input) => { const answer = await read(...input); setImmediate(() => { answered = true }); await new Promise(resolve => setImmediate(resolve)); return answer }
    // Machine Gateway asks each owner once more itself. Only the question after it belongs to Setup.
    let asked = 0
    const act = () => { if (answered && ++asked === 2) change(o) }
    if (owner === 'registered') o.host.registered = () => { act(); return registered() }
    else o.host.permits = (...input) => { act(); return permits(...input) }
    assert.equal((await selectDestination(work, row, 'codex', o.host)).state, expected, owner + expected)
    assert.equal(asked, 2)
  }
})

test('a machine that leaves the registry while it identifies itself never learns the project', async () => {
  for (const end of ['listing', 'grant', 'nothing'] as const) for (const choose of [false, true]) {
    const o = office({ nook: { host: 'box-b' } })
    const [row] = await o.list()
    const { client } = o.host, { identify, read } = client, sent: string[] = []
    client.identify = async (...input) => {
      // The directory keeps its old entry.
      if (end === 'listing') o.host.registered = () => []
      if (end === 'grant') o.refused.add('nook')
      return identify(...input)
    }
    client.read = async (...input) => { sent.push(input[1].project); return read(...input) }
    const state = choose ? (await selectDestination(work, row, 'codex', o.host)).state : (await o.list(['nook']))[0].state
    assert.equal(state, { listing: 'unknown-target', grant: 'denied', nothing: 'ready' }[end])
    assert.deepEqual(sent, end === 'nothing' ? ['demo'] : [])
  }
})

test('a request or a row that the caller edits while it waits keeps its first meaning', async () => {
  const { list, host, refused, machines } = office({ nook: { host: 'box-b' }, vault: { host: 'box-v' } })
  const [row] = await list()
  const request = () => ({ project: 'demo', need: { operation: 'worker.start', major: 1 } })
  type Request = ReturnType<typeof request>
  const edits: ((w: Request) => void)[] = [w => { w.need.major = 1 }, w => { w.need.operation = 'worker.start' }, w => { w.project = 'demo' }]
  // The machine offers only major 1 of worker.start. Each request asks for something else first.
  const asked: Request[] = [{ ...request(), need: { operation: 'worker.start', major: 2 } }, { ...request(), need: { operation: 'worker.stop', major: 1 } }, { ...request(), project: 'other' }]
  for (const [i, live] of asked.entries()) {
    const first = structuredClone(live)
    const listing = listDestinations(live, host)
    edits[i](live)
    const [shown] = await listing
    assert.deepEqual([shown.project, shown.need], [first.project, first.need])
    assert.equal(shown.state, i === 2 ? 'ready' : 'unfit')
    const again = structuredClone(first), choice = selectDestination(again, { ...row, ...structuredClone(first) }, 'codex', host)
    edits[i](again)
    const chosen = await choice
    assert.equal(chosen.state, i === 2 ? 'ready' : 'unfit')
    if (chosen.state === 'ready') assert.equal(chosen.project, 'other')
  }
  // Named IDs: adding one later shows nothing, removing one later hides nothing.
  refused.add('vault')
  const later: string[] = [], typed = ['vault']
  const quiet = listDestinations(work, host, later), named = listDestinations(work, host, typed)
  later.push('vault')
  typed.length = 0
  assert.deepEqual([states(await quiet), states(await named)], [[['nook', 'ready']], [['nook', 'ready'], ['vault', 'denied']]])
  // The machine restarted under a new policy. A screen that refreshes the row in place cannot approve that for the owner.
  Object.assign(machines.nook, { boot: 'b2', change: { revision: '2' } })
  const [fresh] = await list()
  for (const part of ['revision', 'binding', 'gateway'] as const) {
    const shown = structuredClone({ ...fresh, [part]: row[part], ...(part === 'gateway' && { gateway: 'vault' }) })
    const choice = selectDestination(work, shown, 'codex', host)
    if (part === 'binding') Object.assign(shown.binding!, fresh.binding)
    else Object.assign(shown, { [part]: fresh[part] })
    assert.deepEqual(await choice, { state: part === 'gateway' ? 'denied' : 'changed' }, part)
  }
  // Options alone make no offer.
  for (const state of ['stale', 'unknown', 'ambiguous'] as const) assert.deepEqual(await selectDestination(work, { ...fresh, state }, 'codex', host), { state: 'changed' })
  assert.equal((await selectDestination(work, fresh, 'codex', host)).state, 'ready')
})

test('revocation wins, also while the machine is answering', async () => {
  for (const [end, expected] of [['registry', 'unknown-target'], ['listing', 'unknown-target'], ['grant', 'denied']] as const) for (const during of [false, true]) {
    const { list, host, registry, refused, duringRead } = office({ nook: { host: 'box-b' } })
    const [row] = await list()
    const revoke = () => { 
      if (end === 'registry') registry.delete('nook')
      // The entry leaves the registry, but an old directory still resolves its pin.
      else if (end === 'listing') host.registered = () => []
      else refused.add('nook')
    }
    if (during) duringRead(revoke)
    else revoke()
    assert.deepEqual(await selectDestination(work, row, 'codex', host), { state: expected }, end + during)
    // Enrolled again under the same name, but as another machine.
    refused.clear()
    duringRead(() => {})
    host.registered = () => [...registry.keys()]
    registry.set('nook', pin('box-new'))
    assert.deepEqual(await selectDestination(work, row, 'codex', host), { state: 'wrong-target' })
  }
})

type Case = { enrolled: boolean, granted: boolean, twin: boolean, replaced: boolean, stale: boolean, policy: boolean, rebooted: boolean, seats: 'free' | 'full' | 'unknown' | 'draining' }
/** Written from the ticket, not from the code: the first broken promise names the refusal. */
function promised(c: Case) {
  const broken: [boolean, string][] = [[!c.enrolled, 'unknown-target'], [!c.granted, 'denied'], [c.twin, 'ambiguous'], [c.replaced, 'wrong-target'], [c.stale, 'stale'],
    [c.seats === 'draining', 'draining'], [c.seats === 'full', 'unfit'], [c.seats === 'unknown', 'unknown'], [c.policy || c.rebooted, 'changed']]
  return broken.find(([is]) => is)?.[1] ?? 'ready'
}

test('a listed machine is selected only when every current fact still holds: 512 combinations', async () => {
  const flags = [false, true]
  const inputs: Case[] = flags.flatMap(enrolled => flags.flatMap(granted => flags.flatMap(twin => flags.flatMap(replaced => flags.flatMap(stale => flags.flatMap(policy => flags.flatMap(rebooted =>
    (['free', 'full', 'unknown', 'draining'] as const).map(seats => ({ enrolled, granted, twin, replaced, stale, policy, rebooted, seats })))))))))
  const actual = new Map<string, string>()
  for (const c of inputs) {
    const { list, machines, registry, refused, host } = office({ nook: { host: 'box-b' } })
    const [row] = await list()
    Object.assign(machines.nook, { instance: c.replaced ? '2' : '1', boot: c.rebooted ? 'b2' : 'b1', ageMs: c.stale ? 10 : 5,
      free: c.seats === 'full' ? 0 : c.seats === 'unknown' ? null : 1, change: { revision: c.policy ? '2' : '1', draining: c.seats === 'draining' } })
    if (!c.enrolled) registry.delete('nook')
    if (!c.granted) refused.add('nook')
    if (c.twin) registry.set('alias', pin('box-b'))
    actual.set(JSON.stringify(c), (await selectDestination(work, row, 'codex', host)).state)
  }
  const digest = (path: string) => createHash('sha256').update(readFileSync(new URL(path, import.meta.url))).digest('hex')
  const plan: Plan = { project: 'aiur', subject: 'Project Setup', operation: 'select destination', environment: 'fixture',
    digest: digest('./destinations.ts'), harness: digest('./destinations.test.ts'), method: 'typescript', checker: process.version, producer: 'local-comparison',
    rule: 'Only a current, unique, permitted and unchanged machine can be selected.', bounds: 'One listed machine, one optional duplicate, seven facts and four seat readings.', cases: inputs.length,
    assumptions: 'The host supplies the current registry, grant, identity and clock.', outside: 'Actual network, enrollment and the start of the work.' }
  const rows = inputs.map(input => ({ label: JSON.stringify(input), input, expected: promised(input) }))
  const good: Case = { enrolled: true, granted: true, twin: false, replaced: false, stale: false, policy: false, rebooted: false, seats: 'free' }
  const report = inspect(plan, [checkTable({ plan, rows, positive: JSON.stringify(good),
    trace: { observationId: 'destination-table', attempt: 'offline', evidence: 'current facts' },
    // Known wrong: trust the old row as long as the entry exists.
    control: { label: JSON.stringify({ ...good, granted: false }), wrong: 'ready', run: c => c.enrolled ? 'ready' : 'unknown-target' } },
  c => actual.get(JSON.stringify(c)) ?? 'missing')])
  assert.equal(report.status, 'passed', JSON.stringify(report.failure ?? report.reason))
  assert.equal(report.checked, 512)
  assert.equal(rows.filter(({ expected }) => expected === 'ready').length, 1)
})
