import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import { decide, type DeferralEnd } from '../src/decide.ts'
import { deferTicket } from '../src/deferral.ts'
import { checkDue, openHost, openReleases } from './due-check.mts'

const minute = 60_000, release5 = { kind: 'release', target: 'prod', release: '5' } as const
const order = ['A', 'B', 'C', 'T', 'D', 'E', 'F']
type Host = ReturnType<typeof openHost>

function first(): NonNullable<Parameters<typeof openHost>[2]> {
  const ticket = (ref: string) => ({ saved: { scope: 'team/game', ref, generation: '1', revision: 'r0',
    evidence: { complete: true, closed: false, confirmedLaunch: false, attempt: 'none' as const, owner: 'free' as const, ready: true, automatic: true,
      granted: true, competingOffer: false, labels: [], children: [], prs: [], proof: null,
      steps: [{ id: 'build', prerequisiteCoverage: 'complete' as const, prerequisites: [] }] },
    deferrals: [], deferralReceipts: new Map(), priority: { decision: 'p1' } } })
  return { tickets: new Map(order.map(ref => [ref, ticket(ref)])), receipts: new Map(), queue: { queue: 'main', revision: 'q0', order, holds: [],
    weights: { game: 1 }, weeklyBps: {}, accounts: [], projects: Object.fromEntries(order.map(ref => [ref, 'game'])) } }
}

function files(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'due-check-'))
  const clock = { ms: 0 }, file = join(dir, 'host.db'), releaseFile = join(dir, 'releases.db')
  const host = openHost(file, () => clock.ms, first()), releases = openReleases(releaseFile)
  t.after(() => { host.close(); releases.close(); rmSync(dir, { recursive: true, force: true }) })
  return { clock, file, releaseFile, host, releases, pass: () => checkDue(host, releases) }
}

function hold(host: Host, ref: string, key: string, end: DeferralEnd = release5) {
  const { revision } = host.read().tickets.get(ref)!.saved
  const saved = deferTicket({ scope: 'team/game', ref, generation: '1', actor: 'planner', key, revision, reason: 'waits', reviewAtMs: 1e9, end }, host.tickets)
  assert.equal(saved.status, 'held')
}
/** The queue moves a ticket by itself. With a decision, a person does it. */
const move = (host: Host, ref: string, to: number, decision?: string) => host.change(({ queue, tickets, step }) => {
  queue.order = queue.order.filter(other => other !== ref).toSpliced(to, 0, ref)
  queue.revision = 'step-' + step
  if (decision) tickets.get(ref)!.saved.priority.decision = decision
})
const ranks = (host: Host) => host.read().queue.order.join('')
const restored = (host: Host) => [...host.read().receipts.values()].map(({ restored }) => restored?.version + ' ' + restored?.outcome)

