// Real: the donor's command line in its own checkout, Git, the lead's desk and its files. Simulated: GitHub, people and time.
// Nothing here reaches the network.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { createDesk, openDesk } from '../work-claims/examples/desk.mts'
import { reserveSelected } from '../group-scheduler/examples/team.mts'
import { openLead } from './desk.mts'
import { donate, github, load, queuePath, tasks, text, type Hooks, type Project } from './host-fixture.mts'
import { begin, connect, Refused, run, turns, type Bounds, type Setting } from './host.mts'
import { formatRequest, formatReturn, operationFor, prepare, readRequest } from './pickup.ts'
// @ts-expect-error The existing helpers are plain JavaScript.
import * as donor from './test-services.mjs'
// @ts-expect-error The same plan as the donor's command line.
import { root } from './plan.mjs'

const [first, second, third] = tasks

/** Whether the desk has saved a reservation that nobody acknowledged. It works while the desk itself is deciding. */
function reserved(lead: string) {
  using db = new DatabaseSync(load(join(lead, 'location.json')).file, { readOnly: true })
  return Buffer.from(db.prepare('SELECT state FROM desk').get()!.state as Uint8Array).includes('reserved')
}

// The host in its own process. It dies without any cleanup at the named point.
if (process.argv[2] === '--host') {
  const [, , , lead, remote, head, point, bounds] = process.argv, die = () => process.kill(process.pid, 'SIGKILL')
  if (bounds) begin(lead, JSON.parse(bounds))
  await run(lead, { clock: () => { if (point === 'inside the decision' && reserved(lead)) die(); return Date.now() }, head: () => head, sleep: async () => process.exit(0),
    github: github(remote, { ...(point === 'before publishing' && { write: die }), ...(point === 'after publishing' && { written: die }) }),
    log: line => { if ((point === 'after the decision' && line.includes('confirmed')) || (point === 'after the return' && line.startsWith('Return'))) die() } })
  process.exit(0)
}

function setup(t: TestContext) {
  const world: Project = donor.project(t, root, tasks), remote = join(world.home, 'remote')
  const location = createDesk(join(world.home, 'desk.sqlite'), '1241902373')
  world.write(join(world.lead, 'location.json'), JSON.stringify(location))
  writeFileSync(join(remote, 'base'), world.common.BASE)
  /** The published queue in its real format. */
  const queue = (change: object = {}) => {
    const page = { ...load(join(remote, 'queue.json')), ...change }
    writeFileSync(join(remote, 'queue.json'), JSON.stringify(page, null, 2) + '\n')
    return page
  }
  queue()
  const log: string[] = [], waits: number[] = []
  /** Run the host. Each step happens while it sleeps. After the last step it is asked to stop. */
  function host(steps: (() => unknown)[] = [], { hooks, bounds, ...setting }: Partial<Setting> & { hooks?: Hooks, bounds?: Partial<Bounds> } = {}) {
    // Most tests look at single passes, so each of these starts gets a trial of its own.
    rmSync(join(world.lead, 'host.trial.json'), { force: true })
    begin(world.lead, { minutes: 240, ...bounds }, setting.clock)
    return resume(steps, { hooks, ...setting })
  }
  /** Start the host again in the same trial. */
  function resume(steps: (() => unknown)[] = [], { hooks, ...setting }: Partial<Setting> & { hooks?: Hooks } = {}) {
    const rest = [...steps]
    let ended = false
    return run(world.lead, { github: github(remote, hooks), head: () => world.common.BASE, log: line => log.push(line), stopping: () => ended,
      async sleep(ms) { waits.push(ms); const step = rest.shift(); if (step) await step(); else ended = true }, ...setting })
  }
  /** Post a request line without a checkout. */
  function ask(id: number, account: number, task = first, change: object = {}) {
    const at = new Date(Date.now()).toISOString(), saved = prepare(task, world.common.BASE, account, 1)
    const row = { id, user: { id: account, type: 'User' }, created_at: at, updated_at: at, body: formatRequest(saved),
      issue_url: 'https://api.github.com/repos/aiur-team/aiur/issues/' + task.issue, ...change }
    writeFileSync(join(remote, 'lines', id + '.json'), JSON.stringify(row))
    return row
  }
  const writes = () => existsSync(join(remote, 'writes')) ? readFileSync(join(remote, 'writes'), 'utf8').length : 0
  const pull = (rows: object[]) => writeFileSync(join(remote, 'pulls.json'), JSON.stringify(rows))
  const claims = () => queue().claims as { issue: number, op: string, files: string[], generation: string }[]
  const child = (point: string, bounds: Bounds | undefined = existsSync(join(world.lead, 'host.trial.json')) ? undefined : { minutes: 240 }) => spawnSync(process.execPath,
    [import.meta.filename, '--host', world.lead, remote, world.common.BASE, point, ...bounds ? [JSON.stringify(bounds)] : []], { encoding: 'utf8', timeout: 20_000 })
  return { ...world, remote, location, command: (...args: unknown[]) => world.desk({}, ...args), desk: () => openDesk(location), queue, host, resume, ask, writes, pull, claims, child, log, waits }
}
type World = ReturnType<typeof setup>

/** Internal work takes its last step to the same desk: the Scheduler's reservation under the lock that donors use. The answer ends it. */
async function internal(w: World, workKey: string, scopes: string[]) {
  const lead = openLead(w.lead, { get: path => github(w.remote).get(path), head: () => w.common.BASE }), desk = w.desk(), op = 'internal-' + workKey
  const assignment = await reserveSelected({ action: 'acquire', repoId: w.location.repoId, workKey, holder: 'maintainer', op, scopes, base: w.common.BASE,
    packetDigest: 'd'.repeat(64), expectedGeneration: desk.snapshot().generation(workKey), ttlMs: 3_600_000 },
  { desk, exclusive: lead.exclusive, async queue() { return w.queue() } }, () => undefined)
  assert(typeof assignment === 'object', String(assignment))
  assert(desk.acknowledge(assignment))
  return () => assert(desk.returnEvidence(assignment, 'e'.repeat(64)) && desk.release(assignment, 'e'.repeat(64)))
}

/** The bounded trial: one contributor and two pickups. */
const agreed = { agreed: { account: 57, tickets: 2 } }

test('one donor delivers two tickets in a row with no action by the lead, and both scopes stay held', async t => {
  const w = setup(t), d = donate(w, 'a', 57), seen: number[] = []
  const end = await w.host([
    () => d.request(),
    () => { seen.push(d.issue); d.deliver(701); d.request() },
    () => { seen.push(d.issue); assert.equal(w.claims().length, 2); d.deliver(702) },
  ], { bounds: agreed })
  assert.deepEqual(end, { person: false, reason: 'Every agreed pickup has ended. 2 of 2 agreed drafts are verified.' })
  assert.deepEqual(seen, [first.issue, second.issue])
  // No closed PR, silence or later time frees a file. The next donor is offered the third ticket.
  w.pull(d.pulled.map(pr => ({ ...pr, state: 'closed' })))
  await w.host([], { clock: () => Date.now() + 100 * 3_600_000 })
  assert.deepEqual(w.claims().map(row => row.issue).sort(), [first.issue, second.issue].sort())
  assert.match(w.checkout('b', third.issue, 58).run('next').text, new RegExp('#' + third.issue + ','))
  assert(!JSON.stringify(w.queue()).match(/github-57|"account"/))
})

