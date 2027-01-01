// node --test components/group-tickets/examples/served-evidence.test.mts
// The acceptance decision, the SQLite file of the observations and the build files that the session opens are real.
// The controller, its history, the exposure, the session and the clock are simulated. Nothing is deployed.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { acceptance, checkEarned, type Earned, type Evidence, type PromiseSet } from '../src/acceptance.ts'
import { repair } from '../src/repair.ts'
import { credit, observe, type History, type Owners, type Run, type Served } from './served-evidence.mts'

const definition = 'Open the door of level 7', check = 'door@' + createHash('sha256').update(definition).digest('hex').slice(0, 8)
const end = { kind: 'live', branch: 'main', target: 'play', cohort: 'players', check } as const
const A = { build: 'A', changes: ['c1'], enabled: true }, B = { ...A, build: 'B' }, off = { ...A, enabled: false }
type Options = { scope?: string, agreedMs?: number, first?: typeof A, shared?: string }

/** One project whose target starts with `first`. `shared` is the folder of another project that uses the same file. */
function setup(t: TestContext, { scope = 'game', agreedMs = 5, first = A, shared }: Options = {}) {
  const root = shared ?? mkdtempSync(join(tmpdir(), 'served-'))
  if (!shared) t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const build of ['A', 'B']) writeFileSync(join(root, build), 'The door opens')
  const step = { scope, ref: '7', generation: '1', outcome: 'O1', version: 1, workKey: 'door' }
  const set: PromiseSet = { scope, ref: '7', generation: '1', version: 'links', complete: true,
    agreements: [{ ...step, end, agreedMs }], steps: [{ ...step, status: 'active' }] }
  let ms = 10, runs = 0
  const log: (Served & { ms: number })[] = [{ ms: 0, deployment: 'D1', at: 1, ...first }]
  const last = () => log.at(-1)!
  /** Change the target. Its revision goes up unless the controller misses the change. */
  const change = (state: Partial<Served>, missed = false) => { log.push({ ...last(), at: last().at + (missed ? 0 : 1), ...state, ms: ++ms }) }
  /** B was there and went away again in this one millisecond, and the controller missed both. */
  const flicker = (at: number) => { for (const build of ['B', 'A']) log.push({ ...last(), build, ms: at }) }
  const setClock = (to: number) => { ms = to }
  /** An ordinary session opens the file of the build that it is sent to. `during` happens while it plays. */
  async function play(during = () => {}): Promise<Run> {
    const startedMs = ++ms, { build } = last(), page = readFileSync(join(root, build), 'utf8')
    during()
    return { target: 'play', cohort: 'players', build, check, passed: page === 'The door opens', independent: true,
      receipt: 'run ' + ++runs, startedMs, endedMs: ++ms }
  }
  const owners: Owners = {
    nowMs: () => ++ms,
    landing: branch => ({ branch, landed: true, changes: ['c1'] }),
    controller: target => { const { deployment, at, build, changes } = last(); return { target, deployment, at, build, changes } },
    exposure: (target, cohort) => ({ target, cohort, enabled: last().enabled, at: last().at }),
    history(target, cohort, fromMs, toMs): History {
      const rows = log.slice(log.findLastIndex(row => row.ms <= fromMs)).filter(row => row.ms <= toMs)
      return { target, cohort, fromMs, toMs, complete: true, states: rows.map(({ ms, ...state }) => state) }
    },
    check: () => play(),
  }
  // Each call opens the file again, as after a restart.
  async function look(other: Partial<Owners> = {}) {
    using db = new DatabaseSync(join(root, 'seen.db'))
    return await observe(step, set, { ...owners, ...other }, db)
  }
  function judge(other: Partial<Owners> = {}, links = set) {
    using db = new DatabaseSync(join(root, 'seen.db'))
    return credit(step, links, { ...owners, ...other }, db)
  }
  /** The short answer: met or not, the earned revision or the reason, and the continuity. */
  function now(other?: Partial<Owners>) {
    const { result: { steps: [row] }, continuity } = judge(other)
    return [row.met, row.met === true ? row.earned?.at : row.reason, continuity]
  }
  return { root, step, set, log, last, change, flicker, setClock, play, owners, look, judge, now }
}
type World = ReturnType<typeof setup>

/** Control: the host compares only build and switch before and after the check, and uses the present revision. */
function endpointsOnly({ step, set, log, owners }: World, run: Run) {
  const [before, after] = [log[0], log.at(-1)!], same = before.build === after.build && before.enabled === after.enabled
  const { startedMs, endedMs, ...use } = run, { deployment, ...serving } = owners.controller('play')!
  return acceptance(step, set, [{ ...step, observedMs: startedMs, facts: { kind: 'live', landing: owners.landing('main'), serving,
    exposure: owners.exposure('play', 'players'), use: same ? { ...use, at: serving.at } : null } }]).accepted === true
}
const unproven = (continuity: string) => [null, 'no evidence', continuity]
const down = () => { throw Error('down') }

test('a stable build earns its own revision, also after the file is opened again', async t => {
  const w = setup(t)
  assert.deepEqual(w.now(), unproven('no check'))
  assert.equal(await w.look(), 'saved')
  const { result, seen } = w.judge(), { observedMs } = w.judge().evidence[0]
  assert.equal(result.accepted, true)
  assert.deepEqual(result.steps, [{ ...w.step, met: true, earned: { ...w.step, end, at: 1, observedMs, receipt: 'run 1' } }])
  assert.deepEqual([seen?.build, seen?.at, seen?.receipt], ['A', 1, 'run 1'])
  assert.ok(seen && observedMs < seen.startedMs)
  assert.deepEqual(w.judge().result, result)
})

test('A to B and back to A during the check earns nothing, and the endpoints alone credit it', async t => {
  // The second controller misses both changes, so only the history shows them.
  for (const missed of [false, true]) {
    const w = setup(t), run = await w.play(() => { w.change(B, missed); w.change(A, missed) })
    await w.look({ check: async () => run })
    assert.equal(w.last().at, missed ? 1 : 3)
    assert.deepEqual(w.now(), unproven('changed'))
    assert.equal(w.judge().seen, null)
    assert.equal(endpointsOnly(w, run), true)
    // A new check of what is there now earns it.
    await w.look()
    assert.deepEqual(w.now(), [true, w.last().at, 'steady'])
  }
})

test('a change in the same millisecond as the start or the end of the check is not lost', async t => {
  const start = setup(t), run = await start.play(() => start.flicker(start.owners.nowMs() - 1))
  await start.look({ check: async () => run })
  assert.deepEqual(start.now(), unproven('changed'))
  // It comes right after the history of the check was read.
  const end = setup(t)
  await end.look({ history(...range) { const found = end.owners.history(...range); end.flicker(range[3]); return found } })
  assert.deepEqual(end.now(), unproven('changed'))
})

