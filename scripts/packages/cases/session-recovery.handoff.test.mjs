import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { chooseProvider } from '@aiur/group-providers/choose'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { fundedWorker } from '@aiur/group-runner/funded'
import { openSession } from '@aiur/group-runner/session'
import { sessionStore } from '@aiur/group-runner/store'

// Real: installed Registry and Runner, one SQLite file, separate caller processes and their exits.
// Simulated: the provider with its counts, which live in this parent, and the host's clock, access and hold.
const original = 100
const grants = ['A', 'B'].map(account => ({ granted: true, operations: ['run'], efforts: ['high'], funding: 'funded',
  route: { id: 'main', host: 'local', provider: 'vendor', transport: 'cli', model: 'release-1', family: 'worker',
    account, billing: 'subscription', billingRef: 'plan' } }))

if (process.argv[2] === 'caller') {
  await caller(process.argv[3])
  process.exit(0)
}

test('a replacement process recovers one accepted session and never opens or sends twice', async () => {
  await withHost(lateReply)
  for (const loss of ['access', 'held', 'deadline']) await withHost(host => replyAfterLoss(host, loss))
  for (const end of ['exit', 'lost reply']) await withHost(host => missingReply(host, end))
  await withHost(retiredWork)
  await withHost(changedBinding)
  for (const end of ['late', 'lost', 'exit']) await withHost(host => delayedResult(host, end))
  await withHost(repeatedOpen)
})

/** The replacement refreshes first. The late reply then names the session, and only the replacement may continue it. */
async function lateReply(host) {
  const first = host.caller(), second = host.caller()
  const gate = host.owner.hold('open'), opening = first.run('open')
  const { attempt, session } = await gate.reached(opening)
  assert.deepEqual(await second.run('open', { deadlineMs: 900 }), { kind: 'uncertain', attempt, admitted: false })
  assert.equal(host.saved(attempt).session, undefined)

  // Another attempt keeps working while this one is unknown.
  const other = await second.run('open', { job: 'other' })
  assert.equal(other.kind, 'ready')
  assert.notEqual(other.attempt, attempt)
  assert.equal((await second.run('turn', { prompt: 'unrelated' })).kind, 'done')

  // The ID is saved and nothing else changes. That alone continues no turn.
  const before = host.saved(attempt), { calls } = host.owner
  gate.release()
  assert.deepEqual(await opening, { kind: 'uncertain', attempt, admitted: true })
  assert.deepEqual(host.saved(attempt), { ...before, session })
  assert.equal(await first.run('turn', { prompt: 'late' }), 'no handle')
  host.set({ access: false })
  assert.deepEqual(await second.run('open'), { kind: 'unsupported', unmet: ['permissions'], attempt, admitted: false })
  assert.equal(host.owner.calls, calls)
  assert.deepEqual(host.owner.count(attempt), { opens: 1, sessions: 1, sends: 0, delivered: 0 })

  // With access, the saved ID is enough. The owner still answers no lookup.
  host.set({ access: true })
  assert.deepEqual(await second.run('open', { deadlineMs: 900 }), { kind: 'ready', session, attempt, admitted: false })
  assert.deepEqual(await second.run('turn', { prompt: 'edit' }), { kind: 'done', output: 'edit done' })
  assert.deepEqual(host.owner.sent(attempt), [{ session, prompt: 'edit', deadlineMs: original }])
  assert.deepEqual(host.owner.count(attempt), { opens: 1, sessions: 1, sends: 1, delivered: 1 })
  assert.deepEqual(host.owner.count(other.attempt), { opens: 1, sessions: 1, sends: 1, delivered: 1 })
  assert.equal(host.owner.attempts.size, 2)
}

/** Without a replacement, the late reply saves its ID. That alone permits no turn. */
async function replyAfterLoss(host, loss) {
  const first = host.caller(), second = host.caller()
  const gate = host.owner.hold('open'), opening = first.run('open')
  const { attempt, session } = await gate.reached(opening)
  host.set(loss === 'deadline' ? { nowMs: original } : { [loss]: false })
  gate.release()
  const unmet = [loss === 'deadline' ? 'deadline' : 'permissions']
  assert.deepEqual(await opening, { kind: 'unsupported', unmet, attempt, admitted: true }, loss)
  const kept = host.saved(attempt)
  assert.deepEqual([kept.session, kept.retired], [session, true], loss)
  assert.equal(host.owner.calls, 1, loss + ' permits no further call')
  assert.deepEqual(await second.run('open', { deadlineMs: 900 }), { kind: 'unsupported', unmet, attempt, admitted: false }, loss)
  assert.equal(await second.run('turn', { prompt: 'early' }), 'no handle', loss)
  assert.equal(host.owner.count(attempt).sends, 0, loss)
  assert.equal(host.saved(attempt).deadlineMs, original, loss)
  if (loss === 'deadline') return

  // The saved ID is enough once the host permits work again. The owner still answers no lookup.
  host.set({ [loss]: true })
  assert.deepEqual(await second.run('open'), { kind: 'ready', session, attempt, admitted: false }, loss)
  assert.equal((await second.run('turn', { prompt: 'edit' })).kind, 'done', loss)
  assert.deepEqual(host.owner.count(attempt), { opens: 1, sessions: 1, sends: 1, delivered: 1 }, loss)
}

