// A late correction of a stopped run, with and without a reset of the account window before it, and a hold that is open during the reset. The same actions run in the BO-25 model and in the real
// reserve, settle and Usage Ledger on local SQLite. The stop proof and the reset are simulated. Three traces are compared, so this proves no other order.
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { start, step, type Action, type Weaker } from '../../../docs/formal/BO-25/ledger.mts'
import { applyMeasurement, usage } from '../../group-usage/events.ts'
import { reserve, spendSchema } from '../reserve.ts'
import { settle } from '../settle.ts'

/**
 * One decision of the spend owner and what it shows afterwards. Charges are per window: the account before and after the reset, and the initiative.
 * `left` is what the next run can still get: from the account and from the initiative.
 */
type Row = { do: string, answer: unknown, charged: number[], left: number[], accepting: boolean }
// The other actions are facts of the runner, the clock or the meter.
const decisions = new Set<Action['do']>(['reserve', 'settle', 'correct'])

/** The writer's word for each answer of the model. Any other answer stays as it is, so it differs. */
function translated(answer: string, amount: number, charged: number) {
  const receipt = (cost: number) => ({ charged: String(cost), released: String(Math.max(0, amount - cost)) })
  const [, reserved] = /^reserved (\d+)$/.exec(answer) ?? [], [, settled] = /^charged (\d+) of \d+$/.exec(answer) ?? []
  if (reserved) return { held: reserved }
  if (settled) return receipt(Number(settled))
  // A repeated correction gets the receipt of the first one.
  if (answer === 'corrected' || answer === 'no change') return receipt(charged)
  return answer === 'blocked' ? 'stale' : answer
}

function model(path: readonly Action[], weaker?: Weaker) {
  let state = start
  return path.flatMap((action): Row[] => {
    const next = step(state, action, weaker)
    assert(next, action.do)
    state = next.state
    if (!decisions.has(action.do) || !('run' in action)) return []
    const { hold, charged } = state.runs[action.run]
    const answer = translated(next.answer, hold?.amount ?? 0, charged)
    // A hold that is still open from before the reset takes its place in the new window too.
    const carried = state.runs.reduce((sum, { book, hold }) => sum + (hold && hold.window !== state.window && ['held', 'launched'].includes(book) ? hold.amount : 0), 0)
    return [{ do: action.do, answer, charged: [...state.taken], left: [3 - state.taken[state.window] - carried, 2 - state.taken[2]].map(units => Math.max(0, units)), accepting: !state.blocked }]
  })
}

const scope = (run: number) => ({ project: 'P', provider: 'service', run: 'r' + run, attempt: '1', unit: 'turns' })

/** The limits of the model: three units for the account, and two for the initiative of the first run. */
function writer(t: TestContext, path: readonly Action[]) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec(spendSchema)
  db.exec(`INSERT INTO spend_policy VALUES (1, 'v1', 1, 2);
    INSERT INTO spend_windows VALUES ('account', 'account-1', 'v1', 'turns', '3', 'Q', NULL, NULL, NULL), ('lab', 'lab-1', 'v1', 'turns', '2', NULL, NULL, NULL, 'lab')`)
  const refs: string[] = []
  let account = 'account-1', used = 0, version = 0, stopped = false, usageRef = ''
  const measure = (amount: number) => {
    used = amount
    const receipt = applyMeasurement({ ...scope(0), account: 'Q', kind: 'event', stream: 'worker', event: 1, epoch: 1, version: ++version, amount }, db)
    assert(typeof receipt === 'object' && receipt.usageRef)
    usageRef = receipt.usageRef
  }
  function decide(action: Action) {
    if (action.do === 'reserve') {
      const { run, ask } = action, initiative = run ? 'other' : 'lab', ceiling = String(ask.amount)
      db.prepare(`INSERT INTO spend_grants VALUES ('P', 'service', ?, '1', 'login', 'Q', ?, 'v1', 'bound', 'turns', ?, 'verified', 1, 'blocked')`).run('r' + run, initiative, ceiling)
      const result = reserve({ ...scope(run), key: 'k' + run, account: 'login', initiative, policyRev: 'v1', enforcementRef: 'bound', ceiling,
        windows: run ? [account] : [account, 'lab-1'] }, db)
      if (typeof result === 'string') return result
      refs[run] = result.limitRef
      return { held: result.held }
    }
    const limitRef = refs[0]
    return settle({ limitRef, usageRef, stopReceipt: 'stop' }, db, {
      stop: () => ({ ...scope(0), account: 'Q', limitRef, stopped, stopReceipt: 'stop' }),
      currentUsage: () => usage.attempt({ usageRef }, { db, permits: project => project === 'P' }),
    })
  }
  const number = (sql: string, ...values: string[]) => Number(db.prepare(sql).get(...values)!.n)
  // The first settlement makes this table.
  const settled = () => number("SELECT count(*) AS n FROM sqlite_master WHERE name='spend_settlements'") > 0
  // An open hold counts in full, as in the model. Afterwards only its charges count.
  const inWindow = (name: string) => number(`SELECT coalesce(sum(held), 0) AS n FROM spend_exposure JOIN spend_holds USING (limitRef) WHERE open=1 AND name=?`, name) +
    (settled() ? number('SELECT coalesce(sum(delta), 0) AS n FROM spend_exposure JOIN spend_settlements USING (limitRef) WHERE name=?', name) : 0)
  const left = (pool: string) => Math.max(0, number('SELECT available AS n FROM spend_windows WHERE pool=?', pool) -
    number('SELECT coalesce(sum(held), 0) AS n FROM spend_exposure JOIN spend_holds USING (limitRef) WHERE open=1 AND pool=?', pool))
  return path.flatMap((action): Row[] => {
    if (action.do === 'stop') { stopped = true; measure(action.used) }
    if (action.do === 'measure again') measure(used + 1)
    if (action.do === 'reset') {
      account = 'account-2'
      db.exec("UPDATE spend_windows SET name='account-2', available='3' WHERE pool='account'")
    }
    if (!decisions.has(action.do)) return []
    const answer = decide(action)
    return [{ do: action.do, answer, charged: ['account-1', 'account-2', 'lab-1'].map(inWindow),
      left: ['account', 'lab'].map(left), accepting: number('SELECT accepting AS n FROM spend_policy') === 1 }]
  })
}

