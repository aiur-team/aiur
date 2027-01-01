// node --test components/group-workflow/examples/chosen-play.test.mts
// Request, the gate display, the handoff, the writer's receipt, the saved checks and the acceptance decision are real. So are the SQLite
// files, the design files, the game file and the process that plays it.
// The identities, grants, design source, landing, controller, exposure, history, clock and interruption are simulated. Nothing is deployed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { credit, observe, type Owners, type Run, type Served } from '../../group-tickets/examples/served-evidence.mts'
import type { PromiseSet } from '../../group-tickets/src/acceptance.ts'
import { request, type Project } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import type { GateReader } from '../review.ts'
import { consume, evidenceOf, findReceipt, handOver, keyOf, refuse, type Design, type Host, type Writer } from './chosen-input.mts'

const sha = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
const gate = { project: 'game', run: 'run-1', definition: 'def-1', step: 'build' }
const designs = [['short', 'A jump crosses 1 tile.'], ['long', 'A jump crosses 2 tiles.']].map(([option, text]) => ({ text, record: {
  option, service: 'design', accountRef: 'studio', artifactId: 'jumps/' + option, version: 'v1', format: 'text/plain',
  sourceRef: 'studio-' + option, bytes: text.length, digest: sha(text) } satisfies Design }))
const records = designs.map(({ record }) => record)

// Worked out by hand from the approved text, never from a build: start on tile 0, cross 2 tiles to 2, cross 2 more to 4.
// The short default reaches only 0, 1, 2 with the same controls.
const controls = ['jump', 'jump'], expected = '0 2 4'
const definition = 'Two jumps from tile 0 land on tile 2 and then on tile 4', check = 'jumps@' + sha(definition).slice(0, 8)
const end = { kind: 'live', branch: 'main', target: 'play', cohort: 'players', check } as const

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
  const evidenceHash = evidenceOf(records), id = { request_id: 'jump', revision: 1 }
  request.open(requests, { ...id, key: 'ask', evidenceHash, question: 'Which jump?', options: [],
    review: { mode: 'multiple', cards: [{ id: 'short', label: 'Short' }, { id: 'long', label: 'Long' }] }, responder: { user: 'creator' },
    blocking: true, requiredEffect: { step: gate.step, reason: 'The builder needs one jump' } })
  const card = request.read(requests, id.request_id)
  assert.ok(typeof card === 'object')
  const { optionsHash } = card
  const answer = answers.review({ project: gate.project, transact: (_, decide) => decide(state, { kind: 'user', id: 'creator' }) },
    { ...id, optionsHash, key: 'answer',
      review: { likes: [{ id: 'short' }, { id: 'long' }], dislikes: [], reviewAgain: false, verdict: 'approve', primary: 'long' } })
  assert.ok(typeof answer === 'object')
  const review = { ...id, evidenceHash, reviewer: 'creator', optionsHash }
  const host: Host = {
    reader: { requests, current: () => ({ ...gate, version: 1, grant: 'viewer', ref: 'gate', review }) },
    designs: () => records, grant: () => 'grant', locate: design => ({ served: design, path: join(dir, design.option) }),
  }
  return { dir, host, order: { ...gate, ...id, command_id: answer.command_id, design: records[1] } }
}

/** One builder with its own files, and one target that serves the file that it wrote. */
function setup({ dir, host, order }: ReturnType<typeof choose>, name: keyof typeof builders) {
  const root = join(dir, name), file = join(root, 'game.js'), key = keyOf(order)
  mkdirSync(root)
  let built = 0, runs = 0, ms = 10
  function inDb<T>(path: string, use: (db: DatabaseSync) => T) {
    using db = new DatabaseSync(join(root, path))
    return use(db)
  }
  /** Write the output of the saved receipt to the game file. An interruption leaves the first half. */
  function publish(interrupted = false) {
    const receipt = inDb('writer.db', db => findReceipt(db, key))
    assert.ok(typeof receipt === 'object' && 'output' in receipt && receipt.output)
    writeFileSync(file, interrupted ? receipt.output.slice(0, receipt.output.length / 2) : receipt.output)
    if (interrupted) throw Error('writer stopped')
    return receipt
  }
  const writer = (interrupted: boolean): Writer => ({
    async take(order, path) {
      inDb('writer.db', db => consume(db, order, path, design => { built++; return builders[name](design) }))
      return publish(interrupted)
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
  const serve = () => { log.push({ deployment: 'D', at: log.length + 1, build: measure(), changes: [key], enabled: true, ms: ++ms }) }
  /** Read the file now and play exactly these bytes. */
  function play() {
    const startedMs = ++ms, bytes = readFileSync(file)
    const { status, stdout } = spawnSync(process.execPath, ['-', ...controls], { input: bytes, encoding: 'utf8' })
    const trail = status === 0 ? stdout.trim() : 'no game'
    const run: Run = { target: 'play', cohort: 'players', build: sha(bytes), check, passed: trail === expected, independent: true,
      receipt: 'run ' + ++runs, startedMs, endedMs: ++ms }
    return { trail, run }
  }
  const last = () => log.at(-1)!
  const owners: Owners = {
    nowMs: () => ++ms,
    landing: branch => ({ branch, landed: true, changes: [key] }),
    // It measures the file again each time. Its history knows only what it started to serve.
    controller: target => ({ target, deployment: 'D', at: last().at, build: measure(), changes: [key] }),
    exposure: (target, cohort) => ({ target, cohort, enabled: true, at: last().at }),
    history: (target, cohort, fromMs, toMs) => ({ target, cohort, fromMs, toMs, complete: true,
      states: log.slice(log.findLastIndex(row => row.ms <= fromMs)).map(({ ms: _, ...state }) => state) }),
    check: async () => play().run,
  }
  const step = { scope: 'game', ref: '7', generation: '1', outcome: 'O1', version: 1, workKey: 'jump' }
  const set: PromiseSet = { scope: 'game', ref: '7', generation: '1', version: 'links', complete: true,
    agreements: [{ ...step, end, agreedMs: 5 }], steps: [{ ...step, status: 'active' }] }
  async function look(run?: Run) {
    using db = new DatabaseSync(join(root, 'seen.db'))
    return await observe(step, set, { ...owners, ...(run && { check: async () => run }) }, db)
  }
  /** Open the saved checks again. Met or not, the receipt of the earned check or the reason, and the continuity. */
  const now = () => inDb('seen.db', db => {
    const { result: { steps: [row] }, continuity } = credit(step, set, owners, db)
    return [row.met, row.met === true ? row.earned?.receipt : row.reason, continuity]
  })
  return { root, file, build, publish, serve, play, look, now, built: () => built }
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
