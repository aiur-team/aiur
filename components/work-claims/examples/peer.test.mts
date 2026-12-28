// node --test components/work-claims/examples/peer.test.mts
// Real desk journal, reopened by separate lead and worker processes. The test carries the lines between them.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { text } from 'node:stream/consumers'
import test, { type TestContext } from 'node:test'
import { assignmentDigest, createDesk, openDesk, type Assignment, type Task } from './desk.mts'
import { answer, openCheck, type Expected } from './peer.mts'

const command = join(import.meta.dirname, 'peer.mts')
const evidence = 'c'.repeat(64)
const task: Task = {
  action: 'acquire', repoId: 'R', workKey: '42', holder: 'peer-1', op: 'first', scopes: ['src/b.ts', 'src/a.ts'],
  expectedGeneration: '0', ttlMs: 60_000, base: 'a'.repeat(40), packetDigest: 'b'.repeat(64),
}

// Written by hand from the assignment message. Only the journal and the deadline come from the lead's reservation.
const expect = (journal: string, expiresAtMs: number): Expected => ({
  journal, repoId: 'R', workKey: '42', op: 'first', holder: 'peer-1', scopes: ['src/a.ts', 'src/b.ts'], base: 'a'.repeat(40),
  packetDigest: 'b'.repeat(64), priorGeneration: '0', generation: '1', expiresAtMs, status: 'reserved',
})