/** Replay one trace on both sides. A trace without a decision compares nothing, so it fails. */
function compare(t: TestContext, path: readonly Action[], weaker?: Weaker) {
  const saved = writer(t, path)
  assert(saved.length, 'nothing was compared')
  assert.deepEqual(model(path, weaker), saved)
  return saved
}

const run = 0, first: Action[] = [{ do: 'reserve', run, ask: { amount: 2 } }, { do: 'launch', run }, { do: 'arrive', run }, { do: 'stop', run, used: 1 },
  { do: 'settle', run, usageOf: run, complete: true, proof: 'stop of this run' }]
// The second correction repeats the first one. Then the other run asks for the last unit.
const late: Action[] = [{ do: 'measure again', run }, { do: 'correct', run }, { do: 'correct', run }, { do: 'reserve', run: 1, ask: { amount: 1 } }]
const sameWindow = [...first, ...late], replaced: Action[] = [...first, { do: 'reset' }, ...late]

const settled: Row[] = [
  { do: 'reserve', answer: { held: '2' }, charged: [2, 0, 2], left: [1, 0], accepting: true },
  { do: 'settle', answer: { charged: '1', released: '1' }, charged: [1, 0, 1], left: [2, 1], accepting: true },
]
const corrected = { do: 'correct', answer: { charged: '2', released: '0' }, charged: [2, 0, 2] }

test('a correction in the same window is charged once, and the next run gets the last unit', t => {
  const inside: Row = { ...corrected, left: [1, 0], accepting: true }
  assert.deepEqual(compare(t, sameWindow), [...settled, inside, inside,
    { do: 'reserve', answer: { held: '1' }, charged: [3, 0, 2], left: [0, 0], accepting: true }])
})

test('after a reset the same correction stays in the old window, and the pause refuses the next run', t => {
  const outside: Row = { ...corrected, left: [3, 0], accepting: false }
  assert.deepEqual(compare(t, replaced), [...settled, outside, outside, { ...outside, do: 'reserve', answer: 'stale' }])
})

test('a hold that is open across the reset keeps its place in the new window until it is settled', t => {
  const settle = first.length - 1
  assert.deepEqual(compare(t, [...first.slice(0, settle), { do: 'reset' }, { do: 'reserve', run: 1, ask: { amount: 2 } }, first[settle]]), [settled[0],
    { do: 'reserve', answer: 'exhausted', charged: [2, 0, 2], left: [1, 0], accepting: true }, { ...settled[1], left: [3, 1] }])
})

test('controls: an empty comparison fails, and only the reset finds a model that trusts the replaced window', t => {
  for (const path of [[], [{ do: 'reset' }] as Action[]]) assert.throws(() => compare(t, path), /nothing was compared/)
  const weaker = 'trust a replaced window'
  compare(t, sameWindow, weaker)
  assert.throws(() => compare(t, replaced, weaker), { code: 'ERR_ASSERTION' })
  const wrong = model(replaced, weaker), real = writer(t, replaced)
  assert.deepEqual([wrong.at(-1)?.answer, real.at(-1)?.answer], [{ held: '1' }, 'stale'])
  // Until the correction both agree, so the reset alone is no difference.
  assert.equal(wrong.findIndex((row, i) => row.accepting !== real[i].accepting), 2)
})
