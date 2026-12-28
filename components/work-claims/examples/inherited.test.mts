// node --test components/work-claims/examples/inherited.test.mts
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createDesk, openDesk } from './desk.mts'
import { handoff, reportDigest } from './handoff.mts'
import { inherited } from './inherited.mts'

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'claims-base-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const checkout = join(home, 'private-checkout'), branch = 'work/42'
  mkdirSync(checkout)
  const git = (...args: string[]) => execFileSync('git', args, {
    cwd: checkout, encoding: 'utf8', timeout: 5000, stdio: 'pipe',
    env: { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_ALLOW_PROTOCOL: '' },
  }).trimEnd()
  const write = (name: string, text: string) => writeFileSync(join(checkout, name), text)
  const commit = () => {
    git('add', '-A')
    git('commit', '-qm', 'step')
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '--template=', '--initial-branch=v1')
  git('config', 'user.name', 'Fixture')
  git('config', 'user.email', 'test@example.invalid')
  write('assigned.ts', 'start')
  write('private-one', 'old')
  const base = commit()
  const desk = openDesk(createDesk(join(home, 'desk.sqlite'), 'R'), () => 100)
  const assignment = desk.reserve({
    action: 'acquire', repoId: 'R', workKey: '42', holder: 'peer-1', op: 'first', scopes: ['assigned.ts', 'second.ts'],
    expectedGeneration: '0', ttlMs: 1000, base, packetDigest: 'b'.repeat(64),
  })
  assert.ok(typeof assignment === 'object')
  assert.ok(desk.acknowledge(assignment))

  write('private-one', 'updated')
  write('private-two', 'new')
  const approvedBase = commit()
  git('checkout', '-qb', branch, base)
  write('assigned.ts', 'before')
  const before = commit()
  const merge = (parent = approvedBase) => {
    git('merge', '--no-ff', '-qm', 'update', parent)
    return git('rev-parse', 'HEAD')
  }
  const collect = () => {
    const head = git('rev-parse', 'HEAD')
    const result = handoff({ assignment, branch, checks: { unit: null }, helpers: null, upstream: null }, checkout)
    assert.ok(result.kind === 'report')
    return { lead: { assignment, branch, approvedBase, head }, returned: { report: result.report, digest: result.digest } }
  }
  const check = () => {
    const { lead, returned } = collect()
    return inherited(lead, returned, checkout)
  }
  return { home, checkout, branch, desk, assignment, git, write, commit, base, before, approvedBase, merge, collect, check }
}

test('one approved merge explains two excess paths while the full return stays open', t => {
  const { checkout, assignment, desk, git, write, commit, base, before, approvedBase, merge, collect } = fixture(t)
  const update = merge()
  write('second.ts', 'after')
  const head = commit()
  const { lead, returned } = collect()
  const original = structuredClone(returned)
  assert.deepEqual(original.report.committed, { paths: ['assigned.ts', 'second.ts'], outOfScope: 2 })
  assert.deepEqual(original.report.open, ['committed outside the assignment', 'upstream unknown', 'check unit unknown', 'helpers unknown'])

  // Direct manual comparison of each writer commit, the merge parents and both inherited entries.
  assert.equal(git('show', '-s', '--format=%P', update), before + ' ' + approvedBase)
  assert.equal(git('diff', '--name-only', base, before), 'assigned.ts')
  assert.equal(git('diff', '--name-only', update, head), 'second.ts')
  assert.equal(git('diff', '--name-only', approvedBase, head), 'assigned.ts\nsecond.ts')
  for (const name of ['private-one', 'private-two']) {
    const entry = git('ls-tree', approvedBase, name)
    assert.match(entry, /^100644 blob /)
    assert.equal(git('ls-tree', update, name), entry)
    assert.equal(git('ls-tree', head, name), entry)
  }
  const index = readFileSync(join(checkout, '.git/index'))
  assert.deepEqual(inherited(lead, returned, checkout), {
    kind: 'inherited', assignment: assignment.digest, base, branch: 'work/42', approvedBase, head,
    reportDigest: original.digest, outOfScope: 2,
  })
  assert.deepEqual(returned, original)
  assert.deepEqual(readFileSync(join(checkout, '.git/index')), index)
  assert.equal(desk.lookup('first')?.status, 'acknowledged')
})

test('a worker without an update still sends the ordinary return, and copying the update earns no explanation', t => {
  const { git, checkout, approvedBase, commit, collect, check } = fixture(t)
  const { lead, returned } = collect()
  assert.deepEqual(returned.report.committed, { paths: ['assigned.ts'], outOfScope: 0 })
  assert.deepEqual(returned.report.open, ['upstream unknown', 'check unit unknown', 'helpers unknown'])
  assert.equal(inherited(lead, returned, checkout).kind, 'hold')
  assert.deepEqual(collect().returned, returned)
  git('checkout', approvedBase, '--', 'private-one', 'private-two')
  commit()
  assert.equal(check().kind, 'hold')
})

