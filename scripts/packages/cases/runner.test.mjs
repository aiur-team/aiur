import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import * as session from '@aiur/group-runner/session'
import { inspectAdmission, reserveAttempt } from '@aiur/group-runner/attempt'
import { codexTurn } from '@aiur/group-runner/codex'
import { recoverAttempt } from '@aiur/group-runner/recovery'
import { sessionStore } from '@aiur/group-runner/store'

test('Runner recovers one admission and one lost Codex reply without extending the deadline', async t => {
  await recovered(t)
  await recovered(t, true)
})

// The same installed route twice. Approved credits need their own complete approval and stay metered.
async function recovered(t, credits = false) {
  assert.deepEqual(Object.keys(session), ['openSession'])
  const dir = mkdtempSync(new URL('./runner-', import.meta.url))
  const file = join(dir, 'attempts.db')
  let db
  t.after(() => {
    if (db?.isOpen) db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  db = new DatabaseSync(file)
  const intent = { key: 'task', intentDigest: 'local' }
  const { attempt } = reserveAttempt(intent, db)
  assert.match(attempt, /\S/)
  const payload = { inputHash: 'X', revision: 'R', deadlineMs: 500, limitRef: 'L' }
  const binding = { attempt, payload }
  assert.equal(inspectAdmission(intent, db, binding), 'reserved')
  assert.deepEqual(reserveAttempt(intent, db, binding), { attempt, admitted: true })
  db.close()
  db = new DatabaseSync(file)
  assert.equal(inspectAdmission(intent, db, binding), 'admitted')
  assert.deepEqual(reserveAttempt(intent, db), { attempt })
  assert.equal(reserveAttempt({ ...intent, intentDigest: 'remote' }, db), 'conflict')
  const changed = { attempt, payload: { ...payload, deadlineMs: 900 } }
  assert.equal(inspectAdmission(intent, db, changed), 'unknown')
  assert.equal(reserveAttempt(intent, db, changed), 'conflict')
  assert.deepEqual(reserveAttempt(intent, db, binding), { attempt, admitted: false })

  // Only the installed exports, a private database and controlled transport responses.
  const hash = value => createHash('sha256').update(value).digest('hex')
  const task = { ...payload, binding: { attempt, route: 'local', account: 'owner', model: 'test', role: 'operator' },
    threadId: 'T', exclusive: true }
  const tools = ['run:trim', 'write:report.txt']
  const grant = { ...task, sessionId: 'S', cwd: '/job', modelProvider: 'openai', tools, callsPerTurn: 2,
    authorized: true, fresh: true, durable: true, historyMode: 'legacy', promptDigest: hash('check'),
    billing: 'subscription', included: true, paidFallback: false }
  const qualification = { reference: 'L', expiresMs: 500, funding: 'metered', maximum: 50, route: 'local', attempt }
  if (credits) Object.assign(grant, { billing: 'metered', included: false })
  const run = { binding: task.binding, step: 'reproduce', revision: payload.revision, tools: { required: tools, permitted: tools },
    required: [], optional: [], maxGuideBytes: 0, hosted: false, progressIntervalMs: 0,
    limits: { turns: 1, callsPerTurn: 2, deadlineMs: payload.deadlineMs, spendCap: payload.limitRef } }
  let saved, user, access = 'result'
  const calls = []
  const sessions = { transact(id, decide) {
    assert.equal(id, attempt)
    const { result, save } = decide(structuredClone(saved))
    if (save) saved = structuredClone(save)
    return result
  } }
  const host = {
    key: intent.key, sessions, reservations: db, now: () => 100, access: () => access,
    async start(method, params) {
      calls.push(method)
      user = { type: 'userMessage', id: 'item', clientId: params.clientUserMessageId, content: params.input }
      throw Error('Reply lost')
    },
    async read(method, params) {
      calls.push(method)
      return { thread: { id: params.threadId, sessionId: 'S', cwd: '/job', modelProvider: 'openai', model: 'test',
        ephemeral: false, historyMode: 'legacy', status: { type: 'notLoaded' },
        turns: [{ id: 'turn', rootTurnId: 'turn', status: 'completed', itemsView: 'full',
          items: [user, { type: 'agentMessage', id: 'reply', text: 'Private output' }] }] } }
    },
    observe: () => ({ ...task, turnId: 'turn', fromStart: true, nextCursor: null, exit: 0, finishedMs: 200,
      answerRef: 'file', outputDigest: hash('report') }),
    async cancel() { calls.push('cancel') },
  }
  const open = () => session.openSession(run, codexTurn(host).provider, sessions, host.now)
  assert.equal((await open()).kind, 'unsupported')
  assert.deepEqual(calls, [])
  for (const approval of [undefined, { ...qualification, attempt: 'other' }, { ...qualification, expiresMs: 499 }]) {
    host.grant = () => credits ? { ...grant, qualification: approval } : { ...grant, billing: 'metered', qualification: approval }
    assert.equal((await open()).kind, 'unsupported')
  }
  if (credits) grant.qualification = qualification
  host.grant = () => grant
  const cancel = host.cancel
  delete host.cancel
  assert.equal((await open()).kind, 'unsupported')
  assert.deepEqual(calls, [])
  host.cancel = cancel
  const handle = await open()
  assert.equal(handle.kind, 'ready')
  assert.deepEqual(await handle.turn('check'), { kind: 'uncertain' })
  assert.equal((await open()).kind, 'uncertain')
  db.close()
  db = new DatabaseSync(file, { readOnly: true })
  assert.equal(inspectAdmission(intent, db, binding), 'admitted')
  assert.deepEqual(calls, ['turn/start'])
  const reader = { ...host, grant: undefined, start: undefined, reservations: db }
  const { recovery } = codexTurn(reader)
  delete reader.cancel
  assert.equal(await recoverAttempt(intent.key, 0, recovery), 'uncertain')
  assert.deepEqual(calls, ['turn/start'])
  reader.cancel = cancel
  access = 'status'
  const ended = { attempt, disposition: 'Terminal', events: [] }
  assert.deepEqual(await recoverAttempt(intent.key, 0, recovery), ended)
  access = 'result'
  assert.deepEqual(await recoverAttempt(intent.key, 0, recovery), { ...ended, exit: 0,
    outcome: 'answer', answerRef: 'file', outputDigest: hash('report') })
  assert.deepEqual(calls, ['turn/start', 'thread/read', 'thread/read'])
  if (!credits) await changedResult(t)
}

// A saved result is withheld when another connection changes its admission or session.
async function changedResult(t) {
  const dir = mkdtempSync(new URL('./result-', import.meta.url))
  const file = join(dir, 'owner.db')
  const writer = new DatabaseSync(file)
  let reader
  t.after(() => {
    reader?.close()
    writer.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const intent = { key: 'task', intentDigest: 'local' }
  const { attempt } = reserveAttempt(intent, writer)
  const payload = { inputHash: 'X', revision: 'R', deadlineMs: 500, limitRef: 'L' }
  assert.deepEqual(reserveAttempt(intent, writer, { attempt, payload }), { attempt, admitted: true })
  const binding = { attempt, route: 'local', account: 'owner', model: 'test', role: 'operator' }
  const store = sessionStore(writer, 'create')
  const save = change => store.transact(attempt, () => ({ result: true,
    save: { binding, session: 'S', turns: 1, turnOpen: false, delivered: [], ...change } }))
  save()
  reader = new DatabaseSync(file, { readOnly: true, timeout: 1000 })
  let grants = 0, lookups = 0, change = {}
  const source = {
    reservations: reader, sessions: sessionStore(reader, 'observe'),
    access: () => { change[++grants]?.(); return 'result' },
    async lookup() {
      lookups++
      return { ...payload, binding, session: 'S', turn: 1, disposition: 'Terminal', exit: 0, events: [] }
    },
    async cancel() { assert.fail('a read must not cancel') },
  }
  const recover = at => {
    grants = lookups = 0
    change = at ?? {}
    return recoverAttempt(intent.key, 0, source)
  }
  const ended = { attempt, disposition: 'Terminal', exit: 0, events: [] }
  assert.deepEqual(await recover(), ended)
  assert.equal(await recover({ 3: () => save({ turns: 2 }) }), 'uncertain')
  assert.equal(lookups, 1)
  save()
  assert.equal(await recover({ 2: () => save({ binding: { ...binding, account: 'other' } }) }), 'uncertain')
  assert.equal(lookups, 0)
  save()
  assert.deepEqual(await recover(), ended)
  assert.equal(await recover({ 2: () => writer.exec("UPDATE attempts SET intent='changed'") }), 'uncertain')
  assert.equal(lookups, 0)
}
