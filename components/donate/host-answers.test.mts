// After V1 moved, the host can publish the lead's answer about each confirmed pickup. Only this offline replay switches that on.
// Real: the donors' command lines and checkouts, Git, one desk, the lead, the Scheduler's decision and CI's import graph. Simulated: GitHub, people and the
// separate refresh of the page and the host's checkout. Nothing here reaches the network.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { openDesk, type Location } from '../work-claims/examples/desk.mts'
import { begin, Refused, run, type GitHub } from './host.mts'
import { agree, answerName, goesOn, operationFor, type Saved } from './pickup.ts'
import type { OrderPage } from './queue.ts'
// @ts-expect-error The existing helpers are plain JavaScript.
import { second, setup, third } from './test-services.mjs'

type Task = { issue: number, title: string, caller: string, files: string[], needs: number[] }
type Line = { id: number, body: string, updated_at: string, issue_url: string }
type Donate = { home: string, seed: string, lead: string, location: Location, common: Record<string, string>, comments(): Line[], requests(issue: number): number[]
  checkout(name: string, issue: number, account: number): Checkout, branch(donor: Checkout, issue: number): void, front(task: Task): void, publish(): void
  desk(...args: unknown[]): { value: { op: string, recorded?: boolean } }, write(file: string, text: string): void }
type Checkout = { cwd: string, run(...args: unknown[]): { ok: boolean, text: string } }
const source = 'components/group-queue/src/commit.ts', note = 'docs/note.md', answers = ['allowed', 'fresh', 'hold'] as const
/** Its file imports the source, so a landing there can reach this work. */
const work: Task = { ...second, files: ['components/group-queue/src/commit.test.ts'] }, other: Task = { ...third, files: [...third.files, 'components/dashboard/examples/build/pointer.mjs'] }
const load = (file: string) => JSON.parse(readFileSync(file, 'utf8'))
const home = process.cwd()

