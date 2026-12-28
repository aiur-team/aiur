// node --test components/work-claims/examples/handoff.test.mts
// Real temporary Git checkouts and a real desk journal. No network and no hosted check.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { createDesk, openDesk } from './desk.mts'
import { handoff, reportDigest, type Evidence, type Report } from './handoff.mts'

const command = join(import.meta.dirname, 'handoff.mts')
const now = 1_000_000

function fixture(t: TestContext) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'claims-handoff-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const checkout = join(home, 'private-checkout')
  mkdirSync(join(checkout, 'src'), { recursive: true })
  const env = { PATH: process.env.PATH, HOME: home, GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: checkout, env, encoding: 'utf8', timeout: 5000 }).trim()
  const write = (name: string, content: string) => writeFileSync(join(checkout, name), content)
  const commit = () => {
    git('add', '-A')
    git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'step')
    return git('rev-parse', 'HEAD')
  }
  git('init', '--quiet', '--template=', '--initial-branch=v1')
  for (const name of ['src/a.ts', 'src/b.ts', 'other.ts']) write(name, 'one\n')
  const base = commit()
  git('checkout', '-qb', 'work/42')
  write('src/a.ts', 'two\n')
  const head = commit()

  const location = createDesk(join(home, 'desk.sqlite'), 'R')
  const desk = () => openDesk(location, () => 100)
  const assignment = desk().reserve({
    action: 'acquire', repoId: 'R', workKey: '42', holder: 'peer-1', op: 'first', scopes: ['src/a.ts', 'src/new.ts'],
    expectedGeneration: '0', ttlMs: 1000, base, packetDigest: 'b'.repeat(64),
  })
  assert.ok(typeof assignment === 'object')
  assert.ok(desk().acknowledge(assignment))
  const evidence = (at = head): Evidence => ({
    assignment, branch: 'work/42', helpers: 'stopped', upstream: { repoId: 'R', ref: 'refs/heads/work/42', head: at, observedAtMs: now },
    checks: { unit: { head: at, clean: true, passed: true } },
  })
  const run = (value: unknown = evidence(), at = now): Report => {
    const result = handoff(value, checkout, () => at)
    assert.ok(result.kind === 'report', JSON.stringify(result))
    assert.equal(result.digest, reportDigest(result.report))
    return result.report
  }
  const held = (value: unknown = evidence(), folder = checkout) => {
    const result = handoff(value, folder, () => now)
    assert.ok(result.kind === 'hold', JSON.stringify(result))
    return result.reason
  }
  return { home, checkout, git, write, commit, base, head, desk, assignment, evidence, run, held }
}

test('a finished checkout gives a stable report that a reopened desk records', t => {
  const { home, checkout, git, base, head, desk, assignment, evidence, run } = fixture(t)
  assert.deepEqual(run(), {
    kind: 'worker-handoff-v1', assignment: assignment.digest, base, branch: 'work/42', head,
    committed: { paths: ['src/a.ts'], outOfScope: 0 }, uncommitted: { inScope: 0, outOfScope: 0, hidden: 0 },
    upstreamReported: 'same', checksReported: [{ name: 'unit', result: 'passed' }], helpersReported: 'stopped', open: [],
  })
  // Git would normally refresh its index after a new file time.
  utimesSync(join(checkout, 'src/a.ts'), 1, 1)
  const file = join(home, 'evidence.json'), index = readFileSync(join(checkout, '.git/index'))
  writeFileSync(file, JSON.stringify({ ...evidence(), upstream: { ...evidence().upstream, observedAtMs: Date.now() } }))
  const start = () => spawnSync(process.execPath, [command, file, checkout], { env: { PATH: process.env.PATH }, encoding: 'utf8', timeout: 15_000 })
  const first = start()
  assert.equal(first.status, 0, first.stderr)
  assert.match(first.stderr, /^Report ready, open points: 0\. The lead still checks the work and that the worker stopped\.\n$/)
  assert.equal(start().stdout, first.stdout)
  assert.deepEqual(readFileSync(join(checkout, '.git/index')), index)

  // Another copy of the same commit gives the lead the same reference.
  const copy = join(home, 'lead')
  git('clone', '-q', '--branch', 'work/42', checkout, copy)
  const again = handoff(evidence(), copy, () => now)
  const { report, digest } = JSON.parse(first.stdout)
  assert.ok(again.kind === 'report' && again.digest === digest)
  assert.equal(reportDigest(report), digest)
  assert.equal(desk().returnEvidence(assignment, digest), true)
  assert.deepEqual([desk().lookup('first')?.status, desk().lookup('first')?.evidenceDigest], ['returned', digest], 'A return is not a release')
  assert.equal(desk().release(assignment, reportDigest({ ...report, helpersReported: 'unknown' })), false)
  assert.equal(desk().release(assignment, digest), true)
})