/** Nobody received the ID. Only the owner can still supply it. */
async function missingReply(host, end) {
  const first = host.caller(), gate = host.owner.hold('open'), opening = first.run('open')
  const { attempt, session } = await gate.reached(opening)
  if (end === 'exit') {
    const ended = assert.rejects(opening, /caller ended/)
    await first.kill()
    await ended
    gate.release()
  } else {
    gate.lose()
    assert.equal((await opening).kind, 'uncertain')
  }
  const second = host.caller()
  for (let look = 0; look < 3; look++) {
    assert.deepEqual(await second.run('open'), { kind: 'uncertain', attempt, admitted: false }, end)
    assert.equal(await second.run('turn', { prompt: 'guess' }), 'no handle', end)
  }
  assert.equal(host.saved(attempt).session, undefined, end)
  assert.deepEqual(host.owner.count(attempt), { opens: 1, sessions: 1, sends: 0, delivered: 0 }, end)

  host.owner.lookup = true
  const third = host.caller()
  assert.deepEqual(await third.run('open'), { kind: 'ready', session, attempt, admitted: false }, end)
  assert.equal((await third.run('turn', { prompt: 'edit' })).kind, 'done', end)
  assert.deepEqual(host.owner.count(attempt), { opens: 1, sessions: 1, sends: 1, delivered: 1 }, end)
}

/** A refused replacement retires the work. The late reply of its first caller alone does not bring it back. */
async function retiredWork(host) {
  const first = host.caller(), second = host.caller()
  const gate = host.owner.hold('open'), opening = first.run('open')
  const { attempt, session } = await gate.reached(opening)
  const refused = { kind: 'unsupported', unmet: ['permissions'], attempt, admitted: false }
  host.set({ access: false })
  assert.deepEqual(await second.run('open'), refused)
  const before = host.saved(attempt)
  assert.equal(before.retired, true)
  gate.release()
  assert.deepEqual(await opening, { kind: 'uncertain', attempt, admitted: true })
  assert.deepEqual(host.saved(attempt), { ...before, session })
  assert.equal(await first.run('turn', { prompt: 'late' }), 'no handle')
  assert.deepEqual(await second.run('open'), refused)
  assert.equal(host.owner.calls, 1)
}

/** Another account cannot take over the attempt, even while the owner would name its session. */
async function changedBinding(host) {
  const first = host.caller(), second = host.caller()
  const gate = host.owner.hold('open'), opening = first.run('open')
  const { attempt, session } = await gate.reached(opening)
  host.owner.lookup = true
  const before = host.saved(attempt), calls = host.owner.calls
  assert.equal((await second.run('open', { account: 'B' })).kind, 'conflict')
  assert.deepEqual(host.saved(attempt), before)
  assert.equal(host.owner.calls, calls)
  gate.release()
  assert.deepEqual(await opening, { kind: 'ready', session, attempt, admitted: true })
  assert.equal((await first.run('turn', { prompt: 'edit' })).kind, 'done')
  assert.deepEqual(host.owner.count(attempt), { opens: 1, sessions: 1, sends: 1, delivered: 1 })
}

/** A turn that may have run blocks every other send until its own caller settles it. */
async function delayedResult(host, end) {
  const first = host.caller(), second = host.caller()
  const { attempt, session } = await first.run('open')
  const gate = host.owner.hold('turn'), sending = first.run('turn', { prompt: 'edit' })
  await gate.reached(sending)
  host.owner.lookup = true
  const unknown = { kind: 'uncertain', attempt, admitted: false }
  assert.deepEqual(await second.run('open'), unknown, end)
  if (end !== 'late') {
    if (end === 'lost') {
      gate.lose()
      assert.deepEqual(await sending, { kind: 'uncertain' })
    } else {
      const ended = assert.rejects(sending, /caller ended/)
      await first.kill()
      await ended
      gate.release()
    }
    assert.deepEqual(await host.caller().run('open'), unknown, end)
    assert.equal(host.saved(attempt).turnOpen, true, end)
  } else {
    gate.release()
    assert.deepEqual(await sending, { kind: 'done', retired: true })
    assert.deepEqual(await first.run('turn', { prompt: 'old' }), { kind: 'stopped', reason: 'stale' })
    assert.deepEqual(await second.run('open'), { kind: 'ready', session, attempt, admitted: false })
    assert.deepEqual(await second.run('turn', { prompt: 'again' }), { kind: 'stopped', reason: 'turns' })
  }
  assert.deepEqual(host.owner.count(attempt),
    { opens: 1, sessions: 1, sends: 1, delivered: end === 'late' ? 1 : 0 }, end)
}

