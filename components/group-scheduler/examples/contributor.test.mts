// One queue page, one Work Claims desk and one lock. An internal worker uses the whole prepareTeam, a contributor the
// real Donate commands in their own processes. Simulated: GitHub, people and time. Fixed for the internal caller: each ticket is open
// and clear, its original is delivered, one worker with capacity, the live recheck, the packet text, checkout, branch and worker checks.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, constants, cpSync, mkdtempSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { openLead } from '../../donate/desk.mts'
// @ts-expect-error The simulated GitHub of Donate is plain JavaScript.
import { first, given, hour, second, setup, third } from '../../donate/test-services.mjs'
import { formatReturn, operationFor, readRequest } from '../../donate/pickup.ts'
import { type Assignment, type Location, openDesk } from '../../work-claims/examples/desk.mts'
import type { Batch } from './maintainers.mts'
import type { QueuePage } from './queue.mts'
import { type Host, type Step, prepareTeam } from './team.mts'

type Task = { issue: number, files: string[] }
type Draft = { number: number, issue: number, head: string, files: string[] }
/** The published page, as both callers read it. */
type Page = QueuePage & { donations: Record<string, { files: string[] }> }
type World = { home: string, lead: string, page: Page, location: Location, stops: (() => unknown)[] } & Record<string, any>

const fixture = import.meta.resolve('../../donate/test-services.mjs')
const head = 'd'.repeat(40), evidence = 'e'.repeat(64)
/** Both follow-ups come from this delivered original. That alone never puts one behind the other. */
const original = 9172

type Inside = {
  op?: string, clock?: () => number, drafts?: Draft[]
  /** Leave out what the lead must list: the files of every open PR. */
  forget?: boolean
  reverse?: boolean
  /** Runs after the plan and before the lock. */
  before?: () => unknown
  /** Runs after the page was read, still inside the decision. */
  during?: () => unknown
  /** The control without the shared lock. */
  unlocked?: boolean
  /** The reservation is saved, but its answer never arrives. */
  lost?: boolean
  /** Tickets that this worker may take. */
  only?: number[]
}

/** The internal caller. Every fact comes from the same page, desk and drafts that the contributor's commands read. */
async function inside(w: Pick<World, 'home' | 'lead' | 'location'>, { op = 'internal', clock = Date.now, drafts = [], forget, reverse, before, during, unlocked, lost, only }: Inside = {}) {
  const desk = openDesk(w.location, clock), at = clock()
  const lead = openLead(w.lead, { clock, get() { throw Error('no GitHub here') }, head() { throw Error('no Git here') } })
  const page = (): Page => ({ ...JSON.parse(readFileSync(join(w.home, 'remote/queue.json'), 'utf8')), claims: lead.claims() })
  const queue = page(), { base } = queue, window = { observedMs: at, validUntilMs: at + hour }
  const rows = queue.order.map(Number).map(number => ({ number, files: queue.donations[number].files, pull: drafts.find(row => row.issue === number) }))
  if (reverse) rows.reverse()
  const batch: Batch = {
    revision: base, ...window, newWork: 1, checked: [original], queue, claimed: [...lead.unlisted(), ...forget ? [] : drafts.flatMap(row => row.files)],
    offers: [{ gateway: 'local', optionId: 'one', budget: 'one', sampleId: 'now', slots: 1, ...window, capabilities: ['code'],
      binding: { service: 'peer', tenantRef: 'team', projectRef: 'aiur', connectionRevision: base } }],
    jobs: rows.map(({ number, files }) => ({ number, original, id: 'i' + number, updated: 'r1', operation: 'code', needs: [], scopes: files,
      workers: !only || only.includes(number) ? ['one'] : [] })),
    issues: rows.map(({ number, pull }) => ({ number, id: 'i' + number, updated: 'r1', open: true, clear: true,
      pull: pull ? { number: pull.number, head: pull.head, action: null, writer: 'other' } : null })),
  }
  const { generation } = desk.snapshot()
  const steps = new Map<number, Step>(rows.map(({ number }) => [number, { op: op + '-' + number, expectedGeneration: generation(String(number)), ttlMs: hour,
    branch: 'aiur/' + number + '-x', scope: 'One change', stop: 'Stop', check: 'Run', languages: ['typescript'] }]))
  const host: Host = {
    desk: lost ? { ...desk, reserve(task) { desk.reserve(task); throw Error('lost answer') } } : desk,
    repoId: w.location.repoId, now: clock, current: () => true,
    async queue() { const now = page(); await during?.(); return now },
    async exclusive(decide) { await before?.(); return unlocked ? decide() : lead.exclusive(decide) },
    instructions(input) { const text = JSON.stringify(input); return text + '\n\nPacket · sha256 ' + createHash('sha256').update(text).digest('hex') },
    workspace: async (job, _, branch) => ({ base: job.base, path: '/fixture/' + job.number, branch, ready: true }),
    publish: async () => true, verify: async () => true,
  }
  const { ready, held } = await prepareTeam(batch, [{ original, needs: [] }], steps, host)
  return { got: ready[0]?.input.followUp, assignment: ready[0]?.assignment, why: Object.fromEntries(held.map(row => [row.number, row.reason])) }
}

