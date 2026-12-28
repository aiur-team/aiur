import assert from 'node:assert/strict'
import test from 'node:test'
import { bindOperation } from '../../aiur-sdk/bind.ts'
import { runCli } from '../../cli/process.ts'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { bindFleetShow, fleetShow, type FleetReader } from './show.ts'
import { readFleet, type FleetHost, type FleetReport, type FleetSource, type FleetTable } from './read.ts'

const scope = { project: 'demo', actor: 'viewer', grant: 'private-grant' }
const source = (gateway: string) => ({ gateway, project: scope.project })
const visible = [source('west'), source('east'), source('silent')]
const live = { gateway: 'west', observedMs: 975, connected: true, ageMs: 25, fresh: true }
const old = { gateway: 'east', observedMs: 500, connected: false, ageMs: 500, fresh: false }

// Fixed policy answer, supplied in place of an installed Rust binary.
function table(): FleetTable {
  const facts = { project: 'demo', source: live, deadlineMs: null, sources: [live], claims: [], conflictingChildren: [] }
  return {
    rows: [
      { ...facts, work: '42', activity: { kind: 'running' }, sources: [live, old], children: [
        { attempt: 'one', gateway: 'west', role: 'writer', observedMs: 970, stopAckMs: null },
        { attempt: 'two', gateway: 'east', role: 'review', observedMs: 490, stopAckMs: 495 },
      ], claims: [
        { generation: '18446744073709551615', owner: 'sam', sources: [old] },
        { generation: '18446744073709551615', owner: null, sources: [live] },
      ] },
      { ...facts, work: '43', activity: { kind: 'waiting', reason: 'design', next: 'ask' }, deadlineMs: 1500, children: [] },
      { ...facts, work: '44', activity: { kind: 'pending' }, children: [], conflictingChildren: ['split'] },
    ],
    partial: true, missing: [source('east'), source('silent')], empty: [],
    capacity: [{ budget: 'private-budget', reading: null }],
  }
}

function world() {
  const calls = { authorized: 0, loads: 0, saved: [] as string[], policy: 0 }
  const at = { allowed: true, permitted: true, answer: table(), west: 975 }
  const host: FleetHost = {
    now: () => 1000,
    permitted: caller => at.permitted && caller === scope.actor ? [...visible, { project: 'hidden', gateway: 'other' }] : [],
    async saved({ project, gateway }: FleetSource): Promise<FleetReport | null> {
      calls.saved.push(project + '/' + gateway)
      if (gateway === 'silent') return null
      return {
        connected: gateway === 'west', observedMs: gateway === 'west' ? at.west : 500, complete: true,
        items: [], capacity: null, requested: null, applied: null,
        usage: { observedMs: 990, value: [{ unit: 'private-meter', amount: 123 }] },
      }
    },
    binding: { fleet() { calls.policy++; return at.answer } },
  }
  const reader: FleetReader = { ...scope, host, staleMs: 50 }
  const binding = bindFleetShow(validateOperation, () => {
    calls.authorized++
    return at.allowed ? reader : undefined
  })
  async function cli(args: string[], expected = 0, selected: readonly unknown[] = [fleetShow]) {
    let output = ''
    const status = await runCli({
      selected, validateOperation, scope, argv: ['fleet', 'show', ...args, '--json'],
      lookup(ref) { calls.loads++; return ref === fleetShow.cli.entryRef ? binding : undefined },
      stdout: { write: s => { output += s } }, stderr: { write: s => assert.fail(s) },
    })
    assert.equal(status, expected, output)
    assert.doesNotMatch(output, /hidden|other|private-/)
    return JSON.parse(output)
  }
  async function sdk() {
    const selected = validateOperation(fleetShow)
    assert.ok(typeof selected === 'object' && 'id' in selected)
    return bindOperation(selected, await binding.load())
  }
  return { cli, sdk, reader, host, binding, calls, at }
}