/** Control: a caller that reads a missing ID as a missing session opens again. The count stops it at once. */
async function repeatedOpen(host) {
  const gate = host.owner.hold('open'), { attempt } = await gate.reached(host.caller().run('open'))
  await assert.rejects(host.caller().run('open', { forget: true }), { message: 'opened twice: ' + attempt })
  assert.deepEqual(host.owner.count(attempt), { opens: 2, sessions: 2, sends: 0, delivered: 0 })
}

async function caller(dir) {
  const db = new DatabaseSync(join(dir, 'runner.db'), { timeout: 1000 }), sessions = sessionStore(db)
  const facts = () => JSON.parse(readFileSync(join(dir, 'host.json'), 'utf8'))
  const waiting = new Map()
  let handle
  function ask(op, ...args) {
    const reply = Promise.withResolvers(), id = waiting.size + 1
    waiting.set(id, reply)
    process.send({ ask: id, op, args })
    return reply.promise
  }
  async function open({ job = 'build', account = 'A', deadlineMs = original, forget }) {
    handle = undefined
    const intent = { key: job, intentDigest: 'brief' }, { attempt } = reserveAttempt(intent, db)
    const payload = { inputHash: 'brief', revision: 'main', deadlineMs: original, limitRef: 'hold/' + job }
    const { admitted } = reserveAttempt(intent, db, { attempt, payload })
    const candidates = grants.filter(grant => grant.route.account === account)
    const { route, effort } = chooseProvider({ host: 'local', operation: 'run', minimum: 'high', candidates })
    const preview = { route, login: 'worker', generation: '1' }, scope = { attempt, effort, limitRef: payload.limitRef }
    const observe = () => ({ ...scope, events: [], fresh: true, held: facts().held,
      current: { ...preview, signedIn: true, granted: true, operations: ['run'] } })
    const { binding, provider } = fundedWorker({ ...scope, preview, operation: 'run', windows: ['week'] }, observe, {
      unsupported: [],
      open: binding => ask('open', attempt, binding),
      find: attempt => ask('find', attempt),
      async restrict(session, rules, binding) {
        return { ...await ask('restrict', attempt, session, binding), ...rules, report: observe() }
      },
      async receipts() { return [] },
      async deliver() { assert.fail('no guide to deliver') },
      turn: (session, { prompt, deadlineMs }) => ask('turn', attempt, { session, prompt, deadlineMs }),
    })
    const result = await openSession({ binding: { ...binding, role: 'writer' }, step: 'build', revision: 'main', hosted: false,
      required: [], optional: [], maxGuideBytes: 0, progressIntervalMs: 0, tools: { required: [], permitted: [] },
      limits: { turns: 1, callsPerTurn: 1, deadlineMs, spendCap: '1' } },
    provider, forget ? { transact: (key, decide) => sessions.transact(key, () => decide(undefined)) } : sessions,
    () => facts().nowMs, () => facts().access)
    if (result.kind === 'ready') handle = result
    const { kind, session, unmet } = result
    return { kind, session, unmet, attempt, admitted }
  }
  process.on('message', async message => {
    if (message.answer) {
      const reply = waiting.get(message.answer)
      return message.lost ? reply.reject(Error('reply lost')) : reply.resolve(message.value)
    }
    try {
      const value = message.run === 'open' ? await open(message) : handle ? await handle.turn(message.prompt) : 'no handle'
      process.send({ value })
    } catch (error) { process.send({ error: error.stack }) }
  })
  process.send({ value: 'listening' })
  await once(process, 'disconnect')
}

