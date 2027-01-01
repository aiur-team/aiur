// node --test components/release-automation/examples/publication-holds.test.mts
// Real: the planner, the local observer, the publisher's decision and the saved JSON files, which are opened again for each answer.
// Simulated: the registry and its answers, the bytes, the publisher's records, the approval and the interruption. Nothing is uploaded.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { observeTarget, type RegistryRead } from '../observe.ts'
import { planArtifacts, type ArtifactTarget } from '../plan.ts'
import { reconcileRelease, type PublicationLease, type ReleasePlan } from '../publish.ts'
import { publicationHolds, type Batch } from './publication-holds.mts'

const commit = 'c'.repeat(40), sha512 = (text: string) => createHash('sha512').update(text)
const digest = (text: string) => 'sha512:' + sha512(text).digest('hex')
const game = { registry: 'npm', name: '@studio/game', version: '1.2.0', platform: 'linux-x64', digest: digest('game') }
const tools = { registry: 'npm', name: '@studio/tools', version: '1.2.0', digest: digest('tools') }
type Answer = (address: Omit<ArtifactTarget, 'digest'>) => RegistryRead
type Row = { target: ArtifactTarget, kind: 'open' | 'rejected', digest: string }

const has = (bytes: string): Answer => address => ({ ...address, kind: 'npm', dist: { integrity: 'sha512-' + sha512(bytes).digest('base64') } })
const absent: Answer = address => ({ ...address, kind: 'absent', authoritative: true })
const timeout: Answer = () => { throw Object.assign(Error('private endpoint'), { code: 'ETIMEDOUT' }) }

function release(...targets: ArtifactTarget[]) {
  const plan = planArtifacts({ commit, channel: 'stable', changed: ['core'],
    artifacts: targets.map((target, i) => ({ ...target, commit, id: 'target ' + i, inputs: ['core'], requires: [] })) })
  assert.ok(plan !== 'invalid')
  return plan
}