test('of all short histories during a check only the steady ones earn', async t => {
  const states = { A, B, off }, names = Object.keys(states) as (keyof typeof states)[]
  const paths = (path: typeof names): (typeof names)[] =>
    [path, ...(path.length === 4 ? [] : names.filter(name => name !== path.at(-1)).flatMap(name => paths([...path, name])))]
  const all = names.flatMap(name => paths([name]))
  assert.equal(all.length, 45)
  for (const missed of [false, true]) {
    const answers: Record<string, number> = {}, credited: string[] = [], endpoints: string[] = []
    for (const path of all) {
      const w = setup(t, { first: states[path[0]] }), run = await w.play(() => { for (const name of path.slice(1)) w.change(states[name], missed) })
      await w.look({ check: async () => run })
      const [met, reason, continuity] = w.now(), answer = [met === true ? 'earned' : reason, continuity].join(', ')
      answers[answer] = (answers[answer] ?? 0) + 1
      if (met === true) credited.push(path.join(' '))
      if (endpointsOnly(w, run)) endpoints.push(path.join(' '))
    }
    // B has the change too. If it is there all the time, the session saw B and B is right.
    assert.deepEqual(credited, ['A', 'B'])
    assert.deepEqual(endpoints, ['A', 'A B A', 'A B off A', 'A off A', 'A off B A', 'B', 'B A B', 'B A off B', 'B off A B', 'B off B'])
    // The one that does not match is off all the time, although its check passed.
    assert.deepEqual(answers, { 'earned, steady': 2, 'no evidence, changed': 28, 'not switched on, changed': 14, 'evidence does not match, steady': 1 })
  }
})

test('each fact counts alone when it changes and comes back unnoticed', async t => {
  const changes: [Partial<Served>, Partial<Served>][] = [[{ deployment: 'D2' }, { deployment: 'D1' }], [{ changes: ['c1', 'c2'] }, { changes: ['c1'] }],
    [{ enabled: false }, { enabled: true }], [{ build: 'B' }, { build: 'A' }], [{ at: 2 }, { at: 1 }]]
  for (const [there, back] of changes) {
    const change = (w: World) => { w.change(there, true); w.change(back, true) }, name = JSON.stringify(there)
    const during = setup(t), after = setup(t), run = await during.play(() => change(during))
    await during.look({ check: async () => run })
    assert.deepEqual(during.now(), unproven('changed'), name)
    await after.look()
    change(after)
    assert.deepEqual(after.now(), unproven('changed'), name)
  }
})

test('another form of the same facts is no change', async t => {
  const w = setup(t, { first: { ...A, changes: ['c1', 'c2'] } }), { history, controller } = w.owners
  // As node:sqlite returns a row: without a prototype. The changes come in another order and one comes twice, and a field is added.
  const other = <T extends Served | NonNullable<ReturnType<Owners['controller']>>>(row: T): T =>
    Object.assign(Object.create(null), row, { changes: [...row.changes, 'c2'].reverse(), note: 'extra' })
  const forms: Partial<Owners>[] = [{ controller: target => other(controller(target)!) },
    { history: (...range) => { const found = history(...range)!, [first] = found.states; return { ...found, states: [first, other(first)] } } }]
  for (const form of forms) {
    await w.look(form)
    assert.deepEqual(w.now(form), [true, 1, 'steady'])
  }
})

test('a later change ends the credit and leaves what was seen', async t => {
  const later: [string, unknown[], (w: World) => void][] = [
    ['another build', unproven('changed'), w => w.change(B)],
    ['back again', unproven('changed'), w => { w.change(B); w.change(A) }],
    ['back again, and the controller misses it', unproven('changed'), w => { w.change(B, true); w.change(A, true) }],
    ['a build without the change', [false, 'not served', 'changed'], w => w.change({ build: 'C', changes: [] })],
    ['switched off', [false, 'not switched on', 'changed'], w => w.change(off)],
    ['a new deployment that counts from the start', unproven('changed'), w => w.change({ deployment: 'D2', at: 1 })],
  ]
  for (const [name, expected, act] of later) {
    const w = setup(t)
    await w.look()
    act(w)
    assert.deepEqual(w.now(), expected, name)
    const { seen } = w.judge()
    assert.deepEqual([seen?.build, seen?.at], ['A', 1], name)
  }
  // The change comes after the controller and the switch were read.
  const w = setup(t), { exposure } = w.owners
  await w.look()
  assert.deepEqual(w.now({ exposure(...place) { const now = exposure(...place); w.change(B); return now } }), unproven('changed'))
  // The history of the later time is steady, and the controller already says something else.
  const ahead = setup(t), { controller } = ahead.owners
  await ahead.look()
  for (const fact of [{ deployment: 'D2' }, { changes: ['c1', 'c2'] }])
    assert.deepEqual(ahead.now({ controller: target => ({ ...controller(target)!, ...fact }) }), unproven('changed'))
})

test('incomplete history is unknown, during the check and after it', async t => {
  const broken: [string, (history: History) => History | null][] = [
    ['not complete', h => ({ ...h, complete: false })], ['no answer', () => null], ['no state', h => ({ ...h, states: [] })],
    ['starts too late', h => ({ ...h, fromMs: h.fromMs + 1 })], ['ends too early', h => ({ ...h, toMs: h.toMs - 1 })],
    ['another target', h => ({ ...h, target: 'staging' })], ['another audience', h => ({ ...h, cohort: 'staff' })], ['reader fails', down],
    ['a lost state', h => ({ ...h, states: [null!] })], ['lost states', h => ({ ...h, states: null! })],
    ...(['deployment', 'at', 'build', 'changes', 'enabled'] as const).map((fact): [string, (h: History) => History] =>
      ['no ' + fact, h => ({ ...h, states: h.states.map(state => ({ ...state, [fact]: null })) })]),
  ]
  for (const [name, damage] of broken) {
    const w = setup(t), history: Owners['history'] = (...range) => damage(w.owners.history(...range)!)
    await w.look({ history })
    assert.deepEqual([w.now(), w.judge().seen], [unproven('unknown'), null], name)
    // Nothing is stuck. The next check has its history.
    await w.look()
    assert.deepEqual([w.now({ history }), w.judge({ history }).seen?.at], [unproven('unknown'), 1], name)
    assert.deepEqual(w.now(), [true, 1, 'steady'], name)
  }
})