test('a new head makes earlier checks and upstream readings insufficient', t => {
  const { write, commit, head, evidence, run } = fixture(t)
  write('src/new.ts', 'new\n')
  const next = commit(), report = run(evidence(head))
  assert.equal(report.head, next)
  assert.deepEqual(report.committed.paths, ['src/a.ts', 'src/new.ts'])
  assert.deepEqual(report.open, ['upstream different', 'check unit unknown'])
  assert.deepEqual(run(evidence(next)).open, [])
})

test('a push is confirmed only by a recent server reading of this head', t => {
  const { git, head, evidence, run } = fixture(t)
  // A local tracking branch at this head changes nothing.
  git('update-ref', 'refs/remotes/origin/work/42', head)
  const good = evidence().upstream
  for (const [upstream, state] of [
    [null, 'unknown'], [undefined, 'unknown'], [{ head }, 'unknown'], [{ ...good, head: 'HEAD' }, 'unknown'],
    [{ ...good, repoId: 'other' }, 'unknown'], [{ ...good, repoId: undefined }, 'unknown'], [{ ...good, ref: 'refs/heads/v1' }, 'unknown'],
    [{ ...good, ref: 'refs/remotes/origin/work/42' }, 'unknown'], [{ ...good, ref: 'work/42' }, 'unknown'],
    [{ ...good, observedAtMs: now - 599_999 }, 'same'], [{ ...good, observedAtMs: now - 600_000 }, 'unknown'], [{ ...good, observedAtMs: now + 1 }, 'unknown'],
    [{ ...good, head: 'd'.repeat(40) }, 'different'],
  ] as const) {
    const report = run({ ...evidence(), upstream })
    assert.equal(report.upstreamReported, state)
    assert.deepEqual(report.open, state === 'same' ? [] : ['upstream ' + state])
  }
})

test('missing, failed and unclean checks stay open', t => {
  const { head, evidence, run } = fixture(t), good = { head, clean: true, passed: true }
  const { checksReported, open } = run({ ...evidence(), checks: { z: good, failed: { ...good, passed: false }, dirty: { ...good, clean: false }, text: { ...good, passed: 'yes' }, skipped: null } })
  assert.deepEqual(checksReported.map(({ name, result }) => name + ' ' + result), ['dirty unknown', 'failed failed', 'skipped unknown', 'text unknown', 'z passed'])
  assert.deepEqual(open, ['check dirty unknown', 'check failed failed', 'check skipped unknown', 'check text unknown'])
  assert.deepEqual(run({ ...evidence(), checks: {} }).open, ['no checks'])
})

test('only the worker can say that its helpers stopped', t => {
  const { evidence, run } = fixture(t)
  for (const [helpers, state] of [['running', 'running'], [null, 'unknown'], [undefined, 'unknown'], [true, 'unknown']] as const) {
    const report = run({ ...evidence(), helpers })
    assert.equal(report.helpersReported, state)
    assert.deepEqual(report.open, ['helpers ' + state], 'A clean checkout does not show a stopped worker')
  }
})

test('unsaved and unrelated work is visible without its name or content', t => {
  const { checkout, git, write, commit, evidence, run } = fixture(t)
  write('src/a.ts', 'secret-content\n')
  write('secret-name.txt', 'secret-content\n')
  mkdirSync(join(checkout, 'secret-folder'))
  write('secret-folder/one', '1')
  write('secret-folder/two', '2')
  const report = run()
  assert.deepEqual(report.uncommitted, { inScope: 1, outOfScope: 3, hidden: 0 })
  assert.deepEqual(report.open, ['uncommitted changes'])
  git('mv', 'other.ts', 'secret-moved.ts')
  assert.deepEqual(run().uncommitted, { inScope: 1, outOfScope: 5, hidden: 0 }, 'A move changes both names')
  const committed = run(evidence(commit()))
  assert.deepEqual(committed.committed, { paths: ['src/a.ts'], outOfScope: 5 })
  assert.deepEqual(committed.open, ['committed outside the assignment'])
  assert.doesNotMatch(JSON.stringify([report, committed]), /secret|other|private/)
})

