// The cases of installed-intake.test.mts again, but on the packed packages in a clean project, and not on this checkout.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
// The copied cases name these entries in text only. The types make a change of an entry's source select this test.
import type { closeIfCurrent } from '../../group-tickets/src/close.ts'
import type { intakeTracker } from '../../group-tracker/src/submission.ts'
import type { request as questions } from '../../request/request-service/open.ts'
import type { request as answers } from '../../request/request-service/respond.ts'
import type { claim } from '../../work-claims/src/claim.ts'
import type { commitEffect } from '../../work-claims/src/commit.ts'
import type { changeHolder } from '../../work-claims/src/transfer.ts'
import type { submitIntake } from '../src/submit.ts'

/** Each import of the cases, and the installed entry that takes its place. */
const entries = {
  '../../group-tickets/src/close.ts': '@aiur/group-tickets/close', '../../group-tracker/src/submission.ts': '@aiur/group-tracker/submission',
  '../../request/request-service/open.ts': '@aiur/request-service/open', '../../request/request-service/respond.ts': '@aiur/request-service/respond',
  '../../work-claims/src/claim.ts': '@aiur/work-claims/claim', '../../work-claims/src/commit.ts': '@aiur/work-claims/commit', '../../work-claims/src/transfer.ts': '@aiur/work-claims/transfer',
  '../src/submit.ts': '@aiur/group-intake/submit',
}
type Installed = [typeof closeIfCurrent, typeof intakeTracker, typeof questions, typeof answers, typeof claim, typeof commitEffect, typeof changeHolder, typeof submitIntake]

test('the packed packages of all five owners pass the same cases outside the workspace', async t => {
  const { pack, npm } = await import('../../../scripts/packages/pack.mts')
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'packed-intake-'))), tar = join(root, 'tar'), project = join(root, 'project')
  t.after(() => { rmSync(root, { recursive: true, force: true }) })
  mkdirSync(tar)
  mkdirSync(project)
  const slugs = ['group-intake', 'group-tickets', 'group-tracker', 'request-service', 'work-claims'], files = pack(tar, slugs).map(({ file }) => file)
  let cases = readFileSync(new URL('installed-intake.test.mts', import.meta.url), 'utf8')
  const count = cases.split('\n').filter(line => line.startsWith('test(')).length
  for (const [source, entry] of Object.entries(entries)) {
    assert.ok(cases.includes(`'${source}'`), source)
    cases = cases.replace(`'${source}'`, `'${entry}'`)
  }
  assert.doesNotMatch(cases, /from '\./)
  writeFileSync(join(project, 'package.json'), JSON.stringify({ private: true, type: 'module' }))
  writeFileSync(join(project, 'intake.test.mts'), cases)
  npm(root, project, ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', ...files])
  assert.deepEqual(readdirSync(join(project, 'node_modules', '@aiur')).sort(), slugs)
  for (const name of slugs) assert.equal(realpathSync(join(project, 'node_modules', '@aiur', name)), join(project, 'node_modules', '@aiur', name))
  // Without the inherited context, the child is a run of its own with its own exit status.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env
  const run = spawnSync(process.execPath, ['--test', '--test-isolation=none', '--test-reporter=tap', 'intake.test.mts'], { cwd: project, env, encoding: 'utf8', timeout: 60_000, killSignal: 'SIGKILL' })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  assert.match(run.stdout, new RegExp(`^# pass ${count}$`, 'm'))
  assert.match(run.stdout, /^# skipped 0$/m)
})