test('help needs no reader, and omitting the declaration removes fleet.show', async () => {
  const { cli, calls } = world()
  const { value } = await cli(['--help'])
  assert.deepEqual(value.map((v: { operation: string }) => v.operation), ['fleet.show'])
  assert.equal(value[0].effect, 'read')
  assert.equal(value[0].owner, 'fleet-view')
  assert.deepEqual(await cli([], 2, []), { ok: false, code: 'usage' })
  for (const option of ['--actor', '--grant', '--staleMs', '--file']) await cli([option, 'invented'], 2)
  assert.deepEqual(calls, { loads: 0, authorized: 0, policy: 0, saved: [] })
})

test('contact view runs without the policy and a filter never turns silence into idle capacity', async () => {
  const { host, cli, sdk, calls, at } = world()
  host.binding = null
  const first = await cli([])
  assert.equal(first.value.partial, true)
  assert.deepEqual(first.value.hosts.map((h: { state: string }) => h.state), ['connected', 'disconnected', 'missing'])
  assert.deepEqual(first.value.gaps, ['east', 'silent'])
  assert.equal(first.value.hosts[2].fresh, false)
  assert.ok(!Object.hasOwn(first.value.hosts[2], 'ageMs'))
  assert.equal(first.value.asOfMs, 1000)
  assert.deepEqual(await (await sdk())({}, scope), first)
  assert.deepEqual(calls.saved, [...visible, ...visible].map(s => s.project + '/' + s.gateway))
  const match = await cli(['--view', 'hosts', '--host', 'west', '--state', 'connected'])
  assert.deepEqual(match.value.hosts, first.value.hosts.slice(0, 1))
  assert.deepEqual(match.value.gaps, first.value.gaps)
  const count = calls.saved.length
  assert.deepEqual(await cli(['--view', 'work'], 1), { ok: false, code: 'unavailable' })
  assert.equal(calls.saved.length, count)
  at.west = 1001
  const future = (await cli([])).value.hosts[0]
  assert.equal(future.fresh, false)
  assert.ok(!Object.hasOwn(future, 'ageMs'))
})

test('work keeps dated claim disagreement, gaps and a waiting ticket that has no worker', async () => {
  const { host, cli, sdk, calls } = world()
  const direct = await readFleet({ projects: ['demo'], staleMs: 50 }, scope.actor, host, new AbortController().signal)
  assert.equal(typeof direct, 'object')
  const before = structuredClone(direct)
  const all = await cli(['--view', 'work', '--project', 'demo'])
  assert.equal(calls.policy, 2)
  const read = await sdk()
  assert.deepEqual(await read({ view: 'work' }, scope), all)
  assert.deepEqual(all.value.rows[0].sources, [live, old])
  assert.equal(all.value.rows[0].claims[0].generation, '18446744073709551615')
  assert.equal(all.value.rows[0].claims[0].sources[0].ageMs, 500)
  assert.equal(all.value.rows[0].claims[1].reportsRelease, true)
  assert.deepEqual(all.value.rows[2].conflictingChildren, ['split'])
  const waiting = (await cli(['--view', 'work', '--state', 'waiting', '--ticket', '43'])).value
  assert.deepEqual(waiting.rows.map((r: { work: string }) => r.work), ['43'])
  assert.deepEqual(waiting.rows[0].activity, { kind: 'waiting', reason: 'design', next: 'ask' })
  assert.equal(waiting.rows[0].deadlineMs, 1500)
  assert.deepEqual(waiting.rows[0].children, [])
  assert.deepEqual(waiting.gaps, ['east', 'silent'])
  assert.deepEqual(await readFleet({ projects: ['demo'], staleMs: 50 }, scope.actor, host, new AbortController().signal), before)
})

