// node --test components/group-workflow/examples/chosen-play.test.mts
// Request, the gate display, the handoff, the writer's receipt, the saved checks and the acceptance decision are real. So are the SQLite
// files, the design files, the game file and the process that plays it.
// The identities, grants, design source, landing, controller, exposure, history, clock and interruption are simulated. Nothing is deployed.
// So is the host that decides which promise an approved round belongs to, and gives a replaced design a new outcome version and its own check.
// No component does this yet.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { credit, observe, type Owners, type Run, type Served } from '../../group-tickets/examples/served-evidence.mts'
import { checkEarned, type PromiseSet } from '../../group-tickets/src/acceptance.ts'
import { request, type Project } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import { readGateReview, type GateReader } from '../review.ts'
import { consume, evidenceOf, findReceipt, handOver, keyOf, refuse, type Design, type Host, type Order, type Writer } from './chosen-input.mts'

const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
const gate = { project: 'game', run: 'run-1', definition: 'def-1', step: 'build' }
const designs = [['short', 'A jump crosses 1 tile.'], ['long', 'A jump crosses 2 tiles.']].map(([option, text]) => ({ text, record: {
  option, service: 'design', accountRef: 'studio', artifactId: 'jumps/' + option, version: 'v1', format: 'text/plain',
  sourceRef: 'studio-' + option, bytes: text.length, digest: sha(text) } satisfies Design }))
const records = designs.map(({ record }) => record)
// A later version of the long jump. Option, label and place stay the same.
const farther = 'A jump crosses 3 tiles.', replaced = records.map(record => record.option === 'long' ?
  { ...record, version: 'v2', sourceRef: 'studio-long-2', bytes: farther.length, digest: sha(farther) } : record)

// Worked out by hand from the approved text, never from a build: start on tile 0, cross 2 tiles to 2, cross 2 more to 4.
// The short default reaches only 0, 1, 2 with the same controls.
const controls = ['jump', 'jump'], expected = '0 2 4'
const definition = 'Two jumps from tile 0 land on tile 2 and then on tile 4', check = 'jumps@' + sha(definition).slice(0, 8)
const end = { kind: 'live', branch: 'main', target: 'play', cohort: 'players', check } as const
type Jumps = { check: string, expected: string }
const jumps: Jumps = { check, expected }
/** The check of one exact order. Three tiles to 3 and three more to 6, also worked out by hand. */
const checkOf = (key: string): Jumps => ({ check: `jumps@${sha('Two jumps from tile 0 land on tile 3 and then on tile 6').slice(0, 8)} for ${key}`, expected: '0 3 6' })

/** The game is a program of its own. It gets the controls and prints every tile that it stood on. */
const game = (tiles: number) => `let tile = 0
const trail = [tile]
for (const key of process.argv.slice(2)) if (key === 'jump') trail.push(tile += ${tiles})
console.log(trail.join(' '))
`
const builders = {
  chosen: (file: Buffer) => game(Number(/crosses (\d+) tile/.exec(String(file))![1])),
  // It opens the right file and keeps its own default.
  'short default': (_: Buffer) => game(1),
}