test('a writer touch before the merge stays open even after a complete restore', t => {
  const { write, commit, merge, check, git, approvedBase } = fixture(t)
  write('private-one', 'temporary')
  commit()
  write('private-one', 'old')
  commit()
  merge()
  assert.equal(git('diff', '--name-only', approvedBase, 'HEAD'), 'assigned.ts')
  assert.equal(check().kind, 'hold')
})

for (const edit of ['rename', 'delete', 'mode', 'other path']) {
  test('a writer change after the merge stays open even when undone · ' + edit, t => {
    const { git, write, merge, check } = fixture(t)
    const update = merge()
    if (edit === 'rename') git('mv', 'private-one', 'moved')
    if (edit === 'delete') git('rm', '-q', 'private-two')
    if (edit === 'mode') git('update-index', '--chmod=+x', 'private-one')
    if (edit === 'other path') {
      write('unassigned', 'surprise')
      git('add', 'unassigned')
    }
    git('commit', '-qm', edit)
    git('restore', '--source=' + update, '--staged', '--worktree', '.')
    git('commit', '-qm', 'restore')
    assert.equal(git('diff', '--name-only', update, 'HEAD'), '')
    assert.equal(check().kind, 'hold')
  })
}

for (const change of ['private-one', 'assigned.ts', 'mode']) {
  test('the merge must apply only the exact approved delta · ' + change, t => {
    const { merge, git, write, check, collect } = fixture(t)
    merge()
    if (change === 'mode') {
      git('update-index', '--chmod=+x', 'private-one')
      git('restore', '--worktree', 'private-one')
    } else {
      write(change, 'different resolution')
      git('add', change)
    }
    git('commit', '--amend', '-qm', 'modified merge')
    assert.deepEqual(collect().returned.report.uncommitted, { inScope: 0, outOfScope: 0, hidden: 0 })
    assert.equal(check().kind, 'hold')
  })
}

test('the same tree on another parent does not give the approved history', t => {
  const { git, base, approvedBase, merge, check } = fixture(t)
  const another = git('commit-tree', approvedBase + '^{tree}', '-p', base, '-m', 'different')
  assert.notEqual(another, approvedBase)
  git('update-ref', 'refs/remotes/origin/v1', another)
  merge(another)
  assert.equal(check().kind, 'hold')
})

test('a reversed pair of parents is not an update of the work branch', t => {
  const { git, before, approvedBase, merge, check } = fixture(t)
  const update = merge()
  const reversed = git('commit-tree', update + '^{tree}', '-p', approvedBase, '-p', before, '-m', 'reversed')
  git('update-ref', 'HEAD', reversed, update)
  assert.equal(check().kind, 'hold')
})

test('even a pinned parent with the right tree must descend from the assigned base', t => {
  const { checkout, git, before, approvedBase, merge, collect } = fixture(t)
  const update = merge()
  const unrelated = git('commit-tree', approvedBase + '^{tree}', '-m', 'another root')
  const head = git('commit-tree', update + '^{tree}', '-p', before, '-p', unrelated, '-m', 'unrelated merge')
  git('update-ref', 'HEAD', head, update)
  const { lead, returned } = collect()
  assert.equal(inherited({ ...lead, approvedBase: unrelated }, returned, checkout).kind, 'hold')
})

test('a merge conflict still needs review when the writer chose the exact approved blob', t => {
  const { git, write, commit, merge, approvedBase, check } = fixture(t)
  write('private-one', 'conflicting edit')
  commit()
  assert.throws(() => merge())
  assert.match(git('ls-files', '--unmerged'), /private-one/)
  git('checkout', '--theirs', 'private-one')
  commit()
  assert.equal(git('diff', '--name-only', approvedBase, 'HEAD'), 'assigned.ts')
  assert.equal(check().kind, 'hold')
})

test('a second merge stays open even if it only changes an assigned file', t => {
  const { git, branch, write, commit, merge, check } = fixture(t)
  merge()
  git('checkout', '-qb', 'side')
  write('second.ts', 'side')
  const side = commit()
  git('checkout', '-q', branch)
  merge(side)
  assert.equal(check().kind, 'hold')
})

test('an approved base touching even an unused assignment path needs review', t => {
  const { git, branch, write, commit, merge, collect, checkout } = fixture(t)
  git('checkout', '-q', 'v1')
  write('second.ts', 'part of the update')
  const approvedBase = commit()
  git('checkout', '-q', branch)
  merge(approvedBase)
  const { lead, returned } = collect()
  assert.equal(inherited({ ...lead, approvedBase }, returned, checkout).kind, 'hold')
})