test('agent filters apply to one observed attempt, without guessing active or joining two workers', async () => {
  const { cli, sdk, calls } = world()
  const args = ['--view', 'agents', '--role', 'review']
  const matched = await cli([...args, '--host', 'east', '--attempt', 'two'])
  assert.deepEqual(matched.value.rows[0].children, [table().rows[0].children[1]])
  assert.deepEqual(matched, await (await sdk())({ view: 'agents', host: 'east', role: 'review', attempt: 'two' }, scope))
  assert.deepEqual((await cli([...args, '--host', 'west'])).value.rows, [])
  assert.deepEqual((await cli(['--view', 'agents', '--attempt', 'split'])).value.rows[0].conflictingChildren, ['split'])
  const count = calls.saved.length
  for (const flags of [['--state', 'active'], ['--view', 'agents', '--state', 'active'], ['--view', 'work', '--role', 'review']]) {
    assert.deepEqual(await cli(flags, 1), { ok: false, code: 'invalid-scope' })
  }
  assert.equal(calls.saved.length, count)
})

test('scope changes, missing permissions and a revoked host cannot return observations', async () => {
  const { cli, sdk, host, calls, at } = world()
  const read = await sdk()
  const denied = { ok: false, code: 'denied' }
  assert.deepEqual(await cli(['--project', 'hidden'], 1), denied)
  for (const change of [{ project: 'other' }, { actor: 'different' }, { actor: ['viewer'] }, { grant: 'different' }]) {
    assert.deepEqual(await read({}, { ...scope, ...change }), denied)
  }
  assert.equal(calls.saved.length, 0)
  const save = host.saved
  host.saved = async (...args) => { at.permitted = false; return save(...args) }
  assert.deepEqual(await cli(['--view', 'work'], 1), denied)
  assert.equal(calls.policy, 0)
  at.permitted = true
  host.saved = async (...args) => { at.allowed = false; return save(...args) }
  assert.deepEqual(await read({}, scope), denied)
  at.allowed = true
  host.saved = save
  assert.equal((await cli([])).value.hosts.length, 3)
})

test('a filter with no matches is distinct from an owner-confirmed empty project', async () => {
  const { cli, host, at } = world()
  const none = await cli(['--view', 'work', '--ticket', 'absent'])
  assert.deepEqual(none.value.rows, [])
  assert.equal(none.value.projectEmpty, false)
  host.permitted = () => [source('west')]
  at.answer = { rows: [], missing: [], capacity: [], partial: false, empty: ['demo'] }
  const empty = await cli(['--view', 'work'])
  assert.equal(empty.value.projectEmpty, true)
  assert.equal(empty.value.partial, false)
  assert.ok(!Object.hasOwn((await cli([])).value, 'projectEmpty'))
})

test('typed consumers refuse invented states, private fields and a missing source reported as complete', async () => {
  const { binding, cli, calls } = world()
  const selected = validateOperation(fleetShow)
  assert.ok(typeof selected === 'object' && 'id' in selected)
  const owner = await binding.load()
  const read = bindOperation(selected, owner)
  assert.equal(await read({ actor: 'another' } as never, scope), 'invalidInput')
  assert.equal(calls.authorized, 0)
  const { value } = await cli([])
  for (const malformed of [
    { ...value, hosts: [{ ...value.hosts[0], state: 'idle' }] },
    { ...value, accounts: [] },
    { ...value, partial: false, gaps: [] },
    { ...value, hosts: [{ ...value.hosts[2], ageMs: 0 }] },
  ]) {
    const invoke = (): unknown => ({ ok: true, value: malformed })
    assert.equal(await bindOperation(selected, { ...owner, invoke })({}, scope), 'invalidReply')
  }
})

test('a cancelled SDK read sends nothing, a host deadline marks missing reports and permits recovery', async () => {
  const { reader, cli, sdk, calls } = world()
  const read = await sdk()
  assert.equal(await read({}, scope, AbortSignal.abort()), 'cancelledBeforeDispatch')
  assert.equal(calls.authorized, 0)
  reader.signal = AbortSignal.abort()
  const cancelled = await cli([])
  assert.deepEqual(cancelled.value.gaps, ['west', 'east', 'silent'])
  assert.equal(calls.saved.length, 0)
  delete reader.signal
  assert.deepEqual((await cli([])).value.gaps, ['east', 'silent'])
})
