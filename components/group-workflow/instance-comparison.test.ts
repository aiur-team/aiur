// Compare the real instance with the BO-19 reference when step A is saved while a host still works with an older read of step B.
// Real: resumeStep for every save of A and B, and the run model. Simulated: one store in memory, the runner's answers and the permission.
// These are twelve chosen cases with one path each, not a search. No search group of BO-19 combines a save of A with a retry of B. Group "gate" combines
// it with a first and a second offer, for one host and only after the input of B changed. Nothing here shows a real database, two processes or a live runner.
import assert from 'node:assert/strict'
import test from 'node:test'
import { start, step, type Action, type Host, type State } from '../../docs/formal/BO-19/run.mts'
import { advance, type Step } from './graph.ts'
import { resumeStep, type Outcome, type Ports, type Run } from './instance.ts'

// What B needs when its host reads, what happens to A, and when.
const needs = ['first offer', 'retry after a saved failure', 'second offer of the same key'] as const
const changes = ['A starts', 'A is verified'] as const, moments = ['before the read', 'during mayStart'] as const
type Case = { need: typeof needs[number], change: typeof changes[number], moment: typeof moments[number] }
const cases: Case[] = needs.flatMap(need => changes.flatMap(change => moments.map(moment => ({ need, change, moment }))))
/** What the host of B is told, which attempt that names, and what is saved about B then. */
type Seen = { answer: string, attempt?: number, attempts: number, debit: number, open: boolean }
/** The late answer, the answer after a fresh read, and the one after that. */
type Story = { late: Seen, fresh: Seen, next: Seen }

/** From the rule alone: after any save of the run, an older read of it can save nothing. A host that tries gets `stale` and changes nothing. This asks neither side. */
function expect({ need, moment }: Case): Story {
  const made = need === 'first offer' ? 0 : 1, retry = need === 'retry after a saved failure', newest = made + Number(need !== 'second offer of the same key')
  const answer = need === 'first offer' ? 'started' : retry ? 'retried' : 'offered again'
  const offered = { answer, attempt: newest, attempts: newest, debit: Number(retry), open: true }, waits = { ...offered, answer: 'unknown', attempt: undefined }
  const stale = { answer: 'stale', attempt: undefined, attempts: made, debit: 0, open: false }
  return moment === 'during mayStart' ? { late: stale, fresh: offered, next: waits } : { late: offered, fresh: waits, next: waits }
}

const steps: Step[] = ['A', 'B'].map(id => ({ id, kind: 'work', by: { id: 'codex', family: 'codex' }, needs: [], instructions: 'pack/' + id, retries: 1 }))
const available = new Set(['codex']), NOON = Date.UTC(2026, 11, 21, 12)

/** Play one case with the real function. Every save goes through it, those of A and those that prepare B, too. */
async function real({ need, change, moment }: Case): Promise<Story> {
  const plan = advance({ steps, available })
  assert.ok(plan.error === undefined)
  let run: Run = { id: 'run', version: 1, definition: plan.definition, attempts: {} }, allowed = true
  const answers = new Map<string, Outcome>()
  const ports: Ports = {
    async load() { return structuredClone(run) },
    async commit(next, expected) {
      if (run.version !== expected) return false
      run = structuredClone(next)
      return true
    },
    async lookup(key) { return answers.get(key) ?? { key, state: 'unknown' } },
    async mayStart() { return allowed },
  }
  const resume = (id: string, more: Partial<Ports> = {}) => resumeStep({ steps, step: id, available, deadlineMs: NOON + 1000, nowMs: NOON }, { ...ports, ...more })
  const list = (id: string) => run.attempts[id] ?? [], say = (id: string, answer: object) => { const { key } = list(id).at(-1)!; answers.set(key, { key, ...answer } as Outcome) }
  const status = async (id: string) => (await resume(id)).status
  if (need !== 'first offer') {
    assert.equal(await status('B'), 'start')
    // A hold keeps the failure without a successor.
    allowed = false
    say('B', need === 'second offer of the same key' ? { state: 'notStarted' } : { state: 'failed', retryable: true, evidence: 'f1' })
    assert.equal(await status('B'), 'held')
    allowed = true
  }
  if (change === 'A is verified') {
    assert.equal(await status('A'), 'start')
    say('A', { state: 'verified' })
  }
  async function moveA() { assert.equal(await status('A'), change === 'A starts' ? 'start' : 'verified') }

  async function look(more?: Partial<Ports>): Promise<Seen> {
    const before = list('B').length, result = await resume('B', more), attempts = list('B').length, last = list('B').at(-1)
    const attempt = result.status === 'start' ? (JSON.parse(result.key) as number[])[3] : undefined
    // The runner has the offer now and says nothing more about it.
    if (attempt) say('B', { state: 'unknown' })
    return { answer: !attempt ? result.status : attempt === before ? 'offered again' : before ? 'retried' : 'started', attempt, attempts, debit: Math.max(attempts - 1, 0),
      open: !!last && last.failure === undefined && answers.get(last.key)?.state !== 'notStarted' }
  }
  if (moment === 'before the read') await moveA()
  const late = await look(moment === 'during mayStart' ? { async mayStart() { await moveA(); return true } } : undefined)
  return { late, fresh: await look(), next: await look() }
}