test('a disabled feature is known, and an unreadable one is not', async t => {
  const w = setup(t, { first: off })
  assert.deepEqual(w.now(), [false, 'not switched on', 'no check'])
  assert.deepEqual(w.now({ exposure: () => null }), unproven('no check'))
  // Missing history does not hide that it is off now.
  w.change(A)
  await w.look({ history: () => null })
  w.change(off)
  assert.deepEqual(w.now({ history: () => null }), [false, 'not switched on', 'unknown'])
  assert.deepEqual(w.now(), [false, 'not switched on', 'changed'])

  const on = setup(t)
  await on.look()
  for (const reader of ['controller', 'exposure'] as const) {
    for (const answer of [() => null, down]) assert.deepEqual(on.now({ [reader]: answer }), unproven('unknown'), reader)
  }
  // A fact that both sides miss is not the same fact.
  const anonymous: Partial<Owners> = { controller: target => ({ ...on.owners.controller(target)!, deployment: null! }),
    history: (...range) => { const found = on.owners.history(...range)!; return { ...found, states: found.states.map(state => ({ ...state, deployment: null! })) } } }
  await on.look(anonymous)
  assert.deepEqual(on.now(anonymous), unproven('unknown'))
  await on.look()
  for (const answer of [() => null, down]) assert.deepEqual(on.now({ landing: answer }), unproven('steady'))
  // The clock went back after a restart.
  assert.deepEqual(on.now({ nowMs: () => 1 }), unproven('unknown'))
  assert.deepEqual(on.now(), [true, 1, 'steady'])
})

test('a check of something else earns nothing', async t => {
  const wrong: [Partial<Run>, unknown[]][] = [
    ...[{ check: 'door@old' }, { build: 'B' }, { cohort: 'staff' }, { target: 'staging' }, { independent: false }, { receipt: '' }]
      .map((change): [Partial<Run>, unknown[]] => [change, [null, 'evidence does not match', 'steady']]),
    [{ passed: false }, [false, 'check failed', 'steady']],
  ]
  for (const [change, expected] of wrong) {
    const w = setup(t)
    await w.look({ check: async () => ({ ...await w.play(), ...change }) })
    assert.deepEqual(w.now(), expected, JSON.stringify(change))
  }
})

test('a check with impossible times is not saved and hides no later one', async t => {
  for (const times of [{ startedMs: 1e9 }, { startedMs: 1e9, endedMs: 1e9 }, { endedMs: 1e9 }, { endedMs: 0 }, { startedMs: NaN }]) {
    const w = setup(t)
    assert.equal(await w.look({ check: async () => ({ ...await w.play(), ...times }) }), 'failed')
    assert.deepEqual(w.now(), unproven('no check'))
    await w.look()
    assert.deepEqual(w.now(), [true, 1, 'steady'])
  }
})

test('a clock that was wrong for a while blocks nothing for good', async t => {
  const w = setup(t), failing = async () => ({ ...await w.play(), passed: false })
  w.setClock(500)
  await w.look()
  w.setClock(1e9)
  await w.look()
  w.setClock(100)
  // Nothing newer is saved, so this stays open and the earlier pass does not come back.
  assert.deepEqual(w.now(), unproven('unknown'))
  await w.look({ check: failing })
  assert.deepEqual(w.now(), [false, 'check failed', 'steady'])
  // The pass from before the wrong time is no longer in the future, and still cannot hide the newer failure.
  w.setClock(600)
  assert.deepEqual(w.now(), [false, 'check failed', 'steady'])
  // No row is in the future any more. Each read opens the file again.
  w.setClock(1e9 + 10)
  for (let i = 0; i < 2; i++) assert.deepEqual(w.now(), [false, 'check failed', 'steady'])
  await w.look()
  assert.deepEqual(w.now(), [true, 1, 'steady'])
  // A wrong clock in another project takes nothing away here.
  const other = setup(t, { scope: 'another', shared: w.root })
  other.setClock(1e9)
  await other.look()
  assert.deepEqual(w.now(), [true, 1, 'steady'])
})

/** A pass from 1000 to 1001, saved at 1002. Then the clock goes back to `to`. */
async function rollback(t: TestContext, to: number) {
  const w = setup(t)
  w.setClock(998)
  assert.equal(await w.look(), 'saved')
  w.setClock(to)
  return w
}

test('a clock that goes back a little cannot bring the earlier pass back', async t => {
  // The failure starts at 995. Its save is before, at and after the one of the pass.
  for (const endedMs of [997, 1001, 1005]) {
    const w = await rollback(t, 993)
    await w.look({ check: async () => { const run = { ...await w.play(), passed: false, endedMs }; assert.equal(run.startedMs, 995); w.setClock(endedMs); return run } })
    for (const ms of [1010, 1e9]) {
      w.setClock(ms)
      assert.deepEqual(w.now(), [false, 'check failed', 'steady'], endedMs + ' at ' + ms)
    }
    await w.look()
    assert.deepEqual(w.now(), [true, 1, 'steady'])
  }
  // With a normal clock the same times mean something else: this failure started before the pass and was only saved later, or found later.
  // The second save, or the second look, comes in the same millisecond as the first save.
  for (const found of [false, true]) {
    const w = setup(t)
    w.setClock(993)
    const run = { ...await w.play(), passed: false }, pass = async () => { w.setClock(998); await w.look(); w.setClock(1001); return run }
    if (found) await pass()
    await w.look({ check: found ? async () => run : pass })
    assert.deepEqual(w.now(), [true, 1, 'steady'])
  }
  // Another result was asked for before the pass and is saved between the start and the end of the failing check.
  const three = setup(t)
  /** The check ends now, and its save waits for the call. */
  const held = async (passed: boolean) => {
    let save = () => {}
    const done = three.look({ check: async () => { const run = { ...await three.play(), passed }; await new Promise<void>(next => { save = next }); return run } })
    await new Promise(setImmediate)
    return () => { save(); return done }
  }
  three.setClock(900)
  const first = await held(true)
  three.setClock(998)
  await three.look()
  three.setClock(993)
  const failing = await held(false)
  three.setClock(1005)
  assert.deepEqual([await first(), await failing()], ['saved', 'saved'])
  assert.deepEqual(three.now(), [false, 'check failed', 'steady'])
})

test('after the clock ran back an older pass that is saved late is unknown, never newer than the failure', async t => {
  const failing = (w: World) => async () => ({ ...await w.play(), passed: false })
  // One was there before someone asked for it. The other was asked for before the failure was saved.
  for (const late of [false, true]) {
    const w = setup(t)
    w.setClock(450)
    let pass = late ? undefined : await w.play()
    const save = async () => { w.setClock(500); await w.look({ check: failing(w) }); w.setClock(480) }
    if (!late) await save()
    await w.look({ check: async () => { if (!pass) { pass = await w.play(); await save() } return pass } })
    for (const ms of [490, 600]) {
      w.setClock(ms)
      assert.deepEqual([w.now(), w.judge().seen], [unproven('unknown'), null], late + ' at ' + ms)
    }
    // A check that starts now is newer, whatever it says.
    await w.look({ check: failing(w) })
    assert.deepEqual(w.now(), [false, 'check failed', 'steady'])
    await w.look()
    assert.deepEqual(w.now(), [true, 1, 'steady'])
    // The clock is past the lost time, so a result that was already there counts again.
    const ready = await w.play()
    await w.look({ check: async () => ready })
    assert.deepEqual([w.now(), w.judge().seen?.receipt], [[true, 1, 'steady'], ready.receipt])
  }
  // A new check counts at once after the clock ran back. Finding it a second time takes nothing away from it.
  const w = await rollback(t, 500)
  let run: Run
  // It starts in the millisecond in which someone asks for it.
  await w.look({ check: async () => { const now = await w.play(); return run = { ...now, startedMs: now.startedMs - 1 } } })
  await w.look({ check: async () => run })
  assert.deepEqual([w.now(), w.judge().seen?.startedMs], [[true, 1, 'steady'], run!.startedMs])
  // A result that was already there counts only from after the lost time, and that reaches to 1002 even if the clock ran back again from 500.
  w.setClock(300)
  await w.look()
  assert.deepEqual(w.now(), [true, 1, 'steady'])
  for (const startedMs of [800, 1002, 1003]) {
    w.setClock(startedMs - 1)
    const ready = await w.play()
    await w.look({ check: async () => ready })
    assert.deepEqual([ready.startedMs, w.now()], [startedMs, startedMs > 1002 ? [true, 1, 'steady'] : unproven('unknown')])
  }
})