/** Two donors with confirmed pickups on one desk, and one trial whose bounds are saved before V1 moves. */
function world(t: TestContext) {
  const w: Donate = setup(t, [work, other]), queue = join(w.home, 'remote/queue.json'), sha = (text: string) => createHash('sha1').update(text).digest('hex')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: w.seed, env: w.common, encoding: 'utf8', stdio: 'pipe' }).trim()
  const text = () => readFileSync(queue, 'utf8'), page = (): OrderPage => load(queue)
  const show = (change: object = {}) => writeFileSync(queue, JSON.stringify({ ...page(), ...change }, null, 2) + '\n')
  /** What GitHub does at one call. Each stays until it is replaced. */
  const on: { read?(path: string, count: number): void, write?(): void, written?(): void } = {}
  const v = { ...w, git, page, show, on, log: [] as string[], written: [] as (string | undefined)[][], v1: w.common.BASE, counts: new Map<string, number>(), later: 0, tries: 0, refused: 0 }
  const github: GitHub = {
    get(path) {
      v.counts.set(path, (v.counts.get(path) ?? 0) + 1)
      on.read?.(path, v.counts.get(path)!)
      const rows = w.comments(), [, issue] = /^issues\/(\d+)/.exec(path) ?? []
      if (path.startsWith('contents/')) return { type: 'file', encoding: 'base64', content: Buffer.from(text()).toString('base64'), sha: sha(text()) }
      if (path === 'git/ref/heads/v1') return { object: { sha: v.v1 } }
      if (path.startsWith('issues/comments?')) return rows
        .filter(row => row.updated_at >= decodeURIComponent(path.split('since=')[1])).sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.id - b.id)
      if (path.startsWith('issues/comments/')) return rows.find(row => path.endsWith('/' + row.id))
      if (path.includes('/comments?')) return rows.filter(row => row.issue_url.endsWith('/' + issue))
      if (path.startsWith('pulls?') || path.includes('/blocked_by')) return []
      throw Error('unexpected endpoint ' + path)
    },
    publish(content, expected) {
      // Counted before anything can fail, because the host catches a failed assertion here.
      v.tries++
      on.write?.()
      if (sha(text()) !== expected) throw new Refused(409, 'queue')
      const next = Buffer.from(content, 'base64').toString('utf8'), { claims } = JSON.parse(next)
      // Every test relies on this. Nothing but the claims ever changes, and of a published claim only its public name.
      assert.equal(next, JSON.stringify({ ...page(), claims }, null, 2) + '\n')
      const plain = ({ op: _, ...row }: { op: string }) => row
      const kept = claims.map(plain)
      assert(page().claims.every(row => kept.some((other: object) => isDeepStrictEqual(other, plain(row)))))
      writeFileSync(queue, next)
      v.written.push(more.named())
      on.written?.()
    },
  }
  const donor = (name: string, task: Task, account: number) => {
    const a: Checkout = w.checkout(name, task.issue, account)
    w.branch(a, task.issue)
    w.front(task)
    assert(a.run('request', task.issue, '--post').ok)
    const { op } = w.desk('take', w.requests(task.issue)[0]).value
    w.publish()
    const saved = (): Saved => load(join(a.cwd, '.git/aiur-donate-pickup.json')), agreed = agree(page(), task, saved(), Date.now())
    assert.equal(agreed.landings?.op, op)
    /** What this checkout may do with the published page, if its own check answers `local`. */
    const may = (local: 'continue' | 'fresh' = 'continue', mine = agreed) => goesOn(page(), task, mine, v.v1, Date.now(),
      { op: operationFor(account, mine), tip: v.v1, ...(local === 'continue' ? { decision: local, inputs: [] } : { decision: local, reason: 'mine' }) })?.decision
    return { a, op, task, agreed, may, saved }
  }
  const donors = [donor('a', work, 57), donor('b', other, 58)] as const
  const more = {
    donors, rows: () => donors.map(({ op }) => openDesk(w.location).lookup(op)),
    /** How the page names each pickup: plain, or with an answer for V1 as it is now. */
    named: (tip = v.v1) => donors.map(({ op, task }) => { const name = page().claims.find(row => row.issue === task.issue)?.op
      return name === op ? 'plain' : answers.find(answer => name === answerName(op, tip, answer)) }),
    land(path: string) {
      w.write(join(w.seed, path), (path === source ? readFileSync(join(w.seed, path), 'utf8') : '') + '// landed on ' + v.v1 + '\n')
      git('add', '.')
      git('commit', '-m', 'landed')
      return v.v1 = git('rev-parse', 'HEAD')
    },
    /** V1 moves. The page and the host's checkout are then refreshed, each by its own step. */
    refresh(path: string, change: object = {}) { more.land(path); show({ base: v.v1, ...change }) },
    /** Run the host again in the same trial, in this process, and stop it after one pass. */
    async pass(on = true) {
      let ended = false
      v.written.length = v.log.length = v.tries = 0
      v.counts.clear()
      const end = await run(w.lead, { github, head: () => git('rev-parse', 'HEAD'), log: line => v.log.push(line), stopping: () => ended, clock: () => Date.now() + v.later, sleep: async () => { ended = true }, ...(on && { answers: true }) })
      assert.equal(v.tries, v.written.length + v.refused)
      return end
    },
    trial: () => { const { passes: _, ...rest } = load(join(w.lead, 'host.trial.json')); return rest },
  }
  show()
  // Long enough for a pickup to expire inside it.
  begin(w.lead, { minutes: 10_000 })
  // The host and the Scheduler work from the root of the lead's checkout.
  process.chdir(w.seed)
  t.after(() => process.chdir(home))
  return Object.assign(v, more)
}

test('after an unrelated landing both donors go on with the answer, and the plain claim leaves them waiting', async t => {
  const w = world(t), before = [w.rows(), w.trial()], [a, b] = w.donors
  w.refresh(note)
  // The fixed trial is the default.
  await w.pass(false)
  assert.deepEqual([w.written, w.named(), a.may(), b.may()], [[], ['plain', 'plain'], 'hold', 'hold'])
  const end = await w.pass()
  assert.deepEqual(end, { person: false, reason: 'Stopped by a person. The trial is still open.' })
  assert.deepEqual([w.written, a.may(), b.may(), w.log], [[['allowed', 'allowed']], 'continue', 'continue', ['Published 2 claims.']])
  // The checkout still decides about its own files, and without its agreement nothing goes on.
  assert.deepEqual([a.may('fresh'), a.may('continue', a.saved())], ['fresh', 'fresh'])
  // A new run in the same trial repeats nothing. It is the same claim, operation, first base, expiry and trial.
  await w.pass()
  assert.deepEqual([w.written, w.named()], [[], ['allowed', 'allowed']])
  assert.deepEqual([w.rows(), w.trial()], before)
  assert.equal(w.requests(work.issue).length, 1)
})