test('a base change within scope that was later restored still overlaps the assignment', t => {
  const { git, branch, write, commit, merge, collect, checkout } = fixture(t)
  git('checkout', '-q', 'v1')
  write('assigned.ts', 'another writer')
  commit()
  write('assigned.ts', 'start')
  const approvedBase = commit()
  git('checkout', '-q', branch)
  merge(approvedBase)
  const { lead, returned } = collect()
  assert.equal(inherited({ ...lead, approvedBase }, returned, checkout).kind, 'hold')
})

test('the exact assignment, branch, head, parent, report digest and counts must still agree', t => {
  const { checkout, merge, collect, git, before, write, commit } = fixture(t)
  merge()
  const { lead, returned } = collect()
  for (const change of [
    { approvedBase: 'origin/v1' }, { approvedBase: lead.assignment.base }, { head: before }, { branch: 'other' },
    { assignment: { ...lead.assignment, generation: '2' } },
  ]) assert.equal(inherited({ ...lead, ...change }, returned, checkout).kind, 'hold')
  assert.equal(inherited(lead, { ...returned, digest: '0'.repeat(64) }, checkout).kind, 'hold')
  for (const change of [
    { base: before }, { assignment: 'c'.repeat(64) }, { branch: 'other' }, { head: before }, { open: [] },
    { committed: { paths: ['second.ts'], outOfScope: 2 } }, { committed: { paths: ['assigned.ts'], outOfScope: 1 } },
  ]) {
    const report = { ...returned.report, ...change }
    assert.equal(inherited(lead, { report, digest: reportDigest(report) }, checkout).kind, 'hold')
  }
  git('checkout', '-qb', 'different')
  assert.equal(inherited(lead, returned, checkout).kind, 'hold')
  git('checkout', '-q', lead.branch)
  write('assigned.ts', 'after')
  commit()
  assert.equal(inherited(lead, returned, checkout).kind, 'hold')
})

test('both a fresh dirty return and an edit since the return give a hold', t => {
  const { merge, collect, check, write, checkout, git } = fixture(t)
  merge()
  const { lead, returned } = collect()
  write('assigned.ts', 'not committed')
  assert.equal(inherited(lead, returned, checkout).kind, 'hold')
  assert.equal(check().kind, 'hold')
  git('update-index', '--assume-unchanged', 'assigned.ts')
  assert.equal(check().kind, 'hold')
})

test('an unfinished merge can leave a clean status and still needs review', t => {
  const { git, merge, check } = fixture(t)
  const update = merge()
  const next = git('commit-tree', update + '^{tree}', '-p', update, '-m', 'another')
  git('merge', '--no-ff', '--no-commit', next)
  assert.equal(git('status', '--porcelain'), '')
  assert.equal(check().kind, 'hold')
})

test('a gap inside the interval or a missing inherited object gives a hold', t => {
  const { checkout, merge, collect, git, write, before, base } = fixture(t)
  merge()
  const { lead, returned } = collect()
  const read = () => inherited(lead, returned, checkout).kind
  write('.git/shallow', base + '\n')
  assert.equal(read(), 'inherited')
  write('.git/shallow', before + '\n')
  assert.equal(read(), 'hold')
  rmSync(join(checkout, '.git/shallow'))
  const blob = git('rev-parse', 'HEAD:private-two')
  rmSync(join(checkout, '.git/objects', blob.slice(0, 2), blob.slice(2)))
  assert.equal(read(), 'hold')
})

test('the command uses the unmodified handoff and never echoes private paths or errors', t => {
  const { checkout, home, merge, collect } = fixture(t)
  merge()
  const { lead, returned } = collect()
  const assigned = join(home, 'assignment.json'), saved = join(home, 'return.json')
  writeFileSync(assigned, JSON.stringify(lead.assignment))
  writeFileSync(saved, JSON.stringify(returned))
  const command = join(import.meta.dirname, 'inherited.mts')
  const run = () => spawnSync(process.execPath, [command, assigned, lead.branch, lead.approvedBase, lead.head, saved, checkout], {
    env: { PATH: process.env.PATH }, encoding: 'utf8', timeout: 15_000,
  })
  const first = run()
  assert.equal(first.status, 0, first.stderr)
  assert.deepEqual(JSON.parse(first.stdout), inherited(lead, returned, checkout))
  assert.doesNotMatch(first.stdout + first.stderr, /private|journal|peer-1/)
  writeFileSync(saved, 'private worker text')
  const bad = run()
  assert.equal(bad.status, 2)
  assert.equal(bad.stdout, '')
  assert.match(bad.stderr, /^Hold\./)
  assert.doesNotMatch(bad.stderr, /private/)
})