// This file again as the second process. It says where it is and goes on when the parent closes its input.
if (process.argv[2] === '--inside') {
  const { w, point, only, unlocked } = JSON.parse(process.argv[3])
  const pause = async () => { console.log(point); for await (const _ of process.stdin); }
  console.log(JSON.stringify(await inside(w, { only, unlocked, [point]: pause })))
  process.exit()
}

function world(t: TestContext, tasks?: Task[]): World {
  const stops: World['stops'] = []
  // Stop the processes before their folder is removed. If that removal fails, no later cleanup runs.
  t.after(async () => { for (const stop of stops) await stop() })
  return Object.assign(setup(t, tasks), { stops })
}
/** What an internal worker would get now. The whole preparation runs on a copy of the desk. */
async function choice(w: World, more: Inside = {}) {
  const lead = mkdtempSync(join(w.home, 'copy-')), location = { ...w.location, file: join(lead, 'desk.sqlite') }
  cpSync(w.lead, lead, { recursive: true })
  cpSync(w.location.file, location.file)
  writeFileSync(join(lead, 'location.json'), JSON.stringify(location))
  const { got } = await inside({ home: w.home, lead, location }, { op: 'copy', ...more })
  return got
}
let donors = 100
/** What a new contributor's `next` names on the published page. */
function offered(w: World, env: object = {}) {
  const donor = w.checkout('next-' + ++donors, first.issue, donors)
  Object.assign(donor.env, env)
  const { text } = donor.run('next')
  return Number(/^Candidate #(\d+),/m.exec(text)?.[1]) || text
}
/** Both entry points name this ticket, whatever the order of the internal facts. */
async function agree(w: World, task: Task, { env = {}, ...more }: Inside & { env?: object } = {}) {
  assert.deepEqual([offered(w, env), await choice(w, more), await choice(w, { ...more, reverse: true })], Array(3).fill(task.issue))
}
/** Post the real request of a new contributor and return its comment number. */
function ask(w: World, task: Task) {
  const donor = w.checkout('ask-' + ++donors, task.issue, donors), { ok, text } = donor.run('request', task.issue, '--post')
  assert(ok, text)
  return w.requests(task.issue).at(-1) as number
}
/** The tickets that the desk holds. Two writers of one ticket or file fail here. */
function writers(w: World) {
  const { outstanding } = openDesk(w.location).snapshot(), files = outstanding.flatMap(row => row.scopes)
  assert.equal(new Set(files).size, files.length)
  return outstanding.map(row => Number(row.workKey)).sort()
}
function end(w: World, row: Assignment) {
  const desk = openDesk(w.location)
  assert(desk.returnEvidence(row, evidence) && desk.release(row, evidence))
}
const take = (w: World, id: number, env: object = {}) => w.deskAt(env, 'take', id).value
const both = [first.issue, second.issue].sort()
const pair = { conflicts: [[String(first.issue), String(second.issue)]] }

test('two follow-ups of one original go to an internal worker and a contributor, in queue order', async t => {
  const w = world(t)
  await agree(w, first)
  const id = ask(w, first), won = await inside(w)
  assert.equal(won.got, first.issue)
  // The page does not show this reservation yet, so the contributor is still offered it. The desk refuses.
  assert.equal(offered(w), first.issue)
  assert.equal(take(w, id).result, 'blocked')
  w.publish()
  await agree(w, second)
  assert.equal(take(w, ask(w, second)).result, 'confirmed')
  // The other way round: the internal caller reads the desk, not the published copy.
  assert.equal(await choice(w), third.issue)
  w.publish()
  await agree(w, third)
  assert.deepEqual(writers(w), both)
  // After the release, the open request wins the next generation.
  openDesk(w.location).acknowledge(won.assignment!)
  end(w, won.assignment!)
  const again = take(w, id)
  assert.deepEqual([again.result, again.generation], ['confirmed', '2'])
})

test('work without a ticket, such as a review, holds its files for both', async t => {
  const w = world(t), id = ask(w, first), desk = openDesk(w.location)
  w.front(second)
  const other = ask(w, second)
  w.front(first)
  const row = desk.reserve({ repoId: w.location.repoId, workKey: 'review-9', holder: 'reader', action: 'acquire', op: 'review-9', scopes: first.files,
    base: head, packetDigest: evidence, expectedGeneration: '0', ttlMs: hour })
  assert(typeof row !== 'string' && desk.acknowledge(row))
  // The page has no place for this work. The lead's command names its files, and the lead has to put a hold on the ticket.
  // Until then contributors are sent there in vain.
  assert.match(w.deskText('claims'), new RegExp('Work without a ticket holds these files.*' + first.files[0] + '\\n\\[\\]'))
  assert.deepEqual([offered(w), await choice(w)], [first.issue, second.issue])
  assert.equal(take(w, id).result, 'blocked')
  // The lead's own decision knows those files, so a request for the next ticket goes through.
  assert.equal(take(w, other).result, 'confirmed')
  // The hold counts by itself, also once the review has ended.
  w.set({ holds: [String(first.issue)] })
  end(w, row)
  w.publish()
  await agree(w, third)
})

test('a pair, a shared file and an open pull request hold the same tickets for both', async t => {
  const paired = world(t)
  paired.set(pair)
  assert.equal((await inside(paired)).got, first.issue)
  paired.publish()
  await agree(paired, third)

  const shared = world(t, [first, { ...second, files: [...second.files, ...first.files] }, third])
  assert.equal(take(shared, ask(shared, first)).result, 'confirmed')
  shared.publish()
  await agree(shared, third)

  // The pull request belongs to no queued ticket. Only its files connect it with the first one.
  const w = world(t), drafts = [{ number: 701, issue: 99, head, files: first.files }], env = { PULLS: JSON.stringify(drafts) }
  const id = ask(w, first)
  await agree(w, second, { drafts, env })
  assert.match(w.deskAt(env, 'take', id).text, /overlapping V1 pull requests/)
  // The control: a lead that forgets those files sends its worker into the same file.
  assert.equal(await choice(w, { drafts, forget: true }), first.issue)
  assert.deepEqual(writers(w), [])

  // A pull request on one ticket of a pair holds the other, whether or not the desk still knows it.
  const open = world(t), draft = [{ number: 702, issue: second.issue, head, files: second.files }]
  open.set(pair)
  await agree(open, third, { drafts: draft, env: { PULLS: JSON.stringify(draft) } })
})

test('a rank that changes during the decision reserves nothing for either', async t => {
  const w = world(t), id = ask(w, first), order = [second, first, third].map(task => String(task.issue))
  w.write(join(w.home, 'remote/later.json'), JSON.stringify({ ...w.page, order }))
  assert.equal(take(w, id, { SWAP: 'later.json' }).result, 'refresh queue')
  const late = await inside(w, { before: () => w.set({ order }) })
  assert.deepEqual([late.got, late.why[first.issue]], [undefined, 'refresh queue'])
  assert.deepEqual(writers(w), [])
  await agree(w, second)
  // The new order is complete now. It still sends the old request back, and leaves it usable.
  assert.equal(take(w, id).result, 'refresh queue')
  w.front(first)
  assert.equal(take(w, id).result, 'confirmed')
})

test('an expired writer keeps the files for both until somebody checked that it stopped', async t => {
  for (const owner of ['internal', 'contributor']) {
    const w = world(t), id = ask(w, first), desk = openDesk(w.location)
    const row = owner === 'internal' ? (await inside(w)).assignment! : desk.lookup(take(w, id).op)!.assignment
    const shift = 80 * hour, env = { SHIFT: String(shift) }, clock = () => Date.now() + shift
    w.publish(env)
    await agree(w, second, { env, clock })
    assert.equal(openDesk(w.location, clock).lookup(row.op)!.live, false)
    assert(openDesk(w.location, clock).reconcile(row, { workerStopped: true, checkoutChecked: true, digest: evidence }))
    w.publish(env)
    await agree(w, first, { env, clock })
  }
})

test('a return just before or after the confirmation leaves one writer', async t => {
  for (const [LATE, result] of [['before', 'withdrawn'], ['after', 'confirmed']]) {
    const w = world(t), id = ask(w, first), request = w.comments().find((row: { id: number }) => row.id === id)
    const op = operationFor(request.user.id, readRequest(request.body)!)
    w.write(join(w.home, 'remote/late.json'), JSON.stringify({ ...request, id: 90001, body: formatReturn({ issue: first.issue, op }) }))
    assert.equal(take(w, id, { LATE }).result, result)
    w.publish()
    await agree(w, LATE === 'before' ? first : second)
    if (LATE === 'after') {
      assert.equal(w.desk('handback', given(w)).value.recorded, true)
      w.publish()
      await agree(w, second)
      assert.equal(w.desk('release', op, '--stopped', '--checked').value.released, true)
    }
    const next = await inside(w)
    assert.deepEqual([next.got, next.assignment!.generation], [first.issue, LATE === 'before' ? '1' : '2'])
    assert.equal(take(w, id).result, LATE === 'before' ? 'withdrawn' : 'ended')
    assert.deepEqual(writers(w), [first.issue])
  }
})

test('a lost answer keeps its reservation, and the next caller goes on', async t => {
  const w = world(t), id = ask(w, first), lost = await inside(w, { lost: true })
  assert.deepEqual([lost.got, lost.why[first.issue]], [undefined, 'reconcile reservation'])
  assert.equal(openDesk(w.location).lookup('internal-' + first.issue)!.status, 'reserved')
  assert.equal(take(w, id).result, 'blocked')
  w.publish()
  await agree(w, second)

  // The lead's command dies after it saved the request. Repeating it gives one decision, also when that answer is lost.
  const v = world(t), again = ask(v, first), op = operationFor(v.comments()[0].user.id, readRequest(v.comments()[0].body)!)
  assert(!v.deskAt({ DIE: op + '.pickup.json' }, 'take', again).ok)
  assert.deepEqual(writers(v), [])
  const decided = take(v, again)
  assert.equal(decided.result, 'confirmed')
  assert.deepEqual(take(v, again), decided)
  assert.equal((await inside(v)).got, second.issue)
  assert.deepEqual(writers(v), both)
})

/** Wait for one event of a child. No test can wait longer than this. */
function within<T>(event: Promise<T>, what: string, ms = 20_000) {
  let timer: NodeJS.Timeout
  return Promise.race([event, new Promise<never>((_, fail) => { timer = setTimeout(() => fail(Error('No ' + what)), ms) })]).finally(() => clearTimeout(timer))
}
/** The contributor's decision in its own process. At the deadline, and when the test ends, the process is stopped too, so it cannot keep the lock. */
function contributor(w: World, env: object, id: number) {
  const child = spawn(process.execPath, ['--import', fixture, join(w.seed, 'components/donate/desk.mts'), 'take', w.lead, String(id)], { cwd: w.seed, env: { ...w.common, ...env } })
  let text = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', part => { text += part })
  child.on('error', error => { text += error })
  const closed = new Promise<{ text: string, value?: { result: string }, signal: string | null }>(done => child.on('close', (code, signal) => {
    // Always answer. An error here would leave everybody waiting, also the cleanup.
    try { done({ text, signal, ...code === 0 && { value: JSON.parse(text) } }) } catch { done({ text, signal }) }
  }))
  const stop = () => {
    child.kill('SIGKILL')
    // A process that it started can still hold these open.
    for (const stream of [child.stdout, child.stderr]) stream.destroy()
    return closed
  }
  w.stops.push(stop)
  return { closed, result: (ms?: number) => within(closed, 'contributor result', ms).catch(async error => { await stop(); throw error }) }
}
/** The command gives no answer now. A slow start looks the same, so this can miss a fault but never invents one. */
async function waits(command: Promise<unknown>) {
  assert.equal(await Promise.race([command, new Promise(wait => setTimeout(wait, 1500, 'waits'))]), 'waits')
}
/** Start the internal caller in its own process and wait until it has reached this point. */
async function rival(w: World, options: { point: 'before' | 'during', only?: number[], unlocked?: boolean }) {
  const { home, lead, location } = w
  const child = spawn(process.execPath, [import.meta.filename, '--inside', JSON.stringify({ w: { home, lead, location }, ...options })], { stdio: ['pipe', 'pipe', 'inherit'] })
  w.stops.push(() => { child.kill('SIGKILL'); return closed.catch(() => {}) })
  let text = ''
  const reached = new Promise<void>(done => child.stdout.on('data', part => { text += part; if (text.includes('\n')) done() }))
  const closed = new Promise<Awaited<ReturnType<typeof inside>>>((done, fail) => child.on('close', () => {
    try { done(JSON.parse(text.trim().split('\n')[1])) } catch { fail(Error('The internal process said: ' + text)) }
  }))
  await within(Promise.race([reached, closed]), options.point)
  return { finish() { child.stdin.end(); return within(closed, 'internal result') } }
}
/** Stop a contributor's decision at its last look at the page, while it holds the lock. */
async function gate(t: TestContext, w: World) {
  const name = join(w.home, 'remote/gate')
  execFileSync('mkfifo', [name])
  return { env: { SWAP: 'gate' }, async open() {
    // A pipe can be opened for writing only once the other process reads it.
    for (const end = Date.now() + 20_000; Date.now() < end; await new Promise(wait => setTimeout(wait, 20))) {
      try {
        const pipe = openSync(name, constants.O_WRONLY | constants.O_NONBLOCK)
        let open = true
        const close = () => { if (open) closeSync(pipe); open = false }
        // After a failure the other process reads an empty page and ends.
        t.after(close)
        return () => { writeFileSync(pipe, JSON.stringify(w.page)); close() }
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENXIO') throw error }
    }
    throw Error('The contributor never reached the gate')
  } }
}

test('two processes that want the same ticket get one writer', { timeout: 90_000 }, async t => {
  // The contributor is inside its decision when the internal caller, with its plan ready, asks for the lock.
  const w = world(t), id = ask(w, first), stop = await gate(t, w), donor = contributor(w, stop.env, id)
  const release = await stop.open(), team = await rival(w, { point: 'before' }), ended = team.finish()
  // An earlier assertion can fail first. Then nobody reads this result.
  ended.catch(() => {})
  assert.deepEqual(writers(w), [])
  release()
  assert.equal((await donor.result()).value?.result, 'confirmed')
  const { got, why } = await ended
  assert.deepEqual([got, why[first.issue]], [undefined, 'refresh queue'])
  assert.deepEqual(writers(w), [first.issue])

  // The internal caller is inside its decision when the contributor's command starts.
  const v = world(t), late = ask(v, first), holder = await rival(v, { point: 'during' }), waiting = contributor(v, {}, late)
  await waits(waiting.closed)
  assert.equal((await holder.finish()).got, first.issue)
  assert.equal((await waiting.result()).value?.result, 'blocked')
  assert.deepEqual(writers(v), [first.issue])
})

test('a contributor that hangs inside its decision is stopped, and the next decision goes on', { timeout: 90_000 }, async t => {
  const w = world(t), id = ask(w, first), stop = await gate(t, w), stuck = contributor(w, stop.env, id)
  // It holds the lock now, and its last look at the page never ends.
  await stop.open()
  await assert.rejects(stuck.result(200), /No contributor result/)
  assert.equal((await stuck.closed).signal, 'SIGKILL')
  assert.deepEqual(writers(w), [])
  assert.equal(take(w, id).result, 'confirmed')
})

test('without the shared lock, two processes start both tickets of a pair', { timeout: 90_000 }, async t => {
  // This worker may only take the second ticket, so the desk alone sees no conflict.
  const only = [second.issue]
  for (const unlocked of [false, true]) {
    const w = world(t)
    w.set(pair)
    const id = ask(w, first), team = await rival(w, { point: 'during', only, unlocked }), donor = contributor(w, {}, id)
    // Without the lock the contributor decides at once. With it, the command answers only after the internal decision.
    if (unlocked) assert.equal((await donor.result()).value?.result, 'confirmed')
    else await waits(donor.closed)
    assert.equal((await team.finish()).got, second.issue)
    if (!unlocked) assert.match((await donor.result()).text, /Must follow #/)
    assert.deepEqual(writers(w), unlocked ? both : only)
  }
})
