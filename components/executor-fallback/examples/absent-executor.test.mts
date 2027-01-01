// Real: Workflow's resume decision, and Runner's admission, session store and recovery on a local SQLite file.
// Simulated: the saved run, the worker receipts, the proofs, the grants and the clock. No worker starts.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { reserveAttempt } from '../../group-runner/src/attempt.ts'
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

/** One coordinator offers both children. `build` ends with exit 0 and `docs` keeps running. Then every caller is closed. */
async function abandoned(t: TestContext) {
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
      const coordinated = { work: 'ticket', generation: '1', child }, intent = { key: offer.key, intentDigest: definition, coordinated }
      const reserved = reserveAttempt(intent, db)
      assert(typeof reserved === 'object')
      const { attempt } = reserved, payload = { inputHash: 'brief', revision: 'r1', deadlineMs: offer.deadlineMs, limitRef: 'local' }
      const grant = { ...coordinated, attempt, owned: true, holdsClear: true, host: true, spend: true }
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
      keys[child] = offer.key
    }
  } finally { db.close() }
  assert.equal(admissions(dir).length, 2)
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
      const coordinated = { work: 'ticket', generation: '1', child }, intent = { key: keys[child], intentDigest: plan.run.definition, coordinated }
      const payload = { inputHash: 'brief', revision: 'r1', deadlineMs: 500, limitRef: 'local' }
      const grant = { ...coordinated, attempt, owned: true, holdsClear: true, host: true, spend: true }
      assert.deepEqual(reserveAttempt(intent, db, { attempt, payload, grant }), { attempt, admitted: false })
    } finally { db.close() }
    assert.deepEqual(admissions(dir), before)
  }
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
