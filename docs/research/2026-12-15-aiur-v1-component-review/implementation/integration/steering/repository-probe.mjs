// Offline storage experiment. Git holds team advice. Two readers share no workspace.
// No Aiur process, model provider, preferences resolver or external remote.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const scratch = mkdtempSync(join(tmpdir(), 'aiur-steering-'))
const origin = join(scratch, 'project')
const reader = join(scratch, 'reader')
const git = (cwd, ...args) => execFileSync('git',
  ['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgSign=false',...args],
  { cwd, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] }).trim()
const read = (cwd, sha, file) => git(cwd,'show',sha+':'+file)
const menu = 'Garden.md'
const before = 'Prefer one quiet color. Show a preview only when rework would be costly.'
const after = 'Prefer one quiet color. Invite feedback on new palettes while shipping.'
const commit = (subject) => {
  git(origin,'add','--all')
  git(origin,'commit','-qm',subject)
  return git(origin,'rev-parse','HEAD')
}
try {
  git(scratch,'init','-q','-b','main',origin)
  writeFileSync(join(origin,menu),before)
  writeFileSync(join(origin,'Sprint.md'),'Prefer vivid colors.')
  const first = commit('Team defaults')
  git(scratch,'clone','-q','--no-hardlinks',origin,reader)
  assert.equal(read(reader,first,menu),before)

  writeFileSync(join(origin,menu),after)
  const update = commit('Change the preview preference')
  assert.ok(!git(reader,"rev-list","--all").includes(update))
  assert.throws(()=>read(reader,update,menu), error => error.status === 128)
  assert.equal(read(reader,first,menu),before)
  console.log('Disconnected checkout cannot read the new revision. Old revision still readable.')

  git(reader,'fetch','-q','origin','main')
  assert.equal(read(reader,update,menu),after)
  assert.equal(read(reader,update,'Sprint.md'),read(reader,first,'Sprint.md'))
  writeFileSync(join(reader,menu),'A local edit should not change an approved source.')
  assert.equal(read(reader,update,menu),after)
  console.log('After fetch, the new team advice is readable. Other project and pinned content unchanged.')

  git(origin,'revert','--no-edit',update)
  const reverted = git(origin,'rev-parse','HEAD')
  git(reader,'fetch','-q','origin','main')
  assert.equal(read(reader,reverted,menu),before)
  assert.equal(read(reader,update,menu),after)
  assert.notEqual(reverted,first)
  console.log('Reverting restores the advice and preserves its history. A revert cannot erase private data.')
} finally {
  rmSync(scratch,{recursive:true,force:true})
}
