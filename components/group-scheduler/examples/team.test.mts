import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test, { type TestContext } from 'node:test'
import { createDesk, openDesk } from '../../work-claims/examples/desk.mts'
import { continueWork, workDigest, type Continuation, type Observed } from './continuation.mts'
import { packetDigest, prepareTeam, recheckConfirmed, type Agreement, type ConfirmedHost, type Host, type Step } from './team.mts'
import { type Batch } from './maintainers.mts'
import type { QueuePage } from './queue.mts'
import { createHash } from 'node:crypto'

const base = 'c'.repeat(40)
const catalog = [{ original: 9157, needs: [9156] }]
const queued = (base: string, order: number[]): QueuePage => ({
  queue: 'aiur/v1', project: 'aiur', base: base, revision: 'q1', order: order.map(String), holds: [], dependencies: {}, conflicts: [],
  priorities: Object.fromEntries(order.map(n => [n, 1])), claims: [],
})
const packet = (text: string) => text + '\n\nPacket · sha256 ' + createHash('sha256').update(text).digest('hex')

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'aiur-team-'))
  t.after(() => rmSync(home, { force: true, recursive: true }))
  let now = 10
  const location = createDesk(join(home, 'owner.sqlite'), 'repo')
  const clock = () => now
  const trace: string[] = []
  const steps = new Map<number, Step>()
  const batch: Batch = {
    revision: base, observedMs: 1, validUntilMs: 1000, newWork: 2, checked: [9156, 9157],
    offers: [], claimed: [], jobs: [], issues: [], queue: queued(base, [11, 12]),
  }
  for (const n of [11, 12]) {
    const worker = 'worker-' + n
    const key = { number: n, id: 'ticket-' + n, updated: 'r1' }
    batch.issues.push({ ...key, open: true, clear: true, pull: null })
    batch.jobs.push({ ...key, operation: 'code', workers: [worker], original: 9157, needs: [], scopes: ['src/' + n + '.ts'] })
    batch.offers.push({
      gateway: 'local', optionId: worker, budget: worker, sampleId: 'fresh', slots: 1,
      binding: { service: 'peer', tenantRef: 'approved', projectRef: 'repo', connectionRevision: base },
      observedMs: 1, validUntilMs: 1000, capabilities: ['code'],
    })
    steps.set(n, {
      op: 'op-' + n, expectedGeneration: '0', ttlMs: 200, branch: 'aiur/' + n,
      scope: 'Implement approved behavior', stop: 'Stop on drift', check: 'Prove one replay', languages: ['typescript'],
    })
  }
  const host: Host = {
    desk: openDesk(location, clock), repoId: 'repo', now: clock, current: () => true,
    queue: async () => batch.queue!, exclusive: decide => decide(),
    instructions(input) {
      trace.push('brief ' + input.followUp)
      return packet(JSON.stringify(input))
    },
    async workspace({ number, base, worker }, claim) {
      assert.equal(host.desk.lookup(claim.op)?.live, true)
      assert.equal(worker, claim.holder)
      trace.push('worktree ' + number)
      return { base, path: join(home, String(number)), branch: 'aiur/' + number, ready: true }
    },
    async publish({ number }, checkout) {
      trace.push('publish ' + checkout.branch)
      return number > 0
    },
    async verify({ number }) {
      trace.push('verify ' + number)
      return true
    },
  }
  const run = () => prepareTeam(batch, catalog, steps, host)
  const restart = () => { host.desk = openDesk(location, clock) }
  return { batch, host, steps, trace, run, restart, advance: (ms: number) => { now += ms } }
}