test('a landing that reaches the work and a new dependency end only that pickup', async t => {
  const w = world(t), [a, b] = w.donors, before = w.rows()
  // The lead cannot see the text of the work, so a changed import is left to the checkout's own check.
  w.refresh(source)
  await w.pass()
  assert.deepEqual([w.written, a.may(), a.may('fresh')], [[['allowed', 'allowed']], 'continue', 'fresh'])
  w.refresh(work.files[0])
  await w.pass()
  assert.deepEqual([w.written, a.may(), b.may()], [[['fresh', 'allowed']], 'fresh', 'continue'])
  assert(w.log.includes('Pickup on #' + work.issue + ': fresh, V1 changed ' + work.files[0] + '.'), w.log.join('\n'))
  const next = world(t)
  next.refresh(note, { dependencies: { [other.issue]: [work.issue] } })
  await next.pass()
  assert.deepEqual([next.written, next.donors.map(({ may }) => may())], [[['allowed', 'fresh']], ['continue', 'fresh']])
  assert.deepEqual(w.rows(), before)
})

test('an answer for an older commit counts for nothing after the next landing', async t => {
  const w = world(t), [a] = w.donors
  w.refresh(note)
  await w.pass()
  const old = w.v1
  // V1 moves alone, and then only the page. The host stops both times and writes nothing.
  w.land(note)
  for (const change of [{}, { base: old }]) {
    w.show(change)
    assert.deepEqual([await w.pass(), w.written, a.may()], [{ person: true, reason: 'V1 moved. Refresh the queue and this checkout.' }, [], 'hold'])
  }
  // The page is moved on by hand and still has the old names.
  w.show({ base: w.v1 })
  assert.deepEqual([w.named(old), a.may()], [['allowed', 'allowed'], 'hold'])
  // Nobody can read the evidence now, so those names stay. They still allow nothing.
  w.on.read = path => { if (/^issues\/\d+\/comments/.test(path)) throw new Refused(502, path) }
  await w.pass()
  assert.deepEqual([w.written, w.named(old), a.may()], [[], ['allowed', 'allowed'], 'hold'])
  w.on.read = undefined
  await w.pass()
  assert.deepEqual([w.written, a.may()], [[['allowed', 'allowed']], 'continue'])
})

test('missing evidence writes nothing, but it ends an earlier permission for the same commit', async t => {
  const w = world(t), [a, b] = w.donors, before = w.rows()
  w.refresh(note)
  const silent = (path: string) => { if (path.startsWith('issues/' + work.issue + '/comments')) throw new Refused(502, path) }
  // The lead's checkout lacks the commits between the two bases.
  const cut = join(w.seed, '.git/shallow')
  writeFileSync(cut, w.v1 + '\n')
  await w.pass()
  assert.deepEqual([w.written, w.named(), w.log.filter(line => line.endsWith(': hold, missing history.')).length], [[], ['plain', 'plain'], 4])
  rmSync(cut)
  // Only one of the two pickups can be judged.
  w.on.read = silent
  await w.pass()
  assert.deepEqual([w.written, a.may(), b.may()], [[['plain', 'allowed']], 'hold', 'continue'])
  await w.pass()
  assert.deepEqual([w.written, w.named()], [[], ['plain', 'allowed']])
  w.on.read = undefined
  await w.pass()
  assert.deepEqual([w.written, a.may()], [[['allowed', 'allowed']], 'continue'])
  w.on.read = silent
  await w.pass()
  assert.deepEqual([w.written, a.may(), b.may()], [[['hold', 'allowed']], 'hold', 'continue'])
  await w.pass()
  assert.deepEqual([w.written, w.named()], [[], ['hold', 'allowed']])
  assert(w.log.some(line => line.startsWith('Pickup on #' + work.issue + ': hold, cannot read ')), w.log.join('\n'))
  w.on.read = undefined
  await w.pass()
  assert.deepEqual([w.written, a.may()], [[['allowed', 'allowed']], 'continue'])
  assert.deepEqual(w.rows(), before)
})

test('a return that the desk has not recorded is a real hold and replaces the permission', async t => {
  const w = world(t), [a, b] = w.donors
  w.refresh(note)
  await w.pass()
  assert(a.a.run('return', work.issue, '--post').ok)
  await w.pass()
  // The first look finds the line on the ticket. The same pass records it, and then the claim only keeps the files.
  assert.deepEqual([w.written, b.may()], [[['hold', 'allowed'], [undefined, 'allowed']], 'continue'])
  assert(w.log.includes('Pickup on #' + work.issue + ': hold, a return waits for the desk.'), w.log.join('\n'))
  const [row] = w.rows()
  assert.deepEqual([row?.status, row?.assignment.base === w.v1], ['returned', false])
})

