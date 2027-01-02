import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { CodexGrant, CodexHost, CodexObservation } from '../src/codex.ts'
import { connection, guardTurn, newThread, type Client } from './app-server.mts'
import { reproduceFailure } from './delegate.mts'
import { admission, fixture, observer, requireSavedTurn, stores, type Job } from './fixture-io.mts'
import { responder } from './local-responses.mts'
import { balanceChange, boundedClock, creditBalance, readApproval, readControls, readPlan, TrialHold, watchSettings, type Subscription } from './supervised.mts'

type Scenario = 'finished' | 'cancelled' | 'deadline' | 'delivered'
type Runner = Parameters<typeof reproduceFailure>[0] & typeof import('../src/codex.ts') & {
  sessionStore: typeof import('../src/store.ts').sessionStore
}
type Record = {
  job: Job, witness: CodexObservation, report?: ReturnType<ReturnType<typeof observer>['publication']>
  /** The account's balance before an approved test. It stays in the private proof. */
  credits?: string
}

// Pin the caller's exact input before starting. Changes to delegate.mts need an explicit recheck.
const promptDigest = '366446716bcef5222b598d8b742f75a57e8e951b50682c085f10641a5712ab22'
const unexpected = () => { throw Error('Unexpected host call') }

/** Keep a private expectation independent of Runner's decoder, whichever message arrives first. */
export function startReply(mode: 'delivered' | 'withheld') {
  let captured: unknown
  return {
    receive(reply: unknown) {
      captured = mode === 'delivered' ? structuredClone(reply) : reply
      if (mode === 'delivered') return reply
      throw Error('Drop the start reply at the transport boundary')
    },
    get received() { return captured !== undefined },
    save(root: string, record: Record) {
      const id = record.witness.turnId
      const turn = {
        id, rootTurnId: id, status: 'inProgress', error: null, items: [], itemsView: 'notLoaded',
        startedAt: null, completedAt: null, durationMs: null,
      }
      const confirmed = typeof id === 'string' && id.trim() && id.isWellFormed() && !id.includes('\0') &&
        (isDeepStrictEqual(captured, { turn }) || isDeepStrictEqual(captured, { turn: { ...turn, clientTurnId: null } }))
      assert(confirmed, 'The start reply did not confirm the observed turn')
      writeFileSync(join(root, 'proof'), JSON.stringify(record), { flag: 'wx', mode: 0o600, flush: true })
    },
  }
}

