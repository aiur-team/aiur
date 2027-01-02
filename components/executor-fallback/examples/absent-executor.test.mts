// Real: Workflow's resume decision, and Runner's admission, session store and recovery on a local SQLite file.
// Simulated: the saved run, the worker receipts, the proofs, the grants and the clock. No worker starts.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { inspectAdmission, reserveAttempt } from '../../group-runner/src/attempt.ts'
import { recoverAttempt, type Receipt, type Recovery } from '../../group-runner/src/recovery.ts'
import { sessionStore } from '../../group-runner/src/store.ts'
import { advance, type Step } from '../../group-workflow/graph.ts'
import { resumeStep, type Outcome, type Ports, type Run } from '../../group-workflow/instance.ts'

type Child = 'build' | 'docs'
type Plan = { steps: Step[], run: Run }
/** Callers that break one promise. Each one must give another picture than the right caller. */
type Weaker = 'an exit is success' | 'one child is forgotten' | 'any receipt counts' | 'unknown starts a replacement'

const children: Child[] = ['build', 'docs']
const work = (id: string, needs: string[] = []): Step => ({ id, kind: 'work', by: { id: 'worker' }, needs, instructions: id + '-r1', retries: 1 })
const steps = [work('build'), work('docs'), work('join', children)], available = new Set(['worker'])
const load = <T,>(...path: string[]): T => JSON.parse(readFileSync(join(...path), 'utf8'))
const save = (value: unknown, ...path: string[]) => writeFileSync(join(...path), JSON.stringify(value))

/** Runner's own record of what was admitted. A replacement adds a row, and a second admission changes one. */
function admissions(dir: string) {
  const db = new DatabaseSync(join(dir, 'runner.db'), { readOnly: true })
  try { return db.prepare('SELECT key, attempt, intent, scope, binding FROM attempts ORDER BY key').all().map(row => ({ ...row })) }
  finally { db.close() }
}

/** Where the coordinator dies after Workflow saved the offer of `docs`. Runner has admitted nobody for it then. */
const stops = ['before the key is reserved', 'before the admission'] as const

/** What Runner needs to admit one child. Both callers send the same input, so a repeated admission is recognized. */
function admission(child: Child, key: string, definition: string) {
  const coordinated = { work: 'ticket', generation: '1', child }
  const payload = { inputHash: 'brief', revision: 'r1', deadlineMs: 500, limitRef: 'local' }
  return { intent: { key, intentDigest: definition, coordinated }, payload,
    grant: (attempt: string) => ({ ...coordinated, attempt, owned: true, holdsClear: true, host: true, spend: true }) }
}