/** Play the same case with the model. `read` and `resume` are the load and the save of one call. */
function model({ need, change, moment }: Case, host: Host, next: typeof step = step): Story {
  let state: State = start
  const act = (...actions: Action[]) => actions.map(action => {
    const found = next(state, action)
    assert.ok(found, action.do)
    state = found.state
    return found.answer
  }).at(-1)!
  const read: Action = { do: 'read', host }, resume: Action = { do: 'resume', host }
  if (need === 'retry after a saved failure') act(read, resume, { do: 'arrive' }, { do: 'finish', as: 'f1' }, { do: 'lookup' })
  if (need === 'second offer of the same key') act(read, resume, { do: 'pause' }, { do: 'arrive' }, { do: 'lookup' }, { do: 'pause' })
  if (change === 'A is verified') act({ do: 'startA' })
  const moveA = () => act({ do: change === 'A starts' ? 'startA' : 'verifyA' })
  function look(between?: () => void): Seen {
    act(read)
    between?.()
    const answer = act(resume), offers = ['started', 'retried', 'offered again'].includes(answer)
    // The model only says that the runner must be asked. The component asks at once.
    return { answer: answer === 'check' ? act({ do: 'lookup' }) : answer, attempt: offers ? state.b.length : undefined, attempts: state.b.length,
      debit: state.retries - state.retriesLeft, open: state.b.at(-1)?.known === null }
  }
  if (moment === 'before the read') moveA()
  return { late: look(moment === 'during mayStart' ? moveA : undefined), fresh: look(), next: look() }
}

test('the instance and the model agree in all twelve cases, on either host', async () => {
  assert.equal(new Set(cases.map(item => JSON.stringify(item))).size, 12)
  for (const item of cases) {
    const name = Object.values(item).join(', '), wanted = expect(item)
    assert.deepEqual(await real(item), wanted, 'instance: ' + name)
    for (const host of ['x', 'y'] as const) assert.deepEqual(model(item, host), wanted, 'model: ' + name + ', host ' + host)
  }
})

test('negative control: a model in which A leaves the reads of B alone differs in exactly the six late cases', () => {
  // The model as it was before: a start and a verification of A did not count as a new version.
  const before: typeof step = (state, action, weaker) => {
    const next = step(state, action, weaker)
    return next && (action.do === 'startA' || action.do === 'verifyA') ? { ...next, state: { ...next.state, read: state.read } } : next
  }
  for (const host of ['x', 'y'] as const) {
    const different = cases.filter(item => { try { assert.deepEqual(model(item, host, before), expect(item)); return false } catch { return true } })
    assert.deepEqual(different, cases.filter(({ moment }) => moment === 'during mayStart'))
    // The visible harm: the late read spends the last retry, and the instance keeps its first attempt.
    const { late } = model({ need: 'retry after a saved failure', change: 'A starts', moment: 'during mayStart' }, host, before)
    assert.deepEqual([late.answer, late.attempts, late.debit], ['retried', 2, 1])
  }
})