test('a pass from before the clock ran back is not new when it is found again', async t => {
  // It starts at 1000 and is saved at 1002. The failure after it starts at 995.
  const w = setup(t)
  w.setClock(998)
  const old = { ...await w.play(), startedMs: 1000 }
  await w.look({ check: async () => old })
  w.setClock(993)
  await w.look({ check: async () => ({ ...await w.play(), passed: false }) })
  assert.deepEqual(w.now(), [false, 'check failed', 'steady'])
  // Someone asks before 1000, and the answer comes after it. So the old pass looks as if it started during the wait.
  w.setClock(998)
  await w.look({ check: async () => { w.setClock(1010); return old } })
  for (const ms of [1020, 1e9]) {
    w.setClock(ms)
    assert.deepEqual(w.now(), unproven('unknown'), String(ms))
  }
  await w.look()
  assert.deepEqual(w.now(), [true, 1, 'steady'])
})

test('two processes save in the order of their times, and a busy file saves nothing', async t => {
  const w = setup(t), file = join(w.root, 'seen.db')
  // Nobody else can save from the moment in which the time of this save is read.
  let played = false, locked = 0
  await w.look({ check: async () => { played = true; return await w.play() }, nowMs() {
    using other = new DatabaseSync(file)
    if (played) assert.throws(() => other.exec('BEGIN IMMEDIATE'), /locked/, String(++locked))
    return w.owners.nowMs()
  } })
  assert.deepEqual([locked, w.now()], [1, [true, 1, 'steady']])
  using busy = new DatabaseSync(file)
  busy.exec('BEGIN IMMEDIATE')
  assert.equal(await w.look(), 'failed')
  busy.exec('ROLLBACK')
  // The caller can keep its connection after a failure.
  using db = new DatabaseSync(file)
  assert.equal(await observe(w.step, w.set, { ...w.owners, check: async () => ({ ...await w.play(), endedMs: 1e9 }) }, db), 'failed')
  assert.equal(await observe(w.step, w.set, w.owners, db), 'saved')
  assert.deepEqual([w.now(), w.judge().seen?.receipt], [[true, 1, 'steady'], 'run 4'])
  // A transaction that the caller has open is not ours to end.
  db.exec('BEGIN')
  assert.deepEqual([await observe(w.step, w.set, w.owners, db), db.isTransaction], ['failed', true])
})

test('two results with one start are unknown, and the same result twice is one', async t => {
  const w = setup(t), run = await w.play(), history = () => null
  await w.look({ check: async () => run })
  // Its history cannot be read the second time. The first one still holds.
  await w.look({ check: async () => run, history })
  assert.deepEqual(w.now(), [true, 1, 'steady'])
  w.change({})
  assert.deepEqual(w.now(), unproven('changed'))

  for (const passed of [true, false]) {
    const v = setup(t), one = await v.play(), other = { ...one, passed: !passed, receipt: 'other' }
    await v.look({ check: async () => ({ ...one, passed }) })
    await v.look({ check: async () => other })
    assert.deepEqual([v.now(), v.judge().seen], [unproven('unknown'), null])
    await v.look()
    assert.deepEqual(v.now(), [true, 1, 'steady'])
  }
})

/** The proof of this moment. */
function proof(w: World, other: Partial<Owners> = {}) {
  const { result: { steps: [row] }, evidence } = w.judge(other)
  assert.ok(row.met === true && row.earned, JSON.stringify(row))
  return { earned: row.earned, evidence }
}
/** The check fails at `failedMs` on the same revision. What does that mean for this proof, and which repair does it start? */
function fails(w: World, earned: Earned, [fact]: Evidence[], failedMs: number) {
  assert.ok(fact.facts.kind === 'live' && fact.facts.use)
  const evidence = [{ ...fact, observedMs: failedMs, facts: { ...fact.facts, use: { ...fact.facts.use, passed: false, receipt: 'failed ' + failedMs } } }]
  const failure = { ...w.step, target: 'play', cohort: 'players', source: 'probe', receipt: 'failed ' + failedMs, at: earned.at, failedMs }
  const found = repair({ original: earned, failures: [failure], reserved: [], restored: [] }, w.set, { evidence, elsewhere: [], runs: [] })
  return [checkEarned(earned, w.set, evidence).state, found.state, found.state === 'open' ? found.key : undefined]
}

test('the same run read again after a restart keeps its first time, so a failure means the same and starts one repair', async t => {
  const w = setup(t)
  let run: Run | undefined
  const look = () => w.look({ check: async () => run ??= await w.play() })
  await look()
  const first = proof(w)
  w.setClock(24)
  await look()
  const again = proof(w), key = fails(w, first.earned, first.evidence, 33)[2]
  assert.deepEqual([first.earned.observedMs, again], [11, first])
  for (const { earned, evidence } of [first, again]) for (const ms of [18, 33]) assert.deepEqual(fails(w, earned, evidence, ms), ['regressed', 'open', key])

  // Both copies in one batch, with the evidence of a second step and without it.
  const sibling = { ...w.step, outcome: 'O2' }, both: PromiseSet = { ...w.set, agreements: [...w.set.agreements, { ...sibling, end, agreedMs: 5 }], steps: [...w.set.steps, { ...sibling, status: 'active' }] }
  const batch = (copy: Evidence[], ...rest: Evidence[]) => acceptance(w.step, both, [...first.evidence, ...copy, ...rest]).accepted, valid = { ...first.evidence[0], ...sibling }
  assert.deepEqual([batch([], valid), batch(again.evidence, valid), batch(again.evidence)], [true, true, null])

  // Control: the time of the last row.
  const last = { earned: { ...again.earned, observedMs: 25 }, evidence: [{ ...again.evidence[0], observedMs: 25 }] }
  assert.deepEqual(fails(w, last.earned, last.evidence, 18), ['unknown', 'unresolved', undefined])
  assert.notEqual(fails(w, last.earned, last.evidence, 33)[2], key)
  assert.equal(batch(last.evidence, valid), null)
})