test('a pause, a lost reply and a change between the question and the write never lose or invent an answer', async t => {
  const w = world(t), [a] = w.donors, before = w.rows(), queue = 'contents/docs/product-review/queue/queue.json?ref=handoff%2Fv1-lead'
  w.refresh(note, { mode: 'planning' })
  assert.deepEqual([(await w.pass()).reason, w.written], ['The queue is not open for pickup.', []])
  w.show({ mode: 'pickup' })
  // Somebody else changes the page at a read of the lead or the host's second one, and at the write. Their change stays.
  await w.pass()
  assert(w.counts.get(queue)! > 6)
  w.show({ claims: w.page().claims.map((row, i) => ({ ...row, op: w.donors.find(({ task }) => task.issue === row.issue)!.op })) })
  let order = 0
  for (let at = 2; at <= 6; at++) {
    w.on.read = (path, count) => { if (path === queue && count === at) w.show({ revision: 'edit-' + ++order }) }
    await w.pass()
    assert.deepEqual([w.written, w.page().revision, a.may()], [[], 'edit-' + order, 'hold'], String(at))
  }
  w.on.read = undefined
  w.on.write = () => w.show({ revision: 'late' })
  w.refused = 1
  await w.pass()
  w.refused = 0
  assert.deepEqual([w.written, w.page().revision, w.named()], [[], 'late', ['plain', 'plain']])
  w.on.write = undefined
  // The reply is lost after GitHub has saved it. The next pass finds the page as it should be.
  w.on.written = () => { throw new Refused(0, 'queue') }
  await w.pass()
  assert.deepEqual([w.written, w.log.at(-1)], [[['allowed', 'allowed']], 'Pass not finished. GitHub refused a call (no answer).'])
  w.on.written = undefined
  await w.pass()
  assert.deepEqual([w.written, a.may()], [[], 'continue'])
  assert.deepEqual(w.rows(), before)
})

