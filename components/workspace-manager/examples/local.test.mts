import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { ManagedRecord } from '../worktree.ts'
import { openLocalManager } from './local.mts'

const item: ManagedRecord = {
  repo: '/repo', path: '/fresh', branch: 'aiur/42-update', attempt: 'try-1',
  revision: 'a'.repeat(40), ownershipRef: 'first',
}

test('independent callers see the original checkout reservation after interruption', t => {
  const root = mkdtempSync(join(tmpdir(), 'aiur-managed-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const writer = openLocalManager(root)
  try {
    const retained = writer.exclusive(records => {
      records.save(item)
      return records
    })
    assert.throws(() => retained.save({ ...item, attempt: 'late' }), /closed/)
    writer.log(item.ownershipRef, 'checkout started')
    const caller = openLocalManager(root)
    try {
      assert.deepEqual(caller.exclusive(records => records.all()), [item])
      assert.throws(() => writer.exclusive(() => caller.exclusive(records => records.save(item))))
      assert.throws(() => caller.exclusive(records => {
        assert.deepEqual(records.all(), [item])
        throw Error('interrupted')
      }), /interrupted/)
    } finally { caller.close() }
  } finally { writer.close() }

  const reopened = openLocalManager(root)
  try {
    assert.deepEqual(reopened.exclusive(records => records.all()), [item])
    const complete = { ...item, made: { registration: 'known', identity: 'checked' } }
    assert.throws(() => reopened.exclusive(records => {
      records.save(complete)
      throw Error('after save')
    }), /after save/)
    assert.deepEqual(reopened.exclusive(records => records.all()), [complete])
    assert.match(readFileSync(join(root, 'workspace.log'), 'utf8'), /checkout started/)
  } finally { reopened.close() }
})

test('a waiting writer rechecks authority while locked and never repeats an interrupted visit', t => {
  const root = mkdtempSync(join(tmpdir(), 'aiur-wait-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const observer = openLocalManager(root)
  let current = false, checks = 0, visits = 0
  const writer = openLocalManager(root, {
    deadlineMs: Date.now() + 10_000,
    current() {
      checks++
      assert.throws(() => observer.exclusive(() => {}), /locked/)
      return current
    },
  })
  try {
    const visit = () => writer.exclusive(records => {
      visits++
      records.save(item)
      throw Error('after save')
    })
    assert.throws(visit, /changed/)
    assert.equal(visits, 0)
    assert.deepEqual(observer.exclusive(records => records.all()), [])
    current = true
    assert.throws(visit, /after save/)
    assert.equal(visits, 1)
    assert.equal(checks, 2)
    assert.deepEqual(observer.exclusive(records => records.all()), [item])
  } finally { writer.close(); observer.close() }
})

test('an expired wait cannot enter a free journal', t => {
  const root = mkdtempSync(join(tmpdir(), 'aiur-expired-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const writer = openLocalManager(root, { deadlineMs: Date.now(), current: () => true })
  try {
    assert.throws(() => writer.exclusive(() => assert.fail('visited after deadline')), /expired/)
  } finally { writer.close() }
})

test('the host must supply a private persistent directory', t => {
  const root = mkdtempSync(join(tmpdir(), 'aiur-state-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  assert.throws(() => openLocalManager(':memory:'))
  assert.throws(() => openLocalManager(join(root, 'missing')))
  if (process.platform !== 'win32') {
    mkdirSync(join(root, 'public'))
    chmodSync(join(root, 'public'), 0o755)
    assert.throws(() => openLocalManager(join(root, 'public')))
  }
})
