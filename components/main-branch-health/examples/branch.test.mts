// All reads are recorded or simulated. No provider was asked.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { replay, showBranch, type BranchReader, type BranchView, type Recording } from './branch.mts'

const build = { kind: 'check', context: 'build', producer: 'app-X' } as const, deploy = { kind: 'status', context: 'deploy', producer: 'bot' } as const
const row = (sha: string, result: string, more = {}) => ({ ...build, sha, attempt: sha + '-1', order: 1, result, ...more })
const target = { repo: 'o/r', branch: 'main' }, hour = 3_600_000
const record = (tip: string, result: string, more: Partial<Recording> = {}): Recording =>
  ({ ...target, atMs: hour, tip, policy: { revision: 'p1', required: [build] }, check: { '': { rows: [row(tip, result)] } }, ...more })
const at = (hours: number) => new Date(hours * hour).toISOString()
const brief = ({ current, lastCompleted }: BranchView) => [current.tip, current.verdict, lastCompleted && lastCompleted.tip + ' ' + lastCompleted.verdict]
const passA = { tip: 'A', verdict: 'pass', reasons: [], from: 'checks', observedAt: at(1) }

test('a timeout on a new tip shows the old pass as history and gives no pass', async () => {
  const before = await replay(record('A', 'success'))
  assert.deepEqual(before, { ...target, current: passA, lastCompleted: null })
  const lost = { atMs: 3 * hour, before }, history = { ...passA, ageMs: 2 * hour }
  const unknown = (tip: string | null, ...reasons: string[]) => ({ ...target, current: { tip, verdict: 'unknown', reasons, from: 'checks', observedAt: at(3) }, lastCompleted: history })
  assert.deepEqual(await replay(record('B', 'success', { ...lost, check: undefined })), unknown('B', 'Incomplete target snapshot', 'check page 1 unreadable'))
  assert.deepEqual(await replay(record('B', 'success', { ...lost, policy: undefined })), unknown('B', 'Required check policy unavailable'))
  assert.deepEqual(await replay(record('B', 'success', { ...lost, tip: undefined })), unknown(null, 'Branch tip unavailable'))
  // The same timeout on the tip that passed before is no pass either.
  assert.deepEqual(brief(await replay(record('A', 'success', { ...lost, check: undefined }))), ['A', 'unknown', 'A pass'])
})

test('a late success for A cannot clear a failed B, and history keeps the last completed read', async () => {
  const failed = await replay(record('B', 'failure', { before: await replay(record('A', 'success')) }))
  assert.deepEqual([brief(failed), failed.current.reasons], [['B', 'fail', 'A pass'], ['check build (app-X) fail']])
  const late = { '': { rows: [row('B', 'failure'), row('A', 'success', { attempt: 'late', order: 9 })] } }
  assert.deepEqual(brief(await replay(record('B', '', { check: late, before: failed }))), ['B', 'fail', 'B fail'])
  // An unfinished or failed read is never history. The completed one before it stays.
  let view = failed
  for (const [result, verdict] of [['queued', 'pending'], ['odd', 'unknown'], ['queued', 'pending']]) {
    view = await replay(record('C', result, { before: view }))
    assert.deepEqual(brief(view), ['C', verdict, 'B fail'])
  }
  assert.deepEqual(brief(await replay(record('C', 'success', { before: view, check: { '': { rows: [] } } }))), ['C', 'missing', 'B fail'])
  assert.deepEqual(brief(await replay(record('C', 'success', { before: view }))), ['C', 'pass', 'B fail'])
})

test('a pass without any required check says so', async () => {
  const { current } = await replay(record('B', 'failure', { policy: { revision: 'p1', required: [] } }))
  assert.deepEqual([current.verdict, current.reasons], ['pass', ['No check is required on this branch']])
})

test('history of another branch or without a tip, result or time is unknown, and a clock that went back gives no age', async () => {
  const before = await replay(record('A', 'success'))
  for (const other of [{ ...before, repo: 'o/fork' }, { ...before, branch: 'v1' }, ...[{ tip: null }, { tip: ' ' }, { verdict: 'green' }, { observedAt: 'yesterday' }].map(change => ({ ...before, current: { ...before.current, ...change } }))])
    assert.equal((await replay(record('B', 'success', { before: other }))).lastCompleted, null)
  assert.equal((await replay(record('B', 'success', { before, atMs: 0 }))).lastCompleted?.ageMs, null)
  assert.equal((await replay(record('B', 'success', { before }))).lastCompleted?.ageMs, 0)
})