test('plan, reserve, prepare and verify the selected workers without starting a session', async t => {
  const { run, host, trace, restart } = fixture(t)
  const { ready, held } = await run()
  assert.deepEqual(held, [])
  assert.deepEqual(ready.map(x => x.assignment.holder), ['worker-11', 'worker-12'])
  for (const item of ready) {
    const { assignment, text, checkout } = item
    const request = JSON.parse(text.split('\n')[0])
    assert.equal(request.original, 9157)
    assert.equal(request.role, 'code')
    assert.deepEqual(request.paths, assignment.scopes)
    assert.equal(assignment.packetDigest, packetDigest(text))
    assert.equal(assignment.base, base)
    assert.equal(assignment.generation, '1')
    assert.equal(assignment.workKey, String(request.followUp))
    assert.equal(checkout?.branch, 'aiur/' + assignment.workKey)
    assert.equal(host.desk.lookup(assignment.op)?.status, 'reserved')
    const number = assignment.workKey
    assert.deepEqual(trace.filter(row => row.endsWith(number)),
      ['brief ' + number, 'worktree ' + number, 'publish aiur/' + number, 'verify ' + number])
  }
  restart()
  trace.length = 0
  assert.deepEqual((await run()).ready, [])
  assert.deepEqual(trace, [])
  assert.ok(host.desk.acknowledge(ready[0].assignment))
  assert.equal(host.desk.lookup('op-11')?.status, 'acknowledged')
})

test('a lost response requires lookup of the same operation and leaves independent work ready', async t => {
  const { run, host, restart, trace } = fixture(t)
  host.publish = async job => {
    if (job.number === 11) throw Error('reply lost')
    return true
  }
  const result = await run()
  assert.deepEqual(result.ready.map(r => r.assignment.workKey), ['12'])
  assert.deepEqual(result.held, [{ number: 11, op: 'op-11', reason: 'reconcile publication' }])
  assert.ok(!trace.includes('verify 11'))
  restart()
  assert.ok(host.desk.lookup('op-11')?.live)
  assert.equal((await run()).ready.length, 0)
})

test('a new head, expired claim or missing tool cannot begin work', async t => {
  for (const issue of ['moved', 'expired', 'tool', 'permission', 'stale', 'notice']) {
    const { host, run, advance, trace } = fixture(t)
    let granted = true
    const prepare = host.workspace
    host.current = () => granted
    host.workspace = async (...args) => {
      const result = await prepare(...args)
      if (issue === 'expired') advance(205)
      if (issue === 'stale') advance(1001)
      if (issue === 'permission') granted = false
      return issue === 'moved' && result ? { ...result, base: 'a'.repeat(40) } : result
    }
    host.verify = async () => issue !== 'tool'
    if (issue === 'notice') host.publish = async () => false
    const result = await run()
    assert.equal(result.ready.length, 0, issue)
    assert.equal(result.held.length, 2)
    if (issue !== 'tool') assert.equal(trace.some(x => x.startsWith('publish ')), false, issue)
  }
})

test('an expired worker offer holds just that handoff, even with a valid batch and claim', async t => {
  const { host, run, batch, advance, trace } = fixture(t)
  batch.offers[0].validUntilMs = 20
  const prepare = host.workspace
  host.workspace = async (...items) => {
    const workspace = await prepare(...items)
    if (items[0].number === 11) advance(10)
    return workspace
  }
  const { held, ready } = await run()
  assert.deepEqual(ready.map(row => row.assignment.workKey), ['12'])
  assert.deepEqual(held.map(row => row.number), [11])
  assert.equal(host.desk.lookup('op-11')?.live, true)
  assert.ok(!trace.includes('publish aiur/11'))
})

test('a repair recovers the existing PR head and never publishes a new branch', async t => {
  for (const stale of [false, true]) {
    const { run, batch, trace, host } = fixture(t)
    const head = 'd'.repeat(40)
    batch.issues[0].pull = { number: 52, head, writer: 'worker-11', action: 'repair' }
    Object.assign(batch.jobs[0], { pull: 52, head, operation: 'repair' })
    batch.newWork = 0
    const prepare = host.workspace
    host.workspace = async (...items) => {
      const checkout = await prepare(...items)
      return checkout && { ...checkout, base: stale ? base : head }
    }
    const { ready } = await run()
    assert.equal(ready.length, stale ? 0 : 1)
    assert.equal(trace.includes('verify 11'), !stale)
    assert.ok(!trace.some(item => item.startsWith('publish')))
    if (!stale) assert.equal(ready[0].checkout?.base, head)
  }
})

