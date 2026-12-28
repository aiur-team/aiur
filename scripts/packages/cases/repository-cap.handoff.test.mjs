import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { deserialize, serialize } from 'node:v8'
import { proposalDigest, validateProposal } from '@aiur/group-intake/intake-policy'
import { assessPublication } from '@aiur/group-tickets/publication'
import { affectedHeads } from '@aiur/repository-mirror/observe'
import { claim } from '@aiur/work-claims/claim'
import { commitEffect } from '@aiur/work-claims/commit'

// SQLite stands in for one shared destination. The clock, grants, PRs and funding are local fixtures.
function pull(key, path) {
  return { id: 'pr-' + key, key, head: 'head-' + key, files: [{ path }], complete: true,
    draft: false, held: false, conflict: false }
}

function seed(db, target) {
  const state = {
    target, revision: 'v1', observedAtMs: 10, expiresAtMs: 30, nowMs: 12, healthy: true, complete: true,
    limit: 12, freezeAbove: { nonDrafts: 12, conflicts: 3 }, funded: true,
    pulls: Array.from({ length: 11 }, (_, i) => pull('existing-' + i, 'path-' + i)),
    claims: { leases: new Map(), receipts: new Map() }, receipts: new Map(),
  }
  db.prepare('INSERT INTO repositories VALUES (?, ?)').run(target, serialize(state))
}

function read(db, target) {
  return deserialize(db.prepare('SELECT data FROM repositories WHERE target=?').get(target).data)
}

function transaction(db, target, decide) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const state = read(db, target)
    const result = decide(state)
    db.prepare('UPDATE repositories SET data=? WHERE target=?').run(serialize(state), target)
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function assess(state, intent) {
  const repoId = state.target
  const proposed = { repoId, head: intent.key, files: [{ path: intent.path }], complete: true }
  const pulls = state.pulls.map(pr => {
    const { affected, unknown } = affectedHeads(proposed, [{ ...pr, repoId }])
    return { ...pr, overlap: !pr.complete || unknown.length ? null : affected.length > 0 }
  })
  // An expired lease without a publication receipt may still have work in flight.
  const reserved = []
  for (const [key, lease] of state.claims.leases) {
    if (lease.expiresAtMs > state.nowMs || !state.receipts.has('publish-' + key)) reserved.push(key)
  }
  return assessPublication(intent, { ...state, pulls, reserved }, state.nowMs)
}

function request({ target, key, path }) {
  return { repoId: target, workKey: key, scopes: [path, 'place:' + key], holder: 'worker-' + key,
    action: 'acquire', ttlMs: 12, expectedGeneration: '0', op: 'claim-' + key }
}

function lease(state, command) {
  return claim(command, { transact(repoId, decide) {
    assert.equal(repoId, state.target)
    return decide(state.claims, state.nowMs)
  } })
}

function reserve(db, intent, beforeCommit) {
  return transaction(db, intent.target, state => {
    const command = request(intent)
    if (intent.kind !== 'reserve' || !state.funded) return 'hold'
    if (!state.claims.receipts.has(command.op) && assess(state, intent).status !== 'fits') return 'hold'
    const answer = lease(state, command)
    beforeCommit?.()
    return answer
  })
}

function write(db, intent, loseReply = false) {
  const { target, key, path, kind } = intent
  const effect = { repoId: target, workKey: key, holder: request(intent).holder, scope: path, place: 'place:' + key,
    op: kind + '-' + key, digest: JSON.stringify(intent), generation: '1' }
  return commitEffect(effect, {
    transactEffect(bound, decide) {
      const answer = transaction(db, bound.repoId, state => {
        const approved = kind === 'publish' || (kind === 'repair' && state.repair === bound.digest)
        const check = assess(state, intent)
        const mayWrite = approved && state.funded && check.status === 'fits'
        const access = check.status === 'unknown' ? 'unknown' : mayWrite ? 'publish' : 'history'
        return decide({
          ...state, access,
          write() {
            if (kind === 'repair') state.pulls.find(pr => pr.id === intent.pull).head = 'fixed'
            else state.pulls.push(pull(key, path))
          },
        })
      })
      if (loseReply) throw Error('reply lost after commit')
      return answer
    },
  })
}

function race(a, b, first, second) {
  for (const [host, candidate] of [[a, first], [b, second]]) {
    const { count, status } = assess(read(host, candidate.target), candidate)
    assert.deepEqual([count, status], [11, 'fits'])
  }
  assert.deepEqual(reserve(a, first, () => {
    assert.throws(() => reserve(b, second), err => err.errcode === 5) // SQLite busy, no stale fallback.
  }), { generation: '1', expiresAtMs: 24 })
  assert.equal(reserve(b, second), 'hold')
  assert.deepEqual(reserve(b, first), { generation: '1', expiresAtMs: 24 })
  assert.equal(reserve(b, { ...first, path: 'changed' }), 'conflict')
  const stored = read(b, first.target)
  assert.deepEqual([...stored.claims.leases.keys()], [first.key])
  assert.deepEqual(stored.claims.leases.get(first.key).scopes, [first.path, 'place:' + first.key].sort())
  assert.equal(stored.claims.receipts.size, 1)
}

