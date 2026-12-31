// Independent local driver and assertions. A fresh publisher only receives the fixture directory name.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { constants, copyFileSync, existsSync, mkdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { baseEnv, control, filesMatch, fixture, home, packPath, planPath, player, read, save } from './shared.mjs'

const plan = read(planPath)
const { H1 } = read(fixture)
const cases = [
  // Expected responses, then actual accepts in each local registry, then the final channel selection.
  ['ordinary', ['promoted', 'current', 'current'], [1, 1], 2],
  ['no-approval', ['unapproved', 'unapproved', 'unapproved'], [0, 0], 1],
  ['old-approval', ['unapproved', 'unapproved', 'unapproved'], [0, 0], 1],
  ['conflict', ['digestConflict', 'digestConflict', 'digestConflict'], [0, 0], 1],
  ['silent-registry', ['pending', 'pending', 'pending'], [0, 0], 1],
  ['different-tag', ['pending', 'pending', 'pending'], [1, 0], 1],
  ['reserve-exit', [72, 'pending', 'pending'], [0, 0], 1],
  ['control-exit', [73, 'promoted', 'current', 'current'], [1, 1], 2],
  ['player-exit', [73, 'promoted', 'current', 'current'], [1, 1], 2],
  ['selection-exit', [74, 'current', 'current'], [1, 1], 2],
  ['delayed', ['pending', 'pending', 'promoted', 'current', 'current'], [1, 1], 2],
  ['reply-missing', ['pending', 'pending', 'pending'], [1, 1], 1],
  ['refused-once', ['pending', 'promoted', 'current', 'current'], [1, 1], 2],
  ['no-conditional-write', ['withheld', 'withheld', 'withheld'], [1, 1], 1],
  ['takeover', ['stale', 'stale', 'stale'], [1, 1], 3]
]
const base = join(home, 'registry')
mkdirSync(base)
for (const [mode, expected, counts, final] of cases) {
  const dir = join(base, mode)
  mkdirSync(dir)
  if (mode === 'conflict') copyFileSync(packPath(join(home, 'old'), control), packPath(dir, control), constants.COPYFILE_EXCL)
  const db = new DatabaseSync(join(dir, 'state.sqlite'))
  db.exec('CREATE TABLE channel(writer INTEGER, selected INTEGER, commit_id TEXT, approval TEXT) STRICT')
  db.exec('CREATE TABLE dispatch(coordinate TEXT PRIMARY KEY, kind TEXT, digest TEXT) STRICT')
  db.exec('CREATE TABLE actions(pass INTEGER, action TEXT, scope TEXT) STRICT')
  const approval = { ...plan, revision: 2 }
  if (mode === 'old-approval') approval.commit = H1
  db.prepare('INSERT INTO channel VALUES(0,1,?,?)').run(plan.commit, mode === 'no-approval' ? null : JSON.stringify(approval))
  const actions = (type, who) => db.prepare('SELECT count(*) AS n FROM actions WHERE action=? AND scope=?').get(type, who).n
  const selection = () => db.prepare('SELECT selected FROM channel').get().selected
  const state = []
  for (const [i, want] of expected.entries()) {
    if (i === 2 && mode === 'delayed') {
      const path = packPath(dir, player)
      assert(!existsSync(path))
      assert.equal(actions('requested', player), 1)
      assert.equal(selection(), 1)
      // A simulated registry finishes its original write. This is not another client submission.
      renameSync(path + '.waiting', path)
    }
    const nextWriter = db.prepare('SELECT writer FROM channel').get().writer + 1
    assert.equal(nextWriter, i + 1 + (mode === 'takeover' && i > 0 ? 1 : 0))
    const child = spawnSync(process.execPath, ['--no-warnings', 'publish-local-release.mjs', mode],
      { env: baseEnv, timeout: 15000, encoding: 'utf8' })
    assert.equal(child.status, typeof want === 'number' ? want : 0, mode + ': ' + child.stderr)
    const reply = child.status ? undefined : JSON.parse(child.stdout)
    assert.equal(reply?.result.kind ?? child.status, want, mode + ': ' + child.stdout)
    if (reply) assert.equal(reply.generation, String(nextWriter))
    if (reply?.result.kind === 'current' || reply?.result.kind === 'promoted') {
      assert.deepEqual(reply.result.verified, [control, player])
      assert.equal(selection(), 2)
      assert(filesMatch(dir, plan.targets))
    } else if (mode !== 'takeover' && child.status !== 74) assert.equal(selection(), 1)
    if (mode === 'reserve-exit') {
      assert.equal(actions('requested', control), 0)
      assert.equal(db.prepare("SELECT count(*) AS n FROM dispatch WHERE kind='open'").get().n, 1)
    }
    if (mode === 'reply-missing' || (mode === 'delayed' && i < 2)) {
      assert.deepEqual(reply.result.uncertain, [player])
      assert.equal(actions('requested', player), 1)
    }
    state.push({ pass: i + 1, exit: child.status, reply, selection: selection() })
  }
  const view = action => [control, player].map(name => actions(action, name))
  const accepted = view('accepted'), requested = view('requested')
  const selected = actions('selected', 'nightly')
  const stored = db.prepare("SELECT count(*) AS n FROM dispatch WHERE kind='open'").get().n
  assert.deepEqual(accepted, counts, mode)
  assert.deepEqual(requested, mode === 'refused-once' ? [1, 2] : mode === 'reserve-exit' ? [0, 2] : counts, mode)
  assert.equal(selected, final === 2 ? 1 : 0)
  assert.equal(selection(), final)
  assert.equal(actions('other-selection', 'nightly'), mode === 'takeover' ? 1 : 0)
  const exact = filesMatch(dir, plan.targets)
  if (final === 2) {
    assert(exact)
    // Positive registry evidence can settle the handoff while both original dispatch records remain.
    assert.equal(stored, 2)
  }
  const details = { mode, decisions: state.map(t => t.reply?.result.kind ?? t.exit), requested, accepted,
    stored, exact, selected, final: selection() }
  save(join(dir, 'trace.json'), { details, state })
  db.close()
  console.log(JSON.stringify(details))
}