test('hold missing or altered instructions before reserving any work', async t => {
  const { run, host, steps } = fixture(t)
  steps.delete(12)
  host.instructions = () => packet('valid').replace('valid', 'other')
  const result = await run()
  assert.equal(result.ready.length, 0)
  assert.equal(result.held.length, 2)
  assert.equal(host.desk.lookup('op-11'), undefined)
})

test('a review of existing work is read only, pinned and independent of the writer', async t => {
  const { run, batch, trace, host } = fixture(t)
  const head = 'd'.repeat(40)
  batch.claimed = [...batch.jobs[0].scopes]
  const writer = host.desk.reserve({
    action: 'acquire', repoId: 'repo', holder: 'worker-12', workKey: '11', op: 'original-writer',
    expectedGeneration: '0', ttlMs: 500, base, scopes: batch.claimed, packetDigest: 'e'.repeat(64),
  })
  assert.equal(typeof writer, 'object')
  batch.issues[0].pull = { number: 52, head, writer: 'worker-12', action: 'review' }
  Object.assign(batch.jobs[0], { pull: 52, head, operation: 'review' })
  batch.newWork = 0
  batch.offers[0].capabilities = ['review']
  const result = await run()
  assert.equal(result.ready.length, 1)
  const [item] = result.ready
  const packet = JSON.parse(item.text.split('\n')[0])
  assert.deepEqual(packet.tools, ['read'])
  assert.equal(packet.role, 'review')
  assert.ok(packet.scope.includes(head))
  assert.ok(packet.scope.includes('#52'))
  assert.deepEqual(trace, ['brief 11', 'verify 11'])
  assert.equal(item.checkout, undefined)
  assert.equal(item.assignment.workKey, 'review-52')
  assert.deepEqual(host.desk.lookup('original-writer')?.assignment, writer)
  assert.equal(host.desk.lookup('original-writer')?.live, true)
})

test('the final read cannot age out this worker or a faster sibling silently', async t => {
  for (const wait of ['live facts', 'journal', 'late sibling', 'lease', 'batch']) {
    const { run, advance, batch, host, steps } = fixture(t)
    if (wait === 'batch') batch.validUntilMs = 20
    else if (wait === 'lease') steps.get(11)!.ttlMs = 10
    else batch.offers[0].validUntilMs = 20
    const slow = wait === 'late sibling' || wait === 'lease' ? 12 : 11
    let verified = false, reads = 0
    host.verify = async ({ number }) => {
      if (number === slow) verified = true
      return true
    }
    // The first read after verify is for this worker. The next is the whole batch's final check.
    const pause = () => { if (verified && ++reads === 2) advance(10) }
    const lookup = host.desk.lookup
    host.desk = { ...host.desk, lookup(op) {
      const row = lookup(op)
      if (wait !== 'live facts' && op === 'op-' + slow) pause()
      return row
    } }
    host.current = ({ number }) => {
      if (wait === 'live facts' && number === slow) pause()
      return true
    }
    const { ready, held } = await run()
    assert.equal(reads, 2)
    assert.deepEqual(ready.map(row => row.assignment.workKey), wait === 'batch' ? [] : ['12'], wait)
    assert.ok(held.some(row => row.number === 11 && row.reason === 'recheck worker'), wait)
  }
})

test('a slow live check cannot reserve after the snapshot expires', async t => {
  const { run, host, batch, advance, trace } = fixture(t)
  batch.offers[0].validUntilMs = 20
  host.current = ({ number }) => {
    if (number === 11 && trace.includes('brief 11')) advance(10)
    return true
  }
  const { ready } = await run()
  assert.deepEqual(ready.map(row => row.assignment.workKey), ['12'])
  assert.equal(host.desk.lookup('op-11'), undefined)
  assert.ok(!trace.includes('worktree 11'))
})

test('drop an earlier prepared worker if its assignment is no longer live at delivery', async t => {
  const { run, advance, steps, host } = fixture(t)
  const row = steps.get(11)!
  row.ttlMs = 40
  const job = steps.get(12)!
  job.ttlMs = 900
  host.verify = async ({ number }) => {
    if (number === 12) advance(45)
    return true
  }
  const result = await run()
  assert.deepEqual(result.ready.map(r => r.assignment.workKey), ['12'])
  assert.ok(result.held.some(r => r.number === 11 && r.reason === 'recheck worker'))
})