test('a run of another version, a new run and a new assessment each keep their own time', async t => {
  const w = setup(t), old = await w.play()
  await w.look({ check: async () => old })
  const first = proof(w)
  w.change(B)
  await w.look({ check: async () => old })
  assert.deepEqual(w.now(), unproven('changed'))
  w.setClock(40)
  await w.look()
  const next = proof(w)
  assert.deepEqual([next.earned.at, next.earned.observedMs, next.earned.receipt], [2, 41, 'run 2'])
  // Control: the oldest row. Its run belongs to A, and its time is from before B was there.
  const { facts } = next.evidence[0], { facts: before } = first.evidence[0]
  assert.ok(facts.kind === 'live' && before.kind === 'live')
  assert.equal(acceptance(w.step, w.set, [{ ...next.evidence[0], facts: { ...facts, use: before.use } }]).accepted, null)
  assert.ok(first.earned.observedMs < w.last().ms)

  // The corrected outcome is another assessment, and it may confirm the same run. So may an agreement that was saved after the first reading.
  const ready = setup(t), run = await ready.play(), look = (w: World) => w.look({ check: async () => run })
  await look(ready)
  const { observedMs } = proof(ready).earned
  ready.step.version = 2
  ready.set.agreements = [{ ...ready.step, end, agreedMs: 20 }]
  ready.set.steps = [{ ...ready.step, status: 'active' }]
  assert.deepEqual(ready.now(), [null, 'evidence before agreement', 'no check'])
  for (const ms of [29, 49]) {
    ready.setClock(ms)
    await look(ready)
    assert.deepEqual([observedMs, proof(ready).earned.observedMs], [13, 30])
  }
  const early = setup(t, { agreedMs: 20 })
  for (const ms of [12, 29, 49]) {
    early.setClock(ms)
    await early.look({ check: async () => ({ ...run, startedMs: 11, endedMs: 12 }) })
  }
  assert.equal(proof(early).earned.observedMs, 30)
})

test('a recovery counts if its run was finished before the first reading, and no later reading can repair that', async t => {
  for (const waits of [true, false]) {
    const w = setup(t)
    await w.look()
    const original = proof(w).earned, failure = { ...w.step, target: 'play', cohort: 'players', source: 'probe', receipt: 'failed', at: 1, failedMs: 20 }
    const state = (run: Run) => repair({ original, failures: [failure], reserved: [], restored: [] }, w.set, { evidence: proof(w).evidence, elsewhere: [],
      runs: [{ target: 'play', cohort: 'players', check, receipt: run.receipt, at: 1, ranMs: run.startedMs }] }).state
    w.setClock(30)
    let run = waits ? undefined : await w.play()
    for (let i = 0; i < 2; i++) {
      await w.look({ check: async () => run ??= await w.play() })
      assert.equal(state(run!), waits ? 'open' : 'restored')
    }
    const next = await w.play()
    await w.look({ check: async () => next })
    assert.equal(state(next), 'restored')
  }
})

test('copies of one run that do not agree are unknown until there is a new check', async t => {
  const states = (w: World, change: (states: readonly Served[]) => readonly Served[]): Partial<Owners> =>
    ({ history: (...range) => { const found = w.owners.history(...range)!; return { ...found, states: change(found.states) } } })
  const copies: [string, Partial<Run>, (w: World) => Partial<Owners>][] = [
    ['another start', { startedMs: 10 }, () => ({})], ['another result', { passed: false }, () => ({})],
    ['another state', {}, w => states(w, rows => rows.map(row => ({ ...row, at: 7 })))],
    ['a change that the later history does not show', {}, w => states(w, ([row]) => [row, { ...row, build: 'B' }, row])],
  ]
  for (const [name, change, other] of copies) {
    const w = setup(t), run = await w.play()
    await w.look({ check: async () => ({ ...run, ...change }), ...other(w) })
    await w.look({ check: async () => run })
    assert.deepEqual([w.now(), w.judge().seen], [unproven('unknown'), null], name)
    await w.look()
    assert.deepEqual(w.now(), [true, 1, 'steady'], name)
  }
})

test('a copy from before the clock ran back can still dispute its receipt', async t => {
  // The earlier pass has the receipt `run 1` and starts at 1000. The next check shows that the clock ran back. The last one starts after the lost time.
  for (const [receipt, expected] of [['run 1', unproven('unknown')], ['run 3', [true, 1, 'steady']]] as const) for (const back of [false, true]) {
    const w = await rollback(t, 500)
    await w.look()
    assert.deepEqual(w.now(), [true, 1, 'steady'])
    w.setClock(1010)
    const run = { ...await w.play(), receipt }
    assert.equal(run.startedMs, 1011)
    // The second reading is the same copy, so it changes nothing.
    for (let i = 0; i < 2; i++) {
      await w.look({ check: async () => run })
      assert.deepEqual([w.now(), w.judge().seen?.receipt], [expected, receipt === 'run 1' ? undefined : receipt])
    }
    // A new check clears it, also if the clock runs back again first.
    if (back) w.setClock(700)
    await w.look()
    assert.deepEqual([w.now(), w.judge().seen?.receipt], [[true, 1, 'steady'], 'run 4'])
  }
})

test('only a reading that proves something sets the time, and a later gap does not move it', async t => {
  const w = setup(t), run = await w.play(), look = (ms: number, other: Partial<Owners> = {}) => { w.setClock(ms - 1); return w.look({ check: async () => run, ...other }) }
  await look(20, { history: () => null })
  assert.deepEqual(w.now(), unproven('unknown'))
  for (const [ms, other] of [[30, {}], [40, { history: () => null }], [50, {}]] as const) {
    await look(ms, other)
    assert.equal(proof(w).earned.observedMs, 30)
    assert.deepEqual(w.now({ history: () => null }), unproven('unknown'))
  }
  // The present history begins at the last reading, so the owner can have dropped everything before it.
  assert.deepEqual(w.now({ history: (...range) => range[2] < 50 ? null : w.owners.history(...range) }), [true, 1, 'steady'])
  // Two readers wait for one run. The one that asked first is saved last, and the proof keeps its time.
  const two = setup(t), shared = await two.play()
  let time = 0
  await two.look({ check: async () => { await two.look({ check: async () => shared }); time = proof(two).earned.observedMs; return shared } })
  assert.equal(proof(two).earned.observedMs, time)
})

test('a stale check earns nothing', async t => {
  // It ran on an earlier revision of the same build.
  const w = setup(t), old = await w.play()
  w.change(B)
  w.change(A)
  await w.look({ check: async () => old })
  assert.deepEqual(w.now(), unproven('changed'))

  // It was read before the promise. A new read may confirm the same run.
  const early = setup(t, { agreedMs: 15 }), run = await early.play()
  await early.look({ check: async () => run })
  assert.deepEqual(early.now(), [null, 'evidence before agreement', 'steady'])
  await early.look({ check: async () => run })
  assert.deepEqual(early.now(), [true, 1, 'steady'])

  // An older result that arrives late cannot hide a newer failure.
  const late = setup(t), passed = await late.play(), failed = { ...await late.play(), passed: false }
  await late.look({ check: async () => failed })
  await late.look({ check: async () => passed })
  assert.deepEqual(late.now(), [false, 'check failed', 'steady'])
})

