import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createManaged } from '@aiur/workspace-manager/worktree'
import { cleanup } from '@aiur/workspace-manager/cleanup'
import { recoverCheckout } from '@aiur/workspace-manager/recovery'

test('installed recovery settles a lost move like direct Git and never repeats deletion', async t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'installed checkout ')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const repo = join(home, 'repo'), workRoot = join(home, 'work'), trashRoot = join(home, 'trash')
  for (const path of [repo, workRoot, trashRoot]) mkdirSync(path)
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', timeout: 5000 }).trim()
  git('init', '-q', '--template=')
  writeFileSync(join(repo, 'file'), 'snapshot')
  git('add', 'file')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'snapshot')
  const head = git('rev-parse', 'HEAD')
  const direct = join(workRoot, 'control'), moved = join(trashRoot, 'control')
  git('worktree', 'add', '-q', '--detach', direct, head)
  git('worktree', 'move', '--', direct, moved)
  assert.equal(existsSync(direct), false)

  // Single caller, simulated host authority, clock and journal. Disk and Git are real.
  let saved, now = 9 * 86_400_000, removals = 0
  const attempt = 'attempt', outputReceipt = 'save'
  const host = { log() {}, exclusive(visit) {
    return visit({
      all: () => saved ? [structuredClone(saved)] : [],
      save(entry) { saved = structuredClone(entry) },
      observe: () => ({
        repo, workRoot, trashRoot, mode: 'apply', now, revision: 'policy',
        records: [{ ...saved.made, attempt, outputReceipt, ownershipRef: saved.ownershipRef, head, mode: 'managed',
          path: saved.path, stagedAt: saved.stagedAt ?? null, endedAt: 1, lastActive: 1, ticket: 'closed',
          treeExited: true, holdsClear: true, safeLocation: true, outputsVerified: true,
          recovered: {}, durableHead: head, bytes: 8 }],
      }),
      begin(action) {
        if (action.action === 'purge') removals++
        saved.pending = action
        return true
      },
      finish() { throw Error('lost reply') },
    })
  } }
  const path = join(workRoot, 'worker')
  const made = await createManaged({ mode: 'managed', repo, path, revision: head, attempt }, host)
  assert.equal(made.head, head)
  const request = { ownershipRef: made.ownershipRef, attempt, outputReceipt, revision: 'policy', mode: 'apply' }
  assert.deepEqual(cleanup(request, host), { kind: 'unknown' })
  const receipt = structuredClone(saved)
  assert.equal(recoverCheckout({ ...request, attempt: 'other' }, host).kind, 'unknown')
  assert.deepEqual(saved, receipt)
  const staged = recoverCheckout(request, host)
  assert.equal(staged.kind, 'staged')
  assert.equal(git('-C', staged.path, 'rev-parse', 'HEAD'), git('-C', moved, 'rev-parse', 'HEAD'))
  assert.deepEqual(recoverCheckout(request, host), staged)
  now += 7 * 86_400_000
  assert.deepEqual(cleanup(request, host), { kind: 'unknown' })
  assert.deepEqual(recoverCheckout(request, host), { kind: 'purged', removedBytes: 8 })
  assert.deepEqual(recoverCheckout(request, host), { kind: 'purged', removedBytes: 0 })
  assert.equal(removals, 1)
  assert.equal(existsSync(staged.path), false)
  assert.equal(existsSync(moved), true)
})