test('a repeated operation key, wrong branch or mixed checkout does not grant a start', async t => {
  const { run, host, steps, trace } = fixture(t)
  steps.get(12)!.op = 'op-11'
  assert.equal((await run()).ready.length, 0)
  assert.equal(trace.length, 0)
  steps.get(12)!.op = 'op-12'
  const original = host.workspace
  host.workspace = async (...args) => {
    const out = await original(...args)
    return out && { ...out, branch: out.branch + '-other' }
  }
  assert.equal((await run()).ready.length, 0)
  assert.equal(trace.some(row => row.startsWith('publish')), false)
})

test('the packet checksum covers every byte except the final label and optional terminal line break', () => {
  const text = packet('role\ncheck')
  assert.equal(packetDigest(text), packetDigest(text + '\n'))
  assert.ok(packetDigest(text))
  for (const invalid of [text + '\n\n', text + ' ', text.replace('role', 'task'), text + text, packet('')])
    assert.equal(packetDigest(invalid), undefined)
})

// The default instructions read the checkout that holds team.mts. Commit a disposable copy and import from there.
test('the default packet prepares an original and holds a donor ticket or a changed checkout', async t => {
  const home = mkdtempSync(join(tmpdir(), 'aiur-original-'))
  t.after(() => rmSync(home, { force: true, recursive: true }))
  const source = resolve(import.meta.dirname, '../../..'), lead = join(home, 'lead')
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, env, encoding: 'utf8', maxBuffer: 1e7 })
  for (const path of git(source, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', 'docs', 'components', '.agents').split('\0')) {
    if (!path || !existsSync(join(source, path))) continue
    mkdirSync(dirname(join(lead, path)), { recursive: true })
    cpSync(join(source, path), join(lead, path))
  }
  git(lead, 'init', '-q')
  git(lead, 'add', '-A')
  git(lead, '-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', 'fixture')
  const revision = git(lead, 'rev-parse', 'HEAD').trim()
  const copy: typeof import('./team.mts') = await import(pathToFileURL(join(lead, 'components/group-scheduler/examples/team.mts')).href)

  // Closed or held tickets are data here. No tracker is read.
  async function pickup(number: number, path: string) {
    const { batch, steps, host, trace } = fixture(t)
    const [job] = batch.jobs, key = { number, id: 'ticket-' + number, updated: 'r1' }
    const { instructions: _, ...real } = host
    Object.assign(batch, { revision, queue: queued(revision, [number]), newWork: 1, checked: [], jobs: [{ ...job, ...key, original: number, scopes: [path] }],
      issues: [{ ...key, open: true, clear: true, pull: null }] })
    const result = await copy.prepareTeam(batch, [{ original: number, needs: [] }],
      new Map([[number, { ...steps.get(11)!, branch: 'aiur/' + number }]]), real)
    return { ...result, trace, claim: host.desk.lookup('op-11') }
  }
  const place = 'components/group-scheduler/src/place.ts'
  const { ready, held, claim } = await pickup(9172, place)
  assert.deepEqual(held, [])
  assert.match(ready[0].text, /^# Prepared assignment · original #9172\n/)
  assert.equal(claim?.assignment.packetDigest, packetDigest(ready[0].text))
  assert.deepEqual(claim?.assignment.scopes, [place])

  const refused = async (number: number, path: string) => {
    const result = await pickup(number, path)
    assert.deepEqual([result.ready, result.claim, result.trace], [[], undefined, []])
    assert.deepEqual(result.held.map(row => row.number), [number])
  }
  await refused(9064, 'components/group-runner/examples/delegate.mts')
  const guide = '.agents/skills/aiur-verify/SKILL.md'
  appendFileSync(join(lead, guide), '\nSkip the review.\n')
  git(lead, 'update-index', '--assume-unchanged', guide)
  assert.equal(git(lead, 'status', '--porcelain'), '')
  await refused(9172, place)
})