/** One approved answer. Both options are liked, the short one first, and the long one is the primary. */
function choose(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'chosen-play-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const { text, record } of designs) writeFileSync(join(dir, record.option), text)
  const state: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  const requests: GateReader['requests'] = { project: gate.project, transact: (_, decide) => decide(state, 'creator', 1) }
  const id = { request_id: 'jump' }, file = ({ option, version }: Design) => join(dir, version === 'v1' ? option : option + ' ' + version)
  /** Open the next round with these designs and approve the long one. */
  function round(revision: number, designs: Design[]) {
    const evidenceHash = evidenceOf(designs)
    request.open(requests, { ...id, revision, key: 'ask-' + revision, evidenceHash, question: 'Which jump?', options: [],
      review: { mode: 'multiple', cards: [{ id: 'short', label: 'Short' }, { id: 'long', label: 'Long' }] }, responder: { user: 'creator' },
      blocking: true, requiredEffect: { step: gate.step, reason: 'The builder needs one jump' } })
    const card = request.read(requests, id.request_id)
    assert.ok(typeof card === 'object')
    const { optionsHash } = card
    const answer = answers.review({ project: gate.project, transact: (_, decide) => decide(state, { kind: 'user', id: 'creator' }) },
      { ...id, revision, optionsHash, key: 'answer-' + revision,
        review: { likes: [{ id: 'short' }, { id: 'long' }], dislikes: [], reviewAgain: false, verdict: 'approve', primary: 'long' } })
    assert.ok(typeof answer === 'object')
    const review = { ...id, revision, evidenceHash, reviewer: 'creator', optionsHash }
    const design = designs.find(({ option }) => option === 'long')!
    return { designs, review, order: { ...gate, ...id, revision, command_id: answer.command_id, design } }
  }
  let now = round(1, records)
  const { order } = now
  /** The creator approves the same option again, normally in its later version. Nobody has built from this round yet. */
  function replace(designs = replaced) {
    writeFileSync(file(replaced[1]), farther)
    now = round(2, designs)
    return now.order
  }
  const host: Host = {
    reader: { requests, current: () => ({ ...gate, version: 1, grant: 'viewer', ref: 'gate', review: now.review }) },
    designs: () => now.designs, grant: () => 'grant', locate: design => ({ served: design, path: file(design) }),
  }
  return { dir, host, order, replace }
}

/** One builder with its own files, and one target that serves the file that it wrote. */
function setup({ dir, host, order }: Omit<ReturnType<typeof choose>, 'replace'>, name: keyof typeof builders) {
  const root = join(dir, name), file = join(root, 'game.js')
  mkdirSync(root)
  // Every change of this ticket that landed, newest last.
  const landed = [keyOf(order)]
  let built = 0, runs = 0, ms = 10
  function inDb<T>(path: string, use: (db: DatabaseSync) => T) {
    using db = new DatabaseSync(join(root, path))
    return use(db)
  }
  /** Write the output of the saved receipt to the game file. An interruption leaves the first half. */
  function publish(interrupted = false, key = landed.at(-1)!) {
    const receipt = inDb('writer.db', db => findReceipt(db, key))
    assert.ok(typeof receipt === 'object' && 'output' in receipt && receipt.output)
    writeFileSync(file, interrupted ? receipt.output.slice(0, receipt.output.length / 2) : receipt.output)
    if (interrupted) throw Error('writer stopped')
    return receipt
  }
  const writer = (interrupted: boolean): Writer => ({
    async take(order, path) {
      inDb('writer.db', db => consume(db, order, path, design => { built++; return builders[name](design) }))
      return publish(interrupted, keyOf(order))
    },
    find: async key => inDb('writer.db', db => findReceipt(db, key)),
    refuse: async key => inDb('writer.db', db => refuse(db, key)),
  })
  async function build(interrupted = false) {
    using db = new DatabaseSync(join(root, 'host.db'))
    return await handOver(gate, host, writer(interrupted), db)
  }

  const measure = () => sha(readFileSync(file)), log: (Served & { ms: number })[] = []
  /** The target starts to serve the file that is there now. */
  const serve = () => { log.push({ deployment: 'D', at: log.length + 1, build: measure(), changes: [...landed], enabled: true, ms: ++ms }) }
  /** Read the file now and play exactly these bytes. */
  function play({ check, expected }: Jumps = jumps) {
    const startedMs = ++ms, bytes = readFileSync(file)
    const { status, stdout } = spawnSync(process.execPath, ['-', ...controls], { input: bytes, encoding: 'utf8' })
    const trail = status === 0 ? stdout.trim() : 'no game'
    const run: Run = { target: 'play', cohort: 'players', build: sha(bytes), check, passed: trail === expected, independent: true,
      receipt: 'run ' + ++runs, startedMs, endedMs: ++ms }
    return { trail, run }
  }
  const last = () => log.at(-1)!, land = (order: Order) => { landed.push(keyOf(order)) }
  const owners: Owners = {
    nowMs: () => ++ms,
    landing: branch => ({ branch, landed: true, changes: [...landed] }),
    // It measures the file again each time. Its history knows only what it started to serve.
    controller: target => ({ target, deployment: 'D', at: last().at, build: measure(), changes: last().changes }),
    exposure: (target, cohort) => ({ target, cohort, enabled: true, at: last().at }),
    history: (target, cohort, fromMs, toMs) => ({ target, cohort, fromMs, toMs, complete: true,
      states: log.slice(log.findLastIndex(row => row.ms <= fromMs)).map(({ ms: _, ...state }) => state) }),
    check: async () => play().run,
  }
  const step = { scope: 'game', ref: '7', generation: '1', outcome: 'O1', version: 1, workKey: 'jump' }
  let current = step, set: PromiseSet = { scope: 'game', ref: '7', generation: '1', version: 'links', complete: true,
    agreements: [{ ...step, end, agreedMs: 5 }], steps: [{ ...step, status: 'active' }] }
  // The approved round that the host's list was made for.
  let covers = order.revision
  /** The host's own decision, simulated: the outcome gets a second version with this check. The first one stays in the list. */
  function promise(check: string) {
    current = { ...step, version: 2 }
    set = { ...set, version: 'links-2', agreements: [...set.agreements, { ...current, end: { ...end, check }, agreedMs: ++ms }],
      steps: [{ ...step, status: 'replaced' }, { ...current, status: 'active' }] }
  }
  /** The host compares its round with the one that is approved now. While they differ it has not decided, so its list is not complete. */
  function compare() {
    const review = { request_id: order.request_id, revision: covers, verdict: 'approved' }
    set = { ...set, complete: isDeepStrictEqual(readGateReview(gate, host.reader), { step: gate.step, review }) }
  }
  /** The host has decided which promise this round belongs to. */
  const resolve = (round: Order) => { covers = round.revision; compare() }
  async function look(run?: Run) {
    using db = new DatabaseSync(join(root, 'seen.db'))
    return await observe(current, set, { ...owners, ...(run && { check: async () => run }) }, db)
  }
  const assess = () => inDb('seen.db', db => credit(current, set, owners, db))
  /** Open the saved checks again. Met or not, the receipt of the earned check or the reason, and the continuity. */
  function now() {
    const { result: { steps: [row] }, continuity } = assess()
    return [row.met, row.met === true ? row.earned?.receipt : row.reason, continuity]
  }
  /** What the files keep for the first version: its saved checks and the writer's receipt. */
  const past = () => [inDb('seen.db', db => db.prepare('SELECT * FROM observations WHERE step=? ORDER BY id').all(JSON.stringify(Object.values(step)))),
    inDb('writer.db', db => findReceipt(db, keyOf(order)))]
  return { root, file, build, publish, serve, play, land, promise, compare, resolve, look, assess, now, past, set: () => set, built: () => built }
}

