// Structured records only. The importer does not run the application under test.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { readChecks } from './src/checks.ts'

const a = 'components/example/task.test.ts', b = 'components/example/features.test.mts'
const run = '92561ff9-b8b7-4718-974a-a7ea76a4fe13'
const runtime = { parallelism: 2, cache: 'warm', node: 'v24.22.3', platform: 'linux', arch: 'x64', concurrency: 4, timeout: 90000 }
const runner = '8'.repeat(64)
const inputs = [[a, '1'.repeat(64)], [b, '2'.repeat(64)]]
const workload = createHash('sha256').update(runner + inputs.map(entry => JSON.stringify(entry)).join('')).digest('hex')
const start = { format: 1, runner, revision: 'a'.repeat(40), clean: true, files: 2, workload, startedMs: 1000, run, runtime }
const counts = { passed: 1, failed: 0, skipped: 0, cancelled: 0, todo: 0 }
const file = { tests: 1, observedMs: 1050, ...counts, durationMs: 35 }
const end = { ...counts, passed: 2, files: 2, clean: true, success: true, missing: [],
  run, durationMs: 90, endedMs: 1100, optionalSkips: 0 }
const line = (key: string, data: unknown) => key + ' ' + JSON.stringify(data)
const first = [...inputs.map(pair => line('selected', pair)), line('baseline', start), line('result', { path: a, ...file })]
const second = line('result', { path: b, ...file, durationMs: 45 })
const lines = [...first, second, line('components', end)]

test('Telemetry to Analytics keeps runner wall time separate from concurrent file durations', () => {
  const report = readChecks(lines.join('\n'))
  assert.equal(report.eligible, true)
  assert.equal(report.durationMs, 90)
  assert.equal(report.files.value, 40)
  assert.equal(report.files.observed, 2)
  assert.equal(report.files.eligible, 2)
  assert.equal(report.totals.passed, 2)
  assert.deepEqual(report.items.map(t => t.path), [a, b])
  const replay = readChecks([...first, second, second, 'failed {"name":"private"}', line('components', end)].join('\n'))
  assert.deepEqual(replay, report)
  assert.doesNotMatch(JSON.stringify(replay), /private/)
})

test('report identity follows selection order and a bad summary invalidates only the comparison', () => {
  const beforeResults = first.slice(0, -1)
  const reversed = [...beforeResults, second, first.at(-1)!]
  const report = readChecks([...reversed, line('components', end)].join('\n'))
  assert.deepEqual(report, readChecks(lines.join('\n')))
  assert.deepEqual(report.items.map(row => [row.path, row.source, row.durationMs]), [
    [a, run + '/' + run + '/0', 35], [b, run + '/' + run + '/1', 45],
  ])
  const inconsistent = readChecks([...reversed, line('components', { ...end, passed: 1 })].join('\n'))
  assert.equal(inconsistent.eligible, false)
  assert.deepEqual(inconsistent.gaps, ['Failed or inconsistent summary'])
  assert.equal(inconsistent.totals.passed, 2)
  assert.deepEqual(inconsistent.items, report.items)
  assert.notEqual(inconsistent.evidenceDigest, report.evidenceDigest)
})

test('An unfinished run keeps the selected denominator and partial results. Conflicting copies never count twice.', () => {
  const partial = readChecks(first.join('\n'))
  assert.equal(partial.durationMs, null)
  assert.equal(partial.files.observed, 1)
  assert.equal(partial.files.eligible, 2)
  assert.equal(partial.items[1].result, 'unknown')
  assert.equal(partial.eligible, false)
  const conflict = line('result', { path: a, ...file, durationMs: 10 })
  assert.throws(() => readChecks([...first, conflict, second, line('components', end)].join('\n')), /conflict/)
  assert.throws(() => readChecks([...lines, ...lines].join('\n')), /one run/)
})

test('Skipped, failed, cancelled and pending work remain visible and cannot support a speed claim', () => {
  for (const kind of ['failed', 'skipped', 'cancelled', 'todo'] as const) {
    const changed = line('result', { path: b, ...file, [kind]: 1, passed: 0 })
    const finish = line('components', { ...end, [kind]: 1, passed: 1, success: kind === 'skipped' })
    const report = readChecks([...first, changed, finish].join('\n'))
    assert.equal(report.totals[kind], 1)
    assert.equal(report.eligible, false)
    assert.equal(report.durationMs, 90)
  }
  assert.equal(readChecks([...first, second, line('components', { ...end, clean: false })].join('\n')).eligible, false)
  assert.equal(readChecks([...first, second, line('components', { ...end, passed: 3 })].join('\n')).eligible, false)
})