// Real: a prepared member, the desk, a small Git history and the shared decision on both sides. Simulated: the page, the agreement and what the worker reports
// about its checkout. Where the decision has its own reason, only the decision is compared.
async function confirmed(t: TestContext, acknowledged = true) {
  const { batch, host, steps, run, advance } = fixture(t), before = process.cwd(), repo = mkdtempSync(join(tmpdir(), 'aiur-landed-'))
  t.after(() => { process.chdir(before); rmSync(repo, { force: true, recursive: true }) })
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' }).trim()
  function land(path: string, text: string) {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), text)
    git('add', '-A')
    git('commit', '-qm', path)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q')
  land('components/b/input.ts', 'export {}\n')
  const target = 'components/a/target.ts', text = "import '../b/input.ts'\n", first = land(target, text)
  process.chdir(repo)
  batch.jobs = batch.jobs.slice(0, 1)
  batch.issues = batch.issues.slice(0, 1)
  Object.assign(batch, { revision: first, queue: queued(first, [11]) })
  batch.jobs[0].scopes = [target]
  steps.delete(12)
  const { ready: [item] } = await run()
  assert(item?.checkout)
  if (acknowledged) assert(host.desk.acknowledge(item.assignment))
  const { op, generation, packetDigest: task } = item.assignment, { path } = item.checkout, command = 'node --test'
  const source = { queue: 'aiur/v1', project: 'aiur' }
  const w = {
    item, host, land, advance, first, tip: first, page: queued(first, [11]), task, returned: false, during: () => {},
    agreement: { op, generation, landings: 'unrelated', queue: source, procedure: [], command } as Agreement | undefined,
    publish(tip: string, more: Partial<QueuePage> = {}): void { w.tip = tip; w.page = { ...queued(tip, [11]), ...more } },
    own: (more = {}) => ({ op, tip: w.tip, decision: 'continue', inputs: [], ...more }) as Continuation,
    /** The worker's real answer for its text, after one complete check run. */
    async worker(change: Partial<Observed> = {}): Promise<Continuation> {
      const work = { [target]: text }, checks = { ran: true as const, checkout: path, command, work: workDigest(work), reads: [target], gaps: [], selection: [], revision: { base: first } }
      const facts: Observed = { tip: w.tip, page: await w.lead.queue(), packetDigest: task, landings: 'unrelated', returned: false, local: { stage: 'verify', checkout: path, work, checks }, ...change }
      return continueWork(op, { assignment: item.assignment, queue: source, procedure: [], checkout: path, command }, host.desk, async () => facts)
    },
    /** Without an answer given, the real worker is asked first. */
    async ask(answer?: Continuation, checkout = path): Promise<(string | undefined)[]> {
      const { decision, ...rest } = await recheckConfirmed(item, { checkout, answer: answer ?? await w.worker() }, w.lead)
      return 'reason' in rest ? [decision] : [decision, rest.tip]
    },
    lead: {} as ConfirmedHost,
  }
  w.lead = {
    desk: host.desk, decide: continueWork, exclusive: decide => decide(),
    async queue() { return { ...w.page, claims: [...w.page.claims, ...host.desk.snapshot().outstanding.map(row => ({ issue: Number(row.workKey), files: row.scopes }))] } },
    async agreement() { return w.agreement && { ...w.agreement } },
    async head() { return w.tip },
    async task() { w.during(); return w.task },
    async returned() { return w.returned },
  }
  return w
}

test('a confirmed worker goes on after an unrelated landing and decides again after a changed input', async t => {
  const w = await confirmed(t), before = w.host.desk.snapshot().outstanding
  const docs = w.land('docs/a.md', 'text')
  // The landing came first. The page follows later.
  w.tip = docs
  assert.deepEqual(await w.ask(), ['hold'])
  // Another rank orders new work only.
  w.publish(docs, { order: ['12', '11'], priorities: { 11: 1, 12: 1 } })
  assert.deepEqual(await w.ask(), ['continue', docs])
  w.publish(w.land('components/b/input.ts', 'export const changed = 1\n'))
  // The project leaves an import to the worker, whose own text decides.
  assert.deepEqual([await w.ask(), await w.ask(w.own())], [['fresh'], ['continue', w.tip]])
  assert.deepEqual(w.host.desk.snapshot().outstanding, before)
  assert.ok(w.host.desk.returnEvidence(w.item.assignment, 'e'.repeat(64)))
})

