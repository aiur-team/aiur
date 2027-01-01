import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { reserveAttempt } from '@aiur/group-runner/attempt'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { openSession } from '@aiur/group-runner/session'
import { sessionStore } from '@aiur/group-runner/store'
import { snapshot } from '@aiur/run-snapshots/snapshot'

// Runner, its SQLite journal and the snapshot are the installed ones. The provider, the receipts of the worker's owner and the clock are
// simulated. The journal is closed and reopened in this process, so this is no crash.
const intent = { key: 'job', intentDigest: 'repair' }
const payload = { inputHash: 'input', limitRef: 'limits', deadlineMs: 800, revision: 'R' }

/** Turn 1 ends well and reports 100%. Then the worker corrects that to 40%, and turn 2 is lost on its way. */
async function interrupt(file, effects) {
  const db = new DatabaseSync(file)
  try {
    const { attempt } = reserveAttempt(intent, db)
    assert.equal(reserveAttempt(intent, db, { attempt, payload }).admitted, true)
    const binding = { attempt, route: 'local', account: 'team', model: 'writer-3', role: 'writer' }
    const run = { binding, revision: 'R', step: 'repair', hosted: false, required: [], optional: [], maxGuideBytes: 0,
      tools: { required: [], permitted: [] }, limits: { deadlineMs: 800, callsPerTurn: 1, turns: 3, spendCap: 'plan' }, progressIntervalMs: 0 }
    let now = 10
    const session = await openSession(run, {
      async open() { effects.push('open'); return 'worker' },
      async find() { assert.fail('unexpected lookup') },
      async restrict(session) { return { session, role: 'writer', model: 'writer-3', revision: 'R', tools: [], callsPerTurn: 1 } },
      async receipts() { return [] },
      async deliver() { assert.fail('no guide to deliver') },
      async turn(_, { prompt }, worker) {
        effects.push('send ' + prompt)
        if (prompt === 'fix') throw Error('connection lost before the worker received it')
        assert.equal(worker.milestone({ attempt, key: 'build', percent: 100, step: 'build' }), true)
        return { output: 'built' }
      },
    }, sessionStore(db, 'create'), () => now)
    assert.equal(session.kind, 'ready')
    assert.deepEqual(await session.turn('build'), { kind: 'done', output: 'built' })
    now = 30
    assert.equal(session.milestone({ attempt, key: 'fix', percent: 40, step: 'fix' }), true)
    assert.deepEqual(await session.turn('fix'), { kind: 'uncertain' })
    return binding
  } finally { db.close() }
}

/** What a caller may believe about the whole job. The second one trusts any successful exit. */
const completed = view => view !== 'uncertain' && view.exit === 0 && view.unconfirmedTurn === undefined
const trustsExit = view => view !== 'uncertain' && view.exit === 0

test('an earlier successful exit never completes a follow-up that was lost before the worker got it', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'interrupted-')), file = join(dir, 'runs.db'), effects = []
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const binding = await interrupt(file, effects), { attempt } = binding
  const bytes = () => readdirSync(dir).map(name => [name, readFileSync(join(dir, name), 'hex')]), before = bytes()

  /** Reopen the closed journal for one read. `owner` is what the original worker's owner still knows. */
  async function recover(owner, after = 0) {
    const db = new DatabaseSync(file, { readOnly: true })
    try {
      return await recoverAttempt(intent.key, after, {
        reservations: db, sessions: sessionStore(db, 'observe'), access: () => 'result',
        async lookup() { return owner && { binding, ...payload, session: 'worker', events: 'session', ...owner } },
        async cancel() { effects.push('cancel') },
      })
    } finally { db.close() }
  }
  const correction = { attempt, cursor: 2, eventId: 'milestone/fix', percent: 40, step: 'fix', observedMs: 30 }
  const progress = [{ attempt, cursor: 1, eventId: 'milestone/build', percent: 100, step: 'build', observedMs: 10 }, correction]
  const firstEnd = { disposition: 'Terminal', turn: 1, exit: 0, outcome: 'answer', answerRef: 'answer/1', outputDigest: 'digest/1' }
  const secondEnd = { ...firstEnd, turn: 2, answerRef: 'answer/2', outputDigest: 'digest/2' }

  // The owner knows only the first turn. Its exit stays visible, and nothing of it stands for the second one.
  const lost = await recover(firstEnd)
  assert.deepEqual(lost, { attempt, disposition: 'Terminal', events: progress, exit: 0, unconfirmedTurn: 2 })
  assert.deepEqual(await recover(firstEnd), lost)
  assert.deepEqual(await recover(firstEnd, 1), { ...lost, events: [correction] })
  assert.deepEqual(await recover(firstEnd, 2), { ...lost, events: [] })

  // No answer, or a first turn that still runs, proves nothing about the second one. Work on the second turn has no exit yet.
  const silent = await recover(undefined)
  assert.equal(silent, 'uncertain')
  const running = { disposition: 'Started', turn: 1 }
  assert.equal(await recover(running), 'uncertain')
  const working = await recover({ ...running, turn: 2 })
  assert.deepEqual(working, { attempt, disposition: 'Started', events: progress })
  // Only the end of the second turn brings its own answer.
  const { turn, ...answer } = secondEnd, done = await recover(secondEnd)
  assert.deepEqual(done, { attempt, events: progress, ...answer })

  // The person sees the newest estimate and the real exit side by side, and neither one is a verified result.
  const scope = { project: 'demo', run: 'R', attempt }
  const show = ({ events, exit }) => snapshot({ ...scope, through: 3, asOfMs: 40, maxAgeMs: 20,
    events: events.map(({ cursor, percent, step, observedMs }) => ({ scope, source: 'worker', epoch: attempt, kind: 'progress', seq: cursor,
      revision: 1, position: cursor, occurredMs: observedMs, percent, step })),
    terminal: exit === undefined ? null : { scope, position: 3, exit } })
  for (const [view, exit] of [[lost, 0], [working, null], [done, 0]]) {
    const seen = show(view)
    assert.deepEqual([seen.progress.percent, seen.progress.step, seen.progress.ageMs, seen.exit, seen.verified], [40, 'fix', 10, exit, null])
  }

  assert.deepEqual([lost, working, silent, done].map(completed), [false, false, false, true])
  // Control: the exit alone is not enough. A caller that trusts it reports the lost work as complete.
  assert.deepEqual([lost, working, silent, done].map(trustsExit), [true, false, false, true])
  assert.deepEqual(effects, ['open', 'send build', 'send fix'])
  assert.deepEqual(bytes(), before)
})
