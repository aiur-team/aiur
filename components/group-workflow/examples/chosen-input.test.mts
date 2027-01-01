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
import { evidenceOf, handOver, keyOf, type Design, type Host, type Order, type Receipt, type Writer } from './chosen-input.mts'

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
    import { consume, findReceipt } from ${JSON.stringify(new URL('./chosen-input.mts', import.meta.url).href)}
    const { dir, lost, key, order, path } = JSON.parse(process.argv[1])
    const db = new DatabaseSync(dir + '/writer.db', { timeout: 5000 })
    const receipt = key ? findReceipt(db, key) : consume(db, order, path, file => {
      appendFileSync(dir + '/built', order.design.option + order.revision + '\\n')
      return 'Built from ' + file
    })
    if (lost) process.kill(process.pid, 'SIGKILL')
    console.log(JSON.stringify(receipt ?? null))`
  const { status, stdout, stderr } = spawnSync(process.execPath,
    ['--no-warnings', '--input-type=module', '-e', code, JSON.stringify({ dir, lost, ...call })], { encoding: 'utf8' })
  if (status !== 0) throw Error('no answer ' + stderr)
  return JSON.parse(stdout) ?? undefined
}

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'chosen-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = (name: string) => join(dir, name)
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
  const requests: GateReader['requests'] = { project: gate.project, transact: (_, decide) => transact(state => decide(state, 'creator', 1)) }
  const records = new Map<number, Design[]>(), calls: string[] = []
  const now = { grant: 'grant-1' as string | undefined, served: {} as Partial<Design>, link: undefined as object | undefined }
  const file = ({ version, option }: Design) => path(version + '-' + option)

  function ask(revision: number, change: Partial<Design> = {}) {
    const designs = rounds[revision - 1].map(({ id: option }): Design => {
      const text = `<title>round ${revision} ${option}</title>`
      const design = { option, service: 'design', accountRef: 'studio', artifactId: 'designs/' + option, version: 'v' + revision,
        format: 'text/html', sourceRef: `studio-${option}-${revision}`, bytes: text.length, digest: sha(text), ...change }
      writeFileSync(file(design), text)
      return design
    })
    records.set(revision, designs)
    const evidenceHash = evidenceOf(designs)
    assert.equal(typeof request.open(requests, { request_id: 'mock', key: 'ask-' + revision, revision, evidenceHash, question: 'Which one?',
      options: [], review: { mode: 'multiple', cards: rounds[revision - 1] }, responder: { user: 'creator' }, blocking: true,
      requiredEffect: { step: gate.step, reason: 'The next writer needs one design' } }), 'object')
    const card = request.read(requests, 'mock')
    assert.ok(typeof card === 'object')
    return { request_id: 'mock', revision, evidenceHash, reviewer: 'creator', optionsHash: card.optionsHash }
  }
  function answer(link: ReturnType<typeof ask>, review: Review) {
    const { request_id, revision, optionsHash } = link
    const saved = answers.review({ project: gate.project, transact: (_, decide) => transact(state => decide(state, { kind: 'user', id: 'creator' })) },
      { request_id, revision, optionsHash, key: 'answer-' + revision, review })
    assert.ok(typeof saved === 'object')
    return saved.command_id
  }
  /** Ask, answer and point the gate at this round. */
  function decide(revision: number, review: Review, change?: Partial<Design>) {
    const link = ask(revision, change)
    now.link = link
    return answer(link, review)
  }
  const host: Host = {
    reader: { requests, current: () => ({ ...gate, version: 1, grant: 'viewer-1', ref: 'gate-7', review: now.link as ReturnType<typeof ask> }) },
    designs: (_, revision) => records.get(revision) ?? [],
    grant: () => now.grant,
    locate: design => ({ served: { ...design, ...now.served }, path: file(design) }),
  }
  const writer: Writer = {
    async take(order, path) { calls.push('take'); return child(dir, { order, path }) },
    async find(key) { calls.push('find'); return child(dir, { key }) },
  }
  /** Every call opens the host's file again, as after a restart. */
  async function run(change: Partial<Writer> = {}, on: Host = host) {
    using db = new DatabaseSync(path('host.db'))
    return await handOver(gate, on, { ...writer, ...change }, db)
  }
  const built = () => existsSync(path('built')) ? readFileSync(path('built'), 'utf8').trim().split('\n') : []
  const lose: Writer['take'] = async (order, path) => { calls.push('take'); return child(dir, { order, path }, true) }
  return { dir, ask, answer, decide, run, built, calls, now, records, file, host, writer, lose }
}

type Env = ReturnType<typeof setup>
const held = (reason: string) => ({ kind: 'held', reason })
/** A hold must reach no writer. */
async function holds(env: Env, reason: string, on?: Host) {
  const before = env.calls.length
  assert.deepEqual(await env.run({}, on), held(reason))
  assert.equal(env.calls.length, before, reason)
}
/** Another process changes something while one check, the first or the second, already holds the decision and the grant. */
function during(env: Env, check: 1 | 2, change: () => void): Host {
  let seen = 0
  return { ...env.host, locate(design) {
    if (++seen === check) change()
    return env.host.locate(design)
  } }
}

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
    await holds(env, reason, during(env, 1, () => change(env)))
    assert.deepEqual(env.built(), [])
    // The hold saved no handoff, so the current choice can still go out.
    env.now.grant = 'grant-2'
    if (reason !== 'decision') assert.equal((await env.run()).kind, 'consumed')
  }
})

test('a lost reply stays unresolved until the first receipt is found', async t => {
  const env = setup(t)
  const command_id = env.decide(1, both('two'))
  const lookup: Writer['find'] = async () => { throw Error('lookup lost') }
  assert.deepEqual(await env.run({ take: env.lose }), held('unresolved'))
  assert.deepEqual(env.built(), ['two1'])
  const order: Order = { ...gate, request_id: 'mock', revision: 1, command_id, design: env.records.get(1)![1] }
  const receipt: Receipt = child(env.dir, { key: keyOf(order) })
  const { output, ...silent } = receipt
  // No answer, no receipt, one for another order and damaged ones all leave it open.
  for (const find of [lookup, ...[undefined, { ...receipt, key: 'other' }, { ...receipt, digest: sha('other') },
    { ...receipt, bytes: 1 }, silent].map(reply => async () => reply)]) {
    assert.deepEqual(await env.run({ find }), held('unresolved'))
  }
  // A lookup takes time. Lost access and a new round during it still hold.
  const { grant } = env.now
  assert.deepEqual(await env.run({ async find(key) { env.now.grant = undefined; return child(env.dir, { key }) } }), held('grant'))
  env.now.grant = grant
  assert.deepEqual(await env.run(), { kind: 'consumed', order, receipt })
  assert.deepEqual(env.calls, ['take'])
  // The writer itself also answers a repeated order with its first receipt.
  assert.deepEqual(child(env.dir, { order, path: env.file(order.design) }), receipt)
  assert.deepEqual(env.built(), ['two1'])
})

test('a new round waits for the open handoff of the step', async t => {
  const env = setup(t)
  env.decide(1, both('two'))
  assert.deepEqual(await env.run({ take: env.lose }), held('unresolved'))
  env.decide(2, both('two'))
  assert.deepEqual(await env.run({ find: async () => undefined }), held('unresolved'))
  assert.deepEqual(env.built(), ['two1'])
  const result = await env.run()
  assert.ok('receipt' in result)
  assert.equal(result.receipt.output, 'Built from <title>round 2 two</title>')
  assert.deepEqual([env.built(), env.calls], [['two1', 'two2'], ['take', 'find', 'take']])
})

test('two hosts at once send one order', async t => {
  const env = setup(t)
  env.decide(1, both('two'))
  let second: unknown
  const first = await env.run({ async take(order, path) {
    second = await env.run()
    return env.writer.take(order, path)
  } })
  assert.deepEqual([first.kind, second], ['consumed', held('unresolved')])
  assert.deepEqual([env.calls, env.built()], [['find', 'take'], ['two1']])
})

test('a handoff that another host saves during the second check stops this one', async t => {
  const env = setup(t)
  env.decide(1, both('two'))
  let other: unknown
  await holds(env, 'unresolved', during(env, 2, () => {
    env.decide(2, both('one'))
    other = env.run({ take: async () => { throw Error('reply lost') } })
  }))
  assert.deepEqual([await other, env.built()], [held('unresolved'), []])
})

test('the writer reports the bytes that it opened, not the ones it was promised', async t => {
  const env = setup(t)
  env.decide(1, both('two'))
  const swapped = '<title>round 1 six</title>'
  let receipt: Receipt | undefined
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