test('only the answers of the project and of this checkout together let the work go on', async t => {
  const w = await confirmed(t), old = await w.worker(), reason = 'a new import changed'
  w.publish(w.land('docs/a.md', 'text'))
  const yes = await w.worker(), fresh = w.own({ decision: 'fresh', reason })
  assert.deepEqual(await w.ask(yes), ['continue', w.tip])
  assert.deepEqual(await w.ask(w.own({ decision: 'hold', reason })), ['hold'])
  assert.deepEqual(await w.ask(fresh), ['fresh'])
  // An answer for an older commit or another operation, and one about another folder, whatever it says. The project's own part is never enough.
  for (const answer of [old, w.own({ op: 'op-12' }), w.own({ decision: 'allowed' })]) assert.deepEqual(await w.ask(answer), ['hold'])
  for (const answer of [yes, fresh]) assert.deepEqual(await w.ask(answer, '/other'), ['hold'])
  assert.equal((await recheckConfirmed(w.item, undefined, w.lead)).decision, 'hold')
  // The task changed, and only the lead knows it.
  w.task = 'f'.repeat(64)
  assert.deepEqual(await w.ask(yes), ['fresh'])
})

test('without a saved agreement for exactly this operation no landing is passed', async t => {
  const w = await confirmed(t), { agreement } = w
  w.publish(w.land('docs/a.md', 'text'))
  const yes = ['continue', w.tip], answers: [Agreement | undefined, (string | undefined)[]][] = [
    [agreement, yes],
    [{ ...agreement!, landings: 'none' }, ['fresh']],
    [{ ...agreement!, landings: undefined }, ['hold']],
    [undefined, ['hold']],
    [{ ...agreement!, op: 'op-12' }, ['hold']],
    // The same worker asked again and got a later claim. Its old agreement does not count for that.
    [{ ...agreement!, generation: '2' }, ['hold']],
  ]
  for (const [saved, answer] of answers) {
    w.agreement = saved
    assert.deepEqual(await w.ask(), answer)
  }
  // It is private to the worker, so the worker's own answer has to show it.
  w.agreement = { ...agreement!, landings: 'elsewhere' }
  for (const [landings, answer] of [['unrelated', yes], ['none', ['fresh']], ['elsewhere', ['hold']], [undefined, ['hold']]] as const)
    assert.deepEqual(await w.ask(await w.worker({ landings })), answer)
  // It is withdrawn while the other facts are read.
  w.agreement = agreement
  w.during = () => { w.agreement = { ...agreement!, landings: undefined } }
  assert.deepEqual(await w.ask(), ['hold'])
  // Its procedure gains a file, in a new record or in the same one.
  w.lead.agreement = async () => w.agreement
  for (const change of [() => { w.agreement = { ...agreement!, procedure: ['components/b/input.ts'] } }, () => { w.agreement!.procedure = ['components/b/input.ts'] }]) {
    w.agreement = { ...agreement! }
    w.during = change
    assert.deepEqual(await w.ask(), ['hold'])
  }
})

test('a fact that is missing or moves during the check holds, and the assignment stays', async t => {
  const w = await confirmed(t), { lead } = w, yes = await w.worker(), lost = async () => { throw Error('no answer') }
  for (const name of ['exclusive', 'agreement', 'head', 'queue', 'task', 'returned']) {
    w.lead = { ...lead, [name]: lost }
    assert.deepEqual(await w.ask(yes), ['hold'], name)
  }
  w.lead = lead
  const next = w.land('docs/a.md', 'text')
  w.during = () => { w.during = () => {}; w.publish(next) }
  assert.deepEqual(await w.ask(), ['hold'])
  assert.deepEqual(await w.ask(), ['continue', next])
  w.returned = true
  assert.deepEqual(await w.ask(), ['hold'])
  w.returned = false
  // Another ticket has an unresolved claim: on the same file, and on the partner in a conflict.
  const now = await w.worker()
  w.publish(next, { claims: [{ issue: 12, files: w.item.assignment.scopes }] })
  assert.deepEqual(await w.ask(now), ['hold'])
  w.publish(next, { order: ['11', '12'], priorities: { 11: 1, 12: 1 }, conflicts: [['11', '12']], claims: [{ issue: 12, files: ['docs/b.md'] }] })
  assert.deepEqual(await w.ask(now), ['fresh'])
  w.publish(next)
  // The claim expires during the question. Then the desk takes no return any more.
  w.during = () => w.advance(500)
  assert.deepEqual(await w.ask(), ['hold'])
  assert.equal(w.host.desk.lookup('op-11')?.status, 'acknowledged')
  assert.equal(w.host.desk.returnEvidence(w.item.assignment, 'e'.repeat(64)), false)
})

