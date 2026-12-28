import assert from 'node:assert/strict'
import test from 'node:test'
import { bindOperation } from '../../aiur-sdk/bind.ts'
import { runCli } from '../../cli/process.ts'
import { validateOperation } from '../../shared-contracts/src/declaration.ts'
import { openSession, type Provider, type Saved, type Store } from './public-session.ts'
import { agentProgress, bindAgentProgress } from './agentProgress.ts'

const report = { percent: '60', step: 'testing', key: 'p7' }
const accepted = { ok: true, value: { key: 'p7' } }
const refused = { ok: false, code: 'refused' }

function select() {
  const selection = validateOperation(agentProgress)
  assert.ok(typeof selection === 'object' && 'id' in selection)
  return selection
}

// Real Runner session and journal logic. Fake host, clock, account and in-memory storage.
async function fixture() {
  const scope = { project: 'sample', actor: 'worker', grant: 'active' }
  const binding = { attempt: 'a1', generation: 'g1', role: 'builder', model: 'model', route: 'local', account: 'private' }
  const state = { now: 10, generation: 'g1', allowed: true, loseAck: false, lookups: 0 }
  let saved: Saved | undefined
  const store: Store = {
    owns: (attempt, generation) => attempt === binding.attempt && generation === state.generation,
    transact(id, decide) {
      assert.equal(id, binding.attempt)
      const { result, save } = decide(structuredClone(saved))
      if (save) {
        saved = structuredClone(save)
        if (state.loseAck) throw Error('Commit acknowledgement missing')
      }
      return result
    },
  }
  const provider: Provider = {
    async open() { return 'local' }, async find() { return saved?.session ?? null },
    async restrict(session, rules) { return { session, ...rules, role: binding.role, model: binding.model, revision: 'r1' } },
    async receipts() { return [] },
    async deliver() { assert.fail('No instructions expected') },
    async turn() { assert.fail('A progress report must never start a turn') },
  }
  async function connect() {
    const handle = await openSession({
      binding, step: 'build', revision: 'r1', required: [], optional: [], maxGuideBytes: 0, hosted: false,
      tools: { required: [], permitted: [] }, progressIntervalMs: 0,
      limits: { turns: 1, callsPerTurn: 1, deadlineMs: 100, spendCap: 'fixture' },
    }, provider, store, () => state.now, () => state.allowed)
    assert.equal(handle.kind, 'ready')
    const worker = { binding: { ...binding }, milestone: handle.milestone }
    const entry = bindAgentProgress(scope, worker)
    const owner = await entry.load()
    const sdk = bindOperation(select(), owner)
    async function cli(...flags: string[]) {
      const out: string[] = [], err: string[] = []
      const status = await runCli({
        selected: [agentProgress], validateOperation, scope,
        argv: ['agent', 'progress', ...flags, '--json'],
        lookup(ref) { state.lookups++; return ref === agentProgress.cli.entryRef ? entry : undefined },
        stdout: { write: line => out.push(line) }, stderr: { write: line => err.push(line) },
      })
      assert.equal(out.length, 1)
      assert.deepEqual(err, [])
      return [status, JSON.parse(out[0])]
    }
    return { cli, sdk, owner, worker }
  }
  return { ...await connect(), state, scope, connect, saved: () => structuredClone(saved!) }
}

test('a CLI milestone replays once through the SDK and a replacement refuses the old worker', async () => {
  const f = await fixture()
  const before = f.saved()
  assert.deepEqual(await f.cli('--percent', '60', '--step', 'testing', '--key', 'p7'), [0, accepted])
  f.state.now = 20
  assert.deepEqual(await f.sdk(report, f.scope), accepted)
  assert.deepEqual(await f.sdk({ ...report, percent: '100' }, f.scope), refused)
  assert.deepEqual(f.saved(), { ...before, progress: [
    { attempt: 'a1', percent: 60, step: 'testing', eventId: 'milestone/p7', observedMs: 10, cursor: 1 },
  ] })
  const next = await f.connect()
  assert.deepEqual(await f.sdk({ ...report, key: 'p8' }, f.scope), refused)
  assert.deepEqual(await next.sdk(report, f.scope), accepted)
  assert.equal(f.saved().progress?.length, 1)
})