test('a page, V1, checkout or desk that changes during the question gives no answer, also if it changes back', async t => {
  const w = world(t), [a, b] = w.donors, queue = 'contents/docs/product-review/queue/queue.json?ref=handoff%2Fv1-lead'
  w.refresh(note, { dependencies: { [other.issue]: [work.issue] } })
  const start = w.v1, desk = openDesk(w.location), claims = (patch: object) => ({ claims: w.page().claims.map(row => row.issue === other.issue ? { ...row, ...patch } : row) })
  /** The question sees `there`, and the host's own second look, at read `last`, sees the first state again. */
  async function visit(name: string, path: string, there: () => void, back: () => void, last = 6, before = w.page()) {
    w.show(before)
    const text = JSON.stringify(w.page())
    w.on.read = (at, count) => { if (at === path && count === 2) there(); if (at === path && count === last) back() }
    const end = await w.pass()
    w.on.read = undefined
    assert.deepEqual([w.written, JSON.stringify(w.page()), w.log, end.person], [[], text, ['Pass not finished. Something changed during the question.'], false], name)
  }
  // Only the other page lets the second pickup go on.
  for (const [name, patch] of [['no prerequisite', { dependencies: {} }], ['files', claims({ files: ['docs/x.md'] })], ['expiry', claims({ expiresAtMs: 1 })]] as const) {
    const page = w.page()
    await visit(name, queue, () => w.show(patch), () => w.show(page))
  }
  await w.pass()
  assert.deepEqual([w.written, b.may()], [[['allowed', 'fresh']], 'fresh'])
  // A look that finds another V1 is not repeated, so there are two instead of four.
  const v1 = 'git/ref/heads/v1'
  await visit('V1', v1, () => { w.v1 = 'f'.repeat(40) }, () => { w.v1 = start }, 4)
  await visit('the checkout', v1, () => { w.land(note); w.v1 = start }, () => w.git('reset', '--hard', start), 4)
  await visit('V1 and the checkout', v1, () => w.land(note), () => { w.git('reset', '--hard', start); w.v1 = start }, 4)
  const plain = { claims: w.page().claims.map(row => ({ ...row, op: w.donors.find(({ task }) => task.issue === row.issue)!.op })) }
  let claim: ReturnType<typeof desk.reserve>
  await visit('desk', v1, () => {
    claim = desk.reserve({ action: 'acquire', repoId: w.location.repoId, workKey: '9', holder: 'maintainer', op: 'short', scopes: ['docs/other.md'], base: start, packetDigest: 'd'.repeat(64), expectedGeneration: '0', ttlMs: 3_600_000 })
  }, () => { assert(typeof claim === 'object' && desk.acknowledge(claim) && desk.returnEvidence(claim, 'e'.repeat(64)) && desk.release(claim, 'e'.repeat(64))) }, 6, { ...w.page(), ...plain })

  // Now each change stays, and it comes right after the last look at the last pickup.
  const late = async (read: number, act: () => unknown) => {
    const text = JSON.stringify(w.page())
    w.on.read = (at, count) => { if (at === v1 && count === read) act() }
    const end = await w.pass()
    w.on.read = undefined
    assert.deepEqual([w.written, JSON.stringify(w.page())], [[], text])
    return end.person ? end.reason : w.log
  }
  const changed = ['Pass not finished. Something changed during the question.']
  w.refresh(note, { dependencies: {} })
  // Internal work takes other files. Its claim is on the page only after a whole new question.
  assert.deepEqual(await late(6, () => assert(typeof desk.reserve({ action: 'acquire', repoId: w.location.repoId, workKey: '8', holder: 'maintainer', op: 'internal',
    scopes: ['docs/other.md'], base: start, packetDigest: 'd'.repeat(64), expectedGeneration: '0', ttlMs: 100 * 3_600_000 }) === 'object')), changed)
  await w.pass()
  assert.deepEqual([w.written, w.page().claims.length], [[['allowed', 'allowed']], 3])
  // A donor returns the work and the lead records it. The ticket, generation and packet of the claim stay the same.
  assert.deepEqual(await late(6, () => {
    assert(a.a.run('return', work.issue, '--post').ok)
    assert.equal(w.desk('handback', w.comments().find(row => row.body.startsWith('Donate return'))!.id).value.recorded, true)
  }), changed)
  await w.pass()
  assert.deepEqual([w.written, b.may()], [[[undefined, 'allowed']], 'continue'])
  assert.equal(await late(4, () => w.land(note)), 'V1 moved. Refresh the queue and this checkout.')
  assert.equal(b.may(), 'hold')
  w.show({ base: w.v1 })
  await w.pass()
  assert.deepEqual(w.written, [[undefined, 'allowed']])
  // The pickup expires.
  assert.deepEqual(await late(4, () => { w.later = 80 * 3_600_000 }), changed)
  await w.pass()
  assert.deepEqual(w.written, [[undefined, 'hold']])
})

test('a published claim that differs from the desk in anything but its name stops the host before any question', async t => {
  const w = world(t), before = w.rows()
  w.refresh(note)
  const exact = w.page().claims, row = exact.find(({ issue }) => issue === other.issue)!
  assert.equal(row.files.length, 2)
  for (const [name, patch] of [['expiry', { expiresAtMs: row.expiresAtMs + 1 }], ['another file', { files: ['docs/x.md', row.files[1]] }],
    ['one more file', { files: [...row.files, 'docs/x.md'] }], ['the reverse order', { files: [...row.files].reverse() }], ['another field', { extra: 1 }], ['a second name', { op: 'c'.repeat(64) }]] as const) {
    // The second name stands beside the first one. Every other case replaces the claim.
    w.show({ claims: exact.flatMap(one => one !== row ? one : 'op' in patch ? [row, { ...row, ...patch }] : { ...row, ...patch }) })
    const text = JSON.stringify(w.page())
    assert.deepEqual([await w.pass(), w.tries, w.log, JSON.stringify(w.page())], [{ person: true, reason: 'A published claim differs from the desk.' }, 0, [], text], name)
  }
  // The same claims exactly as the desk has them go on.
  w.show({ claims: exact })
  await w.pass()
  assert.deepEqual([w.tries, w.written], [1, [['allowed', 'allowed']]])
  assert.deepEqual(w.rows(), before)
})

test('the command line cannot switch the answers on', () => {
  for (const args of [['start', 'nowhere', '--account', '57', '--tickets', '2', '--minutes', '5', '--answers'], ['resume', 'nowhere', '--answers']]) {
    const { status, stderr } = spawnSync(process.execPath, [join(import.meta.dirname, 'host.mts'), ...args], { encoding: 'utf8', env: { PATH: '' } })
    assert.deepEqual([status, /Use start with/.test(stderr)], [2, true])
  }
})