/** Run code in its own process. It gets `host` and `releases` at the given time and can wait for `go`. */
function other(t: TestContext, { file, releaseFile }: ReturnType<typeof files>, ms: number, code: string) {
  const child = spawn(process.execPath, ['--input-type=module-typescript', '-e', `
    import { once } from 'node:events'
    import { deferTicket } from ${JSON.stringify(new URL('../src/deferral.ts', import.meta.url).href)}
    import { checkDue, openHost, openReleases } from ${JSON.stringify(new URL('due-check.mts', import.meta.url).href)}
    const host = openHost(${JSON.stringify(file)}, () => ${ms}), releases = openReleases(${JSON.stringify(releaseFile)})
    ${code}
    process.disconnect()`], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
  t.after(() => { child.kill('SIGKILL') })
  return { child, exit: once(child, 'exit') }
}

test('one pass shows the due, later and missing times, and changes only the due ticket', async t => {
  const w = files(t), { host, releases, clock } = w
  hold(host, 'T', 'due')
  hold(host, 'B', 'lost')
  hold(host, 'D', 'dated', { kind: 'date', atMs: 2 * minute })
  clock.ms = minute
  hold(host, 'C', 'later')
  host.change(({ tickets }) => { delete tickets.get('B')!.dueMs })
  move(host, 'T', 6)
  releases.goLive('prod', '5')
  const before = host.read()
  clock.ms = 5 * minute
  const lines = await w.pass()
  assert.deepEqual(lines.map(({ ref, status }) => [ref, status]), [['B', 'missing time'], ['C', 'later'], ['T', 'checked'], ['D', 'checked']])
  assert.equal(ranks(host), 'ABCTDEF')
  const after = host.read()
  for (const ref of ['A', 'B', 'C', 'E', 'F']) assert.deepEqual(after.tickets.get(ref), before.tickets.get(ref))
  // A missing time stays visible. The release is live, but no pass may guess that it was due.
  clock.ms = 60 * minute
  assert.deepEqual((await w.pass()).filter(line => line.status === 'missing time'), [{ ref: 'B', status: 'missing time' }])
  // Once a rank is settled, no time is needed any more.
  clock.ms = 70 * minute
  await w.pass()
  assert.deepEqual(await w.pass(), [{ ref: 'B', status: 'missing time' }])
})

test('an ended hold whose rank never returned also needs a time', async t => {
  const w = files(t), { host, releases, clock } = w
  hold(host, 'T', 'due')
  releases.goLive('prod', '5')
  clock.ms = 5 * minute
  // The queue refuses, so the proposal stays open.
  const lines = await checkDue({ ...host, queue: { transact() { throw Error('no queue') } } }, releases)
  assert.deepEqual(lines.map(line => 'queue' in line && line.queue), ['unavailable'])
  host.change(({ tickets }) => { delete tickets.get('T')!.dueMs })
  assert.deepEqual(await w.pass(), [{ ref: 'T', status: 'missing time' }])
})

test('a missing time shows exactly while Ticket Handling still needs a check', async t => {
  const w = files(t), { host, releases, clock } = w
  hold(host, 'T', 'due')
  releases.goLive('prod', '5')
  clock.ms = 5 * minute
  await w.pass()
  // The queue has the receipt, so without a time nothing is owed.
  host.change(({ tickets }) => { delete tickets.get('T')!.dueMs })
  const { step } = host.read()
  assert.deepEqual([await w.pass(), host.read().step], [[], step])
  // Started work leaves the queue, and still nothing is owed.
  const { order } = host.read().queue
  host.change(({ queue }) => { queue.order = order.filter(ref => ref !== 'T') })
  assert.deepEqual(await w.pass(), [])
  host.change(({ queue }) => { queue.order = order })
  // A date is over and a newer decision owes no rank, but the open hold still blocks.
  hold(host, 'D', 'dated', { kind: 'date', atMs: clock.ms + 1 })
  move(host, 'D', 1, 'p2')
  host.change(({ tickets }) => { delete tickets.get('D')!.dueMs })
  clock.ms++
  assert.deepEqual(await w.pass(), [{ ref: 'D', status: 'missing time' }])
  host.change(({ tickets }) => { tickets.get('D')!.saved.evidence.closed = true })
  // The receipt of the applied hold is lost, so the history is unclear.
  host.change(({ tickets }) => { tickets.get('T')!.saved.deferralReceipts.clear() })
  assert.deepEqual(await w.pass(), [{ ref: 'T', status: 'missing time' }])
  // Nobody knows if this one is closed, so its hold still shows.
  hold(host, 'B', 'unknown')
  host.change(({ tickets }) => { const row = tickets.get('B')!; delete row.dueMs; Object.assign(row.saved.evidence, { closed: null }) })
  host.change(({ tickets }) => { tickets.get('T')!.saved.evidence.closed = true })
  assert.deepEqual(await w.pass(), [{ ref: 'B', status: 'missing time' }])
  host.change(({ tickets }) => { tickets.get('B')!.saved.evidence.closed = true })
  assert.deepEqual(await w.pass(), [])
})

test('no one else can write between the read and the save of one step', t => {
  const { file, host } = files(t), other = new DatabaseSync(file, { timeout: 0 })
  t.after(() => other.close())
  host.change(() => { assert.throws(() => other.exec('BEGIN IMMEDIATE'), /locked/) })
})

test('a clock that went back does not hide a ticket', async t => {
  const w = files(t), { host, releases, clock } = w
  clock.ms = 5e8
  hold(host, 'T', 'due')
  move(host, 'T', 6)
  releases.goLive('prod', '5')
  clock.ms = minute
  await w.pass()
  assert.equal(ranks(host), 'ABCTDEF')
})

test('the command refuses a file that does not exist and creates none', t => {
  const { file, releaseFile } = files(t), script = new URL('due-check.mts', import.meta.url).pathname
  const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })
  for (const [tickets, releases, wrong] of [[file, file + '.typo', file + '.typo'], [releaseFile + '.typo', releaseFile, releaseFile + '.typo']]) {
    const { status, stderr } = run(tickets, releases)
    assert.deepEqual([status, stderr.includes('no such file: ' + wrong), existsSync(wrong)], [1, true, false])
  }
  assert.deepEqual([run(file, releaseFile).status, run(file, releaseFile).stdout], [0, ''])
})