test('unknown, zero and 100 are distinct estimates and corrections can go down without completing work', async () => {
  const f = await fixture()
  const before = f.saved()
  for (const [key, percent] of [['a','unknown'], ['b','100'], ['c','0']]) {
    assert.deepEqual(await f.cli('--step', 'compile', '--percent', percent, '--key', key),
      [0, { ok: true, value: { key } }])
  }
  const { progress, ...after } = f.saved()
  assert.deepEqual(progress?.map(row => row.percent), [null, 100, 0])
  assert.deepEqual(after, before)
})

test('metadata, malformed reports and scope changes cannot write a journal event', async () => {
  const f = await fixture()
  const before = f.saved()
  const flags = ['--step', report.step, '--key', report.key, '--percent', report.percent]
  assert.equal((await f.cli('--help'))[0], 0)
  for (const extra of ['--key', '--percent', '--step', '--attempt', '--request', '--stdin']) {
    assert.equal((await f.cli(...flags, extra, 'a2'))[0], 2)
  }
  assert.equal((await f.cli('--step', 'x', '--key', 'p8'))[0], 2)
  assert.equal(f.state.lookups, 0)
  for (const percent of ['', ' ', '060', '1.5', '-1', '101', '1e2', '0x10', 'null', 'unknown ']) {
    assert.notEqual((await f.cli('--step', 'x', '--key', 'p8', '--percent=' + percent))[0], 0)
  }
  for (const bad of [{ attempt: 'a2' }, { step: 'two\nlines' }, { generation: 'g2' }, { request: 'a1/1' }, { step: ' ' }, { key: '' },
    { percent: null }, { percent: 0 }, { percent: '23%' }]) {
    assert.equal(await f.sdk({ ...report, ...bad } as never, f.scope), 'invalidInput')
  }
  const ambiguous = Object.defineProperty({ ...report }, 'attempt', { value: 'a2' })
  assert.equal(await f.sdk(ambiguous, f.scope), 'invalidInput')
  assert.deepEqual(await f.sdk(report, { ...f.scope }), { ok: false, code: 'denied' })
  assert.deepEqual(await f.sdk(report, { ...f.scope, actor: 'other' }), { ok: false, code: 'denied' })
  f.scope.grant = 'different'
  assert.deepEqual(await f.sdk(report, f.scope), { ok: false, code: 'denied' })
  assert.deepEqual(f.saved(), before)
})

test('a stale generation, revoked permission or expired session cannot report', async () => {
  for (const change of [{ generation: 'g2' }, { allowed: false }, { now: 100 }]) {
    const f = await fixture()
    const before = f.saved()
    Object.assign(f.state, change)
    assert.deepEqual(await f.sdk(report, f.scope), refused)
    assert.deepEqual(f.saved(), before)
  }
})

test('an entry bound before host reassignment cannot write on the original handle', async () => {
  const f = await fixture()
  const before = f.saved()
  f.worker.binding.generation = 'g2'
  assert.deepEqual(await f.sdk(report, f.scope), { ok: false, code: 'denied' })
  assert.deepEqual(f.saved(), before)
})

test('a lost acknowledgement keeps the original key and retries cannot double-count the estimate', async () => {
  const f = await fixture()
  f.state.loseAck = true
  assert.deepEqual(await f.cli('--percent', '60', '--step', 'testing', '--key', 'p7'),
    [1, { ok: false, code: 'uncertain', key: 'p7' }])
  f.state.loseAck = false
  assert.deepEqual(await f.sdk(report, f.scope), accepted)
  assert.equal(f.saved().progress?.length, 1)
})

test('a cancelled SDK call never dispatches and malformed receipts cannot suggest completion', async () => {
  const f = await fixture()
  const before = f.saved()
  assert.equal(await f.sdk(report, f.scope, AbortSignal.abort()), 'cancelledBeforeDispatch')
  for (const reply of [{ ok: true, value: { key: 'p7', done: true } }, { ok: true, value: { key: 'two\nlines' } },
    { ok: false, code: 'uncertain' }, { ok: false, code: 'refused', raw: true }]) {
    const receive = bindOperation(select(), { ...f.owner, invoke: () => reply })
    assert.equal(await receive(report, f.scope), 'invalidReply')
  }
  assert.deepEqual(f.saved(), before)
})
