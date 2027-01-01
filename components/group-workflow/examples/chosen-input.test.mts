// node --test components/group-workflow/examples/chosen-input.test.mts
// Request, the Workflow gate display, the SQLite files, the design files and the writer's own process are real.
// The identities, grants, design records, source service and the lost replies are simulated.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test, { type TestContext } from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { request, type Project } from '../../request/request-service/open.ts'
import { request as answers } from '../../request/request-service/respond.ts'
import type { Review } from '../../request/request-service/review.ts'
import { readGateReview, type GateReader } from '../review.ts'
import { consume, evidenceOf, findReceipt, handOver, keyOf, refuse, type Design, type Host, type Order, type Receipt, type Refusal, type Writer } from './chosen-input.mts'

const gate = { project: 'game', run: 'run-1', definition: 'def-1', step: 'build' }
const sha = (value: string) => createHash('sha256').update(value).digest('hex')
const both = (primary?: string): Review => ({
  likes: [{ id: 'one' }, { id: 'two' }], dislikes: [], reviewAgain: false, verdict: 'approve', ...(primary && { primary }),
})
// Round 2 shows the same labels. 'two' is now Option A, is another file and comes second again.
const rounds = [
  [{ id: 'one', label: 'Option A' }, { id: 'two', label: 'Option B' }],
  [{ id: 'one', label: 'Option B' }, { id: 'two', label: 'Option A' }],
]

// The writer runs in its own process with its own file. `lost` ends it after the commit and before it answers.
function child(dir: string, call: object, lost = false) {
  const code = `import { DatabaseSync } from 'node:sqlite'
    import { appendFileSync } from 'node:fs'
    import { consume, findReceipt, refuse } from ${JSON.stringify(new URL('./chosen-input.mts', import.meta.url).href)}
    const { dir, lost, key, stop, order, path } = JSON.parse(process.argv[1])
    const db = new DatabaseSync(dir + '/writer.db', { timeout: 5000 })
    const answer = stop ? refuse(db, stop) : key ? findReceipt(db, key) : consume(db, order, path, file => {
      appendFileSync(dir + '/built', order.design.option + order.revision + '\\n')
      return 'Built from ' + file
    })
    if (lost) process.kill(process.pid, 'SIGKILL')
    console.log(JSON.stringify(answer))`
  const { status, stdout, stderr } = spawnSync(process.execPath,
    ['--no-warnings', '--input-type=module', '-e', code, JSON.stringify({ dir, lost, ...call })], { encoding: 'utf8' })
  if (status !== 0) throw Error('no answer ' + stderr)
  return JSON.parse(stdout)
}

