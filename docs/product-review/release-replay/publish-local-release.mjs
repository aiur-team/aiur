// Single-pass caller of the installed release package. "Upload" means write a file in this fixture.
import assert from 'node:assert/strict'
import { constants, copyFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { observeTarget } from '@aiur/release-automation/observe'
import { reconcileRelease } from '@aiur/release-automation/publish'
import { bytes, control, digest, filesMatch, home, packPath, planPath, player, read, sha } from './shared.mjs'

const mode = process.argv[2]
assert.match(mode, /^[a-z-]+$/)
const dir = join(home, 'registry', mode)
const plan = read(planPath)
const db = new DatabaseSync(join(dir, 'state.sqlite'), { enableForeignKeyConstraints: true })
const next = db.prepare('UPDATE channel SET writer = writer + 1 RETURNING writer').get().writer
const generation = String(next)
const id = target => JSON.stringify([target.registry, target.name, target.version])
const log = (what, name) => db.prepare('INSERT INTO actions VALUES(?,?,?)').run(next, what, name)
const previous = target => {
  const row = db.prepare('SELECT kind,digest FROM dispatch WHERE coordinate=?').get(id(target))
  return row ? { ...row } : null
}
function current() {
  const { writer, selected, commit_id, approval } = db.prepare('SELECT * FROM channel').get()
  return { generation: String(writer), reviewedCommit: commit_id,
    approval: approval && JSON.parse(approval), selectedRevision: selected }
}
async function readOne(address) {
  const path = packPath(dir, address.name)
  log('read', address.name)
  if (mode === 'silent-registry') return { ...address, kind: 'error', error: 'timeout' }
  if (mode === 'different-tag' && address.name === player) return { ...address, version: '1.1.0', kind: 'absent', authoritative: true }
  if (!existsSync(path)) return { ...address, kind: 'absent', authoritative: true }
  return { ...address, kind: 'npm', dist: { integrity: 'sha512-' + sha(bytes(path), 'base64') } }
}
async function lookup(target) {
  return (await observeTarget([target], readOne))[0]
}
const observed = await observeTarget(plan.targets, readOne)
const publisher = {
  // The driver waits for the previous child to exit. No second writer runs concurrently.
  // One explicit takeover occurs at the simulated channel destination in one scenario.
  async lock(pinned, run) {
    assert.deepEqual(pinned, plan)
    const lease = {
      generation, current, previous, read: lookup,
      record(target, state) {
        if (current().generation !== generation) return false
        const key = id(target)
        const before = previous(target)
        if (before && before.kind === 'open' && state === 'open') return false
        if (state === null) db.prepare('DELETE FROM dispatch WHERE coordinate=?').run(key)
        else db.prepare('INSERT OR REPLACE INTO dispatch VALUES(?,?,?)').run(key, state, target.digest)
        log('record-' + (state ?? 'clear'), target.name)
        if (next === 1 && mode === 'reserve-exit' && target.name === control && state === 'open') process.exit(72)
        return true
      },
      async upload(target) {
        log('requested', target.name)
        if (target.name === player && (await lookup(plan.targets[0])).kind !== 'verified') return 'refused'
        if (mode === 'refused-once' && target.name === player && next === 1) return 'refused'
        const file = packPath(join(home, 'new'), target.name)
        assert.equal(digest(file), target.digest)
        assert.deepEqual(previous(target), { kind: 'open', digest: target.digest })
        assert.equal(current().generation, generation)
        const delayed = target.name === player && ['delayed', 'reply-missing'].includes(mode)
        const path = packPath(dir, target.name) + (delayed ? '.waiting' : '')
        copyFileSync(file, path, constants.COPYFILE_EXCL)
        log('accepted', target.name)
        if ((mode === 'control-exit' && target.name === control) ||
            (mode === 'player-exit' && target.name === player)) process.exit(73)
        return delayed ? 'unknown' : 'submitted'
      }
    }
    if (mode !== 'no-conditional-write') {
      lease.promoteIfCurrent = async (approval, expected) => {
        assert.deepEqual(approval, { ...plan, revision: 2 })
        assert(filesMatch(dir, plan.targets))
        assert.equal(expected.generation, generation)
        if (mode === 'takeover') {
          db.prepare('UPDATE channel SET writer = writer + 1, selected = 3').run()
          log('other-selection', 'nightly')
        }
        // Check the expected selection, writer and immutable approval at the simulated effect.
        const applied = db.prepare('UPDATE channel SET selected=? WHERE writer=? AND selected IS ? AND commit_id=? AND approval=?')
          .run(approval.revision, Number(generation), expected.selectedRevision, approval.commit, JSON.stringify(approval))
        if (!applied.changes) return false
        log('selected', 'nightly')
        if (mode === 'selection-exit') process.exit(74)
        return true
      }
    }
    return run(lease)
  }
}
const receipt = await reconcileRelease({ ...plan, observed }, publisher)
const result = typeof receipt === 'string' ? { kind: receipt } : {
  kind: receipt.kind, verified: receipt.verified.map(t => t.name), uncertain: receipt.uncertain.map(t => t.name),
  pending: receipt.pending.map(t => t.name), rejected: receipt.rejected.map(t => t.name)
}
console.log(JSON.stringify({ result, initial: observed.map(r => r.kind), generation }))
db.close()