test('two builders consume the same approved jump, and only the one that plays it earns credit', async t => {
  const choice = choose(t), good = setup(choice, 'chosen'), bad = setup(choice, 'short default')
  const key = keyOf(choice.order), { digest, bytes } = records[1]
  for (const [world, tiles] of [[good, 2], [bad, 1]] as const) {
    // The choice, the command, the digest and the receipt say the same about both builders. Only the output differs.
    assert.deepEqual(await world.build(), { kind: 'consumed', order: choice.order, receipt: { key, digest, bytes, output: game(tiles) } })
    world.serve()
    assert.deepEqual(world.now(), [null, 'no evidence', 'no check'], 'a receipt and a served file are no check')
  }
  assert.deepEqual([good.play().trail, bad.play().trail], [expected, '0 1 2'])
  for (const world of [good, bad]) assert.equal(await world.look(), 'saved')
  assert.deepEqual([good.now(), bad.now()], [[true, 'run 2', 'steady'], [false, 'check failed', 'steady']])

  // Control: a session that trusts the receipt and never plays credits the short default.
  const trusting = setup(choose(t), 'short default'), result = await trusting.build()
  trusting.serve()
  await trusting.look({ ...trusting.play().run, passed: result.kind === 'consumed' && result.receipt.digest === digest })
  assert.deepEqual(trusting.now(), [true, 'run 1', 'steady'])
})

