import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import * as session from '@aiur/group-runner/session'
import { reserveAttempt } from '@aiur/group-runner/attempt'

test('Runner recovers one admission after reconnect and refuses a new deadline', t => {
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
  assert.deepEqual(reserveAttempt(intent, db, binding), { attempt, admitted: true })
  db.close()
  db = new DatabaseSync(file)
  assert.deepEqual(reserveAttempt(intent, db), { attempt })
  assert.equal(reserveAttempt({ ...intent, intentDigest: 'remote' }, db), 'conflict')
  const changed = { attempt, payload: { ...payload, deadlineMs: 900 } }
  assert.equal(reserveAttempt(intent, db, changed), 'conflict')
  assert.deepEqual(reserveAttempt(intent, db, binding), { attempt, admitted: false })
})