/** One coordinator offers both children. `build` ends with exit 0 and `docs` keeps running, unless a stop comes first. Then every caller is closed. */
async function abandoned(t: TestContext, stop?: typeof stops[number]) {
  const dir = mkdtempSync(join(tmpdir(), 'absent-executor-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const name of ['receipts', 'proofs']) mkdirSync(join(dir, name))
  const plan = advance({ steps, available })
  assert(!plan.error)
  const { definition } = plan, attempts = {} as Record<Child, string>, keys = {} as Record<Child, string>
  save({ steps, run: { id: 'R', version: 1, definition, attempts: {} } }, dir, 'workflow.json')
  const db = new DatabaseSync(join(dir, 'runner.db'))
  try {
    const sessions = sessionStore(db, 'create')
    for (const child of children) {
      const offer = await resumeStep({ steps, available, step: child, nowMs: 100, deadlineMs: 500 }, ports(dir, async () => assert.fail('no earlier attempt')))
      assert(offer.status === 'start')
      keys[child] = offer.key
      const ends = child === 'docs' && stop
      if (ends === 'before the key is reserved') break
      const { intent, payload, grant: grantFor } = admission(child, offer.key, definition), reserved = reserveAttempt(intent, db)
      assert(typeof reserved === 'object')
      const { attempt } = reserved, grant = grantFor(attempt)
      if (ends) break
      // The same offer arrives twice. Only the first one may start a worker.
      for (const admitted of [true, false]) {
        assert.deepEqual(reserveAttempt(intent, db), { attempt })
        assert.deepEqual(reserveAttempt(intent, db, { attempt, payload, grant }), { attempt, admitted })
      }
      const binding = { attempt, route: 'cloud', account: 'A', model: 'M', role: 'worker', generation: '1' }
      sessions.transact(attempt, () => ({ result: undefined, save: { binding, session: 'S', turns: 1, turnOpen: child === 'docs', delivered: [] } }))
      const common = { binding, generation: '1', ...payload, session: 'S', turn: 1, events: [] }
      const receipt: Receipt = child === 'docs' ? { ...common, disposition: 'Started' }
        : { ...common, disposition: 'Terminal', exit: 0, outcome: 'answer', answerRef: 'private-answer', outputDigest: 'private-digest' }
      save(receipt, dir, 'receipts', attempt)
      attempts[child] = attempt
    }
  } finally { db.close() }
  assert.equal(admissions(dir).length, stop === 'before the key is reserved' ? 1 : 2)
  return { dir, attempts, keys }
}

/** The saved run, with the same version check for every caller. */
function ports(dir: string, lookup: Ports['lookup'], written = () => {}): Ports {
  return {
    load: async () => load<Plan>(dir, 'workflow.json').run,
    async commit(next, expected) {
      const plan = load<Plan>(dir, 'workflow.json')
      if (plan.run.version !== expected) return false
      written()
      save({ ...plan, run: next }, dir, 'workflow.json')
      return true
    },
    lookup, mayStart: async () => true,
  }
}

/** A caller without any memory. It gets the place of the records and nothing else, no key and no name of a child. */
async function look(dir: string, access: 'result' | 'status' = 'result', weaker?: Weaker) {
  const { steps, run } = load<Plan>(dir, 'workflow.json'), db = new DatabaseSync(join(dir, 'runner.db'), { readOnly: weaker !== 'unknown starts a replacement' })
  const receipt = (attempt: string) => { try { return load<Receipt>(dir, 'receipts', attempt) } catch { return undefined } }
  const source: Recovery = { reservations: db, sessions: sessionStore(db, 'observe'), access: () => access,
    async lookup({ attempt }, _after, asked) {
      // The owner of the worker must hear how much this caller may see.
      assert.equal(asked, access)
      return receipt(attempt)
    },
    cancel: async () => assert.fail('a read never cancels') }
  async function recover(key: string): ReturnType<typeof recoverAttempt> {
    const found = await recoverAttempt(key, 0, source)
    if (found !== 'uncertain' || !weaker) return found
    if (weaker === 'unknown starts a replacement') reserveAttempt({ key: key + ' again', intentDigest: run.definition }, db)
    const attempt = String(db.prepare('SELECT attempt FROM attempts WHERE key = ?').get(key)?.attempt), saved = receipt(attempt)
    return weaker === 'any receipt counts' && saved ? { attempt, disposition: saved.disposition, events: [] } : found
  }
  /** Workflow knows no state for an end without proof. So that stays unknown, and the step keeps its key. */
  async function lookup(key: string): Promise<Outcome> {
    const found = await recover(key)
    if (found === 'uncertain') return { key, state: 'unknown' }
    try { if (load<{ key: string }>(dir, 'proofs', found.attempt).key === key) return { key, state: 'verified' } } catch { /* No proof. */ }
    if (weaker === 'an exit is success' && found.exit === 0) return { key, state: 'verified' }
    return { key, state: found.disposition === 'Started' ? 'running' : 'unknown' }
  }
  try {
    let writes = 0
    const resume = (step: string) => resumeStep({ steps, available, step, nowMs: 600, deadlineMs: 900 }, ports(dir, lookup, () => writes++))
    const names = Object.keys(run.attempts).filter(name => !(weaker === 'one child is forgotten' && name === 'docs'))
    const found: Record<string, unknown> = {}
    for (const name of names) {
      const key = run.attempts[name].at(-1)!.key, { status } = await resume(name)
      found[name] = { key, runner: await recover(key), workflow: status }
    }
    const { status, ...rest } = await resume('join')
    return { children: found, join: [status, 'needs' in rest ? rest.needs : []], writes }
  } finally { db.close() }
}

/** Callers that continue a saved offer in a wrong way. */
type Hasty = 'only receipts count' | 'an unknown child gets a new key' | 'admitted counts as not started'

/**
 * A caller that was asked to continue one child, with its own permission. Reopening alone never does this.
 * It reserves the saved key again, which starts nobody, and asks Runner whether anyone was ever admitted for it.
 */
async function carryOn(dir: string, child: Child, allowed: boolean, hasty?: Hasty) {
  const { run } = load<Plan>(dir, 'workflow.json'), db = new DatabaseSync(join(dir, 'runner.db'))
  async function lookup(key: string): Promise<Outcome> {
    if (hasty === 'only receipts count' || hasty === 'an unknown child gets a new key') return { key, state: 'unknown' }
    const { intent, payload } = admission(child, key, run.definition), reserved = reserveAttempt(intent, db)
    const state = typeof reserved === 'object' ? inspectAdmission(intent, db, { attempt: reserved.attempt, payload }) : 'unknown'
    return { key, state: state === 'reserved' || (hasty === 'admitted counts as not started' && state === 'admitted') ? 'notStarted' : 'unknown' }
  }
  try {
    const offer = await resumeStep({ steps, available, step: child, nowMs: 200, deadlineMs: 500 }, { ...ports(dir, lookup), mayStart: async () => allowed })
    const key = offer.status === 'start' ? offer.key : hasty === 'an unknown child gets a new key' ? run.attempts[child].at(-1)!.key + ' again' : undefined
    if (key === undefined) return { status: offer.status }
    // Workflow's offer is no start. Only Runner's first admission may start a worker.
    const { intent, payload, grant } = admission(child, key, run.definition), reserved = reserveAttempt(intent, db)
    const bound = typeof reserved === 'object' ? reserveAttempt(intent, db, { attempt: reserved.attempt, payload, grant: grant(reserved.attempt) }) : reserved
    return { status: offer.status, key, admitted: typeof bound === 'object' && bound.admitted === true }
  } finally { db.close() }
}

/** What the right caller sees at first. Written by hand, from the two children above. */
const expected = ({ attempts, keys }: Awaited<ReturnType<typeof abandoned>>) => ({
  children: {
    build: { key: keys.build, workflow: 'unknown',
      runner: { attempt: attempts.build, disposition: 'Terminal', events: [], exit: 0, outcome: 'answer', answerRef: 'private-answer', outputDigest: 'private-digest' } },
    docs: { key: keys.docs, workflow: 'running', runner: { attempt: attempts.docs, disposition: 'Started', events: [] } },
  },
  join: ['waiting', ['build', 'docs']], writes: 0,
})

test('a caller without memory finds both children by their own keys, and an end alone releases nothing', async t => {
  const left = await abandoned(t), { dir, attempts, keys } = left, before = admissions(dir), plan = load(dir, 'workflow.json')
  assert.notEqual(keys.build, keys.docs)
  for (let i = 0; i < 2; i++) assert.deepEqual(await look(dir), expected(left))
  assert.deepEqual([admissions(dir), load(dir, 'workflow.json')], [before, plan])
  // The owner of the check saves proof for one child. The other one still holds the join.
  save({ key: keys.build }, dir, 'proofs', attempts.build)
  const proven = { ...expected(left), join: ['waiting', ['docs']] }
  proven.children.build.workflow = 'verified'
  assert.deepEqual(await look(dir), { ...proven, writes: 1 })
  assert.deepEqual(await look(dir), proven)
  // The second child ends and gets its own proof. Now the join may start.
  save({ ...load<Receipt>(dir, 'receipts', attempts.docs), disposition: 'Terminal', exit: 0 }, dir, 'receipts', attempts.docs)
  save({ key: keys.docs }, dir, 'proofs', attempts.docs)
  const free = structuredClone(proven)
  Object.assign(free.children.docs, { workflow: 'verified', runner: { attempt: attempts.docs, disposition: 'Terminal', events: [], exit: 0 } })
  assert.deepEqual(await look(dir), { ...free, join: ['start', []], writes: 2 })
  assert.deepEqual(admissions(dir), before)
})

// Each receipt is right in everything else. The last one even names a real attempt, the one of the sibling.
const faults: Record<string, (own: Receipt, sibling: string) => unknown> = {
  missing: () => undefined,
  'other input': own => ({ ...own, inputHash: 'other' }),
  'other session': own => ({ ...own, session: 'other' }),
  'other generation': own => ({ ...own, generation: '2' }),
  'other turn': own => ({ ...own, turn: own.turn + 1 }),
  'attempt of the sibling': (own, sibling) => ({ ...own, binding: { ...own.binding, attempt: sibling } }),
}

test('a missing or mismatched receipt makes only its own child unknown', async t => {
  for (const [name, fault] of Object.entries(faults)) for (const child of children) {
    const left = await abandoned(t), { dir, attempts } = left, before = admissions(dir), plan = load(dir, 'workflow.json')
    const changed = fault(load<Receipt>(dir, 'receipts', attempts[child]), attempts[child === 'docs' ? 'build' : 'docs'])
    if (changed) save(changed, dir, 'receipts', attempts[child])
    else rmSync(join(dir, 'receipts', attempts[child]))
    const wanted = expected(left)
    Object.assign(wanted.children[child], { runner: 'uncertain', workflow: 'unknown' })
    for (let i = 0; i < 2; i++) assert.deepEqual(await look(dir), wanted, name + ' ' + child)
    assert.deepEqual([admissions(dir), load(dir, 'workflow.json')], [before, plan], name + ' ' + child)
  }
})

test('a status-only caller learns the state of both children and no result', async t => {
  const left = await abandoned(t), seen = await look(left.dir, 'status'), wanted = expected(left)
  Object.assign(wanted.children.build, { runner: { attempt: left.attempts.build, disposition: 'Terminal', events: [] } })
  assert.deepEqual(seen, wanted)
  assert.doesNotMatch(JSON.stringify(seen), /private|exit/)
})

test('if the saved run lost a child, Workflow offers its old key again and Runner admits nobody', async t => {
  for (const child of children) {
    const { dir, attempts, keys } = await abandoned(t), before = admissions(dir), plan = load<Plan>(dir, 'workflow.json'), { [child]: lost, ...rest } = plan.run.attempts
    save({ ...plan, run: { ...plan.run, attempts: rest } }, dir, 'workflow.json')
    // A later time than the first offer. The key must not depend on it.
    const again = await resumeStep({ steps, available, step: child, nowMs: 200, deadlineMs: 500 }, ports(dir, async () => assert.fail('no saved attempt')))
    assert.deepEqual(again, { status: 'start', key: keys[child], deadlineMs: lost[0].deadlineMs })
    const db = new DatabaseSync(join(dir, 'runner.db')), attempt = attempts[child]
    try {
      const { intent, payload, grant } = admission(child, keys[child], plan.run.definition)
      assert.deepEqual(reserveAttempt(intent, db, { attempt, payload, grant: grant(attempt) }), { attempt, admitted: false })
    } finally { db.close() }
    assert.deepEqual(admissions(dir), before)
  }
})

test('a saved offer that Runner never admitted goes out again under its own key, and only when a caller may', async t => {
  const rows = (dir: string) => admissions(dir).map(row => [row.key, row.binding !== null])
  for (const stop of stops) {
    // A caller without permission has its own stopped run, because its question alone reserves the key. It gets no offer, and nobody is admitted.
    const denied = await abandoned(t, stop), kept = load(denied.dir, 'workflow.json')
    assert.deepEqual(await carryOn(denied.dir, 'docs', false), { status: 'held' }, stop)
    assert.deepEqual(load(denied.dir, 'workflow.json'), kept, stop)
    assert.deepEqual(rows(denied.dir), [[denied.keys.build, true], [denied.keys.docs, false]], stop)

    const left = await abandoned(t, stop), { dir, attempts, keys } = left, before = admissions(dir), plan = load<Plan>(dir, 'workflow.json')
    assert.deepEqual(plan.run.attempts.docs, [{ key: keys.docs, deadlineMs: 500 }], stop)
    // Reopening only reads. Twice, and nobody is offered, reserved or started.
    const wanted = expected(left)
    Object.assign(wanted.children.docs, { runner: 'uncertain', workflow: 'unknown' })
    for (let i = 0; i < 2; i++) assert.deepEqual(await look(dir), wanted, stop)
    assert.deepEqual([admissions(dir), load(dir, 'workflow.json')], [before, plan], stop)
    // The permitted callers find what the stop left: no reservation of the key, or one that admits nobody.
    assert.deepEqual(rows(dir), [[keys.build, true], ...(stop === 'before the key is reserved' ? [] : [[keys.docs, false]])], stop)
    // Two callers overlap. In this order the first one offers the original key and is admitted once, and the second one finds a newer run.
    // The offer itself is not unique: a caller that dies before the admission leaves it to be offered again.
    const answers = await Promise.all([carryOn(dir, 'docs', true), carryOn(dir, 'docs', true)])
    assert.deepEqual(answers, [{ status: 'start', key: keys.docs, admitted: true }, { status: 'stale' }], stop)
    const after = admissions(dir), saved = load<Plan>(dir, 'workflow.json')
    assert.deepEqual(rows(dir), [[keys.build, true], [keys.docs, true]], stop)
    assert.deepEqual(saved.run.attempts, plan.run.attempts, stop)
    // Now each child is admitted. Nobody is offered again, also the one that was admitted before the stop.
    for (const child of children) assert.deepEqual(await carryOn(dir, child, true), { status: 'unknown' }, stop + ' ' + child)
    assert.deepEqual([admissions(dir), load(dir, 'workflow.json')], [after, saved], stop)
    assert.equal(after.find(row => row.key === keys.build)?.attempt, attempts.build)
  }
})

test('negative control: a hasty caller leaves the child behind, renames it or offers an admitted one', async t => {
  for (const stop of stops) {
    const stuck = await abandoned(t, stop)
    assert.deepEqual(await carryOn(stuck.dir, 'docs', true, 'only receipts count'), { status: 'unknown' }, stop)
    // Runner refuses a second key for a claim that is reserved. Without a reservation nothing stops it, and the child starts under a wrong name.
    const admitted = stop === 'before the key is reserved', key = stuck.keys.docs + ' again'
    assert.deepEqual(await carryOn(stuck.dir, 'docs', true, 'an unknown child gets a new key'), { status: 'unknown', key, admitted }, stop)
    assert.equal(admissions(stuck.dir).some(row => row.key === key), admitted, stop)
  }
  // Runner still admits nobody twice, but Workflow has offered a child that already has a worker.
  const done = await abandoned(t), { version } = load<Plan>(done.dir, 'workflow.json').run
  assert.deepEqual(await carryOn(done.dir, 'docs', true, 'admitted counts as not started'), { status: 'start', key: done.keys.docs, admitted: false })
  assert.equal(load<Plan>(done.dir, 'workflow.json').run.version, version + 1)
})

test('negative control: each weaker caller gives another picture', async t => {
  async function compare(weaker: Weaker, fault?: string) {
    const left = await abandoned(t), { dir, attempts } = left, wanted = expected(left), before = admissions(dir)
    if (fault) {
      save(faults[fault](load<Receipt>(dir, 'receipts', attempts.docs), attempts.build), dir, 'receipts', attempts.docs)
      Object.assign(wanted.children.docs, { runner: 'uncertain', workflow: 'unknown' })
    }
    const seen = await look(dir, 'result', weaker)
    assert.notDeepEqual([seen, admissions(dir)], [wanted, before], weaker)
    return { seen, added: admissions(dir).length - before.length }
  }
  const exit = await compare('an exit is success')
  assert.deepEqual([exit.seen.join, exit.seen.writes], [['waiting', ['docs']], 1])
  assert.deepEqual(Object.keys((await compare('one child is forgotten')).seen.children), ['build'])
  const trusting = (await compare('any receipt counts', 'attempt of the sibling')).seen.children.docs as { workflow: string }
  assert.equal(trusting.workflow, 'running')
  assert.equal((await compare('unknown starts a replacement', 'other input')).added, 1)
})
