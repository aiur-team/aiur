import assert from 'node:assert/strict'
import test from 'node:test'
import { proposalDigest, validateProposal } from '../../group-intake/src/intake-policy.ts'
import { recordOperations, replay, type Batch } from './invocations.mts'

const context = { project: 'private', run: 'ticket-11', attempt: 'first', mode: 'live' } as const
const permit = () => true
const operation = { key: 'intake.validateProposal', trigger: 'agent', via: 'library' } as const
const proposal = { project: context.project, action: 'create', needs: ['outcome'] } as const
const hit = { ref: 'existing', project: context.project, revision: 'a', claim: null, overlap: ['outcome'] }
const lookup = { scope: [context.project], candidates: [hit], complete: true }
const review = { actor: 'user', proposalDigest: proposalDigest(proposal), lookup }

test('one real Intake decision, manual action and explicit skip, never the payload', async () => {
  let now = 5
  const log = recordOperations(context, permit, () => now++)
  const run = () => validateProposal({ proposal, review, fresh: lookup, actor: review.actor })
  const reply = await log.call(operation, run, v => v.kind === 'current' ? 'passed' : 'held')
  assert.deepEqual(reply, run())
  assert.equal(reply.kind, 'reasonRequired')
  log.note('claims.confirm', 'manual', 'human')
  log.note('runner.start', 'skipped', 'system')
  const saved = log.snapshot()!
  const view = replay(context, [saved, saved], permit)!
  assert.deepEqual(view.steps.map(x => [x.key, x.outcome, x.atMs, x.elapsedMs]), [
    ['intake.validateProposal', 'held', 5, 1],
    ['claims.confirm', 'manual', 7, null],
    ['runner.start', 'skipped', 8, null],
  ])
  assert.equal(view.incomplete, false)
  assert.doesNotMatch(JSON.stringify(view), /ticket-11|existing|private|outcome\b":\[|user/)
})

test('an exception, two retries and an unfinished parallel call all remain visible', async () => {
  const log = recordOperations(context, permit)
  const problem = Error('private provider text')
  let calls = 0
  const attempt = () => { calls++; throw problem }
  await assert.rejects(log.call(operation, attempt), error => problem === error)
  for (let n = 0; n < 2; n++) await assert.rejects(log.call({ ...operation, trigger: 'retry' }, attempt), problem)
  const wait = Promise.withResolvers<number>()
  const pending = log.call(operation, () => wait.promise)
  const partial = log.snapshot()!
  const first = replay(context, [partial], permit)!
  assert.equal(first.steps.at(-1)?.outcome, 'running')
  assert.equal(first.incomplete, true)
  wait.resolve(3)
  assert.equal(await pending, 3)
  const view = replay(context, [log.snapshot()!, partial], permit)!
  assert.equal(calls, 3)
  assert.deepEqual(view.steps.map(s => s.outcome), ['failed', 'failed', 'failed', 'returned'])
  assert.doesNotMatch(JSON.stringify(view), /private provider/)
})

test('permission loss and broken diagnostics cannot repeat or change a result', async () => {
  let allowed = true, calls = 0
  const log = recordOperations(context, () => allowed)
  const result = await log.call(operation, () => ++calls, () => { throw Error('not evidence') })
  assert.equal(result, 1)
  const first = log.snapshot()!
  assert.equal(replay(context, [first], permit)!.incomplete, true)
  const failing = recordOperations(context, permit, () => { throw Error('missing clock') })
  assert.equal(await failing.call(operation, () => ++calls), 2)
  assert.equal(replay(context, [failing.snapshot()!], permit)!.incomplete, true)
  const wait = Promise.withResolvers<number>()
  const pending = log.call(operation, () => wait.promise)
  allowed = false
  wait.resolve(4)
  assert.equal(await pending, 4)
  assert.equal(log.snapshot(), undefined)
  assert.equal(replay(context, [first], () => false), undefined)
  assert.equal(replay({ ...context, project: 'another' }, [first], permit), undefined)
  assert.equal(replay({ ...context, mode: 'fixture' }, [first], permit), undefined)
  allowed = true
  assert.equal(replay(context, [log.snapshot()!], permit)!.incomplete, true)
  assert.equal(calls, 2)
})

test('conflicting mirrors, missing starts and unknown operation names never supply an answer', async () => {
  const log = recordOperations(context, permit)
  await log.call(operation, () => 1)
  const saved = log.snapshot()!
  const altered: Batch = structuredClone(saved)
  altered.events[1]!.outcome = 'failed'
  const disputed = replay(context, [saved, altered], permit)!
  assert.equal(disputed.incomplete, true)
  assert.deepEqual(disputed.steps, [])
  const missing = { ...saved, events: saved.events.slice(1) }
  assert.equal(replay(context, [missing], permit)!.incomplete, true)
  const unsafe = structuredClone(saved)
  unsafe.events[0]!.key = 'sensitive/account.name'
  assert.deepEqual(replay(context, [unsafe], permit)!.steps, [])
  assert.equal(replay(context, [], permit)!.incomplete, true)
})

test('unrepresentable times and malformed batches do not become printable evidence', async () => {
  const log = recordOperations(context, permit, () => Number.MAX_SAFE_INTEGER)
  assert.equal(await log.call(operation, () => 'work'), 'work')
  const saved = log.snapshot()!
  assert.equal(saved.lost, true)
  assert.deepEqual(replay(context, [saved], permit)?.steps, [])
  assert.equal(replay(context, [null as unknown as Batch], permit), undefined)
  assert.equal(replay(context, [{ ...saved, epoch: '  ' }], permit)?.incomplete, true)
  const invalid = { ...saved, lost: false, events: [{ ...operation, atMs: 1, seq: 1n, outcome: 'running' }] }
  assert.equal(replay(context, [invalid as unknown as Batch], permit)?.incomplete, true)
})