test('moving an assigned file away still counts it', t => {
  const { git, run } = fixture(t)
  git('mv', 'src/a.ts', 'moved.ts')
  assert.deepEqual(run().uncommitted, { inScope: 1, outOfScope: 1, hidden: 0 })
})

test('ignore rules, index flags and settings cannot hide assigned or tracked edits', t => {
  const { home, checkout, git, write, run } = fixture(t)
  mkdirSync(join(checkout, '.git/info'), { recursive: true })
  appendFileSync(join(checkout, '.git/info/exclude'), 'src/new.ts\n')
  write('src/new.ts', 'new\n')
  assert.deepEqual(run().uncommitted, { inScope: 1, outOfScope: 0, hidden: 0 })
  rmSync(join(checkout, 'src/new.ts'))

  git('config', 'status.showUntrackedFiles', 'no')
  const monitor = join(home, 'monitor'), marker = join(home, 'started')
  writeFileSync(monitor, '#!/bin/sh\ntouch "' + marker + '"\n')
  chmodSync(monitor, 0o700)
  git('config', 'core.fsmonitor', monitor)
  write('loose.txt', 'x')
  assert.equal(run().uncommitted.outOfScope, 1)
  assert.equal(existsSync(marker), false, 'The checkout cannot start a command')
  git('config', '--unset', 'core.fsmonitor')
  rmSync(join(checkout, 'loose.txt'))

  for (const flag of ['assume-unchanged', 'skip-worktree']) {
    git('update-index', '--' + flag, 'other.ts')
    write('other.ts', 'edited\n')
    const report = run()
    assert.deepEqual([report.uncommitted.hidden, report.open], [1, ['files hidden from Git status']])
    git('update-index', '--no-' + flag, 'other.ts')
    git('checkout', '-q', '--', 'other.ts')
  }
})

test('a checkout with its own filter or a submodule gives a hold before Git can start a command', t => {
  const { home, checkout, git, write, head, held } = fixture(t), marker = join(home, 'started')
  const include = join(home, 'extra.config')
  write('.gitattributes', '*.ts filter=local\n')
  for (const kind of ['clean', 'process']) for (const place of ['local', 'included']) {
    const key = 'filter.local.' + kind, run = 'touch "' + marker + '"; cat'
    if (place === 'local') git('config', key, run)
    else {
      git('config', '--file', include, key, run)
      git('config', 'include.path', include)
    }
    utimesSync(join(checkout, 'src/a.ts'), 1, 1)
    assert.match(held(), /filter or a submodule/, kind + ' ' + place)
    assert.equal(existsSync(marker), false, 'The report started a filter')
    git('config', '--unset', place === 'local' ? key : 'include.path')
    rmSync(include, { force: true })
  }
  // The filter would have run, so its absence above comes from the hold.
  git('config', 'filter.local.clean', 'touch "' + marker + '"; cat')
  git('status')
  assert.equal(existsSync(marker), true)
  git('config', '--unset', 'filter.local.clean')
  git('update-index', '--add', '--cacheinfo', '160000,' + head + ',nested')
  assert.match(held(), /filter or a submodule/)
})

test('a checkout without a change is no finished work', t => {
  const { git, base, evidence, run } = fixture(t)
  git('reset', '-q', '--hard', base)
  assert.deepEqual(run(evidence(base)).open, ['no committed change'])
})

test('an ambiguous checkout gives a hold and no report', t => {
  const { home, checkout, git, evidence, held } = fixture(t)
  assert.match(held({ ...evidence(), branch: 'v1' }), /another branch/)
  assert.match(held(evidence(), join(checkout, 'src')), /top folder/)
  const link = join(home, 'link')
  symlinkSync(join(checkout, 'src'), link)
  assert.match(held(evidence(), link), /top folder/)
  for (const folder of [home, join(home, 'missing')]) assert.match(held(evidence(), folder), /Git cannot confirm/)
  git('checkout', '-q', '--detach')
  assert.match(held(), /Git cannot confirm/)
  git('checkout', '-q', '--orphan', 'unrelated')
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'other history')
  assert.match(held({ ...evidence(), branch: 'unrelated' }), /Git cannot confirm/)
})