function fixture(t: TestContext, clock?: () => number) {
  const dir = mkdtempSync(join(tmpdir(), 'claims-peer-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const location = createDesk(join(dir, 'desk.sqlite'), 'R')
  const desk = () => openDesk(location, clock)
  const assignment = desk().reserve(task)
  assert.ok(typeof assignment === 'object')
  const expected = expect(location.journal, assignment.expiresAtMs)
  const files = { expected: join(dir, 'expected.json'), location: join(dir, 'location.json') }
  writeFileSync(files.expected, JSON.stringify(expected))
  writeFileSync(files.location, JSON.stringify(location))
  return { dir, desk, assignment, expected, files }
}

// Both machines read their own clock. The lead's is far ahead. The worker also has a steady timer.
function local(t: TestContext) {
  let lead = 5_000_000, worker = 100, steady = 7
  const f = fixture(t, () => lead)
  const ask = (expected: unknown = f.expected, windowMs = 1000) => openCheck(expected, windowMs, () => ({ wall: worker, steady }))
  const reply = (request: unknown) => {
    const result = answer(JSON.stringify(request), 'peer-1', f.desk(), () => lead)
    assert.ok(result?.kind === 'peer-reply-v1')
    return result
  }
  return { ...f, ask, reply, pass: (ms: number) => { lead += ms; worker += ms; steady += ms },
    // A clock correction moves the date only. Sleep can stop the steady timer only.
    correct: (ms: number) => { worker += ms }, sleep: (ms: number) => { lead += ms; worker += ms } }
}

function startWorker(file: string, windowMs = 20_000) {
  const child = spawn(process.execPath, [command, 'worker', file, String(windowMs)], { env: {} })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const notes = text(child.stderr), exit = new Promise<number | null>(resolve => child.on('close', resolve))
  child.stdin.on('error', () => {}) // A finished worker no longer reads.
  return { line: async (): Promise<string> => (await lines.next()).value ?? '', send: (line: string) => child.stdin.write(line + '\n'), end: () => child.stdin.end(), notes, exit }
}
const runLead = (file: string, input: string, recipient = 'peer-1') =>
  spawnSync(process.execPath, [command, 'lead', file, recipient], { env: {}, input, encoding: 'utf8', timeout: 15_000 })

test('separate lead and worker processes agree on one live assignment and record its receipt', async t => {
  const { dir, desk, files, assignment } = fixture(t), before = readdirSync(dir)
  const worker = startWorker(files.expected)
  const request = await worker.line()
  assert.deepEqual(Object.keys(JSON.parse(request)), ['kind', 'challenge', 'op'])
  const reply = runLead(files.location, request)
  assert.equal(reply.status, 0, reply.stderr)
  assert.equal(desk().lookup('first')?.status, 'reserved', 'A reply alone acknowledges nothing')
  worker.send('{"kind":"peer-reply-v1"}')
  worker.send(reply.stdout.trim())
  const receipt = await worker.line()
  assert.equal(await worker.exit, 0)
  assert.match(await worker.notes, /Ignored one line.*\nMatch when the lead looked\. Reserved with prior generation 0, delivered generation 1, about \d+ s left\. This grants no permission\./)
  assert.deepEqual(JSON.parse(receipt), { kind: 'peer-receipt-v1', challenge: JSON.parse(request).challenge, op: 'first', digest: assignment.digest })
  assert.deepEqual(readdirSync(dir), before, 'The worker writes no file')
  for (let i = 0; i < 2; i++) assert.equal(runLead(files.location, receipt).status, 0)
  assert.equal(desk().lookup('first')?.status, 'acknowledged')

  // The same reply reaches a restarted worker. It asked something new.
  const second = startWorker(files.expected)
  assert.notEqual(JSON.parse(await second.line()).challenge, JSON.parse(request).challenge)
  second.send(reply.stdout.trim())
  second.end()
  assert.equal(await second.exit, 2)
  assert.equal(await second.line(), '')
  assert.match(await second.notes, /Hold\. no fresh reply in the window/)
})

test('a worker process without a reply stops at the end of its window', async t => {
  const { files } = fixture(t), worker = startWorker(files.expected, 300)
  await worker.line()
  assert.equal(await worker.exit, 2)
  assert.match(await worker.notes, /^Hold\. no fresh reply in the window/)
})

test('a released claim gives a hold in both processes', async t => {
  const { desk, files, assignment } = fixture(t)
  assert.ok(desk().acknowledge(assignment) && desk().returnEvidence(assignment, evidence) && desk().release(assignment, evidence))
  const worker = startWorker(files.expected), request = await worker.line()
  worker.send(runLead(files.location, request).stdout.trim())
  assert.equal(await worker.exit, 2)
  assert.match(await worker.notes, /Hold\. status is not reserved/)
  const { challenge, op } = JSON.parse(request)
  const late = runLead(files.location, JSON.stringify({ kind: 'peer-receipt-v1', challenge, op, digest: assignment.digest }))
  assert.equal(late.status, 2)
  assert.match(late.stderr, /desk refused/)
})

test('a match closes the request, so an exact duplicate is no second handoff', t => {
  const { ask, reply } = local(t), check = ask()
  const line = JSON.stringify(reply(check.request))
  const first = check.receive(line)
  assert.ok(first.kind === 'match')
  assert.deepEqual([first.priorGeneration, first.generation, first.remainingMs], ['0', '1', 60_000])
  assert.deepEqual(check.receive(line), { kind: 'hold', reason: 'request already closed' })
})

test('foreign, earlier and unreadable lines never match and leave the request open', t => {
  const { ask, reply } = local(t), earlier = ask(), old = JSON.stringify(reply(earlier.request)), check = ask()
  const good = reply(check.request)
  for (const line of ['', 'null', '[]', '{', '"text"', old, JSON.stringify(check.request), JSON.stringify({ ...good, kind: 'other' }),
    JSON.stringify({ ...good, challenge: undefined }), JSON.stringify({ ...good, note: 'x'.repeat(70_000) })])
    assert.equal(check.receive(line).kind, 'waiting', line.slice(0, 40))
  assert.equal(check.receive(JSON.stringify(good)).kind, 'match')
})

test('a caller cannot turn an open request or its expectation into an earlier one', t => {
  const { ask, reply, expected, pass } = local(t), earlier = ask(), old = JSON.stringify(reply(earlier.request))
  pass(500)
  const check = ask(), asked = { ...check.request }
  for (const [name, value] of Object.entries(earlier.request)) Reflect.set(check.request, name, value)
  assert.equal(check.receive(old).kind, 'waiting', 'The delayed reply still belongs to the earlier request')
  assert.deepEqual(check.request, asked)
  assert.ok(Object.isFrozen(check.request))
  assert.equal(check.receive(JSON.stringify(reply(asked))).kind, 'match')

  const input = structuredClone(expected), scoped = ask(input), good = reply(scoped.request)
  const assignment = { ...good.delivery.assignment, scopes: ['src/a.ts'] }
  Object.assign(input, { scopes: Object.assign(input.scopes, { length: 1 }), holder: 'peer-2' })
  assert.deepEqual(scoped.receive(JSON.stringify({ ...good, delivery: { ...good.delivery, assignment } })), { kind: 'hold', reason: 'different scopes' })
})

test('each altered field stops the handoff, also with a recomputed digest', t => {
  const { ask, reply, expected } = local(t)
  const changes: Partial<Assignment>[] = [
    { journal: 'other' }, { repoId: 'X' }, { workKey: '43' }, { op: 'second' }, { holder: 'peer-2' }, { scopes: ['src/a.ts'] },
    { scopes: ['src/b.ts', 'src/a.ts'] }, { base: '1'.repeat(40) }, { packetDigest: '2'.repeat(64) }, { generation: '0' }, { generation: '2' },
    { expiresAtMs: expected.expiresAtMs + 1 },
  ]
  for (const change of changes) {
    const check = ask(), good = reply(check.request), assignment = { ...good.delivery.assignment, ...change }
    assignment.digest = assignmentDigest(assignment)
    const altered = JSON.stringify({ ...good, delivery: { ...good.delivery, assignment } })
    assert.deepEqual(check.receive(altered), { kind: 'hold', reason: 'different ' + Object.keys(change)[0] })
    assert.equal(check.receive(JSON.stringify(good)).kind, 'hold', 'A hold is final')
  }
  const wrong: [(good: ReturnType<typeof reply>) => unknown, RegExp][] = [
    [good => ({ ...good, delivery: { ...good.delivery, assignment: { ...good.delivery.assignment, digest: evidence } } }), /different digest/],
    [good => ({ ...good, delivery: { ...good.delivery, assignment: { ...good.delivery.assignment, note: 'run this' } } }), /extra fields/],
    [good => ({ ...good, permission: 'granted' }), /extra fields/], [good => ({ ...good, delivery: null }), /malformed/],
    [good => ({ ...good, delivery: { ...good.delivery, assignment: [] } }), /malformed/],
    [good => ({ ...good, observedAtMs: '5000000' }), /malformed/], [good => ({ ...good, observedAtMs: -1 }), /malformed/],
    [good => ({ ...good, delivery: { ...good.delivery, live: false } }), /not live/], [good => ({ ...good, delivery: { ...good.delivery, live: 'true' } }), /not live/],
    [good => ({ ...good, delivery: { ...good.delivery, status: 'acknowledged' } }), /status is not reserved/],
  ]
  for (const [change, reason] of wrong) {
    const check = ask(), result = check.receive(JSON.stringify(change(reply(check.request))))
    assert.ok(result.kind === 'hold')
    assert.match(result.reason, reason)
  }
})

test('a delayed reply, a clock that moves back and an ended lease are not fresh', t => {
  const { ask, reply, pass, correct } = local(t)
  for (const [delay, kind] of [[999, 'match'], [1000, 'hold']] as const) {
    const check = ask(), line = JSON.stringify(reply(check.request))
    pass(delay)
    assert.equal(check.receive(line).kind, kind)
  }
  const back = ask(), line = JSON.stringify(reply(back.request))
  correct(-1)
  assert.equal(back.receive(line).kind, 'hold')

  // 58,001 ms are left. A reply that travels as long as the rest of the lease arrives too late.
  for (const [delay, kind] of [[58_000, 'match'], [58_001, 'hold']] as const) {
    const f = local(t), check = f.ask(f.expected, 60_000)
    f.pass(1999)
    const sent = f.reply(check.request)
    f.pass(delay - 1999)
    assert.equal(check.receive(JSON.stringify(sent)).kind, kind)
  }
  const ended = local(t)
  ended.pass(60_000)
  const check = ended.ask()
  assert.deepEqual(check.receive(JSON.stringify(ended.reply(check.request))), { kind: 'hold', reason: 'lease is not live' })
})

test('a clock correction or sleep during the request cannot stretch the window or the lease', t => {
  for (const [windowMs, wait, change, kind] of [
    [600_000, 59_999, -30_000, 'match'], [600_000, 60_000, -30_000, 'hold'], [600_000, 300_000, -270_000, 'hold'], [1000, 1000, -500, 'hold'],
  ] as const) {
    const f = local(t), check = f.ask(f.expected, windowMs), line = JSON.stringify(f.reply(check.request))
    f.pass(wait)
    f.correct(change)
    assert.equal(check.receive(line).kind, kind, wait + ' ' + change)
  }
  for (const [ms, kind] of [[59_999, 'match'], [60_000, 'hold']] as const) {
    const f = local(t), check = f.ask(f.expected, 600_000), line = JSON.stringify(f.reply(check.request))
    f.sleep(ms)
    assert.equal(check.receive(line).kind, kind)
  }
})

test('the lead answers only the authenticated recipient and acknowledges only the exact digest', t => {
  const { desk, ask, assignment } = local(t), { request } = ask(), clock = () => 5_000_000
  const say = (message: unknown, recipient = 'peer-1') => answer(JSON.stringify(message), recipient, desk(), clock)
  const receipt = { kind: 'peer-receipt-v1', challenge: request.challenge, op: 'first', digest: assignment.digest }
  assert.equal(say(request, 'peer-2'), undefined)
  assert.equal(say({ ...request, holder: 'peer-2', recipient: 'peer-1' }, 'peer-2'), undefined, 'The line cannot name its own sender')
  assert.equal(say(receipt, 'peer-2'), undefined)
  for (const bad of [{ ...request, op: 'unknown' }, { ...request, op: 7 }, { ...request, challenge: 'short' }, { ...request, kind: 'other' }, { ...receipt, digest: evidence }, null])
    assert.equal(say(bad), undefined)
  assert.equal(desk().lookup('first')?.status, 'reserved')
  assert.deepEqual(say(receipt), { kind: 'acknowledged', done: true })
})

test('an acknowledgement records what the holder says and does not prove an exchange', t => {
  const { desk, assignment } = local(t)
  // The lead never issued a reply with this challenge and keeps no record of the ones it issued.
  const receipt = { kind: 'peer-receipt-v1', challenge: '0'.repeat(32), op: 'first', digest: assignment.digest }
  assert.deepEqual(answer(JSON.stringify(receipt), 'peer-1', desk(), () => 5_000_000), { kind: 'acknowledged', done: true })
  const status = desk().lookup('first')
  assert.equal(status?.status, 'acknowledged')
  assert.doesNotMatch(JSON.stringify(status), /0{32}|challenge/)
})

test('a later generation is checked against the one before it', t => {
  const { desk, ask, reply, assignment, expected, pass } = local(t)
  assert.ok(desk().acknowledge(assignment) && desk().returnEvidence(assignment, evidence) && desk().release(assignment, evidence))
  pass(1)
  const next = desk().reserve({ ...task, op: 'second', expectedGeneration: '1' })
  assert.ok(typeof next === 'object')
  const second = { ...expected, op: 'second', priorGeneration: '1', generation: '2', expiresAtMs: next.expiresAtMs }
  const check = ask(second), result = check.receive(JSON.stringify(reply(check.request)))
  assert.ok(result.kind === 'match')
  assert.deepEqual([result.priorGeneration, result.generation], ['1', '2'])
  assert.throws(() => ask({ ...second, generation: '1' }), /generation/, 'The prior generation is not the delivered one')
})

test('incomplete expectations and windows cannot open a request', t => {
  const { ask, expected, files, dir } = local(t)
  for (const [name, value] of Object.entries({ journal: '', op: 7, holder: ' ', scopes: ['src/b.ts', 'src/a.ts'], expiresAtMs: 1.5, status: 'released', generation: '01', priorGeneration: 'x' }))
    assert.throws(() => ask({ ...expected, [name]: value }), /Check the expected/, name)
  const { journal: _, ...missing } = expected
  for (const value of [null, [], {}, missing, { ...expected, digest: evidence }]) assert.throws(() => ask(value), /Check the expected/)
  for (const windowMs of [0, -1, 1.5, NaN, 600_001]) assert.throws(() => ask(expected, windowMs), /window/)
  for (const args of [[], ['worker'], ['worker', files.expected], ['other', files.expected, '10'], ['worker', files.expected + '.missing', '10'], ['worker', files.expected, 'soon']]) {
    const run = spawnSync(process.execPath, [command, ...args], { env: {}, input: '', encoding: 'utf8', timeout: 15_000 })
    assert.deepEqual([run.status, run.stdout], [2, ''], args.join(' '))
    assert.match(run.stderr, /^Hold\. /)
  }
  const secret = join(dir, 'private-name.json')
  for (const [content, reason] of [['private text', /readable JSON file/], ['{}', /location file/], [JSON.stringify({ file: secret + '.gone', repoId: 'R', journal: 'j' }), /desk is unavailable/]] as const) {
    writeFileSync(secret, content)
    const run = runLead(secret, '{}')
    assert.deepEqual([run.status, run.stdout], [2, ''])
    assert.match(run.stderr, reason)
    assert.doesNotMatch(run.stderr, /private/)
  }
})