test('no check, a failed lookup and a stop around the write stay apart', async t => {
  const w = setup(t)
  assert.equal(await w.look({ check: async () => null }), 'none')
  assert.equal(await w.look({ check: async () => down() }), 'failed')
  assert.deepEqual(w.now(), unproven('no check'))
  using db = new DatabaseSync(join(w.root, 'seen.db'))
  // It stops before the row is saved.
  db.exec("CREATE TRIGGER stop BEFORE INSERT ON observations BEGIN SELECT RAISE(ABORT, 'stop'); END")
  assert.equal(await w.look(), 'failed')
  assert.deepEqual(w.now(), unproven('no check'))
  db.exec('DROP TRIGGER stop')
  // The row is saved, and nobody hears about it. Later lookups without an answer change nothing.
  await w.look()
  for (const check of [async () => null, async () => down()]) {
    await w.look({ check })
    assert.deepEqual(w.now(), [true, 1, 'steady'])
  }
})

test('a check counts for its own step only', async t => {
  const w = setup(t), other = setup(t, { scope: 'another', shared: w.root })
  await w.look()
  assert.deepEqual(other.now(), unproven('no check'))
  using db = new DatabaseSync(join(w.root, 'seen.db'))
  for (const change of [{ ref: '8' }, { generation: '2' }, { outcome: 'O2' }, { version: 2 }, { workKey: 'key' }]) {
    const step = { ...w.step, ...change }, { scope, ref, generation } = step
    const set: PromiseSet = { scope, ref, generation, version: 'links', complete: true,
      agreements: [{ ...step, end, agreedMs: 5 }], steps: [{ ...step, status: 'active' }] }
    assert.equal(credit(step, set, w.owners, db).continuity, 'no check', JSON.stringify(change))
  }
  // Trouble in one project changes nothing in the other.
  await other.look({ history: () => null })
  assert.deepEqual([w.now(), other.now()], [[true, 1, 'steady'], unproven('unknown')])
  // Without an agreed live end nobody asks for a check, and the decision stays with acceptance.
  let asked = 0
  const none = { ...w.set, agreements: [] }, landing = { ...w.set, agreements: [{ ...w.step, end: { kind: 'landing', branch: 'main' } as const, agreedMs: 5 }] }
  for (const set of [none, landing])
    assert.equal(await observe(w.step, set, { ...w.owners, check: async () => { asked++; return null } }, db), 'no agreed end')
  assert.equal(asked, 0)
  assert.deepEqual([w.judge({}, landing).continuity, w.judge({}, landing).evidence], ['no check', []])
  assert.deepEqual(w.judge({}, none).result, { accepted: null, steps: [{ ...w.step, met: null, reason: 'no agreed end' }] })
})

type Revision = NonNullable<Owners['revision']>
/** The owner of the target wrote these down as they happened. D2 came after D1. */
const recorded: Revision = (_, deployment, at) => new Map([['D1 7', 107], ['D1 8', 108], ['D2 1', 201], ['D2 2', 202], ['D2 7', 207], ['D2 8', 208]]).get(deployment + ' ' + at) ?? null
/** Readers of a target whose deployments count alone. */
const counting = (w: World, revision: Revision = recorded): Partial<Owners> =>
  ({ revision, exposure: (target, cohort) => ({ target, cohort, enabled: w.last().enabled, at: w.last().at, deployment: w.last().deployment }) })

/**
 * A earns revision 7 of D1. Then B is there and its check fails, which starts a repair if that is allowed, and a later check passes.
 * Each call reads the saved file again, and `lost` sends every one twice. The host takes a revision only from the evidence.
 */
async function replaced(t: TestContext, next: Pick<Served, 'deployment' | 'at'>, other: (w: World) => Partial<Owners> = () => ({}), lost = false) {
  const w = setup(t), reserved: string[] = [], starts: string[] = [], found: unknown[] = []
  w.log[0].at = 7
  const readers = other(w), look = async (run: Run) => { for (let i = 0; i < (lost ? 2 : 1); i++) await w.look({ ...readers, check: async () => run }) }
  await look(await w.play())
  const { result: { steps: [first] } } = w.judge(readers)
  assert.ok(first.met === true && first.earned)
  const original = first.earned, runs: Parameters<typeof repair>[2]['runs'][number][] = [], failures: Parameters<typeof repair>[0]['failures'][number][] = []
  w.change({ ...B, ...next })
  for (const passed of [false, true]) {
    const run = { ...await w.play(), passed }
    await look(run)
    for (let i = 0; i < (lost ? 2 : 1); i++) {
      const { evidence: [row] } = w.judge(readers), use = row.facts.kind === 'live' ? row.facts.use : null, place = { target: 'play', cohort: 'players' }
      if (use) runs.push({ ...place, check, receipt: run.receipt, at: use.at, ranMs: run.startedMs })
      if (!passed) failures.push({ ...w.step, ...place, source: 'probe', receipt: run.receipt, at: use?.at ?? null, failedMs: run.startedMs })
      const answer = repair({ original, failures, reserved, restored: [] }, w.set, { evidence: [row], elsewhere: [], runs })
      if (answer.state === 'open' && answer.start) { starts.push(answer.key); reserved.push(answer.key) }
      const at = answer.state === 'restored' ? [answer.earned.at] : []
      if (!i) found.push(...passed ? [] : [checkEarned(original, w.set, [row]).state], answer.state, ...at)
      // A second reading of the same run keeps its first time, and starts nothing again.
      else assert.deepEqual([answer.state, row.observedMs], [answer.state === 'open' ? 'open' : found.at(at.length ? -2 : -1), w.judge(readers).evidence[0].observedMs])
    }
  }
  return { w, readers, original, found, starts: starts.length, seen: w.judge(readers).evidence[0].observedMs }
}

test('a deployment that counts again is compared only by the revision that the owner of the target recorded', async t => {
  const restored = (at: number) => [['regressed', 'open', 'restored', at], 1], unclear = [['unknown', 'unresolved', 'unresolved'], 0]
  const places = [{ deployment: 'D1', at: 8 }, { deployment: 'D2', at: 8 }, { deployment: 'D2', at: 1 }, { deployment: 'D2', at: 7 }]
  // Without `revision` the host says that `at` is the one of the target. Then 8 is later, 1 is older, and 7 names two deployments, so it says nothing.
  const plain = [restored(8), restored(8), unclear, unclear], mapped = [108, 208, 201, 207].map(restored)
  for (const lost of [false, true]) for (const [i, place] of places.entries()) {
    const name = JSON.stringify(place) + lost, bare = await replaced(t, place, undefined, lost), known = await replaced(t, place, w => counting(w), lost)
    assert.deepEqual([bare.found, bare.starts], plain[i], name)
    assert.deepEqual([known.original.at, known.found, known.starts], [107, ...mapped[i]], name)
  }
  // The first answer got lost, so each run was saved twice. The time is still the one of the first reading.
  const times = []
  for (const lost of [false, true]) { const { original, w } = await replaced(t, places[2], w => counting(w), lost); times.push(original.observedMs); assert.ok(w.log.length === 2) }
  assert.equal(times[0], times[1])
})