test('a checkout that changes while it is read gives a hold', t => {
  const { home, checkout, evidence } = fixture(t), real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
  const bin = join(home, 'bin'), file = join(home, 'evidence.json')
  mkdirSync(bin)
  writeFileSync(file, JSON.stringify(evidence()))
  // Another process saves a file between the two readings.
  writeFileSync(join(bin, 'git'), '#!/bin/sh\ncase "$*" in *diff-tree*) echo late > "' + join(checkout, 'late.txt') + '";; esac\nexec "' + real + '" "$@"\n')
  chmodSync(join(bin, 'git'), 0o700)
  const run = spawnSync(process.execPath, [command, file, checkout], { env: { PATH: bin + ':' + process.env.PATH }, encoding: 'utf8', timeout: 15_000 })
  assert.deepEqual([run.status, run.stdout, run.stderr], [2, '', 'Hold. the checkout changed during the report. No report was made.\n'])
})

test('a folder that Git cannot read gives a hold and never a clean report', t => {
  const { home, checkout, evidence, held } = fixture(t), real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
  const bin = join(home, 'bin'), file = join(home, 'evidence.json')
  mkdirSync(bin)
  writeFileSync(file, JSON.stringify(evidence()))
  // Git exits 0 for both readings and only warns.
  writeFileSync(join(bin, 'git'), '#!/bin/sh\ncase "$*" in *status*) echo "warning: could not open directory \'private-folder/\': Permission denied" >&2;; esac\nexec "' + real + '" "$@"\n')
  chmodSync(join(bin, 'git'), 0o700)
  const run = spawnSync(process.execPath, [command, file, checkout], { env: { PATH: bin + ':' + process.env.PATH }, encoding: 'utf8', timeout: 15_000 })
  assert.deepEqual([run.status, run.stdout, run.stderr], [2, '', 'Hold. Git cannot confirm the branch, the head and the assigned base. No report was made.\n'])

  if (process.getuid?.() === 0) return // Root can read every folder.
  const folder = join(checkout, 'private-folder')
  mkdirSync(folder)
  writeFileSync(join(folder, 'work'), 'unsaved')
  chmodSync(folder, 0)
  try { assert.match(held(), /Git cannot confirm/) } finally { chmodSync(folder, 0o700) }
})

test('a file name that is not valid text gives a hold', { skip: process.platform !== 'linux' }, t => {
  const { checkout, commit, evidence, held } = fixture(t)
  writeFileSync(Buffer.concat([Buffer.from(join(checkout, 'src/')), Buffer.from([0xff])]), 'x')
  assert.match(held(), /Git cannot confirm/)
  assert.match(held(evidence(commit())), /Git cannot confirm/)
})

test('a staged edit stays visible after the file itself is put back', t => {
  const { git, write, run } = fixture(t)
  for (const [name, count] of [['src/a.ts', { inScope: 1, outOfScope: 0, hidden: 0 }], ['other.ts', { inScope: 0, outOfScope: 1, hidden: 0 }]] as const) {
    const before = git('show', 'HEAD:' + name) + '\n'
    write(name, 'staged\n')
    git('add', name)
    write(name, before)
    assert.equal(git('diff', 'HEAD', '--name-only'), '', 'The files equal the commit')
    const report = run()
    assert.deepEqual([report.uncommitted, report.open], [count, ['uncommitted changes']])
    git('reset', '-q')
  }
})

test('a changed assignment or unusable input gives a hold without private text', t => {
  const { home, checkout, base, assignment, evidence, held } = fixture(t)
  for (const change of [{ base: 'e'.repeat(40) }, { scopes: ['src/a.ts', 'other.ts'] }, { generation: '2' }, { digest: 'f'.repeat(64) }, { scopes: 'src/a.ts' }, { base: base.slice(1) }])
    assert.match(held({ ...evidence(), assignment: { ...assignment, ...change } }), /assignment/)
  for (const value of [null, [], {}, 'text']) assert.match(held(value), /assignment/)
  for (const change of [{ branch: 7 }, { checks: null }, { checks: [] }, { checks: { 'a private note': null } }]) assert.match(held({ ...evidence(), ...change }), /not valid/)
  const file = join(home, 'private.json')
  writeFileSync(file, 'private text')
  for (const args of [[], [file], [file, checkout], [file + '.missing', checkout], [file, checkout, 'extra']]) {
    const run = spawnSync(process.execPath, [command, ...args], { env: { PATH: process.env.PATH }, encoding: 'utf8', timeout: 15_000 })
    assert.deepEqual([run.status, run.stdout], [2, ''])
    assert.match(run.stderr, /^Hold\. /)
    assert.doesNotMatch(run.stderr, /private/)
  }
})