test('Keep the hosted attempt and exact tested revision. A rerun has a separate identity.', () => {
  const log = (attempt: number, tested = start.revision) => [
    'base=' + 'c'.repeat(40) + ' head=' + 'd'.repeat(40) + ' tested=' + tested + ' run=123 attempt=' + attempt, ...lines,
  ].map(row => 'V1 verification\tRun isolated component tests\t2026-12-26T12:00:00.156Z ' + row).join('\n')
  const original = readChecks(log(1))
  assert.equal(original.attempt, '1')
  assert.equal(original.run, '123')
  assert.equal(original.base, 'c'.repeat(40))
  assert.equal(original.head, 'd'.repeat(40))
  assert.equal(original.revision, start.revision)
  assert.equal(original.items[1].fingerprint, inputs[1][1])
  assert.equal(readChecks(log(2)).eligible, false)
  assert.notEqual(original.evidenceDigest, readChecks(log(2)).evidenceDigest)
  assert.throws(() => readChecks(log(1, 'e'.repeat(40))), /revision/)
})

test('A clean local run exports timing and coverage. Uncommitted edits invalidate comparison.', t => {
  const repo = mkdtempSync(join(tmpdir(), 'test-baseline-'))
  t.after(() => rmSync(repo, { recursive: true, force: true }))
  const call = (bin: string, ...args: string[]) => execFileSync(bin, args, {
    encoding: 'utf8', timeout: 15_000, cwd: repo, env: { HOME: repo, PATH: process.env.PATH, GIT_CONFIG_NOSYSTEM: '1' },
  }).trim()
  call('git', 'init', '-q', '--template=')
  mkdirSync(join(repo, 'components'))
  mkdirSync(join(repo, 'scripts'))
  const script = 'scripts/test-components.mts'
  copyFileSync(new URL('../../' + script, import.meta.url), join(repo, script))
  const file = join(repo, 'components', 'feature.test.mts')
  const good = "import test from 'node:test'; test('local', () => {})"
  writeFileSync(file, good)
  const specs = join(repo, 'components', 'chat', 'test')
  mkdirSync(specs, { recursive: true })
  writeFileSync(join(specs, 'embed.spec.ts'), good)
  call('git', 'add', '.')
  call('git', '-c', 'user.name=example', '-c', 'user.email=example@invalid', 'commit', '-qm', 'fixture')
  const log = call(process.execPath, script)
  for (const invalid of ['chat/test/../', 'chat/src/'])
    assert.throws(() => readChecks(log.replaceAll('chat/test/', invalid)), /Invalid check selection/)
  const result = readChecks(log)
  assert.ok(result.items.some(item => item.path === 'components/chat/test/embed.spec.ts'))
  assert.equal(result.revision, call('git', 'rev-parse', 'HEAD'))
  assert.equal(result.eligible, true)
  assert.equal(result.files.observed, 2)
  assert.equal(result.environment.cache, 'unknown')
  assert.ok(result.environment.parallelism > 0)
  assert.equal(result.totals.passed, 2)
  assert.equal(result.goal, null)
  // Bind the exact file before the first test. Even whitespace changes its identity.
  const plan = join(repo, '.git', 'target.json')
  const body = '{"example":true}\n'
  writeFileSync(plan, body)
  const bound = readChecks(call(process.execPath, script, '--against', plan))
  assert.equal(bound.goal, createHash('sha256').update(body).digest('hex'))
  assert.equal(bound.workload, result.workload)
  writeFileSync(file, good + "\ntest('extra', () => {})")
  const changed = readChecks(call(process.execPath, script))
  assert.equal(changed.eligible, false)
  assert.notEqual(changed.workload, result.workload)
  const fingerprint = (row: typeof result) => row.items.find(item => item.path === 'components/feature.test.mts')!.fingerprint
  assert.notEqual(fingerprint(changed), fingerprint(result))
  assert.equal(changed.totals.passed, 3)
})

test('The runner duration must agree with file and clock observations. Selection changes break the fingerprint.', () => {
  for (const change of [{ durationMs: 10 }, { durationMs: 10000 }, { endedMs: start.startedMs + 18000 }]) {
    const report = readChecks([...first, second, line('components', { ...end, ...change })].join('\n'))
    assert.equal(report.eligible, false)
    assert.ok(report.gaps.includes('Inconsistent durations'))
  }
  assert.throws(() => readChecks(lines.join('\n').replace(inputs[1][1], '0'.repeat(64))), /workload/)
})