async function submit(root: string, scenario: Scenario, runner: Runner, codex: Client, live?: Subscription) {
  if (live) assert.equal(scenario, 'finished')
  const now = boundedClock(), began = now()
  const job = fixture(root)
  const state = stores(root, false, runner.sessionStore), work = join(root, 'work')
  const waiting = Promise.withResolvers<void>(), done = Promise.withResolvers<string>()
  const delivered = scenario === 'delivered'
  const finished = delivered || scenario === 'finished'
  const local = live ? undefined : await responder(finished ? undefined : waiting.resolve)
  const reply = startReply(delivered ? 'delivered' : 'withheld')
  const approval = live?.approval
  let before: string | undefined
  let issued = 0, turn = '', thread = '', complete = false
  let worker: ReturnType<typeof observer> | undefined
  // Before the client starts. It could load a setting that is gone again when it is asked.
  const watch = live && approval && watchSettings(live.profile)
  const server = await connection(root, live ?? local!.url, codex, {
    started({ threadId, turn: t }) {
      assert(issued === 1 && !worker && threadId === thread && t.id && t.status === 'inProgress')
      turn = t.id
      worker = observer(work, job, thread, turn, now)
    },
    use(params) {
      assert(worker && !complete)
      return worker.use(params)
    },
    completed({ threadId, turn: t }) {
      assert(worker && !complete && threadId === thread && t.id === turn)
      complete = true
      done.resolve(t.status)
    },
  }).catch(async error => { await local?.stop(); throw error })
  const ended = server.closed.then(() => 'closed')
  let attempt = '', authorized: CodexGrant | undefined
  let guard: ReturnType<typeof guardTurn> | undefined
  let calls = 0, status = '', exit: Awaited<ReturnType<typeof server.close>>
  try {
    // Hashing a large client can take longer than the turn. Bound the setup on its own, then start the full turn limit.
    if (now() - began > 60_000) throw new TrialHold('client setup took too long')
    job.deadlineMs = now() + 30_000
    // Ask for the settings first. The account check also lists tool servers, which might start one that is left in an existing setup.
    const controls = live && watch && await readControls(server, work, live.profile, watch)
    const plan = live ? await readPlan(server, 30_000, job.deadlineMs, approval) : undefined
    if (plan) {
      job.account = approval ? 'existing-setup' : 'dedicated-plan'
      job.route = approval?.route ?? 'codex-subscription'
      job.limitRef = approval?.limitRef ?? 'included-only'
      job.model = plan.model
    }
    before = plan?.credits
    const scope = await newThread(server, work, plan?.model, !!approval)
    if (live && controls && (await readControls(server, work, live.profile, watch)).digest !== controls.digest)
      throw new TrialHold('settings changed')
    const current = () => (!plan || plan.current()) && (!approval || approval.current()) && (!controls || controls.current())
    thread = scope.threadId
    if (scenario === 'deadline') job.deadlineMs = now() + 2500
    const host: CodexHost = {
      key: job.key, ...state, now, access: () => 'result', read: unexpected, observe: unexpected,
      grant(id) {
        if (!current() || now() >= job.deadlineMs) return
        return authorized = { ...admission(state.reservations, id, job), ...scope, promptDigest,
          tools: ['run:trim', 'write:report.txt'], callsPerTurn: 2, authorized: true, fresh: true,
          durable: true, exclusive: true, historyMode: 'legacy', billing: approval?.funding ?? 'subscription',
          included: approval?.funding !== 'metered', paidFallback: false,
          ...(approval && { qualification: { reference: approval.limitRef, expiresMs: approval.expiresMs,
            funding: approval.funding, maximum: approval.maximum, route: approval.route, attempt: id } }) }
      },
      start(method, params) {
        assert(current() && authorized && !issued && params.threadId === thread && now() < job.deadlineMs)
        issued++
        const id = authorized.binding.attempt
        guard = guardTurn(job.deadlineMs, async () => {
          assert(turn && !complete)
          await client.recovery.cancel(id)
        }, server.stop, now)
        assert(!guard.requested)
        const response = server.call(method, { ...params, environments: [] })
        return response.then(reply.receive, () => undefined)
      },
      async cancel(id) {
        assert(authorized && authorized.binding.attempt === id && turn && !complete)
        await server.call('turn/interrupt', { threadId: thread, turnId: turn })
      },
    }
    const client = runner.codexTurn(host)
    const result = await reproduceFailure(runner, job, { kind: 'start', ...client })
    assert(result.kind === 'recover' && reply.received && issued === 1, 'Missing first admission')
    attempt = result.attempt
    if (scenario === 'cancelled') {
      assert.equal(await Promise.race([waiting.promise, ended]), undefined)
      assert(guard && !guard.requested && now() < job.deadlineMs)
      await guard.cancel()
    }
    status = await Promise.race([done.promise, ended])
    assert(guard)
    assert.equal(!!guard.requested, !finished)
    await guard.requested
    assert.equal(status, finished ? 'completed' : 'interrupted')
    if (delivered) {
      assert.equal(result.reason, 'uncertain')
      requireSavedTurn(root, attempt, thread, turn)
    }
  } finally {
    guard?.disarm()
    state.reservations.close()
    try {
      exit = await server.close()
      exit.finishedMs = Math.max(exit.finishedMs, now())
    } finally { if (local) calls = await local.stop() }
  }
  assert(worker && authorized && authorized.binding.attempt === attempt)
  const { binding, inputHash, revision, deadlineMs, limitRef } = authorized
  const report = worker.publication()
  if (local) assert.equal(calls, finished ? 3 : 1)
  assert.equal(worker.count(), finished ? 2 : 0)
  if (scenario === 'deadline') assert(exit.finishedMs > deadlineMs)
  else assert(exit.finishedMs <= deadlineMs)
  if (finished) assert(report && exit.finishedMs <= deadlineMs)
  const witness: CodexObservation = {
    binding, inputHash, revision, deadlineMs, limitRef, ...exit, threadId: thread, turnId: turn,
    exclusive: true, fromStart: true, nextCursor: null,
    ...(report && { answerRef: 'local-report', outputDigest: report.digest }),
  }
  reply.save(root, { job, witness, report, ...(before !== undefined && approval && { credits: before }) })
  const usage = approval && { expected: approval.funding, actual: 'unknown', balanceChange: 'unknown' }
  return { submissions: issued, status, ...(delivered && { savedTurn: true }), ...(local && { exchanges: calls }), actions: worker.count(),
    exits: 1, publications: report ? 1 : 0, sourceDigest: revision, ...(usage && { usage }),
    ...(report && { reportDigest: report.digest, testExit: report.subjectExit }) }
}