function existingRepair(db, first) {
  const { target, key } = first
  const repair = { ...first, kind: 'repair', pull: 'pr-' + key, head: 'head-' + key }
  transaction(db, target, state => {
    state.limit = 10
    state.repair = JSON.stringify(repair)
    state.funded = false
  })
  assert.equal(write(db, repair), 'lost')
  transaction(db, target, state => { state.funded = true })
  assert.equal(write(db, { ...repair, head: 'wrong' }), 'lost')
  assert.deepEqual(write(db, repair), { id: 'repair-' + key })
  const saved = read(db, target)
  assert.equal(saved.pulls.length, 12)
  assert.equal(saved.pulls.at(-1).head, 'fixed')
  assert.equal(saved.receipts.size, 2)
  assert.equal(saved.claims.leases.size, 1)
}

function afterExit(db, first, second) {
  const { target, key, path } = first
  transaction(db, target, state => {
    const release = { ...request(first), action: 'release', op: 'stop', expectedGeneration: '1' }
    state.nowMs++
    assert.equal(lease(state, release).expiresAtMs, state.nowMs)
    state.limit = 13
    const pr = state.pulls.at(-1)
    pr.draft = true
    pr.files = [{ path: 'renamed', previousPath: path }]
  })
  const proposal = { project: target, action: 'create', needs: ['distinct requirement'] }
  const ticket = { ref: key, project: target, revision: 'r1', claim: null, overlap: [] }
  const lookup = { scope: [target], complete: true, candidates: [ticket] }
  const review = { proposalDigest: proposalDigest(proposal), lookup, actor: 'reviewer' }
  assert.equal(validateProposal({ proposal, actor: review.actor, review, fresh: lookup }).kind, 'current')
  const competing = { ...second, path }
  const check = assess(read(db, target), competing)
  assert.deepEqual([check.count, check.drafts, check.blocking], [12, ['pr-' + key], ['pr-' + key]])
  assert.equal(reserve(db, competing), 'hold')
  transaction(db, target, state => { state.pulls.at(-1).complete = false })
  assert.equal(reserve(db, second), 'hold')
  transaction(db, target, state => { state.pulls.at(-1).complete = true })
  assert.equal(assess(read(db, target), second).status, 'fits')
  transaction(db, target, state => { state.pulls.push(pull('reopened', 'external')) })
  assert.equal(reserve(db, second), 'hold')
  assert.deepEqual([...read(db, target).claims.leases.keys()], [key])
}

test('OGM-05 and OGM-11 reserve one last place and retain PR overlap after the worker stops', t => {
  const dir = mkdtempSync(join(tmpdir(), 'repository-cap-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'fleet.sqlite')
  const a = new DatabaseSync(file), b = new DatabaseSync(file)
  t.after(() => { a.close(); b.close() })
  a.exec('CREATE TABLE repositories(target TEXT PRIMARY KEY, data BLOB NOT NULL)')
  for (const [target, winner, rival] of [['core', 'one', 'two'], ['editor', 'two', 'one']]) {
    seed(a, target)
    const first = { target, key: winner, path: 'manifest', revision: 'v1', kind: 'reserve' }
    const second = { ...first, key: rival, path: 'assets' }
    race(a, b, first, second)
    const open = { ...first, kind: 'publish' }
    assert.equal(reserve(b, open), 'hold')
    assert.equal(write(b, { ...open, revision: 'obsolete' }), 'uncertain')
    transaction(b, target, state => { state.expiresAtMs = state.nowMs })
    assert.equal(write(a, open), 'uncertain')
    assert.equal(read(b, target).receipts.size, 0)
    assert.equal(read(b, target).pulls.length, 11)
    transaction(b, target, state => { state.expiresAtMs = 30 })
    transaction(b, target, state => { state.pulls.push(pull('external', 'external')) })
    assert.equal(write(a, open), 'lost')
    assert.equal(read(b, target).receipts.size, 0)
    transaction(b, target, state => { state.pulls.pop() })
    assert.equal(write(a, open, true), 'uncertain')
    const cold = new DatabaseSync(file)
    try {
      assert.deepEqual(write(cold, open), { id: 'publish-' + winner })
      const saved = read(cold, target)
      assert.equal(assess(saved, second).count, 12)
      assert.equal(saved.pulls.length, 12)
      assert.equal(saved.receipts.size, 1)
      existingRepair(cold, first)
      assert.deepEqual(write(cold, open), { id: 'publish-' + winner })
      afterExit(cold, first, second)
      seed(a, 'unrelated' + target)
      assert.equal(reserve(cold, { ...second, path: first.path, target: 'unrelated' + target }).generation, '1')
    } finally {
      cold.close()
    }
  }
})