test('only an open draft of the agreed contributor counts, and an ended pickup without one is not replaced', async t => {
  const w = setup(t), d = donate(w, 'a', 57)
  const end = await w.host([
    // Another account asks for everything first. It gets nothing and cannot fill the list.
    () => { for (const [i, task] of tasks.entries()) w.ask(i + 1, 58, task); d.request() },
    () => { assert.deepEqual(w.claims().map(row => row.issue), [first.issue]); assert(d.a.run('return', d.issue, '--post').ok); d.request() },
    () => { d.deliver(702); w.ask(99_000, 57, third) },
    () => assert.fail('the trial is over'),
  ], { bounds: agreed })
  assert.deepEqual(end, { person: true, reason: 'Every agreed pickup has ended. 1 of 2 agreed drafts are verified. The trial is incomplete.' })
  // The pickup without work stays visible and keeps its files.
  assert.deepEqual(w.claims().map(row => row.issue), [second.issue, first.issue])
  assert(w.log.includes('Return on #10238: checked, without work. Its files stay held.'))
  assert.equal(w.log.filter(line => line.endsWith('outside this trial.')).length, 3)

  for (const change of [{ draft: false }, { state: 'closed' }]) {
    const v = setup(t), e = donate(v, 'a', 57), one = { agreed: { account: 57, tickets: 1 } }
    const result = await v.host([() => e.request(), () => e.deliver(701, change)], { bounds: one })
    assert.deepEqual(result, { person: true, reason: 'Every agreed pickup has ended. 0 of 1 agreed drafts are verified. The trial is incomplete.' })
    assert(v.log.includes('Return on #10238: checked, but its PR is no open draft. Its files stay held.'))
  }
})

test('two heads of one ticket are one draft', async t => {
  const w = setup(t), d = donate(w, 'a', 57)
  let op = ''
  const end = await w.host([() => d.request(), () => { op = w.claims()[0].op; d.deliver(701) }, () => {
    const head = 'c'.repeat(40)
    w.pull(d.pulled.map((pr: any) => ({ ...pr, head: { ...pr.head, sha: head } })))
    w.ask(99_000, 57, first, { body: formatReturn({ issue: first.issue, op, work: { pr: 701, head } }) })
  }, () => assert.equal(w.log.filter(line => line.includes('with an open draft')).length, 2)], { bounds: agreed })
  assert.equal(end.reason, 'Stopped by a person. The trial is still open.')
  const { pickups } = load(join(w.lead, 'host.trial.json'))
  assert.deepEqual(pickups, [{ op, issue: first.issue, ended: true, draft: { pr: 701, head: 'c'.repeat(40) } }])
})

test('a third request in the pass of the second return is never decided, also after a lost reply or a crash', async t => {
  for (const fault of ['none', 'lost publish reply', 'refused publication', 'after the return']) {
    const w = setup(t), d = donate(w, 'a', 57)
    let lost = 1
    await w.host([() => d.request(), () => { d.deliver(701); d.request() }, () => {}], { bounds: agreed })
    d.deliver(702)
    w.ask(1, 57, third)
    w.ask(2, 58, third)
    if (fault === 'after the return') assert.equal(w.child(fault).signal, 'SIGKILL')
    const end = await w.resume([() => {}, () => {}], { hooks: fault === 'lost publish reply'
      ? { written() { if (lost-- > 0) throw new Refused(0, queuePath) } } : fault === 'refused publication'
        ? { write() { if (lost-- > 0) throw new Refused(409, queuePath) } } : {} })
    assert.deepEqual(end, { person: false, reason: 'Every agreed pickup has ended. 2 of 2 agreed drafts are verified.' }, fault)
    assert.deepEqual(w.desk().snapshot().outstanding.map(row => row.workKey).sort(), [String(second.issue), String(first.issue)], fault)
    assert(!w.log.some(line => line.startsWith('Request on #10376: confirmed')), fault)
    // Both are on the page as returned, without a usable name. The trial does not end before that is confirmed.
    assert.deepEqual(w.claims().map(row => existsSync(join(w.lead, row.op + '.pickup.json'))), [false, false], fault)
  }

  // The host dies between the decision and its own record. The desk remembers, so this is still one of the two.
  for (const point of ['after the decision', 'inside the decision']) for (const lost of [false, true]) {
    const v = setup(t)
    v.ask(1, 57)
    assert.equal(v.child(point, { minutes: 60, agreed: { account: 57, tickets: 1 } }).signal, 'SIGKILL', point)
    if (lost) rmSync(join(v.lead, 'host.json'), { force: true })
    v.ask(2, 57, second)
    await v.resume([() => {}, () => {}])
    assert.deepEqual(v.desk().snapshot().outstanding.map(row => [row.workKey, row.status]), [[String(first.issue), 'acknowledged']], point)
    assert.deepEqual(load(join(v.lead, 'host.json')).waiting.map((row: { id: number }) => row.id), [2])
    assert.equal(v.claims().length, 1)
  }

  // Even without the request and the reading position, the trial knows that its only place is taken.
  const u = setup(t), { body } = u.ask(1, 57)
  assert.equal(u.child('inside the decision', { minutes: 60, agreed: { account: 57, tickets: 1 } }).signal, 'SIGKILL')
  for (const file of [join(u.lead, 'host.json'), join(u.remote, 'lines/1.json')]) rmSync(file, { force: true })
  u.ask(2, 57, first, { body: formatReturn({ issue: first.issue, op: operationFor(57, readRequest(body)!) }) })
  u.ask(3, 57, second)
  // The reservation was never acknowledged, so the desk records no return. The files stay held, and no second ticket follows.
  assert.match((await u.resume([() => {}])).reason, /^Every agreed pickup has ended\. 0 of 1/)
  assert.deepEqual(u.desk().snapshot().outstanding.map(row => row.workKey), [String(first.issue)])
})

test('a refused request takes no place, and requests beyond the agreed number are not tried and delay nothing', async t => {
  const w = setup(t), one = { agreed: { account: 57, tickets: 1 } }
  w.ask(1, 57, first, { body: w.ask(1, 57).body.replace(/scope \w{64}/, 'scope ' + 'e'.repeat(64)) })
  await w.host([], { bounds: one })
  assert.deepEqual(load(join(w.lead, 'host.trial.json')).pickups, [])
  w.ask(2, 57)
  w.ask(3, 57, third)
  await w.resume()
  assert.deepEqual(w.claims().map(row => row.issue), [first.issue])
  for (let id = 4; id < 12; id++) w.ask(id, 57, tasks[id % 3])
  const { op } = w.claims()[0]
  w.ask(99_000, 57, first, { body: formatReturn({ issue: first.issue, op }) })
  assert.match((await w.resume([() => assert.fail('one pass is enough')])).reason, /^Every agreed pickup has ended\. 0 of 1/)
  assert.deepEqual(w.log.filter(line => /^Request/.test(line)), ['Request on #10238: not accepted. The scope differs from the published one.', 'Request on #10238: confirmed.'])
})

test('a restart gets no new time, pass or pickup, and only start makes a trial', async t => {
  const w = setup(t), start = Date.now(), at = (minutes: number) => () => start + minutes * 60_000
  const state = () => load(join(w.lead, 'host.trial.json'))
  await w.host([], { clock: at(0), bounds: agreed })
  w.ask(1, 57)
  await w.resume([], { clock: at(239) })
  assert.equal(w.claims().length, 1)
  assert.throws(() => begin(w.lead, { minutes: 240 }), /still open/)
  w.ask(2, 57, second)
  const before = text(w.remote), count = w.writes(), held = openDesk(w.location, at(239)).snapshot().outstanding.length
  let reads = 0
  const over = { person: true, reason: 'The time limit is reached. 0 of 2 agreed drafts are verified. The trial is incomplete.' }
  assert.deepEqual(await w.resume([() => {}], { clock: at(241), hooks: { read() { reads++ } } }), over)
  // An earlier clock does not reopen it either.
  assert.deepEqual(await w.resume([() => {}], { clock: at(1), hooks: { read() { reads++ } } }), over)
  assert.deepEqual([text(w.remote), w.writes(), reads], [before, count, 0])
  assert.equal(openDesk(w.location, at(242)).snapshot().outstanding.length, held)

  // A new trial needs its own start, and the old one is kept.
  begin(w.lead, { minutes: 5 }, at(300))
  assert.equal(state().passes, 0)
  assert.equal(load(join(w.lead, 'host.trial-' + start + '.json')).end.reason, over.reason)
  rmSync(join(w.lead, 'host.trial.json'))
  await assert.rejects(w.resume(), /No trial in this folder/)

  // The passes of every start add up.
  const v = setup(t)
  await v.host([() => {}], { clock: at(0), bounds: { minutes: 3 } })
  assert.equal((await v.resume([() => {}, () => {}, () => {}], { clock: at(0) })).reason, 'The time limit is reached.')
  assert.equal(load(join(v.lead, 'host.trial.json')).passes, 3)
})

