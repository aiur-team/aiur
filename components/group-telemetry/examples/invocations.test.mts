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

/** Record these operations in one epoch with a fixed clock, then export each one in a batch of its own, as separate mirrors. */
async function mirrors(epoch: string, steps: [key: string, atMs: number, takes?: number][]) {
  let now = 0
  const log = recordOperations(context, permit, () => now)
  for (const [key, atMs, takes = 0] of steps) { now = atMs; await log.call({ ...operation, key }, () => { now += takes }) }
  const saved = log.snapshot()!
  return steps.map((_, i): Batch => ({ ...saved, epoch, events: saved.events.filter(({ seq }) => seq === i + 1) }))
}
const orders = <T,>(rows: T[]): T[][] => rows.length < 2 ? [rows] : rows.flatMap((row, i) => orders(rows.toSpliced(i, 1)).map(rest => [row, ...rest]))
const handover: [string, number][] = [['claims.returnEvidence', 42], ['claims.release', 42], ['claims.confirm', 42]]

test('operations of one millisecond keep their recorded order in every arrival order, also beside a second recorder', async () => {
  const expected = handover.map(([key]) => key)
  // The second recorder sorts before or after the first one. Neither may change what the first one recorded.
  for (const other of [undefined, 'a', 'z']) {
    const first = await mirrors('m', handover), second = other ? await mirrors(other, [['runner.start', 42], ['runner.stop', 42]]) : []
    const views = new Set<string>(), arrivals = orders([...first, ...second])
    for (const arrival of arrivals) for (const batches of [arrival, [...arrival, ...arrival], arrival.flatMap(batch => [batch, batch]), [...arrival, ...first.toReversed()]]) {
      const { steps, incomplete } = replay(context, batches, permit)!
      const keys = steps.map(({ key }) => key)
      assert.equal(incomplete, false)
      assert.deepEqual(keys.filter(key => key.startsWith('claims.')), expected)
      assert.deepEqual(keys.filter(key => key.startsWith('runner.')), other ? ['runner.start', 'runner.stop'] : [])
      views.add(JSON.stringify(steps))
    }
    assert.deepEqual([arrivals.length, views.size], [other ? 120 : 6, 1], 'every arrival order gives one timeline')
    assert.doesNotMatch([...views][0]!, /epoch|seq/)
  }
  // The tenth operation comes after the ninth. Sequences are numbers, not text.
  const many = Array.from({ length: 12 }, (_, i): [string, number] => ['runner.step' + (i + 1), 42])
  assert.deepEqual(replay(context, (await mirrors('m', many)).reverse(), permit)!.steps.map(({ key }) => key), many.map(([key]) => key))
})

test('a missing operation of one millisecond leaves the replay incomplete in every arrival order', async () => {
  const all = await mirrors('m', handover)
  for (const missing of all) for (const arrival of orders(all.filter(batch => batch !== missing))) {
    const { steps, incomplete } = replay(context, arrival, permit)!
    assert.deepEqual([steps.map(({ key }) => key), incomplete], [handover.filter((_, i) => all[i] !== missing).map(([key]) => key), true])
  }
  // An older mirror that arrives last knew of one operation only. The largest count decides.
  assert.equal(replay(context, [{ ...all[2]!, events: [] }, { ...all[0]!, started: 1 }], permit)!.incomplete, true)
})

test('distinct times come before the recorder and its sequence', async () => {
  // The clock of the first recorder went back by one millisecond. Time alone is shown, not a corrected order.
  // The start counts, so the first operation stays first although it ends last.
  const all = [...await mirrors('m', [['claims.returnEvidence', 43], ['claims.release', 42]]), ...await mirrors('a', [['runner.start', 44], ['runner.stop', 44]]), ...await mirrors('z', [['intake.open', 41, 9]])]
  for (const arrival of orders(all))
    assert.deepEqual(replay(context, arrival, permit)!.steps.map(({ key, atMs }) => [key, atMs]),
      [['intake.open', 41], ['claims.release', 42], ['claims.returnEvidence', 43], ['runner.start', 44], ['runner.stop', 44]])
})