/** The simulated provider counts what reaches it. It never reads Runner's journal. */
function sessionOwner() {
  const log = [], sessions = [], attempts = new Set(), gates = new Map()
  const broken = Promise.withResolvers()
  broken.promise.catch(() => {})
  const of = (op, attempt) => log.filter(row => row.op === op && row.attempt === attempt)
  const owner = { attempts, lookup: false, broken: broken.promise,
    get calls() { return log.length },
    sent: attempt => of('turn', attempt).map(row => row.detail),
    /** Every send starts a turn here. A result counts once it has gone to a caller that is still there. */
    count: attempt => ({ opens: of('open', attempt).length, sessions: sessions.filter(row => row.attempt === attempt).length,
      sends: of('turn', attempt).length, delivered: of('result', attempt).length }),
    /** Accept the next call of this kind, then keep its reply until the test releases or loses it. */
    hold(op) {
      const accepted = Promise.withResolvers(), reply = Promise.withResolvers()
      gates.set(op, { accepted, reply })
      return { release: () => reply.resolve(true), lose: () => reply.resolve(false),
        reached: pending => Promise.race([accepted.promise,
          pending.then(result => assert.fail('finished before the owner accepted it: ' + JSON.stringify(result)))]) }
    },
    async receive({ op, args: [attempt, detail, binding] }, answer) {
      attempts.add(attempt)
      log.push({ op, attempt, detail })
      if (op === 'open') sessions.push({ attempt, session: 'session/' + sessions.length, binding: detail })
      if (op === 'open' && of('open', attempt).length > 1) return broken.reject(Error('opened twice: ' + attempt))
      if (op === 'turn' && of('turn', attempt).length > 1) return broken.reject(Error('sent twice: ' + attempt))
      const own = sessions.find(row => row.attempt === attempt)
      if (op === 'find') return answer({ value: owner.lookup ? own.session : null })
      if (op === 'restrict') {
        assert.deepEqual([detail, binding], [own.session, own.binding])
        return answer({ value: { session: own.session, role: 'writer', revision: 'main', model: 'release-1', effort: 'high' } })
      }
      const gate = gates.get(op)
      gates.delete(op)
      gate?.accepted.resolve({ attempt, session: own.session })
      if (gate && !await gate.reply.promise) return answer({ lost: true })
      const delivered = answer({ value: op === 'open' ? own.session : { output: detail.prompt + ' done' } })
      if (op === 'turn' && delivered) log.push({ op: 'result', attempt })
    } }
  return owner
}

function startCaller(dir, owner) {
  const child = fork(import.meta.filename, ['caller', dir], { env: {}, execArgv: [] })
  const closed = once(child, 'close'), ended = closed.then(() => { throw Error('caller ended') })
  ended.catch(() => {})
  const replies = []
  child.on('message', message => {
    if (!message.ask) return replies.shift().resolve(message)
    const answer = result => child.connected && child.send({ answer: message.ask, ...result })
    owner.receive(message, answer).catch(error => replies.shift()?.resolve({ error: error.stack }))
  })
  // A silent Runner fails here, early enough to end the callers and remove their folder.
  async function expire(step) {
    await delay(15_000, undefined, { ref: false })
    throw Error('no answer to ' + step)
  }
  function next(step) {
    const reply = Promise.withResolvers()
    replies.push(reply)
    return Promise.race([reply.promise, ended, owner.broken, expire(step)]).then(({ value, error }) => {
      if (error) throw Error(error)
      return value
    })
  }
  const ready = next('start')
  return {
    async run(run, input) {
      assert.equal(await ready, 'listening')
      const result = next(run)
      child.send({ run, ...input })
      return result
    },
    /** Resolve only after the operating system reports that this process has ended. */
    async kill() {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
      const status = await Promise.race([closed, delay(5000, 'still running', { ref: false })])
      // Losing its channel also ends a caller, so a failed kill cannot hang the run.
      if (child.connected) child.disconnect()
      assert.notEqual(status, 'still running')
    },
  }
}

async function withHost(exercise) {
  const dir = mkdtempSync(join(tmpdir(), 'session-recovery-')), file = join(dir, 'runner.db')
  const facts = { nowMs: 0, access: true, held: true }, owner = sessionOwner(), callers = []
  function set(change) { writeFileSync(join(dir, 'host.json'), JSON.stringify(Object.assign(facts, change))) }
  function saved(attempt) {
    const db = new DatabaseSync(file, { readOnly: true })
    try { return sessionStore(db, 'observe').transact(attempt, result => ({ result })) } finally { db.close() }
  }
  const db = new DatabaseSync(file)
  sessionStore(db, 'create')
  db.close()
  set({})
  try {
    await exercise({ owner, set, saved, caller() {
      const next = startCaller(dir, owner)
      callers.push(next)
      return next
    } })
    assert.ok(callers.length >= 2)
  } finally {
    // A caller that is still running keeps the directory.
    await Promise.all(callers.map(caller => caller.kill()))
    rmSync(dir, { recursive: true })
  }
}