test('a conflict that never ends stays visible, and the trial still ends and names it', async t => {
  const w = setup(t)
  w.ask(1, 57)
  await w.host([() => {}], { bounds: { ...agreed, minutes: 6 } })
  const [{ op }] = w.claims(), file = join(w.lead, op + '.pickup.json'), saved = load(file)
  // The saved request no longer matches the desk's own record of it.
  writeFileSync(file, JSON.stringify({ ...saved, task: { ...saved.task, ttlMs: saved.task.ttlMs + 1 } }))
  rmSync(join(w.lead, 'host.json'))
  const end = await w.resume(Array(9).fill(() => {}))
  assert.deepEqual(end, { person: true, reason: 'The time limit is reached. 0 of 2 agreed drafts are verified. The trial is incomplete. Still without a final answer: #10238.' })
  assert(w.log.filter(line => line === 'Request on #10238: conflict.').length > 1)
  assert.equal(w.claims().length, 1)
})

test('a slow pass decides and publishes nothing after the end', async t => {
  const start = Date.now(), late = start + 11 * 60_000
  // The time runs out during the last read before the decision, and between the decision and its publication.
  for (const [when, held] of [['pulls?state=open', 0], ['confirmed', 1]] as const) {
    const w = setup(t)
    let now = start
    w.ask(1, 57)
    const end = await w.host([() => {}], { clock: () => now, bounds: { ...agreed, minutes: 10 }, hooks: { read(path) { if (path.startsWith(when)) now = late } },
      log: line => { w.log.push(line); if (line.includes(when)) now = late } })
    assert.match(end.reason, /^The time limit is reached\. 0 of 2/)
    assert.equal(openDesk(w.location, () => late).snapshot().outstanding.length, held, when)
    assert.deepEqual(w.claims(), [], when)
  }
})

test('a request that its donor withdrew before any answer is never confirmed later', async t => {
  const w = setup(t), d = donate(w, 'a', 57)
  await w.host()
  d.request()
  assert(d.a.run('return', d.issue, '--post').ok)
  // Someone else cannot withdraw it. The line counts only from its own author.
  const [, back] = readdirSync(join(w.remote, 'lines')).map(name => load(join(w.remote, 'lines', name))).sort((a, b) => a.id - b.id)
  assert.match(back.body, /^Donate return v1/)
  await w.host([() => {}, () => {}, () => {}])
  assert.deepEqual(w.claims(), [])
  assert.deepEqual(load(join(w.lead, 'host.json')).waiting, [])
  assert(w.log.includes('Request on #10238: withdrawn before an answer.'))

  const v = setup(t), e = donate(v, 'a', 57)
  await v.host()
  e.request()
  const [ask] = readdirSync(join(v.remote, 'lines')).map(name => load(join(v.remote, 'lines', name)))
  const op = operationFor(57, readRequest(ask.body)!)
  v.ask(99_000, 58, first, { body: formatReturn({ issue: first.issue, op }) })
  await v.host()
  assert.deepEqual(v.claims().map(({ issue }) => issue), [first.issue])

  // The desk had decided, but the host died before anyone saw it. Then the desk records the return like any other.
  const u = setup(t), f = donate(u, 'a', 57)
  await u.host()
  f.request()
  assert.equal(u.child('after the decision').signal, 'SIGKILL')
  assert(f.a.run('return', f.issue, '--post').ok)
  await u.host([() => {}, () => {}])
  const decided = readdirSync(u.lead).find(name => name.endsWith('.pickup.json'))!.slice(0, 64)
  assert.equal(u.desk().lookup(decided)!.status, 'returned')
  assert.equal(u.claims().length, 1)
})

test('a donor who returned and asked again before the host looked is confirmed in the same pass', async t => {
  const w = setup(t), d = donate(w, 'a', 57)
  await w.host([() => d.request(), () => d.deliver(701)])
  await w.host([() => d.request(), () => {
    d.deliver(702)
    // The next request has the lower number here, and it is on a ticket that comes first.
    w.ask(1, 57, third)
  }, () => assert.equal(w.claims().length, 3)])
  const log = w.log.filter(line => /^Re(quest|turn)/.test(line))
  assert.deepEqual(log.slice(-2), ['Return on #10153: checked, with an open draft. Its files stay held.', 'Request on #10376: confirmed.'])
})

test('one account cannot hold a second ticket before its return, and others are not delayed', async t => {
  const w = setup(t)
  w.ask(1, 57)
  w.ask(2, 57, third)
  w.ask(3, 58, second)
  await w.host([() => {}])
  assert.deepEqual(w.claims().map(({ issue }) => issue), [second.issue, first.issue])
  assert.equal(w.log.filter(line => line === 'Request on #10376: not accepted. This account has not returned #10238.').length, 1)
})

test('a request made while the host is stopped waits, and the same request is confirmed after the host returns', async t => {
  const w = setup(t), d = donate(w, 'a', 57)
  await w.host()
  d.request()
  d.a.git('switch', '-C', 'donate/' + d.issue)
  // The donor cannot start. Asking again finds the same line and posts nothing.
  assert(!d.a.run('start', d.issue, '--spare-only').ok)
  const again = d.a.run('request', d.issue, '--post')
  assert(again.ok, again.text)
  const lines = () => readdirSync(join(w.remote, 'lines')).filter(name => name.endsWith('.json'))
  assert.equal(lines().length, 1)
  await w.host()
  assert.deepEqual(w.claims().map(({ issue }) => issue), [d.issue])
  assert.equal(lines().length, 1)
  const started = d.a.run('start', d.issue, '--spare-only')
  assert(started.ok, started.text)
})

test('two donors and internal work compete for files, and unrelated work continues', async t => {
  const w = setup(t)
  // The internal caller uses the same lock and tells nobody. The page shows its work all the same.
  const free = await internal(w, '10999', third.files)
  for (const [id, account, task] of [[1, 57, first], [2, 58, first], [3, 59, second]] as const) w.ask(id, account, task)
  const line = w.ask(4, 60, third)
  await w.host()
  assert.deepEqual(w.claims().map(row => row.issue), [second.issue, first.issue, 10999])
  assert.deepEqual(w.log.filter(line => line.startsWith('Request')).sort(), ['Request on #10153: confirmed.',
    'Request on #10238: blocked.', 'Request on #10238: confirmed.', 'Request on #10376: blocked.'])
  // Blocked decides nothing. The same request is confirmed once the internal work has ended, and nobody has to ask again.
  assert.deepEqual(load(join(w.lead, 'host.json')).waiting.map((row: { id: number }) => row.id), [2, 4])
  free()
  await w.host([() => {}, () => {}, () => {}])
  assert.deepEqual(w.claims().map(row => row.issue), [second.issue, first.issue, third.issue])
  assert.equal(w.claims().find(row => row.issue === third.issue)!.op, operationFor(60, readRequest(line.body)!))
  assert.deepEqual(load(join(w.lead, 'host.json')).waiting.map((row: { id: number }) => row.id), [2])
})

test('a second pickup follows internal work that started between two tickets, without an action by the lead', async t => {
  const w = setup(t), d = donate(w, 'a', 57), seen: number[] = []
  const end = await w.host([
    () => d.request(),
    async () => { seen.push(d.issue); d.deliver(701); await internal(w, String(second.issue), second.files) },
    // The next pass shows the internal work, so the donor already chooses another ticket.
    () => d.request(),
    () => { seen.push(d.issue); d.deliver(702) },
  ], { bounds: agreed })
  assert.equal(end.reason, 'Every agreed pickup has ended. 2 of 2 agreed drafts are verified.')
  assert.deepEqual([seen, w.claims().map(row => row.issue)], [[first.issue, third.issue], [second.issue, first.issue, third.issue]])
})

test('return lines by other accounts for a live pickup never fill the list', async t => {
  for (const bounds of [agreed, {}]) {
    const w = setup(t), op = operationFor(57, readRequest(w.ask(1, 57, first, at(1)).body)!)
    await w.host([() => {}], { clock, bounds })
    assert.equal(w.claims()[0].op, op)
    // The pickup is public, so anyone can name it.
    const body = formatReturn({ issue: first.issue, op })
    for (let id = 2; id < 602; id++) w.ask(id, 1000 + id, first, { body, ...at(id) })
    w.ask(700, 57, first, { body, ...at(700) })
    await w.resume(Array(9).fill(() => {}), { clock })
    assert.deepEqual(load(join(w.lead, 'host.json')).waiting, [])
    assert(w.log.includes('Return on #10238: checked, without work. Its files stay held.'))
  }
})