/** Ask a fresh client. The account can change for other reasons and with a delay, so this does not measure the turn. */
async function laterBalance(root: string, codex: Client, live?: Subscription) {
  assert(live?.approval)
  const { credits }: Record = JSON.parse(readFileSync(join(root, 'proof'), 'utf8'))
  const server = await connection(root, live, codex)
  try { return { balanceChange: balanceChange(credits, await creditBalance(server)) } } finally { await server.close() }
}

/** Public source files and lines only. The rest of a log, including where the files are, can be private. */
export const sourceLines = (text: string) =>
  [...new Set(text.match(/\b(?:native|app-server|local-responses|fixture-io|supervised|delegate)\.mts:\d+(?::\d+)?/g))]

/** What an operator may see of a failed attempt. */
export const unverified = (error: unknown) => ({ kind: 'unverified', submissions: 'unknown', retry: false,
  where: error instanceof Error ? sourceLines(error.message) : [] })

type Action = 'start' | 'read' | 'balance'
type Summary = globalThis.Record<string, unknown>

/** What a step's own process works on. An approval must still be the exact one that passed the preflight. */
export function target(env: NodeJS.ProcessEnv, action: Action): Subscription | undefined {
  const { AIUR_RUNNER_PROFILE: profile, AIUR_RUNNER_APPROVAL: file, AIUR_RUNNER_APPROVAL_REF: checked } = env
  if (!file) return profile ? { profile } : undefined
  const found = readApproval(file, action === 'start' ? 'start' : 'read')
  if (found.approval.limitRef !== checked) throw new TrialHold('approval changed')
  return found
}

/** Every step has its own process and time limit. The balance comes last, so a failure there leaves it unknown and nothing else.
 * The approval must still be the same after that. */
export async function collect(run: (action: Action) => Summary | Promise<Summary>, env: NodeJS.ProcessEnv) {
  const first = await run('start'), recovered = await run('read')
  assert.deepEqual(await run('read'), recovered)
  if (first.usage) try { first.usage = { ...first.usage, ...await run('balance') } } catch {}
  target(env, 'read')
  return { first, recovered }
}