test('a revision that the owner cannot say or does not keep apart compares nothing', async t => {
  const d1: Revision = (...place) => place[1] === 'D1' ? recorded(...place) : null
  const wrong: [string, Revision][] = [['no answer for the new one', d1], ['it fails', (...place) => d1(...place) ?? down()], ['no number', (...place) => d1(...place) ?? NaN],
    ['the same one again', () => 107], ['an earlier one', (...place) => d1(...place) ?? 50]]
  for (const at of [1, 7, 8]) for (const [name, revision] of wrong) {
    const { found, starts } = await replaced(t, { deployment: 'D2', at }, w => counting(w, revision))
    assert.deepEqual([found, starts], [['unknown', 'unresolved', 'unresolved'], 0], name + ' at ' + at)
  }
  // The switch is still read from the deployment before, or nobody says from which one.
  for (const deployment of ['D1', undefined]) {
    const w = setup(t), readers: Partial<Owners> = { revision: recorded, exposure: (target, cohort) => ({ target, cohort, enabled: true, at: 7, deployment }) }
    w.log[0].at = 7
    w.change({ ...B, deployment: 'D2', at: 7 })
    await w.look(readers)
    assert.deepEqual(w.now(readers), unproven(deployment ? 'steady' : 'unknown'))
    assert.deepEqual(w.now(counting(w)), [true, 207, 'steady'])
  }
  // The owner gives both deployments one number. On a first proof no saved row shows that, and the two readers do.
  for (const missed of [false, true]) {
    const w = setup(t), readers: Partial<Owners> = { revision: () => 207, exposure: (target, cohort) => ({ target, cohort, enabled: true, at: 7, deployment: missed ? 'D1' : 'D2' }) }
    w.log[0] = { ...w.log[0], ...B, deployment: 'D2', at: 7 }
    await w.look(readers)
    assert.deepEqual(w.now(readers), missed ? unproven('steady') : [true, 207, 'steady'])
    // Nobody checked yet, and the switch is off. Off where?
    const fresh = setup(t, { first: off }), switched: Partial<Owners> = { ...readers, exposure: (...place) => ({ ...readers.exposure!(...place)!, enabled: false }) }
    fresh.log[0] = { ...fresh.log[0], deployment: 'D2', at: 7 }
    assert.deepEqual(fresh.now(switched), missed ? unproven('no check') : [false, 'not switched on', 'no check'])
  }
})

test('a first proof needs a recorded revision, and a wrong one blocks only what shares it', async t => {
  const w = setup(t)
  w.log[0].at = 7
  for (const revision of [() => null, down, () => -1]) {
    await w.look(counting(w, revision))
    assert.deepEqual([w.now(counting(w, revision)), w.judge(counting(w, revision)).seen], [unproven('unknown'), null])
  }
  await w.look(counting(w))
  assert.deepEqual(w.now(counting(w)), [true, 107, 'steady'])
  // D2 gets the number of D1. The next change has one of its own and counts again.
  const same: Revision = (...place) => place[1] === 'D2' && place[2] === 1 ? 107 : recorded(...place)
  w.change({ ...B, deployment: 'D2', at: 1 })
  await w.look(counting(w, same))
  assert.deepEqual(w.now(counting(w, same)), unproven('steady'))
  w.change(A)
  await w.look(counting(w, same))
  assert.deepEqual(w.now(counting(w, same)), [true, 202, 'steady'])
  // Nobody says from which deployment the switch is. An owner that answers for any name does not make up for that.
  const any = () => 202
  assert.deepEqual([w.now(counting(w, any)), w.now({ ...counting(w, any), exposure: w.owners.exposure })], [[true, 202, 'steady'], unproven('unknown')])
  // Two counts of one deployment get one number.
  w.change({})
  await w.look(counting(w, () => 202))
  assert.deepEqual(w.now(counting(w, () => 202)), unproven('steady'))

  // A check from before the host had `revision` proves nothing under it. A new one does.
  const old = setup(t)
  old.log[0].at = 7
  await old.look()
  assert.deepEqual([old.now(), old.now(counting(old))], [[true, 7, 'steady'], unproven('changed')])
  await old.look(counting(old))
  assert.deepEqual(old.now(counting(old)), [true, 107, 'steady'])
})

test('reading a saved check again never gives it another revision or time, whatever the owner says now', async t => {
  const w = setup(t), run = await w.play(), look = (revision?: Revision) => w.look({ ...counting(w, revision), check: async () => run })
  w.log[0].at = 7
  await look()
  const { earned } = proof(w, counting(w)), file = () => { using db = new DatabaseSync(join(w.root, 'seen.db')); return db.prepare('SELECT data FROM observations ORDER BY id').all().map(({ data }) => data) }
  const [first] = file()
  for (const revision of [() => 300, () => 50, () => null, down]) {
    const other = counting(w, revision), { seen, evidence: [row] } = w.judge(other)
    assert.deepEqual([w.now(other)[1], seen?.at, row.observedMs, file()], ['no evidence', 107, earned.observedMs, [first]])
    assert.equal(checkEarned(earned, w.set, [row]).state, 'unknown')
  }
  assert.deepEqual(proof(w, counting(w)).earned, earned)
  // The same run is saved again under the other number. Nobody knows which one is right, so only a new check helps.
  await look(() => 300)
  assert.equal(file()[0], first)
  for (const revision of [() => 300, recorded]) assert.deepEqual([w.now(counting(w, revision)), w.judge(counting(w, revision)).seen], [unproven('unknown'), null])
  await w.look(counting(w, () => 300))
  assert.deepEqual(w.now(counting(w, () => 300)), unproven('steady'))
})