test('an older return of the same pickup ends with the newer one, but only if the desk accepts that', async t => {
  for (const accepted of [true, false]) {
    const w = setup(t), d = donate(w, 'a', 57), head = 'c'.repeat(40)
    const end = await w.host([() => d.request(), () => {
      d.deliver(701) // Then the donor names a newer head, which exists only in the first case.
      if (accepted) w.pull(d.pulled.map((pr: any) => ({ ...pr, head: { ...pr.head, sha: head } })))
      w.ask(99_000, 57, first, { body: formatReturn({ issue: first.issue, op: w.claims()[0].op, work: { pr: 701, head } }) })
    }, ...Array(9).fill(() => {})], { bounds: { agreed: { account: 57, tickets: 1 }, minutes: 6 } })
    // The earlier draft was checked, but it is no completed handoff while a newer return has no answer.
    assert.deepEqual(end, accepted ? { person: false, reason: 'Every agreed pickup has ended. 1 of 1 agreed drafts are verified.' }
      : { person: true, reason: 'The time limit is reached. 0 of 1 agreed drafts are verified. The trial is incomplete. Still without a final answer: #10238.' })
    assert.deepEqual(load(join(w.lead, 'host.json')).waiting.map((row: { id: number }) => row.id), accepted ? [] : [99_000])
  }
})

test('lost is a final answer and holds no file', async t => {
  const w = setup(t), ask = w.ask(1, 57), request = readRequest(ask.body)!, op = operationFor(57, request)
  // Someone tried exactly this operation at the desk before, with a generation that was not there yet.
  assert.equal(w.desk().reserve({ action: 'acquire', repoId: w.location.repoId, workKey: String(first.issue), holder: 'github-57', op, scopes: first.files,
    base: w.common.BASE, packetDigest: request.packet, expectedGeneration: '1', ttlMs: 72 * 3_600_000 }), 'lost')
  await internal(w, String(first.issue), first.files).then(free => free())
  await w.host([() => {}, () => {}, () => {}])
  assert.deepEqual(w.log.filter(line => line.startsWith('Request')), ['Request on #10238: lost.'])
  assert.deepEqual([load(join(w.lead, 'host.json')).waiting, w.desk().snapshot().outstanding], [[], []])
})