test('a native verdict counts only for the exact tip and policy, otherwise the checks decide', async () => {
  const native = { tip: 'B', policyRev: 'p1', result: 'success' } as const
  for (const [result, verdict] of [['success', 'pass'], ['failure', 'fail'], ['pending', 'pending']] as const) {
    const { current } = await replay(record('B', 'odd', { native: { ...native, result } }))
    assert.deepEqual([current.tip, current.verdict, current.from], ['B', verdict, 'native'])
  }
  for (const change of [{ tip: 'A' }, { policyRev: 'p0' }, { result: 'skipped' as 'success' }]) {
    const { current } = await replay(record('B', 'failure', { native: { ...native, ...change } }))
    assert.deepEqual([current.verdict, current.from], ['fail', 'checks'], JSON.stringify(change))
  }
  assert.equal((await replay(record('B', '', { native: { ...native, tip: 'A' }, check: undefined }))).current.verdict, 'unknown')
})

/** A live reader. Tips and policies come in turn, and the last one repeats. */
function live(tips: string[], policies = ['p1'], more: Partial<BranchReader> = {}) {
  const calls: string[] = [], take = (list: string[]) => list.length > 1 ? list.shift()! : list[0]
  let now = 0
  const reader: BranchReader = {
    async tip() { calls.push('tip'); return take(tips) }, async policy() { calls.push('policy'); return { revision: take(policies), required: [build, deploy] } },
    async page(kind, _, sha) { calls.push(kind); return { rows: [kind === 'check' ? row(sha, 'success') : { ...deploy, sha, attempt: 's', result: 'success' }] } },
    now: () => ++now, ...more,
  }
  return { reader, calls }
}

test('a branch or policy that moves during the read gives no pass for the old one', async () => {
  const moved = await showBranch(target, live(['A', 'B']).reader)
  assert.deepEqual([moved.current.tip, moved.current.verdict, moved.current.reasons], ['B', 'unknown', ['The branch moved from A during the read']])
  const native = async () => ({ tip: 'A', policyRev: 'p1', result: 'success' }) as const
  // The branch moves, or the rules change, after the provider gave its verdict. Then the checks of the new state decide.
  for (const { reader } of [live(['A', 'B'], ['p1'], { native }), live(['A'], ['p1', 'p2'], { native })])
    assert.equal((await showBranch(target, reader)).current.from, 'checks')
  // A provider that does not answer costs the pass nothing.
  const offline = live(['A'], ['p1'], { native: async () => { throw new Error('offline') } })
  assert.deepEqual(brief(await showBranch(target, offline.reader)), ['A', 'pass', null])
  assert.deepEqual(offline.calls, ['tip', 'policy', 'check', 'status', 'policy', 'tip'])
  // The direct path reads the six records. The native verdict needs no check page, and its time is from before it was asked.
  const exact = live(['A'], ['p1'], { native })
  assert.deepEqual((await showBranch(target, exact.reader)).current, { ...passA, from: 'native', observedAt: new Date(1).toISOString() })
  assert.deepEqual(exact.calls, ['tip', 'policy', 'policy', 'tip'])
})

test('the command prints one view, which the next call can read, and refuses other input', () => {
  const command = (input: string) => spawnSync(process.execPath, [fileURLToPath(new URL('branch.mts', import.meta.url))], { input, encoding: 'utf8' })
  const first = command(JSON.stringify(record('A', 'success')))
  assert.equal(first.status, 0, first.stderr)
  const next = command(JSON.stringify(record('B', '', { atMs: 2 * hour, check: undefined, before: JSON.parse(first.stdout) })))
  assert.deepEqual(brief(JSON.parse(next.stdout)), ['B', 'unknown', 'A pass'])
  const context = 'x\u009b2J\u202e\u001b[2J', named = command(JSON.stringify(record('B', '', { policy: { revision: 'p', required: [{ ...build, context }] } })))
  assert.doesNotMatch(named.stdout, /[\u001b\u009b\u202e]/)
  assert.deepEqual(JSON.parse(named.stdout).current.reasons, ['check ' + context + ' (app-X) missing'])
  for (const input of ['', '{}', 'secret', JSON.stringify({ ...record('A', 'success'), branch: ' ' }), JSON.stringify({ ...record('A', 'success'), atMs: 'secret' })]) {
    const { status, stdout, stderr } = command(input)
    assert.deepEqual([status, stdout, stderr], [1, '', 'Expected one recorded branch read as JSON on stdin.\n'])
  }
})