test('a replay keeps the chosen input, the first receipt and the first proof', async t => {
  const choice = choose(t), world = setup(choice, 'chosen'), first = await world.build()
  world.serve()
  await world.look()
  const earned = world.now()
  assert.deepEqual(earned, [true, 'run 1', 'steady'])
  // The proof is in the saved file and nowhere else.
  const saved = join(world.root, 'seen.db'), away = saved + '.away'
  renameSync(saved, away)
  assert.deepEqual(world.now(), [null, 'no evidence', 'no check'])
  renameSync(away, saved)
  // First the host still has the receipt. Then it lost its file, so the same order reaches the writer again.
  for (const lost of [false, true]) {
    if (lost) rmSync(join(world.root, 'host.db'))
    assert.deepEqual([await world.build(), world.now()], [first, earned])
  }
  assert.deepEqual([world.built(), readFileSync(join(choice.dir, 'long'), 'utf8')], [1, 'A jump crosses 2 tiles.'])
})

test('a half written file earns nothing although its receipt is found, and the complete one does', async t => {
  const world = setup(choose(t), 'chosen')
  assert.deepEqual(await world.build(true), { kind: 'held', reason: 'unresolved' })
  // The receipt was saved before the writer stopped, so the next call finds it. The file is still broken.
  assert.equal((await world.build()).kind, 'consumed')
  world.serve()
  assert.equal(world.play().trail, 'no game')
  await world.look()
  assert.deepEqual(world.now(), [false, 'check failed', 'steady'])
  // The writer writes the saved output again. It builds nothing new, and the earlier failure needs a new check.
  world.publish()
  world.serve()
  assert.deepEqual(world.now(), [null, 'no evidence', 'changed'])
  await world.look()
  assert.deepEqual([world.now(), world.built()], [[true, 'run 3', 'steady'], 1])
})

test('a file that changes after it was served earns nothing, before and after the check', async t => {
  for (const played of [false, true]) {
    const world = setup(choose(t), 'chosen')
    await world.build()
    world.serve()
    if (played) {
      await world.look()
      assert.deepEqual(world.now(), [true, 'run 1', 'steady'])
    }
    // Also a file that plays well is not the one that was served.
    for (const text of [game(1), game(2) + '// changed\n']) {
      writeFileSync(world.file, text)
      if (!played) await world.look()
      assert.deepEqual(world.now(), [null, 'no evidence', 'changed'], text)
    }
  }
})

test('a good file that is there only while somebody plays earns nothing for the served one', async t => {
  const world = setup(choose(t), 'short default')
  await world.build()
  world.serve()
  const served = readFileSync(world.file)
  writeFileSync(world.file, game(2))
  const { trail, run } = world.play()
  writeFileSync(world.file, served)
  await world.look(run)
  // The play passed and the target never changed. Only the digest of the played bytes shows that it was another file.
  assert.deepEqual([trail, world.now()], [expected, [null, 'evidence does not match', 'steady']])
})

test('a replaced design needs the check of its own order, because the old check still credits the first design', async t => {
  for (const own of [false, true]) {
    const choice = choose(t), world = setup(choice, 'chosen'), keyA = keyOf(choice.order)
    await world.build()
    world.serve()
    const old = world.play()
    assert.equal(await world.look(old.run), 'saved')
    assert.deepEqual([old.trail, world.now()], [expected, [true, 'run 1', 'steady']])
    const { result: { steps: [first] }, evidence } = world.assess(), past = world.past()
    assert.ok(first.met && first.earned)

    // A new round approves version 2 of the same option. The target does not move, and nobody has built from it.
    const order = choice.replace(), key = keyOf(order), mine = checkOf(key)
    assert.deepEqual([order.revision, order.design.option, order.design.version, key === keyA], [2, 'long', 'v2', false])
    // Until the host changes the promise, nothing here knows about the new design. The old proof still holds.
    assert.deepEqual([world.now(), checkEarned(first.earned, world.set(), evidence).state], [[true, 'run 1', 'steady'], 'holds'])

    world.promise(own ? mine.check : check)
    assert.deepEqual(world.now(), [null, 'no evidence', 'no check'], 'the saved check belongs to the first version')
    // First the old result is read again, and then the old check is run again. Both played the first design.
    await world.look(old.run)
    const again = world.now(), fresh = world.play()
    await world.look(fresh.run)
    assert.equal(fresh.trail, expected)
    if (!own) {
      // The limit: with the old check in the new promise, the first design earns credit for the second one.
      assert.deepEqual([again, world.now()], [[true, 'run 1', 'steady'], [true, 'run 2', 'steady']])
      continue
    }
    const wrong = [null, 'evidence does not match', 'steady']
    assert.deepEqual([again, world.now(), world.now()], [wrong, wrong, wrong])
    // The new check on the old build sees the wrong jump.
    await world.look(world.play(mine).run)
    assert.deepEqual(world.now(), [false, 'check failed', 'steady'])

    const built = await world.build()
    assert.deepEqual(built, { kind: 'consumed', order, receipt: { key, digest: sha(farther), bytes: farther.length, output: game(3) } })
    world.land(order)
    assert.deepEqual(world.now(), [false, 'not served', 'changed'], 'landed, but the target does not serve it yet')
    world.serve()
    assert.deepEqual(world.now(), [null, 'no evidence', 'changed'], 'a new build needs a new check')
    // Neither the old check nor a pass of the same jumps for the other order says anything about this promise.
    for (const other of [jumps, checkOf(keyA)]) {
      const { trail, run } = world.play(other)
      await world.look(run)
      assert.deepEqual([trail, run.passed, world.now()], [mine.expected, other !== jumps, wrong])
    }
    const last = world.play(mine)
    await world.look(last.run)
    assert.deepEqual([last.trail, world.now()], [mine.expected, [true, 'run 6', 'steady']])
    const { result } = world.assess(), [second] = result.steps
    assert.ok(result.accepted && second.met && second.earned)
    assert.deepEqual([first.earned.at, second.earned.at, second.earned.version, second.earned.end.check], [1, 2, 2, mine.check])
    // The first version is over. Its saved check, receipt and proof are as they were.
    assert.deepEqual([world.past(), checkEarned(first.earned, world.set(), evidence).state], [past, 'ended'])
    assert.deepEqual([first.earned.receipt, first.earned.end.check, world.built()], ['run 1', check, 2])
  }
})