test('a request for another ticket than the next one waits, holds no file and is named at the end', async t => {
  const w = setup(t)
  w.ask(1, 57, third)
  await w.host([() => {}], { bounds: agreed })
  assert(w.log.includes('Request on #10376: refresh queue.'))
  assert.deepEqual(w.desk().snapshot().outstanding, [])
  assert.deepEqual(load(join(w.lead, 'host.trial.json')).pickups, [])
  assert.match((await w.resume([], { clock: () => Date.now() + 241 * 60_000 })).reason, /Still without a final answer: #10376\.$/)
})

test('work without a ticket stops the run only while a free ticket needs one of its files', async t => {
  const w = setup(t)
  w.ask(1, 57)
  await w.host([() => {}])
  w.ask(2, 58, second)
  await internal(w, 'review-9', ['components/elsewhere/a.ts', ...first.files.map(name => name + '.other')])
  // The held first ticket and unrelated files are no reason to stop.
  await w.host([() => {}])
  assert.deepEqual(w.claims().map(row => row.issue), [second.issue, first.issue])

  w.ask(3, 59, third)
  const before = text(w.remote), count = w.writes(), held = w.desk().snapshot().outstanding.length + 1
  await internal(w, 'review-10', third.files)
  const end = await w.host([() => assert.fail('the run is over')])
  assert.deepEqual(end, { person: true, reason: 'Work without a ticket holds files of #10376. Put a queue hold there.' })
  // Nothing was decided, and the page is unchanged. The reason names no file and no review.
  assert.equal(w.desk().snapshot().outstanding.length, held)
  assert.deepEqual([text(w.remote), w.writes()], [before, count])

  // With a queue hold on that ticket the same trial goes on.
  const { donations } = w.queue()
  w.queue({ donations: { ...donations, [third.issue]: { ...donations[third.issue], holds: ['A review needs these files'] } } })
  assert.deepEqual(await w.resume([() => {}]), { person: false, reason: 'Stopped by a person. The trial is still open.' })

  // What the desk decided before is still published first. A ticket that waits for it is not free, so only the third one stops the run.
  for (const [task, person] of [[second, false], [third, true]] as const) {
    const v = setup(t), rows = v.queue().donations
    rows[second.issue].files = [...first.files, ...second.files]
    v.queue({ donations: rows })
    v.ask(1, 57)
    assert.equal(v.child('after the decision').signal, 'SIGKILL')
    await internal(v, 'review-10', task.files)
    assert.equal((await v.host([() => {}])).person, person)
    assert.deepEqual(v.claims().map(row => row.issue), [first.issue])
  }
})

test('a return that reaches the host after its request was withdrawn or refused ends too', async t => {
  const w = setup(t), ask = w.ask(1, 57), op = operationFor(57, readRequest(ask.body)!)
  let posted = false
  // The donor returns it after this pass has read the comments, but before the desk decides.
  await w.host([() => {}], { hooks: { read(path) {
    if (posted || path !== 'issues/comments/1') return
    posted = true
    w.ask(2, 57, first, { body: formatReturn({ issue: first.issue, op }) })
  } } })
  assert.deepEqual(w.log.filter(line => /^Re(quest|turn)/.test(line)), ['Request on #10238: withdrawn.', 'Return on #10238: no such pickup.'])
  assert.deepEqual([load(join(w.lead, 'host.json')).waiting, w.desk().snapshot().outstanding], [[], []])
})

test('an unchanged pass publishes nothing and leaves the revision alone', async t => {
  const w = setup(t)
  w.ask(1, 57)
  await w.host([() => {}])
  const before = text(w.remote), count = w.writes()
  // The whole text stays the same, and so does its revision.
  await w.host([1, 2, 3].map(() => () => assert.equal(text(w.remote), before)))
  assert.deepEqual([text(w.remote), w.writes()], [before, count])
})

test('a host that dies at any point continues from the desk and decides nothing twice', async t => {
  for (const point of ['after the decision', 'before publishing', 'after publishing']) {
    const w = setup(t)
    w.ask(1, 57)
    assert.equal(w.child(point).signal, 'SIGKILL', point)
    await w.host()
    assert.deepEqual(w.claims().map(({ issue, generation }) => [issue, generation]), [[first.issue, '1']], point)
    // Without its reading position the host asks the desk again and gets the same answer.
    rmSync(join(w.lead, 'host.json'))
    const before = w.claims()
    await w.host()
    assert.deepEqual(w.claims(), before, point)
  }
})

test('an earlier decision is published even while comments cannot be read, and only a confirmed write counts', async t => {
  const w = setup(t)
  w.ask(1, 57)
  assert.equal(w.child('after the decision').signal, 'SIGKILL')
  assert.deepEqual(w.queue().claims, [])
  await w.host([], { github: { ...github(w.remote), publish() {} } })
  assert(w.log.includes('Pass not finished. Publication not confirmed.'))
  assert.deepEqual(load(join(w.lead, 'host.json')).published, [])
  await w.host([], { hooks: { read(path) { if (path.startsWith('issues/comments?')) throw new Refused(502, path) } } })
  assert.equal(w.claims().length, 1)
})

test('a lost publish reply and an update by the lead in between never lose a claim or the update', async t => {
  const w = setup(t)
  let lost = 1, edit = 1
  w.ask(1, 57)
  await w.host([() => {}, () => {}], { hooks: { written() { if (w.claims().length && lost-- > 0) throw new Refused(0, queuePath) } } })
  assert.equal(w.claims().length, 1)
  w.ask(2, 58, second)
  await w.host([() => {}, () => {}], { hooks: { write() { if (w.log.at(-1)!.includes('confirmed') && edit-- > 0) w.queue({ note: 'by the lead' }) } } })
  assert.equal(edit, 0)
  assert.equal(w.claims().length, 2)
  assert.equal(w.queue().note, 'by the lead')
})

test('a page that changes after its check is never overwritten', async t => {
  const foreign = { issue: 99, op: 'e'.repeat(64), generation: '1', expiresAtMs: 1, files: ['components/other/file.ts'], packetDigest: 'f'.repeat(64) }
  const changes: [object, RegExp | undefined][] = [[{ mode: 'planning' }, /not open for pickup/], [{ claims: [foreign] }, /does not know/], [{ note: 'by the lead' }, undefined]]
  for (const [change, stop] of changes) {
    const w = setup(t)
    let changed = ''
    w.ask(1, 57)
    // V1 is the last read of each check. The first one after the decision belongs to its publication.
    const hooks = { read(path: string) {
      if (path !== 'git/ref/heads/v1' || changed || !w.log.some(line => line.includes('confirmed'))) return
      w.queue(change)
      changed = text(w.remote)
    } }
    await w.host([], { hooks })
    assert.notEqual(changed, '')
    assert.equal(text(w.remote), changed)
    assert(w.log.includes('Pass not finished. GitHub refused a call (409).'), w.log.join())
    // The next pass checks the new page from the start. The desk keeps the files in every case.
    const end = await w.resume()
    assert.equal(w.desk().snapshot().outstanding.length, 1)
    if (stop) assert.match(end.reason, stop)
    else assert.deepEqual(w.claims().map(row => row.issue), [first.issue])
    assert.equal(stop ? text(w.remote) : w.queue().note, stop ? changed : 'by the lead')
  }
})

test('comments are data: only an exact, unchanged line from its author counts, and its text goes nowhere', async t => {
  const w = setup(t), line = w.ask(1, 57).body, hostile = '$(touch hacked) `id` ../../x'
  rmSync(join(w.remote, 'lines/1.json'))
  w.ask(2, 57, first, { body: line + '\n' + hostile })
  w.ask(3, 57, first, { body: hostile })
  w.ask(4, 57, first, { user: { id: 57, type: 'Bot' } })
  w.ask(5, 57, first, { updated_at: '2099-01-01T00:00:00Z' })
  w.ask(6, 57, second, { body: line })
  w.ask(9, 57, first, { body: line.replace(/base \w{40}/, 'base ' + 'e'.repeat(40)) })
  await w.host()
  assert.deepEqual(w.claims(), [])
  // Only the exact line on the wrong ticket reaches the desk.
  assert.deepEqual(w.log.filter(text => text.startsWith('Request')), ['Request on #10238: not accepted. Not a pickup request for this ticket.'])
  assert.deepEqual(load(join(w.lead, 'host.json')).waiting.map((row: { id: number }) => row.id), [6])
  assert(!(w.log.join('\n') + readFileSync(join(w.lead, 'host.json'), 'utf8')).includes('touch'))
  // Changed or deleted after the host listed it and before the desk reads it.
  for (const [id, change] of [[7, { body: hostile, updated_at: '2100-01-01T00:00:00Z' }], [8, undefined]] as const) {
    const v = setup(t), row = v.ask(id, 57)
    await v.host([], { hooks: { read(path) {
      if (path !== 'issues/comments/' + id) return
      if (change) writeFileSync(join(v.remote, 'lines', id + '.json'), JSON.stringify({ ...row, ...change }))
      else rmSync(join(v.remote, 'lines', id + '.json'), { force: true })
    } } })
    assert.deepEqual(v.claims(), [])
    assert.match(v.log.find(text => text.startsWith('Request'))!, change ? /not accepted/ : /the comment is gone/)
    await v.host()
    assert.deepEqual(load(join(v.lead, 'host.json')).waiting, [])
  }
})

/** An ordinary comment or a request line, changed at this second of one minute. */
const second60 = (n: number) => '2026-12-31T23:' + String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0') + 'Z'
const at = (n: number) => ({ created_at: second60(n), updated_at: second60(n) })
const clock = () => Date.parse('2027-01-01T00:00:00Z')

test('several pages with an edit in between skip no request, and a lost reply repeats none', async t => {
  const w = setup(t)
  // They are on another ticket, because a request waits while its own ticket has too many later comments to check.
  for (let n = 1; n <= 230; n++) w.ask(n, 57, third, { body: 'Ordinary ' + n, ...at(n) })
  // The one right after the first page, and one on the last page.
  w.ask(101, 58, first, at(101))
  w.ask(229, 59, second, at(229))
  const lists: string[] = []
  let lost = 1
  await w.host([() => {}], { clock, hooks: { read(path) {
    if (!path.startsWith('issues/comments?')) return
    lists.push(path.split('since=')[1])
    // The edit moves an early comment to the end, so every later one moves up by one place.
    if (lists.length === 2) w.ask(50, 57, third, { body: 'Edited', created_at: second60(50), updated_at: second60(240) })
    if (lists.length === 2 && lost-- > 0) throw new Refused(502, path)
  } } })
  assert.deepEqual(w.claims().map(row => row.issue), [second.issue, first.issue])
  assert.deepEqual(w.log.filter(line => line.startsWith('Request')).sort(), ['Request on #10153: confirmed.', 'Request on #10238: confirmed.'])
  // After the lost reply the host goes on from the end of the first page.
  assert.equal(decodeURIComponent(lists[2]), second60(100))
})

test('more comments in one second than one page holds stop the host, and nothing behind them is lost', async t => {
  const w = setup(t)
  w.ask(1, 57, first, at(1))
  for (let n = 2; n <= 121; n++) w.ask(n, 100 + n, second, { body: 'Ordinary', ...at(5) })
  w.ask(120, 58, second, at(5))
  w.ask(300, 59, third, at(9))
  const end = await w.host([() => {}, () => {}], { clock })
  assert.equal(end.person, true)
  assert.match(end.reason, /More than 100 comments changed in the second 2026-12-31T23:00:05Z\. Later comments are not read/)
  // It stops again at the same place, and it never jumps over the unread rest.
  assert.equal((await w.host([], { clock })).reason, end.reason)
  assert(!w.claims().some(row => row.issue === third.issue))
  for (let n = 2; n <= 60; n++) rmSync(join(w.remote, 'lines', n + '.json'))
  assert.equal((await w.host([() => {}], { clock })).person, false)
  assert.deepEqual(w.claims().map(row => row.issue), [second.issue, first.issue, third.issue])
})

test('a comment that was read but not handed on survives a restart, and no text is stored', async t => {
  const w = setup(t), file = join(w.lead, 'host.json')
  await w.host()
  const state = load(file)
  // A full waiting list accepts nothing more. These belong to an older V1 commit and leave it in the same pass.
  const old = Array.from({ length: 500 }, (_, i) => ({ id: 9000 + i, issue: 1, account: 1, kind: 'request', op: 'x', base: 'old', pass: 0, failed: 0 }))
  writeFileSync(file, JSON.stringify({ ...state, waiting: old }))
  w.ask(1, 57)
  w.ask(2, 58, second, { body: 'Private words' })
  await w.host()
  assert.deepEqual([w.claims(), load(file).waiting], [[], []])
  const reads: string[] = []
  await w.host([], { hooks: { read(path) { reads.push(path) } } })
  assert.deepEqual(w.claims().map(row => row.issue), [first.issue])
  assert(reads.includes('issues/comments/1'))
  for (const name of readdirSync(w.lead)) assert(!readFileSync(join(w.lead, name)).includes('Private words'), name)

  // Without host.json the reader starts again. Otherwise a request that waited only there would be gone.
  const v = setup(t)
  v.ask(1, 57)
  v.ask(2, 57, second)
  await v.host()
  assert.deepEqual(load(join(v.lead, 'host.json')).waiting.map((row: { id: number }) => row.id), [2])
  rmSync(join(v.lead, 'host.json'))
  await v.host()
  assert.deepEqual(load(join(v.lead, 'host.json')).waiting.map((row: { id: number }) => row.id), [2])
})

test('a second version in the same second, a deletion and a later edit are settled by a fresh read', async t => {
  const w = setup(t), now = at(1), line = w.ask(1, 57, first, now).body
  w.ask(1, 57, first, { body: 'Draft', ...now })
  await w.host([() => w.ask(1, 57, first, { body: line, ...now })], { clock })
  await w.host([], { clock })
  assert.deepEqual(w.claims().map(row => row.issue), [first.issue])

  const v = setup(t), waiting = () => load(join(v.lead, 'host.json')).waiting.map((row: { id: number }) => row.id)
  v.ask(1, 57, first, at(1))
  v.ask(2, 57, second, at(2))
  v.ask(3, 57, third, at(3))
  await v.host([], { clock })
  assert.deepEqual(waiting(), [2, 3])
  v.ask(2, 57, second, { body: 'Never mind', created_at: second60(2), updated_at: second60(4) })
  // Gone between the list and the fresh read.
  const file = join(v.remote, 'lines/3.json'), row = load(file)
  writeFileSync(file, JSON.stringify({ ...row, body: 'Changed' }))
  await v.host([], { clock, hooks: { read(path) { if (path === 'issues/comments/3') rmSync(file, { force: true }) } } })
  assert.deepEqual(waiting(), [])
  assert(!v.log.some(line => line.includes('gone')))
})

test('a clock that stands still cannot extend a run, and one that moves back decides and hides nothing', async t => {
  const w = setup(t), start = Date.now()
  w.ask(1, 57)
  assert.deepEqual(await w.host(Array(50).fill(() => {}), { clock: () => start, bounds: { minutes: 7 } }), { person: false, reason: 'The time limit is reached.' })
  assert.equal(w.waits.length, 7)
  const before = text(w.remote)
  w.ask(2, 58, second)
  const end = await w.host(Array(20).fill(() => {}), { clock: () => start - 1, bounds: { minutes: 60 } })
  assert.deepEqual(end, { person: true, reason: 'Ten passes failed in a row.' })
  assert(w.log.includes('Pass not finished. Unreliable desk clock'))
  // The live pickup keeps its own name on the page.
  assert.equal(text(w.remote), before)
  await w.host([], { clock: () => start + 1 })
  assert.equal(w.claims().length, 2)

  // Internal work on the same desk saw a later time than this host. The request waits for the clock.
  const v = setup(t)
  v.ask(1, 57)
  await v.host([], { clock: () => start })
  const page = text(v.remote)
  v.ask(2, 58, second)
  openDesk(v.location, () => start + 120_000).snapshot()
  await v.host([() => {}], { clock: () => start + 60_000 })
  assert.equal(text(v.remote), page)
  await v.host([], { clock: () => start + 120_001 })
  assert.deepEqual(v.claims().map(row => row.issue), [second.issue, first.issue])

  // The same between two steps of one pass: before a decision, during one, and before a write.
  for (const [line, left] of [['issues/comments?', 0], ['issues/comments/1', 0], ['Request on #10238: confirmed.', 1]] as const) {
    const u = setup(t)
    let now = start
    u.ask(1, 57)
    await u.host([], { clock: () => now, hooks: { read(path) { if (path.startsWith(line)) now = start - 1 } },
      log: entry => { u.log.push(entry); if (entry === line) now = start - 1 } })
    assert.deepEqual(u.claims(), [], line)
    assert.equal(openDesk(u.location, () => start).snapshot().outstanding.length, left)
    await u.host([() => {}, () => {}], { clock: () => start + 1 })
    assert.deepEqual(u.claims().map(row => row.issue), [first.issue])
  }

  // And right after the comparison, while the host lists its claims. The live pickup keeps its name.
  let left = Infinity
  await v.host([], { clock: () => left-- > 0 ? start + 120_002 : start, hooks: { read(path) { if (path.startsWith('git/ref')) left = 1 } } })
  assert.equal(v.claims().length, 2)
  assert(v.claims().every(row => load(join(v.lead, row.op + '.pickup.json')).op === row.op))
})

test('the page is compared with the desk itself: expired and returned claims stay, a released one goes, another is unknown', async t => {
  const w = setup(t), d = donate(w, 'a', 57), late = Date.now() + 100 * 3_600_000
  await w.host([() => d.request(), () => { d.deliver(701); w.ask(900, 58, second) }, () => {}])
  // One is returned and one has expired. Neither is live, and both still hold their files.
  await w.host([], { clock: () => late })
  const rows = openDesk(w.location, () => late).snapshot().outstanding
  assert.deepEqual(rows.map(row => [row.workKey, row.live]), [[String(first.issue), false], [String(second.issue), false]])
  assert.deepEqual(w.claims().map(row => row.issue), [second.issue, first.issue])

  // The same ticket and generation with another packet belongs to another desk. So does a later generation, or none.
  const claims = w.claims()
  for (const change of [{ packetDigest: 'f'.repeat(64) }, { generation: '2' }, { generation: '' }, { generation: '0' }]) {
    w.queue({ claims: [{ ...claims[0], ...change }, claims[1]] })
    const before = text(w.remote), end = await w.host([], { clock: () => late })
    assert.match(end.reason, /does not know/, JSON.stringify(change))
    assert.equal(text(w.remote), before)
  }
  w.queue({ claims })

  // The lead has freed one. The page still names it, which is no error, and the next write drops it.
  const { op } = rows[0], held = openDesk(w.location, () => late)
  assert(held.reconcile(held.lookup(op)!.assignment, { workerStopped: true, checkoutChecked: true, digest: 'e'.repeat(64) }))
  assert.equal((await w.host([], { clock: () => late })).person, false)
  assert.deepEqual(w.claims().map(row => row.issue), [second.issue])
})

test('the set time ends a run, an unordered list is not believed, and a blocked request keeps waiting', async t => {
  const w = setup(t), start = Date.now(), hub = github(w.remote)
  let now = start
  const end = await w.host(Array(50).fill(() => { now += 600_000 }), { clock: () => now, bounds: { minutes: 30 } })
  assert.deepEqual([end.reason, w.waits.length], ['The time limit is reached.', 3])
  w.ask(1, 57, first, { created_at: '2100-01-01T00:00:02Z', updated_at: '2100-01-01T00:00:02Z' })
  w.ask(2, 58, second, { created_at: '2100-01-01T00:00:01Z', updated_at: '2100-01-01T00:00:01Z' })
  const mixed = (path: string) => { const found = hub.get(path); return path.startsWith('issues/comments?') ? found.reverse() : found }
  await w.host([], { clock: () => now, github: { ...hub, get: mixed } })
  assert(w.log.includes('Pass not finished. Incomplete comment list.'))
  assert.deepEqual(w.claims(), [])

  // Internal work has expired and nobody has checked its checkout. That is no final answer for the donor.
  const v = setup(t), held = openDesk(v.location, () => start).reserve({ action: 'acquire', repoId: v.location.repoId, workKey: '10999', holder: 'maintainer',
    op: 'internal-1', scopes: first.files, base: v.common.BASE, packetDigest: 'd'.repeat(64), expectedGeneration: '0', ttlMs: 1000 })
  assert(typeof held === 'object')
  v.ask(1, 57)
  await v.host([], { clock: () => start + 2000 })
  assert(v.log.includes('Request on #10238: blocked.'))
  openDesk(v.location, () => start + 3000).reconcile(held, { workerStopped: true, checkoutChecked: true, digest: 'e'.repeat(64) })
  await v.host([() => {}, () => {}], { clock: () => start + 4000 })
  assert.deepEqual(v.claims().map(row => row.issue), [first.issue])
})

test('a return after the pickup expired is logged, not counted, and its files stay held', async t => {
  const w = setup(t), d = donate(w, 'a', 57), late = () => Date.now() + 100 * 3_600_000
  await w.host([() => d.request(), () => {}], { bounds: { ...agreed, minutes: 200 * 60 } })
  d.deliver(701)
  const end = await w.resume([() => {}], { clock: late })
  assert.equal(end.reason, 'Stopped by a person. The trial is still open.')
  const [pickup] = load(join(w.lead, 'host.trial.json')).pickups
  assert.deepEqual([pickup.ended, pickup.draft], [true, undefined])
  assert(w.log.includes('Return on #10238: not recorded, because this pickup had expired or ended. Its files stay held.'))
  assert.deepEqual(w.claims().map(row => row.files), [first.files])
  assert.deepEqual(load(join(w.lead, 'host.json')).waiting, [])

  // A clock behind the desk records nothing either. That return is not expired, so it waits and then counts.
  const v = setup(t), e = donate(v, 'a', 57)
  let back = 0
  await v.host([() => e.request(), () => {}])
  e.deliver(701)
  const ready = Date.now() + 1000
  await v.host([() => {}, () => {}, () => {}], { clock: () => ready - back,
    hooks: { read(path) { back = (back || path.startsWith('pulls/701/files')) && !v.log.some(line => line.startsWith('Return')) ? 3_600_000 : 0 } } })
  assert.deepEqual(v.log.filter(line => line.startsWith('Return')), ['Return on #10238: not accepted. Unreliable desk clock', 'Return on #10238: checked, with an open draft. Its files stay held.'])
})

test('a flood from one account or on one ticket leaves others their turn and every pass bounded', async t => {
  const row = (id: number, issue: number, account: number, pass = 0, failed = 0) => ({ id, issue, account, pass, failed })
  const limits = { perPass: 4, perAccount: 2 }, ids = (rows: { id: number }[]) => rows.map(({ id }) => id)
  const flood = Array.from({ length: 300 }, (_, i) => row(i + 1, 7, 57))
  assert.deepEqual(ids(turns([...flood, row(900, 8, 58)], limits)), [1, 900, 2])
  // Many accounts crowd one ticket. Another ticket still gets its turn in the same pass.
  assert.deepEqual(ids(turns([...flood.map(r => ({ ...r, account: r.id })), row(900, 8, 9000)], limits)), [1, 900, 2, 3])
  // The ticket that waited longest is first. A refused request lets the next one on its ticket go ahead.
  assert.deepEqual(ids(turns([row(1, 7, 1, 5), row(2, 8, 2, 4), row(3, 9, 3, 3)], { perPass: 2, perAccount: 2 })), [3, 2])
  assert.deepEqual(ids(turns([row(1, 7, 1, 5, 1), row(2, 7, 2)], limits)), [2, 1])

  const w = setup(t), reads: number[] = []
  for (let id = 1; id <= 250; id++) w.ask(id, 57, second, { body: w.ask(id, 57, second).body.replace(/scope \w{64}/, 'scope ' + 'e'.repeat(64)) })
  w.ask(900, 58)
  let count = 0
  await w.host([() => { reads.push(count); count = 0 }], { hooks: { read() { count++ } } })
  assert.deepEqual(w.claims().map(r => r.issue), [first.issue])
  assert.equal(w.log.filter(line => line.startsWith('Request')).length, 5)
  assert(reads[0] < 80, String(reads))
  // At least a minute between passes, and fewer than 3000 reads in an hour.
  assert(w.waits.every(ms => ms >= 60_000))
  const s = setup(t)
  for (const [id, task] of [[1, first], [2, second], [3, third]] as const) s.ask(id, id + 56, task)
  await s.host([() => {}, () => {}, () => {}], { limits: { reads: 14 } })
  assert(s.log.includes('Read limit of this pass reached. The rest waits for the next one.'))
  assert.equal(s.claims().length, 3)
})

test('a return is recorded only for the exact draft, a wrong number stops nobody, and nothing releases its files', async t => {
  const w = setup(t), d = donate(w, 'a', 57), wrong = { pr: 999, head: 'c'.repeat(40) } // No pull request has this number.
  await w.host([() => d.request(), () => {
    w.ask(3, 57, first, { body: formatReturn({ issue: first.issue, op: w.claims()[0].op, work: wrong }) })
    w.ask(4, 58, second, { body: formatRequest(prepare(second, w.common.BASE, 58, 1, wrong.pr)) })
  }, () => w.ask(5, 58, second), () => d.deliver(701, { files: [{ filename: 'V1.md', status: 'added' }] }), () => {
    assert(w.log.includes('Return on #10238: not accepted. The PR does not change exactly the assigned files.'))
    w.pull(d.pulled.map(pr => ({ ...pr, files: first.files.map(filename => ({ filename, status: 'added' })) })))
  }, () => {}, () => {}])
  assert.match(w.log.findLast(line => line.startsWith('Return'))!, /checked, with an open draft\. Its files stay held/)
  const op = readdirSync(w.lead).find(name => name.endsWith('.return.json'))!.slice(0, 64)
  assert.equal(w.desk().lookup(op)!.status, 'returned')
  assert.deepEqual(w.claims().map(row => row.issue), [second.issue, first.issue])
  for (const line of ['Return on #10238', 'Request on #10153']) assert(w.log.includes(line + ': not accepted. Its pull request does not exist.'))
  assert(!w.log.some(line => line.startsWith('Pass not finished')))
})

test('a second host, another desk, a missing claim, a moved V1 or a paused queue stops the run and keeps the claims', async t => {
  const w = setup(t)
  w.ask(1, 57)
  await w.host([async () => { await assert.rejects(w.resume(), /Another host already uses this folder/)
    assert.throws(() => begin(w.lead, { minutes: 1 }), /Another host already uses this folder/)
  }])
  const claims = w.claims()
  const stops = async (change: () => void, reason: RegExp, undo: () => void) => {
    change()
    const before = w.claims(), end = await w.host()
    assert.equal(end.person, true)
    assert.match(end.reason, reason)
    assert.deepEqual(w.claims(), before)
    undo()
  }
  const restore = () => { w.queue({ claims, mode: 'pickup' }) }
  await stops(() => w.queue({ claims: [...claims, { ...claims[0], issue: 99, op: 'e'.repeat(64), packetDigest: 'f'.repeat(64) }] }), /does not know/, restore)
  await stops(() => w.queue({ claims: [] }), /missing from the queue/, restore)
  await stops(() => w.queue({ mode: 'planning' }), /not open for pickup/, restore)
  await stops(() => writeFileSync(join(w.remote, 'base'), 'f'.repeat(40)), /V1 moved/, () => writeFileSync(join(w.remote, 'base'), w.common.BASE))
  // An empty desk in place of the real one.
  const kept = readFileSync(join(w.lead, 'location.json'))
  await stops(() => writeFileSync(join(w.lead, 'location.json'), JSON.stringify(createDesk(join(w.home, 'other.sqlite'), '1241902373'))),
    /does not know/, () => writeFileSync(join(w.lead, 'location.json'), kept))
  assert.equal((await w.host()).person, false)
  // A file in another format is never rewritten.
  writeFileSync(join(w.remote, 'queue.json'), JSON.stringify(w.queue()))
  const other = text(w.remote)
  assert.match((await w.host()).reason, /another format/)
  assert.equal(text(w.remote), other)
})

test('a failing GitHub makes the host wait longer and then call a person', async t => {
  const w = setup(t)
  const end = await w.host(Array(20).fill(() => {}), { bounds: { minutes: 1440 }, hooks: { read(path) { if (path.startsWith('git/ref')) throw new Refused(503, path) } } })
  assert.deepEqual(end, { person: true, reason: 'Ten passes failed in a row.' })
  assert.deepEqual(w.waits.map(ms => ms / 60_000), [2, 4, 8, 15, 15, 15, 15, 15, 15])
  // A refused request is tried again after 2, 4 and 8 passes, not in each one.
  const r = setup(t)
  r.ask(1, 57)
  r.queue({ holds: [String(first.issue)] })
  await r.host(Array(15).fill(() => {}))
  assert.equal(r.log.filter(line => line.startsWith('Request')).length, 4)
  // Something else that is missing is no mistake of this line, so it fails the pass.
  const s = setup(t), hooks = { read(path: string) { if (path === 'issues/' + first.issue) throw new Refused(404, path) } }
  s.ask(1, 57)
  await s.host([], { hooks })
  assert(s.log.includes('Pass not finished. GitHub refused a call (404).'))
  let now = Date.now()
  const limit = await w.host([], { bounds: { minutes: 3 }, clock: () => now, stopping: () => false, sleep: async ms => { now += ms } })
  assert.deepEqual(limit, { person: false, reason: 'The time limit is reached.' })
})

const unverified = (w: World) => w.log.filter(line => line.startsWith('Confirmed pickup without a verified publication: '))
const unverifiedLine = (issue: number) => `Confirmed pickup without a verified publication: #${issue}. Compare the desk with the page, which may already show it.`

test('a run that ends names a confirmed pickup whose page it never read back, and only that', async t => {
  const down = () => { throw new Refused(503, queuePath) }
  for (const [minutes, reason, person] of [[3, 'The time limit is reached.', false], [1440, 'Ten passes failed in a row.', true]] as const)
    for (const fault of ['refused', 'lost reply', 'verified', 'no request', 'retry']) {
      const w = setup(t), note = fault + ', ' + reason
      let off = fault === 'no request', tries = 0
      if (!off) w.ask(1, 57)
      const end = await w.host(Array(20).fill(() => { off ||= ['verified', 'retry'].includes(fault) && !!w.claims().length }), { bounds: { minutes }, hooks: {
        read() { if (off) down() }, write() { if (fault === 'refused' || (fault === 'retry' && !tries++)) down() },
        written() { if (fault === 'lost reply') { off = true; down() } } } })
      assert.deepEqual(end, { person, reason }, note)
      // The page can already be right after a lost reply. Both cases get the same words, and neither says that the write failed.
      assert.deepEqual(unverified(w), ['refused', 'lost reply'].includes(fault) ? [unverifiedLine(first.issue)] : [], note)
      assert.deepEqual([w.claims().length, w.desk().snapshot().outstanding.length], [Number(!['refused', 'no request'].includes(fault)), Number(fault !== 'no request')], note)
    }
})

test('a verified page proves nothing for another ticket or a later pickup of the same one, and a broken desk hides no reason', async t => {
  const w = setup(t), refuse = { write() { if (w.desk().snapshot().outstanding.length > 2) throw new Refused(409, queuePath) } }
  w.ask(1, 57)
  await w.host([async () => { await internal(w, '10999', third.files); w.ask(2, 58, second) }, () => {}], { bounds: { minutes: 9 }, hooks: refuse })
  // The run only stopped. Its time passes meanwhile, so the next start ends it without any call, and a further one repeats the reason alone.
  const late = { clock: () => Date.now() + 3_600_000, github: { get: () => assert.fail('a read'), publish: () => assert.fail('a write') } }
  assert.deepEqual(unverified(w), [])
  for (let i = 0; i < 2; i++) assert.deepEqual(await w.resume([], late), { person: false, reason: 'The time limit is reached.' })
  assert.deepEqual(unverified(w), [unverifiedLine(second.issue)])
  // A wrong clock at the end is not kept. Otherwise nobody could use this desk until then.
  assert.equal(w.desk().snapshot().outstanding.length, 3)
  // The lead frees the first pickup in the middle of a pass, and the same pass confirms the next one. The last verified page names only the first.
  const v = setup(t)
  v.ask(1, 57)
  await v.host([() => {}, () => {}, () => {}], { bounds: { minutes: 3 }, hooks: { write() { if (v.claims().length) throw new Refused(409, queuePath) }, read(path) {
    const held = v.desk(), row = path.startsWith('issues/comments?') && v.claims()[0] && held.lookup(v.claims()[0].op)
    if (!row || row.status !== 'acknowledged') return
    assert(held.reconcile(row.assignment, { workerStopped: true, checkoutChecked: true, digest: 'e'.repeat(64) }))
    v.ask(2, 57)
  } } })
  assert.deepEqual([v.claims().map(row => row.generation), v.desk().snapshot().generation(String(first.issue)), unverified(v)], [['1'], '2', [unverifiedLine(first.issue)]])

  // The desk is gone, or the lead has already freed the files. Then there is nothing to name.
  for (const gone of [true, false]) {
    const u = setup(t), { body } = u.ask(1, 57), free = () => u.desk().reconcile(u.desk().lookup(operationFor(57, readRequest(body)!))!.assignment,
      { workerStopped: true, checkoutChecked: true, digest: 'e'.repeat(64) })
    const end = await u.host([() => gone ? rmSync(u.location.file) : assert(free()), () => {}, () => {}], { bounds: { minutes: 3 }, hooks: { write() { throw new Refused(409, queuePath) } } })
    assert.deepEqual([end, unverified(u)], [{ person: false, reason: 'The time limit is reached.' }, []])
  }
})

test('a returned pickup still counts, a reservation alone does not, another packet proves nothing, and every other stop stays silent', async t => {
  const refuse = { write() { throw new Refused(409, queuePath) } }, late = { clock: () => Date.now() + 3_600_000 }
  const held = async () => {
    const w = setup(t)
    w.ask(1, 57)
    await w.host([], { bounds: { minutes: 9 }, hooks: refuse })
    const [row] = w.desk().snapshot().outstanding
    assert.deepEqual([row.status, w.claims().length, unverified(w).length], ['acknowledged', 0, 0])
    return { ...w, row, verified: (packet: string) => writeFileSync(join(w.lead, 'host.json'),
      JSON.stringify({ ...load(join(w.lead, 'host.json')), published: [[first.issue, row.generation, packet]] })) }
  }
  const cases: [string, (w: Awaited<ReturnType<typeof held>>) => void, number][] = [
    // The lead recorded the return by hand. Its files are still held, and nobody saw the claim on the page.
    ['returned', w => assert(w.desk().returnEvidence(w.desk().lookup(w.row.op)!.assignment, 'e'.repeat(64))), 1],
    ['the same packet', w => w.verified(w.row.packetDigest), 0],
    // One desk never gives a generation to two packets. The saved page of another desk could.
    ['another packet', w => w.verified('f'.repeat(64)), 1],
  ]
  for (const [name, change, lines] of cases) {
    const w = await held()
    change(w)
    assert.deepEqual(await w.resume([], late), { person: false, reason: 'The time limit is reached.' }, name)
    assert.deepEqual(unverified(w), Array(lines).fill(unverifiedLine(first.issue)), name)
  }

  // The host died after the reservation and before the desk confirmed it. The trial names this pickup, but the donor never had it.
  const r = setup(t)
  r.ask(1, 57)
  assert.equal(r.child('inside the decision', { minutes: 9 }).signal, 'SIGKILL')
  assert.deepEqual(await r.resume([], late), { person: false, reason: 'The time limit is reached. Still without a final answer: #' + first.issue + '.' })
  assert.deepEqual([load(join(r.lead, 'host.trial.json')).pickups.length, r.desk().snapshot().outstanding.map(row => row.status), unverified(r)], [1, ['reserved'], []])

  for (const [reason, change] of [[/^Stopped by a person/, () => {}], [/not open for pickup/, w => w.queue({ mode: 'planning' })],
    [/^V1 moved/, w => writeFileSync(join(w.remote, 'base'), 'f'.repeat(40))]] as [RegExp, (w: World) => void][]) {
    const w = await held()
    change(w)
    assert.match((await w.resume([], { hooks: refuse })).reason, reason)
    assert.deepEqual(unverified(w), [], String(reason))
  }
})

test('the host can write one file on one branch and nothing else', () => {
  const calls: { args: string[], input?: string }[] = []
  const hub = connect((args, input) => { calls.push({ args, input }); return '{}' })
  hub.get('issues/1 --method DELETE')
  const extra = ['v1', 'contents/V1.md', { branch: 'v1' }]
  ;(hub.publish as (...values: unknown[]) => void)('bmV3', 'a'.repeat(40), ...extra)
  assert.deepEqual(Object.keys(hub), ['get', 'publish'])
  const start = ['api', '--hostname', 'github.com', '--method']
  assert.deepEqual(calls[0], { args: [...start, 'GET', 'repos/aiur-team/aiur/issues/1 --method DELETE'], input: undefined })
  assert.deepEqual(calls[1].args, [...start, 'PUT', 'repos/aiur-team/aiur/' + queuePath, '--input', '-'])
  assert.deepEqual(JSON.parse(calls[1].input!), { message: 'docs: update Donate claims from the desk [skip netlify]',
    branch: 'handoff/v1-lead', sha: 'a'.repeat(40), content: 'bmV3' })
  const failing = connect(() => { throw Object.assign(Error('secret'), { stderr: 'gh: Not Found (HTTP 404)' }) })
  assert.throws(() => failing.get('issues/2'), { status: 404, path: 'issues/2', message: 'GitHub refused a call (404).' })
})