test('without a mapping one revision of two deployments earns nothing until the target has another one', async t => {
  const w = setup(t)
  w.log[0].at = 7
  await w.look()
  const { earned } = proof(w)
  w.change({ ...B, deployment: 'D2', at: 7 })
  await w.look()
  for (const back of [false, true]) {
    // Also if the target goes back to the deployment that earned it.
    if (back) { w.change({ ...A, deployment: 'D1', at: 7 }); await w.look() }
    for (let i = 0; i < 2; i++) assert.deepEqual([w.now(), w.judge().seen?.at], [unproven('steady'), 7])
  }
  w.change({ ...B, deployment: 'D2', at: 8 })
  assert.deepEqual(w.now(), unproven('changed'))
  await w.look()
  assert.deepEqual([w.now(), earned.at], [[true, 8, 'steady'], 7])

  // 8 was D1's, and only the later history shows it. So the switch that is off at D2's 8 breaks no promise, and the one at 9 does.
  const off8 = setup(t)
  off8.log[0].at = 7
  await off8.look()
  const first = proof(off8).earned, state = () => checkEarned(first, off8.set, off8.judge().evidence).state
  off8.change(B)
  off8.change({ ...off, deployment: 'D2', at: 8 })
  assert.deepEqual([off8.now(), state()], [unproven('changed'), 'unknown'])
  // The switch alone names no deployment, but its revision is the same one.
  const blind = { controller: () => null }
  assert.deepEqual([off8.now(blind), checkEarned(first, off8.set, off8.judge(blind).evidence).state], [unproven('changed'), 'unknown'])
  off8.change({ build: 'C', changes: [], enabled: true, at: 8 })
  assert.deepEqual([off8.now(), state()], [unproven('changed'), 'unknown'])
  off8.change(off)
  assert.deepEqual([off8.now(), state()], [[false, 'not switched on', 'changed'], 'regressed'])
})

test('a revision that goes back earns nothing until the target has passed the highest one', async t => {
  // D2 gets 50 after 107 was saved, for a check that failed or passed.
  const back: Revision = (...place) => place[1] === 'D2' ? new Map([[1, 50], [2, 107], [3, 108]]).get(place[2]) ?? null : recorded(...place)
  for (const passed of [false, true]) {
    const w = setup(t), readers = counting(w, back), { look } = w
    w.log[0].at = 7
    await look({ ...readers, check: async () => ({ ...await w.play(), passed }) })
    w.change({ ...B, deployment: 'D2', at: 1 })
    await look(readers)
    assert.deepEqual([w.now(readers), w.judge(readers).result.accepted], [unproven('steady'), null])
    // Nor does it break a promise. Equal is not past it.
    w.change(off)
    assert.deepEqual(w.now(readers), unproven('changed'))
    w.change(B)
    await look(readers)
    assert.deepEqual(w.now(readers), [true, 108, 'steady'])
  }
  // The higher one is only in the later history. Without `revision` the host vouches for its numbers, and a lower one counts as before.
  const w = setup(t)
  w.log[0].at = 7
  await w.look()
  w.change({ at: 1 })
  await w.look()
  assert.deepEqual(w.now(), [true, 1, 'steady'])
  const seen = setup(t), other = counting(seen, back)
  seen.log[0] = { ...seen.log[0], deployment: 'D2' }
  await seen.look(other)
  seen.change({ deployment: 'D1', at: 7 })
  seen.change({ ...off, deployment: 'D2', at: 1 })
  assert.deepEqual(seen.now(other), unproven('changed'))
})

test('only a history of this target can dispute a revision, also one from before the clock ran back', async t => {
  const w = setup(t), strange: Owners['history'] = (...range) => { const found = w.owners.history(...range)!; return { ...found, target: 'staging', states: found.states.map(state => ({ ...state, deployment: 'S1' })) } }
  w.log[0].at = 7
  await w.look({ history: strange })
  assert.deepEqual(w.now(), unproven('unknown'))
  await w.look()
  assert.deepEqual([w.now(), w.now({ history: strange })], [[true, 7, 'steady'], unproven('unknown')])
  // The same answer about this target is a contradiction.
  await w.look({ history: (...range) => ({ ...strange(...range)!, target: 'play' }) })
  await w.look()
  assert.deepEqual(w.now(), unproven('steady'))

  for (const mapped of [false, true]) {
    const back = setup(t), readers = mapped ? counting(back, () => 107) : {}
    back.log[0].at = 7
    back.setClock(500)
    await back.look(readers)
    back.setClock(100)
    back.change({ ...B, deployment: 'D2', at: 7 })
    await back.look(readers)
    // The row at 500 proves nothing any more, but D1 had this revision.
    assert.deepEqual(back.now(readers), unproven('steady'))
  }
})

test('a high revision holds back its own target only, and every saved check keeps the time of its first reading', async t => {
  const w = setup(t), { owners } = w, high: Revision = (target, ...place) => target === 'staging' ? 900 : place[0] === 'D2' ? 50 : recorded(target, ...place)
  const readers = counting(w, high), rows = () => { using db = new DatabaseSync(join(w.root, 'seen.db')); return db.prepare('SELECT data FROM observations ORDER BY id').all().map(({ data }) => String(data)) }
  w.log[0].at = 7
  // Another step of the same ticket waits for staging, which is at 900, in the same file.
  const step = { ...w.step, outcome: 'O2' }, set: PromiseSet = { ...w.set, agreements: [{ ...step, end: { ...end, target: 'staging' }, agreedMs: 5 }], steps: [{ ...step, status: 'active' }] }
  const staging: Owners = { ...owners, ...readers, check: async () => ({ ...await w.play(), target: 'staging' }) }
  const other = () => { using db = new DatabaseSync(join(w.root, 'seen.db')); const [row] = credit(step, set, staging, db).result.steps; return row.met === true ? row.earned?.at : row.reason }
  { using db = new DatabaseSync(join(w.root, 'seen.db')); assert.equal(await observe(step, set, staging, db), 'saved') }
  // Even the history of this step can answer for staging once.
  await w.look({ ...readers, history: (_, ...range) => owners.history('staging', ...range), revision: () => 900 })
  const run = await w.play(), look = (own: Run) => w.look({ ...readers, check: async () => own })
  await look(run)
  assert.deepEqual([w.now(readers), other()], [[true, 107, 'steady'], 900])

  // Now this target goes back. Its first proof keeps its time, and so does the later check that is read twice.
  const { earned } = proof(w, readers), saved = rows()
  w.change({ ...B, deployment: 'D2', at: 1 })
  const late = await w.play()
  await look(late)
  const { observedMs } = w.judge(readers).evidence[0]
  await look(late)
  assert.deepEqual([w.now(readers), w.judge(readers).evidence[0].observedMs], [unproven('steady'), observedMs])
  assert.deepEqual([rows().slice(0, saved.length), JSON.parse(saved.at(-1)!).observedMs], [saved, earned.observedMs])
  assert.ok(earned.observedMs < observedMs)
  assert.equal(checkEarned(earned, w.set, w.judge(readers).evidence).state, 'unknown')
})

test('a lower revision for the next count of the same deployment earns nothing either', async t => {
  const w = setup(t), readers = counting(w, (_, __, at) => new Map([[7, 107], [8, 50], [9, 108]]).get(at) ?? null)
  w.log[0].at = 7
  await w.look(readers)
  assert.deepEqual(w.now(readers), [true, 107, 'steady'])
  w.change({ at: 8 })
  await w.look(readers)
  assert.deepEqual(w.now(readers), unproven('steady'))
  w.change({ at: 9 })
  await w.look(readers)
  assert.deepEqual(w.now(readers), [true, 108, 'steady'])
})
