import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Saved, Store } from '../src/public-session.ts'
import { model } from './local-responses.mts'

const source = "import { test } from 'node:test'\nimport assert from 'node:assert/strict'\ntest('trim', () => assert.equal(' x', 'x'))\n"
export const digest = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')

/** Two private copies of the same tiny project. Only the tool host writes the second one. */
export function fixture(dir: string) {
  const baseline = join(dir, 'baseline')
  for (const folder of [baseline, join(dir, 'work')]) {
    mkdirSync(folder, { mode: 0o700 })
    writeFileSync(join(folder, 'trim.test.mjs'), source, { flag: 'wx', mode: 0o600 })
  }
  return {
    baseline, key: 'trim-reproduction', revision: digest(source), deadlineMs: Date.now() + 30_000,
    route: 'codex-local-fixture', role: 'test', account: 'synthetic', model, limitRef: 'offline',
  }
}

export type Job = ReturnType<typeof fixture>
type Proof = { test: string, subjectExit: number, digest: string }

function subject(work: string, deadlineMs: number, now: () => number) {
  const file = join(work, 'trim.test.mjs')
  assert(lstatSync(file).isFile() && readFileSync(file, 'utf8') === source)
  const timeout = Math.min(5000, deadlineMs - now())
  assert(timeout > 0)
  const result = spawnSync(process.execPath, ['--test', '--test-isolation=none', '--test-reporter=tap', file],
    { cwd: work, env: {}, timeout, encoding: 'utf8', maxBuffer: 8192 })
  assert.ifError(result.error)
  assert.equal(result.status, 1)
  assert.match(result.stdout, /^not ok 1 - trim$/m)
  assert.match(result.stdout, /^# tests 1$/m)
  assert.match(result.stdout, /^# fail 1$/m)
  return { test: 'trim', subjectExit: result.status }
}

/** Accept exactly two ordered tool calls bound to this thread and turn. Never run model-provided commands. */
export function observer(work: string, job: Job, threadId: string, turnId: string, now = Date.now) {
  let observation: ReturnType<typeof subject> | undefined, proof: Proof | undefined
  const timely = () => assert(now() < job.deadlineMs)
  return {
    count: () => proof ? 2 : observation ? 1 : 0,
    publication: () => proof,
    use(params: unknown) {
      timely()
      assert(threadId && turnId && !proof)
      if (!observation) {
        assert.deepEqual(params, { threadId, turnId, tool: 'run_trim', arguments: {} })
        observation = subject(work, job.deadlineMs, now)
        timely()
        return observation.test + ': failed'
      }
      const text = observation.test + ': failed\n'
      assert.deepEqual(params, { threadId, turnId, tool: 'write_report', arguments: { text } })
      const report = join(work, 'report.txt')
      writeFileSync(report, text, { flag: 'wx', mode: 0o600, flush: true })
      timely()
      proof = { ...observation, digest: digest(readFileSync(report)) }
      return 'published'
    },
  }
}

/** One serialized client at a time. A new reader has no write connection. */
export function stores(root: string, readOnly: boolean) {
  const reservations = new DatabaseSync(join(root, 'attempts.db'), { readOnly })
  if (!readOnly) reservations.exec('CREATE TABLE sessions (attempt TEXT PRIMARY KEY, state TEXT) STRICT')
  const sessions: Store = {
    transact(attempt, decide) {
      const saved = reservations.prepare('SELECT state FROM sessions WHERE attempt=?').get(attempt)
      const { result, save } = decide(saved && JSON.parse(String(saved.state)) as Saved | undefined)
      if (save) reservations.prepare('INSERT OR REPLACE INTO sessions VALUES (?, ?)').run(attempt, JSON.stringify(save))
      return result
    },
  }
  return { reservations, sessions }
}

/** A separate read-only handle must see the commitment while the writer is still alive. */
export function requireSavedTurn(root: string, attempt: string, thread: string, turn: string) {
  const { reservations: db } = stores(root, true)
  try {
    const row = db.prepare('SELECT 1 FROM codex_turns WHERE attempt=? AND thread=? AND turn=?').get(attempt, thread, turn)
    assert(turn && row, 'Missing or different saved turn')
  } finally { db.close() }
}

/** Check the native turn against the existing caller's admission. */
export function admission(db: DatabaseSync, attempt: string, job: Job) {
  const row = db.prepare('SELECT binding FROM attempts WHERE key=? AND attempt=?').get(job.key, attempt)
  assert(row)
  const [inputHash, revision, deadlineMs, limitRef] = JSON.parse(String(row.binding))
  assert(typeof inputHash === 'string' && revision === job.revision && deadlineMs === job.deadlineMs && limitRef === job.limitRef)
  const { account, model, role, route } = job
  return { binding: { attempt, account, model, role, route }, inputHash, revision, deadlineMs, limitRef }
}