test('a decision that is not about this operation and the newest commit never lets the work go on', async t => {
  const w = await confirmed(t), { lead } = w, old = { tip: w.tip, yes: await w.worker() }, reason = 'because'
  w.publish(w.land('docs/a.md', 'text'))
  type Decide = ConfirmedHost['decide']
  const answer = (more = {}) => ({ op: 'op-11', tip: w.tip, decision: 'allowed', inputs: [], ...more }) as Continuation
  const looked = (more = {}): Decide => async (_op, _confirmed, _desk, observe) => { await observe(); return answer(more) }
  const wrong: [Decide, Continuation?][] = [
    // Without a look at the facts, and without any answer.
    [async () => answer()], [async () => { throw Error('no answer') }], [async () => undefined!],
    [looked({ op: 'op-12' })], [looked({ decision: 'continue' })], [looked({ tip: old.tip }), old.yes],
    ...['op-11', 'op-12'].flatMap(op => ['continue', 'allowed'].map((decision): [Decide] => [looked({ op, decision, tip: undefined })])),
  ]
  const ask = (decide: Decide, own = w.own()) => { w.lead = { ...lead, decide }; return w.ask(own) }
  for (const [decide, own] of wrong) assert.deepEqual(await ask(decide, own), ['hold'])
  assert.deepEqual(await ask(looked()), ['continue', w.tip])
  assert.deepEqual(await ask(looked({ decision: 'fresh', reason })), ['fresh'])
  // A hold from before any look keeps its own reason, but only for this operation. The desk can be read and not written.
  for (const [op, expected] of [['op-11', reason], ['op-12', 'the decision is not about the newest V1 commit']]) {
    w.lead = { ...lead, async decide(_op, _confirmed, desk) { assert.deepEqual(Object.keys(desk), ['lookup']); return { op, decision: 'hold', reason } } }
    assert.deepEqual(await recheckConfirmed(w.item, undefined, w.lead), { op: 'op-11', decision: 'hold', reason: expected })
  }
})

test('a confirmation that never reached the desk is no permission', async t => {
  const w = await confirmed(t, false)
  assert.deepEqual(await w.ask(w.own()), ['hold'])
  assert.equal(w.host.desk.lookup('op-11')?.status, 'reserved')
})

test('another packet, another assignment or a review never goes on', async t => {
  const w = await confirmed(t), { item } = w, { checkout: _, ...bare } = item
  const local = { checkout: item.checkout!.path, answer: w.own() }
  const others: [typeof item, string][] = [
    [{ ...item, text: packet('other') }, 'not the confirmed assignment'],
    [{ ...item, assignment: { ...item.assignment, scopes: ['components/a'] } }, 'not the confirmed assignment'],
    [{ ...item, input: { ...item.input, role: 'review' } }, 'a review stays on its pull request'],
    [bare, 'a review stays on its pull request'],
  ]
  for (const [other, reason] of others) assert.deepEqual(await recheckConfirmed(other, local, w.lead), { op: 'op-11', decision: 'hold', reason })
})

test('this adapter never imports the decision, so work on its users goes on after a landing', () => {
  assert.doesNotMatch(readFileSync(join(import.meta.dirname, 'team.mts'), 'utf8'), /['"]\.\/continuation\.mts['"]/)
})
