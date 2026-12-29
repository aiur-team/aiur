import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { CodexGrant, CodexHost, CodexObservation } from '../src/codex.ts'
import { connection, newThread } from './app-server.mts'
import { reproduceFailure } from './delegate.mts'
import { admission, fixture, observer, stores, type Job } from './fixture-io.mts'
import { responder } from './local-responses.mts'

type Scenario = 'finished' | 'cancelled' | 'deadline'
type Runner = Parameters<typeof reproduceFailure>[0] & typeof import('../src/codex.ts')
type Record = {
  job: Job, witness: CodexObservation, report?: ReturnType<ReturnType<typeof observer>['publication']>
}

// Pin the caller's exact input before starting. Changes to delegate.mts need an explicit recheck.
const promptDigest = '366446716bcef5222b598d8b742f75a57e8e951b50682c085f10641a5712ab22'
const unexpected = () => { throw Error('Unexpected host call') }

async function submit(root: string, scenario: Scenario, runner: Runner) {
  const job = fixture(root)
  const state = stores(root, false), work = join(root, 'work')
  const waiting = Promise.withResolvers<void>(), done = Promise.withResolvers<string>()
  const local = await responder(scenario === 'finished' ? undefined : waiting.resolve)
  let issued = 0, turn = '', thread = '', lost = false, complete = false
  let worker: ReturnType<typeof observer> | undefined
  const server = await connection(root, local.url, {
    started({ threadId, turn: t }) {
      assert(issued === 1 && !worker && threadId === thread && t.id && t.status === 'inProgress')
      turn = t.id
      worker = observer(work, job, thread, turn)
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
  }).catch(async error => { await local.stop(); throw error })
  const ended = server.closed.then(() => 'closed')
  let attempt = '', authorized: CodexGrant | undefined
  let calls = 0, status = '', exit: Awaited<ReturnType<typeof server.close>>
  try {
    const scope = await newThread(server, work)
    thread = scope.threadId
    if (scenario === 'deadline') job.deadlineMs = Date.now() + 2500
    const host: CodexHost = {
      key: job.key, ...state, access: () => 'result', read: unexpected, observe: unexpected,
      grant(id) {
        if (Date.now() >= job.deadlineMs) return
        // Entirely synthetic. No subscription, credential, paid route or model is in this process.
        return authorized = { ...admission(state.reservations, id, job), ...scope, promptDigest,
          tools: ['run:trim', 'write:report.txt'], callsPerTurn: 2, authorized: true, fresh: true,
          durable: true, exclusive: true, historyMode: 'legacy', billing: 'subscription', included: true, paidFallback: false }
      },
      start(method, params) {
        assert(authorized && !issued && params.threadId === thread && Date.now() < job.deadlineMs)
        issued++
        const response = server.call(method, params)
        return response.then(() => {
          lost = true
          throw Error('Drop the start reply at the transport boundary')
        }, () => undefined)
      },
      async cancel(id) {
        assert(authorized && authorized.binding.attempt === id && turn && !complete)
        await server.call('turn/interrupt', { threadId: thread, turnId: turn })
      },
    }
    const client = runner.codexTurn(host)
    const result = await reproduceFailure(runner, job, { kind: 'start', ...client })
    assert(result.kind === 'recover' && lost && issued === 1, 'Missing first admission')
    attempt = result.attempt
    if (scenario !== 'finished') {
      assert.equal(await Promise.race([waiting.promise, ended]), undefined)
      if (scenario === 'deadline')
        while (Date.now() < job.deadlineMs) await delay(job.deadlineMs - Date.now())
      await client.recovery.cancel(attempt)
    }
    status = await Promise.race([done.promise, ended])
    assert.equal(status, scenario === 'finished' ? 'completed' : 'interrupted')
  } finally {
    state.reservations.close()
    try { exit = await server.close() } finally { calls = await local.stop() }
  }
  assert(worker && authorized && authorized.binding.attempt === attempt)
  const { binding, inputHash, revision, deadlineMs, limitRef } = authorized
  const report = worker.publication()
  assert.equal(calls, scenario === 'finished' ? 3 : 1)
  assert.equal(worker.count(), scenario === 'finished' ? 2 : 0)
  if (scenario === 'deadline') assert(exit.finishedMs >= deadlineMs)
  if (scenario === 'finished') assert(report && exit.finishedMs <= deadlineMs)
  const witness: CodexObservation = {
    binding, inputHash, revision, deadlineMs, limitRef, ...exit, threadId: thread, turnId: turn,
    exclusive: true, fromStart: true, nextCursor: null,
    ...(report && { answerRef: 'local-report', outputDigest: report.digest }),
  }
  writeFileSync(join(root, 'proof'), JSON.stringify({ job, witness, report } satisfies Record), { flag: 'wx', mode: 0o600, flush: true })
  return { submissions: issued, status, exchanges: calls, actions: worker.count(), exits: 1, publications: report ? 1 : 0 }
}

async function recover(root: string, runner: Runner) {
  const { job, witness, report }: Record = JSON.parse(readFileSync(join(root, 'proof'), 'utf8'))
  const attempt = witness.binding.attempt
  const state = stores(root, true), local = await responder()
  const server = await connection(root, local.url).catch(async error => { await local.stop(); throw error })
  let reads = 0, missing = 0
  try {
    assert.equal(state.reservations.prepare('SELECT COUNT(*) AS n FROM attempts').get()?.n, 1)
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
    const partial = structuredClone(history)
    partial.thread.turns[0].itemsView = 'notLoaded'
    assert.equal(await runner.recoverAttempt(job.key, 0, evidence(partial, witness)), 'uncertain')
    if (report) {
      for (const omit of ['exit', 'outputDigest'] as const) {
        const incomplete = { ...witness }
        delete incomplete[omit]
        const receipt = await runner.recoverAttempt(job.key, 0, evidence(history, incomplete))
        assert(receipt !== 'uncertain' && receipt.outcome === undefined)
        missing++
      }
    }
    return { result: result.kind, incompleteRefused: 1, missingEvidenceRefused: missing,
      toolItemsInHistory: turns[0].items.filter(i => i.type === 'dynamicToolCall').length }
  } finally {
    state.reservations.close()
    try { await server.close() } finally { assert.equal(await local.stop(), 0) }
  }
}

// This entry point resolves the public exports in the isolated npm installation.
const entry = `
  import * as attempt from '@aiur/group-runner/attempt'
  import * as session from '@aiur/group-runner/session'
  import * as recovery from '@aiur/group-runner/recovery'
  import * as codex from '@aiur/group-runner/codex'
  import { client } from './native.mts'
  await client({ ...attempt, ...session, ...recovery, ...codex }, ...process.argv.slice(1))
`

/** Called only in the temporary installed project. A reader has no start callback or writable database. */
export async function client(runner: Runner, root: string, scenario: Scenario, action: 'start' | 'read') {
  const answer = action === 'start' ? await submit(root, scenario, runner) : await recover(root, runner)
  console.log(JSON.stringify(answer))
}

async function main() {
  const { pack } = await import('../../../scripts/packages/pack.mts')
  const { consumerRoot, install } = await import('../../../scripts/packages/isolated.mts')
  const root = consumerRoot()
  try {
    const env = { PATH: process.env.PATH, HOME: root, CODEX_HOME: join(root, 'version'), TMPDIR: root }
    const version = spawnSync('codex', ['--version'], { cwd: root, env, encoding: 'utf8', timeout: 3000 })
    assert(version.status === 0 && version.stdout.trim() === 'codex-cli 0.172.0-alpha.2', 'Requires codex-cli 0.172.0-alpha.2')
    const packages = pack(mkdtempSync(join(root, 'pack-')), ['group-runner'])
    assert.deepEqual(packages.map(b => b.owner.manifest.name), ['@aiur/group-runner'])
    const app = install(root, packages)
    for (const name of ['delegate', 'native', 'app-server', 'local-responses', 'fixture-io']) {
      const file = name + '.mts'
      copyFileSync(new URL('./' + file, import.meta.url), join(app, file))
    }
    for (const scenario of ['finished', 'cancelled', 'deadline']) {
      const dir = join(root, scenario)
      mkdirSync(dir, { mode: 0o700 })
      mkdirSync(join(dir, 'profile'), { mode: 0o700 })
      function run(action: 'start' | 'read') {
        const result = spawnSync(process.execPath, ['--input-type=module', '-e', entry, dir, scenario, action],
        { cwd: app, encoding: 'utf8', env, timeout: 55_000, maxBuffer: 16_384 })
        assert.ifError(result.error)
        const where = result.stderr.match(/(?:native|app-server|local-responses|fixture-io)\.mts:\d+(:\d+)?/g)
        assert.equal(result.status, 0, [scenario, action, 'failed', ...(where ?? [])].join(' '))
        return JSON.parse(result.stdout)
      }
      const first = run('start'), recovered = run('read')
      assert.deepEqual(run('read'), recovered)
      console.log(JSON.stringify({ scenario, ...first, freshReads: 2, ...recovered }))
    }
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 2 })
  }
}

if (import.meta.main) {
  assert.deepEqual(process.argv.slice(2), ['--offline'])
  await main()
}