async function recover(root: string, runner: Runner, scenario: Scenario, codex: Client, live?: Subscription) {
  const { job, witness, report }: Record = JSON.parse(readFileSync(join(root, 'proof'), 'utf8'))
  const attempt = witness.binding.attempt
  const state = stores(root, true, runner.sessionStore), local = live ? undefined : await responder()
  const server = await connection(root, live ?? local!.url, codex).catch(async error => { await local?.stop(); throw error })
  let reads = 0, missing = 0
  try {
    const attempts = state.reservations.prepare('SELECT COUNT(*) AS n FROM attempts').get()?.n
    assert.equal(attempts, 1)
    const delivered = scenario === 'delivered'
    if (delivered) {
      assert(report)
      requireSavedTurn(root, attempt, witness.threadId, witness.turnId)
    }
    const history = await server.call('thread/read', { threadId: witness.threadId, includeTurns: true }) as {
      thread: { turns: { id: string, status: string, itemsView: string, items: { type: string }[] }[] }
    }
    const turns = history.thread.turns
    assert(turns.length === 1 && turns[0].id === witness.turnId && turns[0].itemsView === 'full')
    assert.equal(turns[0].status, report ? 'completed' : 'interrupted')
    const evidence = (input: unknown, record: CodexObservation) => runner.codexTurn({
      ...state, key: job.key, access: () => 'result', cancel: unexpected,
      read: async (method, params) => {
        assert.equal(method, 'thread/read')
        assert.deepEqual(params, { threadId: witness.threadId, includeTurns: true })
        return input
      },
      observe(id) {
        assert.equal(id, attempt)
        return record
      },
    }).recovery
    const recovery = evidence(history, witness)
    const receipt = await runner.recoverAttempt(job.key, 0, recovery)
    const late = scenario === 'deadline'
    if (late) {
      assert(witness.finishedMs && witness.finishedMs > job.deadlineMs)
      assert.equal(receipt, 'uncertain')
    } else {
      assert(receipt !== 'uncertain' && receipt.disposition === 'Terminal')
      assert.equal(receipt.attempt, attempt)
      assert.equal(receipt.exit, witness.exit)
      assert.equal(receipt.outcome, report ? 'answer' : undefined)
      if (!report) assert(receipt.answerRef === undefined && receipt.outputDigest === undefined)
    }
    const result = await reproduceFailure(runner, job, {
      kind: 'recover', recovery,
      observe(id) {
        if (id !== attempt || !report || !witness.answerRef || !witness.finishedMs) return
        reads++
        return { ...witness, ...report, attempt, turn: 1, finishedMs: witness.finishedMs,
          snapshot: join(root, 'work'), publication: { attempt, turn: 1, answerRef: witness.answerRef, digest: report.digest } }
      },
    })
    assert.equal(result.kind, report ? 'verified' : 'unverified')
    assert.equal(reads, report ? 1 : 0)
    if (!late) {
      const partial = structuredClone(history)
      partial.thread.turns[0].itemsView = 'notLoaded'
      assert.equal(await runner.recoverAttempt(job.key, 0, evidence(partial, witness)), 'uncertain')
      const foreign = structuredClone(history)
      Object.assign(foreign.thread.turns[0].items[0], { clientId: 'other' })
      assert.equal(await runner.recoverAttempt(job.key, 0, evidence(foreign, witness)), 'uncertain')
    }
    if (delivered) {
      const absent = await reproduceFailure(runner, job, { kind: 'recover', recovery, observe: () => undefined })
      assert.equal(absent.kind, 'unverified')
      const changed = structuredClone(history)
      Object.assign(changed.thread.turns[0].items[0], { content: [{ type: 'text', text: 'other' }] })
      assert(await runner.recoverAttempt(job.key, 0, evidence(changed, witness)) === 'uncertain')
      // The observer and full history agree on another turn with the same input and final answer.
      const other = structuredClone(history), turnId = witness.turnId + '-other'
      Object.assign(other.thread.turns[0], { id: turnId, rootTurnId: turnId })
      assert(await runner.recoverAttempt(job.key, 0, evidence(other, { ...witness, turnId })) === 'uncertain')
    }
    if (report) {
      for (const omit of ['exit', 'outputDigest'] as const) {
        const incomplete = { ...witness }
        delete incomplete[omit]
        const receipt = await runner.recoverAttempt(job.key, 0, evidence(history, incomplete))
        assert(receipt !== 'uncertain' && receipt.outcome === undefined)
        missing++
      }
    }
    return { result: result.kind, receipt: late ? 'late-refused' : 'terminal',
      ...(delivered && { attempts, wrongTurnRefused: 1, wrongInputRefused: 1, missingObserverRefused: 1 }),
      incompleteRefused: late ? 0 : 1, wrongClientRefused: late ? 0 : 1, missingEvidenceRefused: missing,
      toolItemsInHistory: turns[0].items.filter(i => i.type === 'dynamicToolCall').length }
  } finally {
    state.reservations.close()
    try { await server.close() } finally { if (local) assert.equal(await local.stop(), 0) }
  }
}

/** Called only in the temporary installed project. A reader has no start callback or writable database. */
export async function client(runner: Runner, codex: Client, root: string, scenario: Scenario, action: Action, live?: Subscription) {
  const answer = action === 'start' ? await submit(root, scenario, runner, codex, live) :
    action === 'balance' ? await laterBalance(root, codex, live) : await recover(root, runner, scenario, codex, live)
  console.log(JSON.stringify(answer))
}