test('the process with the hold is killed and the release is missed. Another process returns the ticket once', async t => {
  const w = files(t), { host, releases, clock } = w
  const { child, exit } = other(t, w, 0, `
    for (const [key, revision] of [['z', 'r0'], ['a', 'step-1']]) deferTicket({ scope: 'team/game', ref: 'T', generation: '1', actor: 'planner', key,
      revision, reason: 'waits', reviewAtMs: 1e9, end: ${JSON.stringify(release5)} }, host.tickets)
    process.send('held')
    await once(process, 'message')`)
  await once(child, 'message')
  child.kill('SIGKILL')
  assert.equal((await exit)[1], 'SIGKILL')
  assert.equal(host.read().tickets.get('T')!.saved.deferrals.length, 2)
  move(host, 'T', 6)
  releases.goLive('staging', '5')
  releases.goLive('prod', '5')
  assert.deepEqual(await other(t, w, 5 * minute - 1, 'await checkDue(host, releases)').exit, [0, null])
  assert.equal(ranks(host), 'ABCDEFT')
  assert.deepEqual(await other(t, w, 5 * minute, 'await checkDue(host, releases)').exit, [0, null])
  assert.deepEqual([ranks(host), restored(host)], ['ABCTDEF', ['step-2 applied']])
  // The queue moves it later. The next pass only settles the check, and nothing started.
  move(host, 'T', 5)
  clock.ms = 10 * minute
  await w.pass()
  assert.deepEqual([ranks(host), restored(host), await w.pass()], ['ABCDETF', ['step-2 applied'], []])
  assert.equal(host.read().tickets.get('T')!.saved.evidence.attempt, 'none')
})

test('a pass is killed after the queue saved and before it heard so. The next pass moves nothing', async t => {
  const w = files(t), { host, releases, clock } = w
  hold(host, 'T', 'due')
  move(host, 'T', 6)
  releases.goLive('prod', '5')
  const { exit } = other(t, w, 5 * minute, `
    const { transact } = host.queue
    host.queue.transact = (...input) => { transact(...input); process.kill(process.pid, 'SIGKILL') }
    await checkDue(host, releases)`)
  assert.equal((await exit)[1], 'SIGKILL')
  assert.deepEqual([ranks(host), restored(host)], ['ABCTDEF', ['step-1 applied']])
  move(host, 'T', 0)
  clock.ms = 10 * minute
  await w.pass()
  assert.deepEqual([ranks(host), restored(host)], ['TABCDEF', ['step-1 applied']])
})

test('two passes that both found the release give one move', async t => {
  for (const together of [true, false]) {
    const w = files(t), { host, releases } = w
    hold(host, 'T', 'due')
    move(host, 'T', 6)
    releases.goLive('prod', '5')
    const code = `
      const lines = await checkDue(host, { async observe(end) {
        const found = await releases.observe(end)
        process.send('found')
        await once(process, 'message')
        return found
      } })
      process.send(lines)`
    const passes = [other(t, w, 5 * minute, code), other(t, w, 5 * minute, code)]
    await Promise.all(passes.map(({ child }) => once(child, 'message')))
    const [a, b] = passes.map(({ child }) => async () => { const answer = once(child, 'message'); child.send('go'); await answer })
    if (together) await Promise.all([a(), b()])
    else {
      // The queue moves the ticket after the first pass, so a second return would show.
      await a()
      move(host, 'T', 0)
      await b()
    }
    assert.deepEqual(await Promise.all(passes.map(({ exit }) => exit)), [[0, null], [0, null]])
    assert.deepEqual([ranks(host), restored(host)], [together ? 'ABCTDEF' : 'TABCDEF', ['step-1 applied']])
  }
})

test('a newer decision wins, before the check and between the check and the queue', async t => {
  for (const between of [false, true]) {
    const w = files(t), { host, releases, clock } = w
    hold(host, 'T', 'due')
    move(host, 'T', 6)
    releases.goLive('prod', '5')
    clock.ms = 5 * minute
    const decideAgain = () => move(host, 'T', 1, 'p2')
    if (!between) decideAgain()
    const queue: Host['queue'] = { transact: (...input) => { if (between) decideAgain(); return host.queue.transact(...input) } }
    await checkDue({ ...host, queue }, releases)
    assert.deepEqual([ranks(host), restored(host)], ['ATBCDEF', between ? ['step-1 superseded'] : []])
  }
})

test('a hold receipt that moved to another key keeps that key in the file', async t => {
  const w = files(t), { host, releases, clock } = w
  hold(host, 'T', 'lost', { kind: 'date', atMs: 1 })
  // The receipt is lost, so the check rebuilds it. A new hold with the same key then moves it aside.
  host.change(({ tickets }) => { tickets.get('T')!.saved.deferralReceipts.clear() })
  clock.ms = 1
  const [line] = await w.pass()
  assert.deepEqual('unclear' in line && line.unclear, ['step-1'])
  move(host, 'T', 1, 'p2')
  hold(host, 'T', 'rebuilt step-1')
  move(host, 'T', 6)
  releases.goLive('prod', '5')
  clock.ms = 10 * minute
  await w.pass()
  const { saved } = host.read().tickets.get('T')!
  assert.deepEqual(new Map([...saved.deferralReceipts].map(([key, { intent }]) => [key, intent.key])),
    new Map([['rebuilt step-1+', 'rebuilt step-1'], ['rebuilt step-1', 'rebuilt step-1']]))
  assert.equal(ranks(host), 'ATBCDEF')
  assert.equal(decide({ ...saved, atMs: clock.ms }).action, 'start')
})