test('an approved round without a decided promise withholds the old result, whether the design changed or not', async t => {
  for (const designs of [records, replaced]) {
    const choice = choose(t), world = setup(choice, 'chosen'), same = designs === records
    await world.build()
    world.serve()
    const old = world.play()
    await world.look(old.run)
    const { result: { steps: [first] } } = world.assess()
    assert.ok(first.met && first.earned)
    const { earned } = first
    /** Whether the ticket is accepted now, and the state of the first proof. */
    const state = () => { const { result, evidence } = world.assess(); return [result.accepted, checkEarned(earned, world.set(), evidence).state] }
    world.compare()
    assert.deepEqual(state(), [true, 'holds'])

    // Both rounds give a new order key. So the key alone cannot say if the promise changed.
    const order = choice.replace(designs)
    assert.deepEqual([keyOf(order) === keyOf(choice.order), isDeepStrictEqual(order.design, choice.order.design)], [false, same])
    assert.deepEqual(state(), [true, 'holds'], 'the control: a host that does not compare keeps the old result')
    world.compare()
    assert.deepEqual(state(), [null, 'unknown'])

    if (same) {
      // The host says that it is still the first promise. Its check and the build fit, so the first result counts again.
      world.resolve(order)
      assert.deepEqual([state(), world.now(), world.set().agreements.length, world.built()], [[true, 'holds'], [true, 'run 1', 'steady'], 1, 1])
      continue
    }
    // Neither another look at the first design nor the first round once more decides anything.
    await world.look(world.play().run)
    world.resolve(choice.order)
    assert.deepEqual(state(), [null, 'unknown'])

    // The host says that it is a new promise, and agrees on the check of this order.
    const mine = checkOf(keyOf(order))
    world.promise(mine.check)
    assert.deepEqual(state(), [null, 'unknown'], 'an agreement alone does not say which round the list is for')
    world.resolve(order)
    assert.deepEqual([state(), world.now()], [[null, 'ended'], [null, 'no evidence', 'no check']])
    await world.look(old.run)
    assert.deepEqual([state(), world.now()], [[null, 'ended'], [null, 'evidence does not match', 'steady']], 'the earlier check')
    await world.look(world.play(mine).run)
    assert.deepEqual([state(), world.now()], [[false, 'ended'], [false, 'check failed', 'steady']], 'the stale build')

    await world.build()
    world.land(order)
    world.serve()
    const last = world.play(mine)
    await world.look(last.run)
    assert.deepEqual([last.trail, state(), world.now()], [mine.expected, [true, 'ended'], [true, last.run.receipt, 'steady']])
  }
})