/** Two targets with an open upload each. Everything is in files, and each answer reads them again, as after a restart. */
function setup(t: TestContext, plan = release(game, tools)) {
  const home = mkdtempSync(join(tmpdir(), 'holds-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const save = (name: string, value: unknown) => writeFileSync(join(home, name), JSON.stringify(value))
  const load = <T,>(name: string): T => JSON.parse(readFileSync(join(home, name), 'utf8'))
  save('plan', plan)
  save('ledger', plan.targets.map((target): Row => ({ target, kind: 'open', digest: target.digest })))
  save('batch', null)
  save('read', 'none yet')
  const answers: Record<string, Answer> = { [game.name]: has('game'), [tools.name]: has('tools') }
  const previous = (target: ArtifactTarget) => {
    const row = load<Row[]>('ledger').find(row => row.target.name === target.name)
    return row ? { kind: row.kind, digest: row.digest } : null
  }
  /** Ask the registry and save the answers, unless it stops before that. */
  async function observe(read: string, { stop = false } = {}) {
    save('read', read)
    const observed = await observeTarget(load<ReleasePlan>('plan').targets, async address => answers[address.name](address))
    if (!stop) save('batch', { read, plan: load('plan'), observed } satisfies Batch)
  }
  const files = () => ['plan', 'ledger', 'batch', 'read'].map(name => readFileSync(join(home, name), 'utf8'))
  /** The whole answer. It never changes a file. */
  function show(change: (batch: Batch) => unknown = () => {}, from: PublicationLease['previous'] = previous) {
    const before = files(), batch = load<Batch | null>('batch')
    if (batch) change(batch)
    const found = publicationHolds(load('plan'), load('read'), batch, from)
    assert.deepEqual(files(), before)
    return found
  }
  /** The short answer: is it complete, and why is each target open. */
  const short = (...args: Parameters<typeof show>) => {
    const { complete, holds } = show(...args)
    return [complete, Object.fromEntries(holds.map(({ target, seen }) => [target.name.slice(8), seen]))]
  }
  return { plan, answers, save, load, observe, show, short, previous }
}

test('each exact verification takes only its own target off the list, and both open rows stay', async t => {
  const w = setup(t)
  for (const name of [game.name, tools.name]) w.answers[name] = timeout
  await w.observe('read 1')
  const open = (target: ArtifactTarget) => ({ target, createdMs: null, attempt: { kind: 'open', digest: target.digest }, seen: 'uncertain' })
  assert.deepEqual(w.show(), { complete: false, holds: [open(game), open(tools)] })
  w.answers[game.name] = has('game')
  await w.observe('read 2')
  assert.deepEqual(w.show(), { complete: false, holds: [open(tools)] })
  // Controls: counting open rows still says two, and one good sibling says none.
  const rows = w.load<Row[]>('ledger'), { observed } = w.load<Batch>('batch')
  assert.equal(rows.filter(row => row.kind === 'open').length, 2)
  assert.equal(observed.some(row => row.kind === 'verified') ? 0 : rows.length, 0)
  w.answers[tools.name] = has('tools')
  await w.observe('read 3')
  assert.deepEqual(w.show(), { complete: true, holds: [] })
  assert.deepEqual(w.load('ledger'), rows)
})

test('the publisher agrees: it verifies both, submits nothing and keeps both open rows', async t => {
  const w = setup(t)
  let writes = 0
  const write = () => { writes++; throw Error('no write') }
  await w.observe('read 1')
  const result = await reconcileRelease({ ...w.plan, observed: w.load<Batch>('batch').observed }, { lock: (plan, run) => run({
    generation: 'A', current: () => ({ generation: 'A', selectedRevision: 1, reviewedCommit: commit, approval: { ...plan, revision: 1 } }),
    read: write, previous: w.previous, record: write, upload: write }) })
  assert.ok(typeof result === 'object')
  assert.deepEqual([result.kind, result.verified, writes], ['current', [game, tools], 0])
  assert.equal(w.load<Row[]>('ledger').length, 2)
  assert.deepEqual(w.short(), [true, {}])
})

test('every other answer about one target keeps it, and the sibling stays as it is', async t => {
  const other: [string, Answer, boolean, string][] = [
    ['absent', absent, true, 'absent'], ['other bytes', has('other'), true, 'conflict'], ['no answer', timeout, false, 'uncertain'],
    ['another platform', address => ({ ...has('game')(address), platform: 'win32' }), false, 'uncertain'],
    ['a tag', address => ({ ...has('game')(address), version: 'latest' }), false, 'uncertain'],
  ]
  for (const [name, answer, complete, seen] of other) {
    const w = setup(t)
    w.answers[game.name] = answer
    await w.observe('read 1')
    assert.deepEqual(w.short(), [complete, { game: seen }], name)
    w.answers[tools.name] = timeout
    await w.observe('read 2')
    assert.deepEqual(w.short(), [false, { game: seen, tools: 'uncertain' }], name)
  }
})

test('a missing, repeated or contradictory observation verifies nothing', async t => {
  const w = setup(t)
  await w.observe('read 1')
  const wrong: [string, string, (batch: any) => void][] = [
    ['missing', 'not observed', ({ observed }) => observed.shift()], ['damaged', 'not observed', ({ observed }) => { observed[0] = null }],
    ['twice the same', 'ambiguous', ({ observed }) => observed.push(observed[0])],
    ['verified and absent', 'ambiguous', ({ observed }) => observed.push({ target: game, kind: 'absent' })],
    ['verified and another intent', 'ambiguous', ({ observed }) => observed.push({ target: { ...game, digest: digest('other') }, kind: 'absent' })],
    ['only another intent', 'ambiguous', ({ observed }) => { observed[0] = { target: { ...game, digest: digest('other') }, kind: 'verified', digest: digest('other') } }],
    ['only another platform', 'not observed', ({ observed }) => { observed[0].target.platform = 'win32' }],
    ['verified with other bytes', 'conflict', ({ observed }) => { observed[0].digest = digest('other') }],
    ['a kind that nobody knows', 'uncertain', ({ observed }) => { observed[0].kind = 'fine' }],
  ]
  for (const [name, seen, change] of wrong) assert.deepEqual(w.short(change), [seen === 'conflict', { game: seen }], name)
})

test('only the newest read of exactly this plan counts, also after an interruption', async t => {
  const none = [false, { game: 'not observed', tools: 'not observed' }], w = setup(t)
  assert.deepEqual(w.short(), none)
  await w.observe('read 1')
  assert.deepEqual(w.short(), [true, {}])
  // The next read stops before it saves its answers. The old ones say nothing about now.
  await w.observe('read 2', { stop: true })
  assert.deepEqual(w.short(), none)
  await w.observe('read 3')
  assert.deepEqual(w.short(), [true, {}])
  const wrong: [string, (batch: any) => void][] = [
    ['another commit', ({ plan }) => { plan.commit = 'd'.repeat(40) }], ['another channel', ({ plan }) => { plan.channel = 'nightly' }],
    ['one target less', ({ plan }) => plan.targets.pop()], ['another order', ({ plan }) => plan.targets.reverse()],
    ['other bytes', ({ plan }) => { plan.targets[1].digest = digest('other') }], ['no plan', batch => { delete batch.plan }],
    ['no list', batch => { delete batch.observed }],
  ]
  for (const [name, change] of wrong) assert.deepEqual(w.short(change), none, name)
  // Without a name two unknown reads would look like the same one.
  for (const name of ['', undefined]) {
    const batch = { ...w.load<Batch>('batch'), read: name! }
    assert.equal(publicationHolds(w.plan, name!, batch, w.previous).complete, false)
  }
})

test('a plan that nobody can read is not a plan with nothing left', async t => {
  const w = setup(t, release())
  await w.observe('read 1')
  assert.deepEqual(w.show(), { complete: true, holds: [] })
  const open = { complete: false, holds: [] }, noList = [{}, { length: 0 }, '', 'none', 0, true, null]
  // A plan without targets still needs its read, and a batch whose own plan is damaged is none.
  assert.deepEqual(publicationHolds(w.plan, 'read 1', null, () => null), open)
  for (const targets of noList) assert.deepEqual(w.show(batch => Object.assign(batch.plan, { targets })), open, JSON.stringify(targets))
  const full = release(game, tools), { targets } = full
  for (const plan of [null, {}, ...noList.map(targets => ({ ...full, targets })), { ...full, targets: undefined }, { ...full, commit: 'main' }, { ...full, targets: [game, null] },
    { ...full, targets: [game, { ...game, digest: digest('other') }] }, { ...full, targets: [{ ...game, digest: 'sha512:1' }, targets[1]] }]) {
    const batch = { read: 'read 1', plan: plan!, observed: [] } as unknown as Batch
    assert.deepEqual(publicationHolds(plan as ReleasePlan, 'read 1', batch, () => null), open, JSON.stringify(plan))
  }
  // More than ten targets keep the order of the plan.
  const many = release(...Array.from({ length: 12 }, (_, i) => ({ ...game, name: 'package-' + i })))
  assert.deepEqual(publicationHolds(many, 'read 1', null, () => null).holds.map(row => row.target), many.targets)
})

test('the saved upload is shown as it is and never decides', async t => {
  const w = setup(t), attempt = (from: PublicationLease['previous']) => w.show(undefined, from).holds.map(row => row.attempt)
  w.answers[game.name] = absent
  await w.observe('read 1')
  const other = { kind: 'open', digest: digest('other') } as const, rejected = { kind: 'rejected', digest: game.digest } as const
  for (const row of [null, other, rejected]) assert.deepEqual(attempt(() => row), [row])
  for (const from of [() => { throw Error('private path') }, () => undefined, () => ({ kind: 'done', digest: game.digest }), () => ({ kind: 'open' })])
    assert.deepEqual(attempt(from as unknown as PublicationLease['previous']), ['unknown'])
  // An unreadable record hides no target and changes nothing about what is known to be verified.
  assert.deepEqual(w.short(undefined, () => { throw Error('down') }), [true, { game: 'absent' }])
})