/** One step with its own Request and designs. `shared` is the folder of another step with the same host and writer. */
function setup(t: TestContext, target = gate, shared?: string) {
  const dir = mkdtempSync(join(tmpdir(), 'chosen-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = (name: string) => join(dir, name), place = shared ?? dir
  const empty: Project = { history: new Map(), receipts: new Map(), notifications: new Map(), gaps: [] }
  {
    using db = new DatabaseSync(path('requests.db'))
    db.exec('CREATE TABLE project (state BLOB NOT NULL) STRICT')
    db.prepare('INSERT INTO project VALUES (?)').run(serialize(empty))
  }
  function transact<T>(decide: (state: Project) => T) {
    using db = new DatabaseSync(path('requests.db'), { timeout: 5000 })
    const state = deserialize(db.prepare('SELECT state FROM project').get()!.state as Uint8Array) as Project
    const result = decide(state)
    db.prepare('UPDATE project SET state=?').run(serialize(state))
    return result
  }
  const requests: GateReader['requests'] = { project: target.project, transact: (_, decide) => transact(state => decide(state, 'creator', 1)) }
  const records = new Map<number, Design[]>(), calls: string[] = []
  const now = { grant: 'grant-1' as string | undefined, served: {} as Partial<Design>, link: undefined as object | undefined }
  const file = ({ version, option }: Design) => path(version + '-' + option)

  /** `list` turns the one record for each option into the records of this round. */
  function ask(revision: number, change: Partial<Design> = {}, list = (designs: Design[]) => designs) {
    const designs = list(rounds[revision - 1].map(({ id: option }): Design => {
      const text = `<title>round ${revision} ${option}</title>`
      const design = { option, service: 'design', accountRef: 'studio', artifactId: 'designs/' + option, version: 'v' + revision,
        format: 'text/html', sourceRef: `studio-${option}-${revision}`, bytes: text.length, digest: sha(text), ...change }
      writeFileSync(file(design), text)
      return design
    }))
    records.set(revision, designs)
    const evidenceHash = evidenceOf(designs)
    assert.equal(typeof request.open(requests, { request_id: 'mock', key: 'ask-' + revision, revision, evidenceHash, question: 'Which one?',
      options: [], review: { mode: 'multiple', cards: rounds[revision - 1] }, responder: { user: 'creator' }, blocking: true,
      requiredEffect: { step: target.step, reason: 'The next writer needs one design' } }), 'object')
    const card = request.read(requests, 'mock')
    assert.ok(typeof card === 'object')
    return { request_id: 'mock', revision, evidenceHash, reviewer: 'creator', optionsHash: card.optionsHash }
  }
  function answer(link: ReturnType<typeof ask>, review: Review) {
    const { request_id, revision, optionsHash } = link
    const saved = answers.review({ project: target.project, transact: (_, decide) => transact(state => decide(state, { kind: 'user', id: 'creator' })) },
      { request_id, revision, optionsHash, key: 'answer-' + revision, review })
    assert.ok(typeof saved === 'object')
    return saved.command_id
  }
  /** Ask, answer and point the gate at this round. */
  function decide(revision: number, review: Review, change?: Partial<Design>, list?: (designs: Design[]) => Design[]) {
    const link = ask(revision, change, list)
    now.link = link
    return answer(link, review)
  }
  const host: Host = {
    reader: { requests, current: () => ({ ...target, version: 1, grant: 'viewer-1', ref: 'gate-7', review: now.link as ReturnType<typeof ask> }) },
    designs: (_, revision) => records.get(revision) ?? [],
    grant: () => now.grant,
    locate: design => ({ served: { ...design, ...now.served }, path: file(design) }),
  }
  const writer: Writer = {
    async take(order, path) { calls.push('take'); return child(place, { order, path }) },
    async find(key) { calls.push('find'); return child(place, { key }) },
    async refuse(stop) { calls.push('refuse'); return child(place, { stop }) },
  }
  /** Every call opens the host's file again, as after a restart. */
  async function run(change: Partial<Writer> = {}, on: Host = host) {
    using db = new DatabaseSync(join(place, 'host.db'))
    return await handOver(target, on, { ...writer, ...change }, db)
  }
  const built = () => existsSync(join(place, 'built')) ? readFileSync(join(place, 'built'), 'utf8').trim().split('\n') : []
  /** Every handoff that the host saved. */
  const sent = () => {
    using db = new DatabaseSync(join(place, 'host.db'))
    return db.prepare('SELECT count(*) AS n FROM handoffs').get()!.n
  }
  const lose: Writer['take'] = async (order, path) => { calls.push('take'); return child(place, { order, path }, true) }
  return { dir, ask, answer, decide, run, built, sent, calls, now, records, file, host, writer, lose }
}

type Env = ReturnType<typeof setup>
const held = (reason: string) => ({ kind: 'held', reason })
/** A hold must reach no writer. */
async function holds(env: Env, reason: string, on?: Host) {
  const before = env.calls.length
  assert.deepEqual(await env.run({}, on), held(reason))
  assert.equal(env.calls.length, before, reason)
}
/** Another process changes something while the file is read, between both checks, or while one check reads the grant after the decision. */
function during(env: Env, read: 'first grant' | 'file' | 'last grant', change: () => void): Host {
  let grants = 0
  return { ...env.host, locate(design) { if (read === 'file') change(); return env.host.locate(design) },
    grant(design) { const grant = env.host.grant(design); if (++grants === (read === 'first grant' ? 1 : read === 'last grant' ? 2 : 0)) change(); return grant } }
}
/** The order that this step would send now. */
const orderOf = (env: Env, revision: number, command_id: string, target = gate): Order =>
  ({ ...target, request_id: 'mock', revision, command_id, design: env.records.get(revision)![1] })
const unreachable = async () => { throw Error('writer down') }

test('the writer opens B although A is liked first, then A of a later round with the same labels', async t => {
  const env = setup(t)
  for (const revision of [1, 2]) {
    const command_id = env.decide(revision, both('two'))
    const text = `<title>round ${revision} two</title>`, design = env.records.get(revision)![1]
    const order: Order = { ...gate, request_id: 'mock', revision, command_id, design }
    const receipt: Receipt = { key: keyOf(order), digest: sha(text), bytes: text.length, output: 'Built from ' + text }
    assert.deepEqual(await env.run(), { kind: 'consumed', order, receipt })
    // Asking again after a restart returns the same receipt.
    assert.deepEqual(await env.run(), { kind: 'consumed', order, receipt })
    // Control: the first liked design is another file in both rounds.
    const card = request.read(env.host.reader.requests, 'mock')
    assert.ok(typeof card === 'object')
    const firstLiked = env.records.get(revision)!.find(({ option }) => option === card.reviewCommand?.review.likes[0].id)
    assert.notEqual(firstLiked?.digest, receipt.digest)
  }
  assert.deepEqual(env.built(), ['two1', 'two2'])
  assert.deepEqual(env.calls, ['take', 'take'])
})

test('the same approved display holds without a primary', async t => {
  const env = setup(t), chosen = setup(t)
  env.decide(1, both())
  chosen.decide(1, both('two'))
  const shown = readGateReview(gate, env.host.reader)
  assert.deepEqual(shown, { step: 'build', review: { request_id: 'mock', revision: 1, verdict: 'approved' } })
  assert.deepEqual(readGateReview(gate, chosen.host.reader), shown)
  await holds(env, 'no primary')
})

test('only the current approved decision releases a design', async t => {
  for (const review of [{ ...both('two'), verdict: 'revise' as const }, { ...both('two'), verdict: undefined }]) {
    const env = setup(t)
    env.decide(1, JSON.parse(JSON.stringify(review)))
    await holds(env, 'decision')
  }
  const env = setup(t)
  env.decide(1, both('two'))
  const link = env.ask(2)
  await holds(env, 'decision') // The gate still points at round 1.
  env.now.link = link
  await holds(env, 'decision') // Nobody answered round 2.
  env.answer(link, both('one'))
  assert.equal((await env.run()).kind, 'consumed')
  assert.deepEqual(env.built(), ['one2'])
})

test('a wrong record, a missing grant or replaced bytes hold', async t => {
  const env = setup(t)
  env.decide(1, both('two'))
  const [one, two] = env.records.get(1)!, path = env.file(two), good = readFileSync(path, 'utf8')
  // The source serves the same bytes each time. Only its record differs.
  for (const served of [{ version: 'v2' }, { accountRef: 'other' }, { service: 'other' }, { artifactId: 'other' }, { format: 'image/png' },
    { sourceRef: 'other' }, { bytes: 1 }, { digest: sha('other') }, { option: 'one' }]) {
    env.now.served = served
    await holds(env, 'version')
  }
  env.now.served = {}
  for (const designs of [[one, { ...two, version: 'v2' }], [one, { ...two, accountRef: 'other' }], [one, { ...two, format: 'image/png' }],
    [{ ...one, version: 'v2' }, two], [one], []]) {
    env.records.set(1, designs)
    await holds(env, 'version')
  }
  env.records.set(1, [one, two])
  env.now.grant = undefined
  await holds(env, 'grant')
  env.now.grant = 'grant-1'
  for (const bad of [good.replace('two', 'six'), good + '\n']) {
    writeFileSync(path, bad)
    await holds(env, 'bytes')
  }
  rmSync(path)
  await holds(env, 'unavailable')
  writeFileSync(path, good)
  assert.equal((await env.run()).kind, 'consumed')
})

/** The creator approves only 'two'. The host has one record of it for each number, and the answer does not say which one is meant. */
function versions(env: Env, tiles: readonly number[], revision = 1, change: Partial<Design> = {}) {
  return env.decide(revision, both('two'), {}, ([one, two]) => [one, ...tiles.map((n): Design => {
    const text = `Jump ${n} tiles`, design = { ...two, version: `${revision}.${n}`, bytes: text.length, digest: sha(text), ...change }
    writeFileSync(env.file(design), text)
    return design
  })])
}

test('two different records for the chosen option hold in both orders, until a new round has one', async t => {
  const reached: string[] = []
  for (const tiles of [[2, 3], [3, 2], [2, 2, 3], [2, 3, 2]]) {
    const env = setup(t)
    versions(env, tiles)
    // Request and the gate show one clear approval. Only the records of the host are ambiguous, and the evidence hash covers both.
    const card = request.read(env.host.reader.requests, 'mock')
    assert.ok(typeof card === 'object' && card.evidenceHash === evidenceOf(env.records.get(1)!))
    assert.equal(card.reviewCommand?.review.primary, 'two')
    assert.deepEqual(readGateReview(gate, env.host.reader), { step: 'build', review: { request_id: 'mock', revision: 1, verdict: 'approved' } })
    for (let i = 0; i < 2; i++) {
      const result = await env.run()
      reached.push('receipt' in result ? tiles + ' built ' + result.receipt.output : tiles + ' ' + result.reason)
    }
    assert.deepEqual([env.calls, env.built(), env.sent(), existsSync(join(env.dir, 'writer.db'))], [[], [], 0, false], reached.join())

    // A corrected round is approved. Its reply is lost, and every retry finds the same order.
    const command_id = versions(env, [3], 2)
    assert.deepEqual(await env.run({ take: env.lose }), held('unresolved'))
    const order = orderOf(env, 2, command_id), first = await env.run()
    assert.deepEqual(first, { kind: 'consumed', order, receipt: { key: keyOf(order), digest: sha('Jump 3 tiles'), bytes: 12, output: 'Built from Jump 3 tiles' } })
    assert.deepEqual(await env.run(), first)
    assert.deepEqual([env.calls, env.built(), env.sent()], [['take', 'find'], ['two2'], 1])
  }
  assert.deepEqual(reached, ['2,3', '3,2', '2,2,3', '2,3,2'].flatMap(tiles => [tiles + ' ambiguous', tiles + ' ambiguous']))
})

test('any different field of a second record makes the choice ambiguous, and an exact copy does not', async t => {
  for (const change of [{ version: 'v2' }, { accountRef: 'other' }, { service: 'other' }, { artifactId: 'other' }, { format: 'image/png' }, { sourceRef: 'other' }, { bytes: 1 }, { digest: sha('other') }]) {
    const env = setup(t)
    env.decide(1, both('two'), {}, ([one, two]) => [{ ...two, ...change }, one, two])
    await holds(env, 'ambiguous')
  }
  // Every field is the same, so both records are one file and one key. Nothing is left to choose.
  const env = setup(t), order = orderOf(env, 1, env.decide(1, both('two'), {}, ([one, two]) => [one, two, { ...two }]))
  const result = await env.run()
  assert.ok('receipt' in result)
  assert.deepEqual([result.order, result.receipt.key, env.calls], [order, keyOf(order), ['take']])
})

test('only the chosen option must be clear, and the records must be the approved ones first', async t => {
  const second = ([one, two]: Design[]) => [one, { ...one, version: 'v2' }, two]
  const other = setup(t), ambiguous = setup(t), liked = setup(t)
  other.decide(1, both('two'), {}, second)
  assert.equal((await other.run()).kind, 'consumed')
  assert.deepEqual(other.built(), ['two1'])
  // Likes alone still choose nothing.
  liked.decide(1, both(), {}, second)
  await holds(liked, 'no primary')
  ambiguous.decide(1, both('one'), {}, second)
  await holds(ambiguous, 'ambiguous')
  // Neither a dropped nor an added record can repair or spoil the round that the creator approved.
  const [one, copy, two] = ambiguous.records.get(1)!
  for (const designs of [[one, two], [copy, two], [copy, one, two]]) {
    ambiguous.records.set(1, designs)
    await holds(ambiguous, 'version')
  }
  other.records.set(1, [...other.records.get(1)!, { ...two, version: 'v2' }])
  await holds(other, 'version')
})

test('a record with a wrong length holds although its digest fits', async t => {
  const env = setup(t)
  env.decide(1, both('two'), { bytes: 1 })
  await holds(env, 'bytes')
})

test('the answer of a newer round never counts for the old one', async t => {
  const env = setup(t), { reader } = env.host
  env.decide(1, both('one'))
  let reads = 0
  // The gate display is complete when its second read returns. Round 2 arrives just before the Request is read again.
  await holds(env, 'decision', { ...env.host, reader: { requests: reader.requests, current() {
    const gate = reader.current()
    if (++reads === 2) env.decide(2, both('two'))
    return gate
  } } })
})

test('a grant or decision that changes before the handoff holds it', async t => {
  const changes: [string, (env: Env) => void][] = [
    ['grant', env => { env.now.grant = undefined }],
    ['changed', env => { env.now.grant = 'grant-2' }],
    ['decision', env => { env.ask(2) }],
    ['changed', env => { env.decide(2, both('one')) }],
  ]
  for (const [reason, change] of changes) {
    const env = setup(t)
    env.decide(1, both('two'))
    await holds(env, reason, during(env, 'file', () => change(env)))
    assert.deepEqual(env.built(), [])
    // The hold saved no handoff, so the current choice can still go out.
    env.now.grant = 'grant-2'
    if (reason !== 'decision') assert.equal((await env.run()).kind, 'consumed')
  }
})

test('a lost reply stays unresolved until the first receipt is found', async t => {
  const env = setup(t), order = orderOf(env, 1, env.decide(1, both('two')))
  assert.deepEqual(await env.run({ take: env.lose }), held('unresolved'))
  assert.deepEqual(env.built(), ['two1'])
  const receipt: Receipt = child(env.dir, { key: keyOf(order) })
  const { output, ...silent } = receipt
  // No reply, no answer, one for another order and damaged ones all leave it open.
  for (const reply of [undefined, { ...receipt, key: 'other' }, { ...receipt, digest: sha('other') }, { ...receipt, bytes: 1 }, silent,
    { key: receipt.key, refused: false }] as Receipt[]) {
    assert.deepEqual(await env.run({ find: async () => reply }), held('unresolved'))
  }
  assert.deepEqual(await env.run({ find: unreachable }), held('unresolved'))
  // A lookup takes time. Lost access during it still holds, and without access nobody asks at all.
  const { grant } = env.now
  assert.deepEqual(await env.run({ async find(key) { env.now.grant = undefined; return child(env.dir, { key }) } }), held('grant'))
  await holds(env, 'grant')
  env.now.grant = grant
  // The file of the design is gone. The receipt does not need it.
  rmSync(env.file(order.design))
  assert.deepEqual(await env.run(), { kind: 'consumed', order, receipt })
  assert.deepEqual(env.calls, ['take'])
  // The writer itself also answers a repeated order, or its late refusal, with its first receipt.
  for (const call of [{ order, path: env.file(order.design) }, { stop: receipt.key }]) assert.deepEqual(child(env.dir, call), receipt)
  assert.deepEqual(env.built(), ['two1'])
})

test('a receipt that only the writer has is found without the design file', async t => {
  const env = setup(t), order = orderOf(env, 1, env.decide(1, both('two')))
  await env.run({ take: env.lose })
  rmSync(env.file(order.design))
  const found = await env.run()
  assert.deepEqual([found.kind, env.calls], ['consumed', ['take', 'find']])
})

test('an order that never reached the writer goes out again after a clear none', async t => {
  const env = setup(t), order = orderOf(env, 1, env.decide(1, both('two')))
  assert.deepEqual(await env.run({ take: unreachable }), held('unresolved'))
  assert.deepEqual(await env.run({ find: unreachable }), held('unresolved'))
  // None is no permission. A change during the lookup still holds, and so does a missing file.
  assert.deepEqual(await env.run({ async find() { env.now.grant = 'grant-2'; return 'none' } }), held('changed'))
  const text = readFileSync(env.file(order.design), 'utf8')
  rmSync(env.file(order.design))
  assert.deepEqual(await env.run(), held('unavailable'))
  writeFileSync(env.file(order.design), text)
  assert.deepEqual(env.calls, ['find'])
  assert.equal((await env.run()).kind, 'consumed')
  assert.deepEqual([env.calls, env.built()], [['find', 'find', 'take'], ['two1']])

  // A wrong none sends a finished order again. The writer still builds once.
  const wrong = setup(t)
  wrong.decide(1, both('two'))
  await wrong.run({ take: wrong.lose })
  assert.equal((await wrong.run({ find: async () => 'none' })).kind, 'consumed')
  assert.deepEqual([wrong.calls, wrong.built()], [['take', 'take'], ['two1']])
})

test('a new round waits until the writer has settled or refused the older order', async t => {
  for (const arrived of [true, false]) {
    const env = setup(t), old = orderOf(env, 1, env.decide(1, both('two')))
    assert.deepEqual(await env.run({ take: arrived ? env.lose : unreachable }), held('unresolved'))
    env.decide(2, both('two'))
    for (const refuse of [unreachable, async () => 'none', async () => ({ key: 'other', refused: true })]) {
      assert.deepEqual(await env.run({ refuse: refuse as Writer['refuse'] }), held('unresolved'))
    }
    const result = await env.run()
    assert.ok('receipt' in result)
    assert.equal(result.receipt.output, 'Built from <title>round 2 two</title>')
    assert.deepEqual(env.calls.slice(-2), ['refuse', 'take'])
    // The older order arrives late. It finds its receipt or the refusal, and builds nothing.
    const late: Receipt | Refusal = child(env.dir, { order: old, path: env.file(old.design) })
    assert.deepEqual('refused' in late, !arrived)
    assert.deepEqual(env.built(), arrived ? ['two1', 'two2'] : ['two2'])
  }
})

test('a refused order stays refused', async t => {
  const env = setup(t), order = orderOf(env, 1, env.decide(1, both('two')))
  child(env.dir, { stop: keyOf(order) })
  for (let i = 0; i < 2; i++) assert.deepEqual(await env.run(), held('refused'))
  assert.deepEqual([env.calls, env.built()], [['take'], []])
})

test('an open handoff holds only its own project, run and step', async t => {
  const first = setup(t)
  first.decide(1, both('two'))
  await first.run({ take: unreachable })
  for (const change of [{ step: 'ship' }, { run: 'run-2' }, { project: 'other' }]) {
    const other = setup(t, { ...gate, ...change }, first.dir)
    other.decide(1, both('two'))
    assert.equal((await other.run()).kind, 'consumed', JSON.stringify(change))
    assert.deepEqual(other.calls, ['take'])
  }
  // A new definition of the same step is no way around it.
  const same = setup(t, { ...gate, definition: 'def-2' }, first.dir)
  same.decide(1, both('two'))
  assert.deepEqual(await same.run({ refuse: unreachable }), held('unresolved'))
  assert.equal((await same.run()).kind, 'consumed')
  assert.deepEqual(same.calls, ['refuse', 'take'])
})

test('two hosts at once build one order', async t => {
  const env = setup(t)
  env.decide(1, both('two'))
  let second: unknown
  const first = await env.run({ async take(order, path) {
    second = await env.run()
    return env.writer.take(order, path)
  } })
  assert.equal(first.kind, 'consumed')
  assert.deepEqual(second, first)
  assert.deepEqual([env.calls, env.built()], [['find', 'take', 'take'], ['two1']])
})

const busy = { code: 'ERR_SQLITE_ERROR', errcode: 5 }
/**
 * One order and the writer's file for several connections in this process. None of them waits, so a locked file answers at once.
 * `entered` counts each start of a build, also of one that is rolled back. The build changes nothing else.
 */
function contenders(t: TestContext) {
  const env = setup(t), order = orderOf(env, 1, env.decide(1, both('two'))), entered: string[] = []
  return { env, order, key: keyOf(order), entered, text: '<title>round 1 two</title>',
    open: () => new DatabaseSync(join(env.dir, 'writer.db'), { timeout: 0 }),
    /** `during` runs inside the build, before its receipt is saved. */
    build: (db: DatabaseSync, name: string, during = () => {}) => consume(db, order, env.file(order.design), file => {
      entered.push(name + ' ' + file)
      during()
      return name + ' built ' + file
    }) }
}

test('a second writer cannot enter the build before the first receipt is saved, nor after it', async t => {
  const { env, order, key, entered, text, open, build } = contenders(t)
  using a = open(), b = open()
  let host: ReturnType<typeof env.run> | undefined
  const receipt = build(a, 'A', () => {
    // Busy is an error and nobody has answered yet. Neither is a refusal, and neither saves one.
    assert.throws(() => build(b, 'B'), busy)
    assert.throws(() => refuse(b, key), busy)
    assert.deepEqual([findReceipt(b, key), b.isTransaction], ['none', false])
    // The host calls the writer before it first waits, so this attempt is inside A's build, too.
    host = env.run({ take: async () => build(b, 'B') })
  })
  assert.deepEqual(receipt, { key, digest: sha(text), bytes: text.length, output: 'A built ' + text })
  assert.deepEqual(await host, held('unresolved'))
  using reopened = open()
  for (const db of [b, reopened]) {
    for (const answer of [build(db, 'B'), refuse(db, key), findReceipt(db, key)]) assert.deepEqual(answer, receipt)
  }
  assert.deepEqual(await env.run(), { kind: 'consumed', order, receipt })
  assert.deepEqual(entered, ['A ' + text])
})

test('a receipt that is saved just before a second writer takes the lock is still found', t => {
  const { entered, text, open, build } = contenders(t)
  using a = open(), b = open()
  // A builds and commits at the last moment before B's transaction. A lookup that B made earlier would be out of date.
  const exec = b.exec.bind(b), won: ReturnType<typeof build>[] = []
  b.exec = sql => {
    if (sql.includes('BEGIN')) won.push(build(a, 'A'))
    exec(sql)
  }
  const second = build(b, 'B')
  assert.equal(won.length, 1)
  assert.deepEqual([second, entered], [won[0], ['A ' + text]])
})

test('comparison: a second writer that begins deferred builds again, and the receipt does not show it', t => {
  const { key, entered, text, open, build } = contenders(t)
  using a = open(), b = open()
  // Only this connection is weaker. The code of the writer is the real one.
  const exec = b.exec.bind(b), begun: string[] = []
  b.exec = sql => {
    if (sql.includes('BEGIN IMMEDIATE')) begun.push(sql)
    exec(sql.replace('BEGIN IMMEDIATE', 'BEGIN DEFERRED'))
  }
  const receipt = build(a, 'A', () => {
    assert.throws(() => build(b, 'B'), busy)
    assert.equal(begun.length, 1)
  })
  assert.deepEqual(receipt, { key, digest: sha(text), bytes: text.length, output: 'A built ' + text })
  assert.deepEqual(build(b, 'B'), receipt)
  assert.deepEqual(entered, ['A ' + text, 'B ' + text])
})

test('a refusal that is saved first keeps every later writer out of the build', t => {
  const { key, entered, open, build } = contenders(t)
  using a = open(), b = open()
  const refusal: Refusal = { key, refused: true }
  assert.deepEqual(refuse(a, key), refusal)
  using reopened = open()
  for (const db of [a, b, reopened]) {
    for (const answer of [build(db, 'B'), refuse(db, key), findReceipt(db, key)]) assert.deepEqual(answer, refusal)
  }
  assert.deepEqual(entered, [])
})

test('an open transaction on the host file stops the handoff and stays as it is', async t => {
  const env = setup(t), blocked = held('transaction'), path = join(env.dir, 'host.db')
  env.decide(1, both('two'))
  {
    using db = new DatabaseSync(path)
    db.exec('CREATE TABLE own (note TEXT); BEGIN; INSERT INTO own VALUES (1)')
    assert.deepEqual(await handOver(gate, env.host, env.writer, db), blocked)
    assert.deepEqual([db.isTransaction, env.calls], [true, []])
    assert.deepEqual(db.prepare('SELECT name FROM sqlite_schema').all().map(({ name }) => name), ['own'])
    db.exec('ROLLBACK')
    // One that somebody opens during the call stops it just before the handoff is saved.
    assert.deepEqual(await handOver(gate, during(env, 'file', () => db.exec('BEGIN')), env.writer, db), blocked)
    assert.deepEqual([db.isTransaction, env.calls], [true, []])
    db.exec('ROLLBACK')
    // While the writer works it is too late to stop. The answer is not saved, and the handoff stays open.
    const answer = await handOver(gate, env.host, { ...env.writer, take(...call) { db.exec('BEGIN'); return env.writer.take(...call) } }, db)
    assert.deepEqual([answer, db.isTransaction], [held('unresolved'), true])
    db.exec('ROLLBACK')
  }
  assert.equal((await env.run()).kind, 'consumed')
  assert.deepEqual([env.calls, env.built()], [['take', 'find'], ['two1']])
  env.decide(2, both('one'))
  assert.equal((await env.run()).kind, 'consumed')
  assert.deepEqual(env.built(), ['two1', 'one2'])
})

test('a host that still holds round 1 never refuses round 2 of another host', async t => {
  const env = setup(t)
  env.decide(1, both('two'))
  let other: unknown
  await holds(env, 'changed', during(env, 'first grant', () => {
    env.decide(2, both('one'))
    other = env.run({ take: unreachable })
  }))
  assert.deepEqual(await other, held('unresolved'))
  assert.equal((await env.run()).kind, 'consumed')
  assert.deepEqual([env.calls, env.built()], [['find', 'take'], ['one2']])

  // A review that is open again refuses nothing. Only its next answer does.
  const again = setup(t)
  again.decide(1, both('two'))
  await again.run({ take: unreachable })
  const link = again.ask(2)
  await holds(again, 'decision')
  again.now.link = link
  await holds(again, 'decision')
  again.answer(link, both('two'))
  assert.equal((await again.run()).kind, 'consumed')
  assert.deepEqual([again.calls, again.built()], [['refuse', 'take'], ['two2']])
})

test('a handoff that another host saves during the second check stops this one', async t => {
  const env = setup(t)
  env.decide(1, both('two'))
  let other: unknown
  await holds(env, 'unresolved', during(env, 'last grant', () => {
    env.decide(2, both('one'))
    other = env.run({ take: async () => { throw Error('reply lost') } })
  }))
  assert.deepEqual([await other, env.built()], [held('unresolved'), []])
})

test('the writer reports the bytes that it opened, not the ones it was promised', async t => {
  const env = setup(t)
  env.decide(1, both('two'))
  const swapped = '<title>round 1 six</title>'
  let receipt: Partial<Receipt> | undefined
  assert.deepEqual(await env.run({ async take(order, path) {
    writeFileSync(path, swapped)
    return receipt = await env.writer.take(order, path)
  } }), held('bytes'))
  assert.deepEqual([receipt?.digest, receipt?.output, env.built()], [sha(swapped), undefined, []])
  // The refusal is final for this round. A new round can go on.
  const two = env.records.get(1)![1]
  writeFileSync(env.file(two), '<title>round 1 two</title>')
  assert.deepEqual(await env.run(), held('bytes'))
  env.decide(2, both('one'))
  assert.equal((await env.run()).kind, 'consumed')
  assert.deepEqual([env.calls, env.built()], [['take', 'take'], ['one2']])
})

test('the key covers every field of the order', () => {
  const design: Design = { option: 'two', service: 'design', accountRef: 'studio', artifactId: 'a', version: 'v1',
    format: 'text/html', sourceRef: 's', bytes: 1, digest: 'd' }
  const order: Order = { ...gate, request_id: 'mock', revision: 1, command_id: 'c', design }
  const other = (value: unknown) => typeof value === 'number' ? value + 1 : value + '!'
  const keys = [keyOf(order)]
  for (const [name, value] of Object.entries(order)) if (name !== 'design') keys.push(keyOf({ ...order, [name]: other(value) }))
  for (const [name, value] of Object.entries(design)) keys.push(keyOf({ ...order, design: { ...design, [name]: other(value) } }))
  assert.equal(new Set(keys).size, 17)
})
